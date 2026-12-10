import { createStore, Store } from 'tinybase';
import * as fs from 'fs';
import * as path from 'path';
import type { FSWatcher } from 'chokidar';
import chokidar from 'chokidar';
import logger from './logger';
import { Feature, Workflow, Stream, BusinessObject, Project, AppEntity, type Change } from './types';
import type { CatalogModel, DesignContext, EntityKind, ModelEntry } from './validation/model';
import { readProject, PROJECT_FILE, type ProjectModel } from './project/model';
import { loadOpenApiSpec } from './interfaces/openapi';
import { operationKey } from './validation/design';
import { stampTranslations } from './i18n';
import { sameContent, stampDates } from './repository/dates';
import { asSaved } from './catalog/save';
import { changeSchema } from './validation/schemas';
import { assertNever, idOf, isEntityKind, KIND_INFO, type AnyEntry, type EntryOf } from './catalog/kinds';

/** Store table of each catalog kind: the registry (PRODUCTCREATOR-45) */
const tableOf = (kind: EntityKind): string => KIND_INFO[kind].table;
import { BaseRepository } from './repository/BaseRepository';
import { FileSystemAdapter } from './repository/FileSystemAdapter';
import type { RollbackReport, WriteJournal } from './repository/journal';
import {
  featureConfig,
  FEATURES_DIR,
  LEGACY_FEATURES_DIR,
  workflowConfig,
  streamConfig,
  changeConfig,
  businessObjectConfig,
  projectConfig,
  appConfig,
} from './repository/configs';

/**
 * Storage options.
 *
 * - Manifest mode (desktop): projects/apps (services) come from project manifests
 *   (`product-creator.yml` or repo discovery) and are passed in `manifest`.
 * - Config mode (legacy): projects/apps are YAML files in `configRoot` (default: `<cwd>/config`).
 */
export interface StorageOptions {
  configRoot?: string;
  manifest?: {
    projects: Project[];
    apps: AppEntity[];
    /** Pseudo file path used as origin of manifest entities (for logging). */
    source?: string;
    /** Absolute catalog roots of the projects (`<root>/<catalogRoot>`): component files are looked for below them */
    catalogRoots?: string[];
  };
  /**
   * Called (without arguments) when `product-creator.yml` or a component file (`*.pc.yml`) changed on disk: the model of
   * the project is read by the caller, which reconfigures the storage (PRODUCTCREATOR-74).
   */
  onProjectFilesChanged?: () => void;
  /** Watch the catalog folders for external changes (default true; the CLI reads once) */
  watch?: boolean;
}

const MANIFEST_READONLY_ERROR =
  'Projects and services are defined in product-creator.yml of the project folder; edit that file instead';

let storageOptions: StorageOptions = {};

/** Folders of a component catalog that hold entity YAML files */
const CATALOG_DIRS = [FEATURES_DIR, LEGACY_FEATURES_DIR, 'workflows', 'streams', 'business-objects', 'changes'];

/** A component file: `service.pc.yml`, `library.pc.yml` */
const COMPONENT_FILE_PATTERN = /\.pc\.ya?ml$/i;

/** A YAML file of the features table: `<catalog>/features/…` or the old `<catalog>/functions/…` */
function isFeatureFile(filePath: string): boolean {
  return new RegExp(`[\\\\/](${FEATURES_DIR}|${LEGACY_FEATURES_DIR})[\\\\/]`).test(filePath);
}

/**
 * Refactored FunctionStorage using Repository Pattern
 * Single Responsibility: Coordination between repositories and file watching
 */
class FunctionStorage {
  private store: Store = createStore();
  private watcher: FSWatcher | null = null;
  private watcherReady: Promise<void> = Promise.resolve();

  /** Resolves when the file watcher has scanned the catalog folders (external edits are picked up from then on) */
  whenWatching(): Promise<void> {
    return this.watcherReady;
  }
  private initialized = false;

  private fileSystem: FileSystemAdapter;
  private featureRepo: BaseRepository<Feature>;
  private workflowRepo: BaseRepository<Workflow>;
  private streamRepo: BaseRepository<Stream>;
  /** Planned changes of the catalog (PRODUCTCREATOR-44) */
  private changeRepo: BaseRepository<Change>;
  private businessObjectRepo: BaseRepository<BusinessObject>;
  private projectRepo: BaseRepository<Project>;
  private appRepo: BaseRepository<AppEntity>;

  private configRoot: string;
  private manifest: StorageOptions['manifest'];
  private watch: boolean;
  private onProjectFilesChanged?: () => void;

  constructor(options: StorageOptions = {}) {
    this.watch = options.watch !== false;
    this.onProjectFilesChanged = options.onProjectFilesChanged;
    this.configRoot = options.configRoot ?? path.resolve(process.cwd(), 'config');
    this.manifest = options.manifest;
    // In manifest mode projects/apps are not loaded from (or saved to) config YAML files
    const CONFIG_ROOTS = this.manifest ? [] : [this.configRoot];
    this.fileSystem = new FileSystemAdapter();

    // Product repositories don't need roots - they use app.directory from config
    this.featureRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      featureConfig,
      [],
      { trackSources: true }
    );

    this.workflowRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      workflowConfig,
      [],
      { trackSources: true }
    );

    this.streamRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      streamConfig,
      [],
      { trackSources: true }
    );

    this.changeRepo = new BaseRepository(this.store, this.fileSystem, changeConfig, [], { trackSources: true });

    this.businessObjectRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      businessObjectConfig,
      [],
      { trackSources: true }
    );

    this.projectRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      projectConfig,
      CONFIG_ROOTS
    );

    this.appRepo = new BaseRepository(
      this.store,
      this.fileSystem,
      appConfig,
      CONFIG_ROOTS
    );
  }

  async initialize() {
    if (this.initialized) return;

    logger.info('Initializing catalog storage');

    // Initialize tables
    this.store.setTables({
      features: {},
      events: {},
      edges: {},
      workflows: {},
      streams: {},
      changes: {},
      business_objects: {},
      projects: {},
      apps: {},
    });

    // Load initial data using repositories
    // First load projects and apps (from config), then load product data from app directories
    await this.loadAll();

    // Setup file watcher
    if (this.watch) this.setupWatcher();

    this.initialized = true;
    logger.info('Catalog storage initialized');
  }

  private async loadAll() {
    // First load projects and apps from config
    let totalProjects = await this.projectRepo.loadAll();
    let totalApps = await this.appRepo.loadAll();
    if (this.manifest) {
      const source = this.manifest.source ?? 'product-creator.yml';
      this.manifest.projects.forEach((project) => this.projectRepo.loadData(project, source, false));
      this.manifest.apps.forEach((app) => this.appRepo.loadData(app, source, false));
      totalProjects = this.manifest.projects.length;
      totalApps = this.manifest.apps.length;
    }

    // Then load product data from all app directories
    const apps = this.getAllApps();
    const appDirectories = new Set<string>();
    apps.forEach(app => {
      if (app.directory) {
        appDirectories.add(app.directory);
      }
    });

    let totalFeatures = 0;
    let totalWorkflows = 0;
    let totalStreams = 0;
    let totalBusinessObjects = 0;

    for (const appDir of appDirectories) {
      // Load from each app directory
      // features/ plus the old folder name functions/ (read transparently until migrated, PRODUCTCREATOR-28)
      totalFeatures += await this.loadFromDirectory(this.featureRepo, appDir, LEGACY_FEATURES_DIR);
      totalFeatures += await this.loadFromDirectory(this.featureRepo, appDir, FEATURES_DIR);
      totalWorkflows += await this.loadFromDirectory(this.workflowRepo, appDir, 'workflows');
      totalStreams += await this.loadFromDirectory(this.streamRepo, appDir, 'streams');
      await this.loadFromDirectory(this.changeRepo, appDir, 'changes');
      totalBusinessObjects += await this.loadFromDirectory(this.businessObjectRepo, appDir, 'business-objects');
    }

    logger.info(
      `Total loaded: ${totalFeatures} features, ${totalWorkflows} workflows, ${totalStreams} streams, ${totalBusinessObjects} business objects, ${totalProjects} projects, ${totalApps} apps`
    );

    this.buildEdges();
    this.indexEvents();
  }

  private async loadFromDirectory<T>(
    repo: BaseRepository<T>,
    appDirectory: string,
    subdirectory: string
  ): Promise<number> {
    const entityPath = path.resolve(appDirectory, subdirectory);
    if (!this.fileSystem.directoryExists(entityPath)) {
      return 0;
    }

    const files = this.fileSystem.getAllYamlFiles(entityPath);
    for (const file of files) {
      await repo.loadFile(file);
    }
    return files.length;
  }

  /**
   * Index events from functions
   */
  private indexEvents() {
    const functions = this.store.getTable('features');

    for (const funcData of Object.values(functions)) {
      const emits = JSON.parse((funcData.emits as string) || '[]') as string[];
      const consumes = JSON.parse((funcData.consumes as string) || '[]') as string[];

      for (const event of emits) {
        this.store.setRow('events', event, { name: event });
      }

      for (const event of consumes) {
        this.store.setRow('events', event, { name: event });
      }
    }
  }

  /**
   * Build edges between functions based on events
   */
  private buildEdges() {
    // Clear existing edges
    this.store.delTable('edges');

    const functions = this.store.getTable('features');

    for (const [funcId, funcData] of Object.entries(functions)) {
      const emits = JSON.parse((funcData.emits as string) || '[]') as string[];

      for (const event of emits) {
        // Find all functions that consume this event
        for (const [targetId, targetData] of Object.entries(functions)) {
          const consumes = JSON.parse((targetData.consumes as string) || '[]') as string[];

          if (consumes.includes(event)) {
            const edgeId = `${funcId}:${event}:${targetId}`;
            this.store.setRow('edges', edgeId, {
              source: funcId,
              target: targetId,
              event,
            });
          }
        }
      }
    }

    logger.debug('Built edges', { count: Object.keys(this.store.getTable('edges')).length });
  }

  /**
   * Setup file watcher
   */
  private setupWatcher() {
    const appDirectories = new Set<string>();
    this.getAllApps().forEach((app) => {
      if (app.directory) appDirectories.add(path.resolve(app.directory));
    });

    if (this.manifest) {
      this.setupProjectWatcher([...appDirectories]);
      return;
    }

    // Config mode (legacy): the config folders and the catalog folders of every app directory
    const configDirs = [path.resolve(this.configRoot, 'projects'), path.resolve(this.configRoot, 'apps')];
    const isCatalogPath = (file: string): boolean =>
      [...appDirectories].some((dir) => {
        const rel = path.relative(dir, file);
        if (rel === '') return true;
        if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
        return CATALOG_DIRS.includes(rel.split(path.sep)[0]);
      });
    const existing = [...configDirs, ...appDirectories].filter((p) => fs.existsSync(p));
    this.startWatcher(existing, (file, stats) => {
      if (configDirs.some((dir) => file === dir || file.startsWith(dir + path.sep))) return Boolean(stats?.isFile() && !/\.ya?ml$/.test(file));
      if (!isCatalogPath(file)) return true;
      return Boolean(stats?.isFile() && !/\.ya?ml$/.test(file));
    });
  }

  /**
   * Manifest mode (PRODUCTCREATOR-74): watch the root of every open project, not the component folders, so a folder that
   * is removed and comes back (git checkout, a move away and back) or is created later is read again. Only
   * `product-creator.yml`, the component files and the YAML files of the catalog folders are watched; the walk does not
   * enter any other folder (node_modules, .git, build output).
   */
  private setupProjectWatcher(catalogDirs: string[]) {
    const roots = (this.manifest?.projects ?? []).map((p) => p.root).filter((r): r is string => Boolean(r)).map((r) => path.resolve(r));
    const catalogRoots = (this.manifest?.catalogRoots ?? []).map((r) => path.resolve(r));
    const inside = (dir: string, file: string): string | null => {
      const rel = path.relative(dir, file);
      return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
    };
    const SKIPPED = new Set(['node_modules', '.git']);
    const ignored = (file: string, stats?: fs.Stats): boolean => {
      const isFile = Boolean(stats?.isFile());
      if (isFile && !/\.ya?ml$/i.test(file)) return true;
      const root = roots.find((r) => inside(r, file) !== null);
      if (!root) return true;
      const rel = path.relative(root, file);
      if (rel === '') return false;
      if (rel.split(path.sep).some((segment) => SKIPPED.has(segment))) return true;
      if (rel === PROJECT_FILE) return false;
      // folders on the way to a catalog root or a catalog folder
      const targets = [...catalogRoots, ...catalogDirs];
      if (!isFile && targets.some((t) => inside(file, t) !== null)) return false;
      // below a catalog root: its folders, the component files and the YAML files of the catalog folders
      if (catalogRoots.some((c) => inside(c, file) !== null)) {
        if (!isFile) return false;
        if (COMPONENT_FILE_PATTERN.test(file)) return false;
      }
      return !catalogDirs.some((dir) => {
        const sub = inside(dir, file);
        return sub !== null && (sub === '' || CATALOG_DIRS.includes(sub.split(path.sep)[0]));
      });
    };
    this.startWatcher(roots.filter((r) => fs.existsSync(r)), ignored);
  }

  private startWatcher(paths: string[], ignored: (file: string, stats?: fs.Stats) => boolean) {
    this.watcher = chokidar.watch(paths, { persistent: true, ignoreInitial: true, ignored });
    this.watcherReady = new Promise((resolve) => this.watcher!.once('ready', () => resolve()));

    const isProjectFile = (filePath: string): boolean =>
      Boolean(this.manifest) && (path.basename(filePath) === PROJECT_FILE || COMPONENT_FILE_PATTERN.test(filePath));
    const refresh = () => {
      this.buildEdges();
      this.indexEvents();
    };

    this.watcher.on('add', async (filePath) => {
      logger.info('File added', { filePath });
      if (isProjectFile(filePath)) return this.onProjectFilesChanged?.();
      await this.reloadFile(filePath);
      refresh();
    });

    this.watcher.on('change', async (filePath) => {
      logger.info('File changed', { filePath });
      if (isProjectFile(filePath)) return this.onProjectFilesChanged?.();
      await this.reloadFile(filePath);
      refresh();
    });

    this.watcher.on('unlink', (filePath) => {
      logger.info('File removed', { filePath });
      if (isProjectFile(filePath)) return this.onProjectFilesChanged?.();
      this.removeFileFromStore(filePath);
      refresh();
    });
  }

  /**
   * Reload file using appropriate repository
   */
  private async reloadFile(filePath: string) {
    // a temporary file of a save in progress (<file>.<id>.tmp) is no entry
    if (!/\.ya?ml$/i.test(filePath)) return;
    if (isFeatureFile(filePath)) {
      await this.featureRepo.loadFile(filePath);
    } else if (filePath.includes('/workflows/')) {
      await this.workflowRepo.loadFile(filePath);
    } else if (filePath.includes('/streams/')) {
      await this.streamRepo.loadFile(filePath);
    } else if (filePath.includes('/changes/')) {
      await this.changeRepo.loadFile(filePath);
    } else if (filePath.includes('/business-objects/')) {
      await this.businessObjectRepo.loadFile(filePath);
    } else if (filePath.includes('/projects/')) {
      await this.projectRepo.loadFile(filePath);
    } else if (filePath.includes('/apps/')) {
      await this.appRepo.loadFile(filePath);
    }
  }

  /**
   * Remove file from store using appropriate repository
   */
  private removeFileFromStore(filePath: string) {
    if (!/\.ya?ml$/i.test(filePath)) return;
    if (isFeatureFile(filePath)) {
      this.featureRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/workflows/')) {
      this.workflowRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/streams/')) {
      this.streamRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/changes/')) {
      this.changeRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/business-objects/')) {
      this.businessObjectRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/projects/')) {
      this.projectRepo.removeByFilePath(filePath);
    } else if (filePath.includes('/apps/')) {
      this.appRepo.removeByFilePath(filePath);
    }
  }

  /** Stop watching files */
  async close() {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }

  // ===== Public API =====

  // Features (PRODUCTCREATOR-28; getAll/getById/save keep their old names for existing callers)
  getAllFeatures(): Feature[] {
    return this.featureRepo.getAll();
  }

  getFeatureById(id: string): Feature | null {
    return this.featureRepo.getById(id);
  }

  async saveFeature(data: Feature, targetRoot?: string) {
    // translations get the fingerprint of the primary text they were made from (PRODUCTCREATOR-37)
    // dates: created / updated are the storage's (PRODUCTCREATOR-59)
    const previous = this.getFeatureById(data.id);
    const result = await this.featureRepo.save(asSaved('feature', previous, data), targetRoot!);
    if (result.success) {
      this.buildEdges();
      this.indexEvents();
    }
    return result;
  }

  /** @deprecated use getAllFeatures */
  getAll(): Feature[] {
    return this.getAllFeatures();
  }

  /** @deprecated use getFeatureById */
  getById(id: string): Feature | null {
    return this.getFeatureById(id);
  }

  /** @deprecated use saveFeature */
  async save(data: Feature, targetRoot?: string) {
    return this.saveFeature(data, targetRoot);
  }

  /** File of a feature (in features/ or the old functions/ folder) */
  getFilePathById(id: string): string | null {
    const row = this.store.getRow('features', id);
    if (!row || !row.filePath) return null;
    return row.filePath as string;
  }

  /** Features stored in the catalog folder of one app (component) */
  getFeaturesOfApp(appId: string): Feature[] {
    return this.entriesOf('feature', appId);
  }

  /**
   * Entries of a kind; with a component id only those in its catalog folder (PRODUCTCREATOR-45). A component the
   * store does not know (yet) has none: a list for it never falls back to the whole catalog.
   */
  entriesOf<K extends EntityKind>(kind: K, appId?: string | null): EntryOf[K][] {
    const all = this.repositories()[kind].getAll();
    if (!appId) return all;
    const directory = this.getAppById(appId)?.directory;
    if (!directory) return [];
    return all.filter((entry) => {
      const file = this.getFilePath(tableOf(kind), idOf(kind, entry));
      return file ? this.getRootForFilePath(file) === directory : false;
    });
  }

  // Workflows
  getAllWorkflows(): Workflow[] {
    return this.workflowRepo.getAll();
  }

  getWorkflowById(id: string): Workflow | null {
    return this.workflowRepo.getById(id);
  }

  async saveWorkflow(data: Workflow, targetRoot?: string) {
    const previous = this.getWorkflowById(data.workflow);
    return await this.workflowRepo.save(asSaved('workflow', previous, data), targetRoot!);
  }

  // Streams
  getAllStreams(): Stream[] {
    return this.streamRepo.getAll();
  }

  getStreamById(id: string): Stream | null {
    return this.streamRepo.getById(id);
  }

  // Changes (PRODUCTCREATOR-44)
  getAllChanges(): Change[] {
    return this.changeRepo.getAll();
  }

  getChangeById(id: string): Change | null {
    return this.changeRepo.getById(id);
  }

  /** Catalog folder a change is stored in */
  getChangeRoot(id: string): string | null {
    const file = this.getFilePath('changes', id);
    return file ? this.getRootForFilePath(file) : null;
  }

  /**
   * A change as saveChange would store it (entries written like a save, an approved change whose entries changed
   * back to a draft), without writing: validate_plan reports the sizes of exactly what apply_plan writes.
   */
  prepareChange(data: Change): { change: Change; approvalReset: boolean; previous: Change | null } {
    const previous = this.getChangeById(data.change);
    const entries = data.entries.map((entry) => {
      if (entry.op === 'delete' || !entry.data || !isEntityKind(entry.kind)) return entry;
      // a proposal is written like a save, without dates: implementing the change stamps the entry (PRODUCTCREATOR-59)
      const before = previous?.entries.find((e) => e.kind === entry.kind && e.id === entry.id)?.data ?? this.getEntry(entry.kind, entry.id);
      return { ...entry, data: asSaved(entry.kind, before, entry.data, { dates: false }) };
    });
    // catalog.change.plan R6: an approved scope does not change without a new approval; the same entries keep it
    const approvalReset = previous?.lifecycle === 'approved' && data.lifecycle === 'approved' && !sameContent(previous.entries, entries);
    return { change: { ...data, entries, ...(approvalReset ? { lifecycle: 'draft' as const } : {}) }, approvalReset, previous };
  }

  /** Saves a change; its own texts and the texts of its proposed entries get translation stamps (PRODUCTCREATOR-37) */
  async saveChange(data: Change, targetRoot: string) {
    const { change: next, approvalReset, previous } = this.prepareChange(data);
    const saved = await this.changeRepo.save(stampDates(previous, stampTranslations(previous, next, changeSchema)), targetRoot);
    return { ...saved, lifecycle: next.lifecycle, approvalReset };
  }

  deleteChange(id: string): boolean {
    return this.deleteRowFile('changes', id);
  }

  async saveStream(data: Stream, targetRoot?: string) {
    const previous = this.getStreamById(data.stream);
    return await this.streamRepo.save(asSaved('stream', previous, data), targetRoot!);
  }

  // Business Objects
  getAllBusinessObjects(): BusinessObject[] {
    return this.businessObjectRepo.getAll();
  }

  getBusinessObjectById(id: string): BusinessObject | null {
    return this.businessObjectRepo.getById(id);
  }

  async saveBusinessObject(data: BusinessObject, targetRoot?: string) {
    const previous = this.getBusinessObjectById(data.id);
    return await this.businessObjectRepo.save(asSaved('business_object', previous, data), targetRoot!);
  }

  /** Component (app) id of a catalog file */
  getAppIdForFilePath(filePath: string): string | undefined {
    const root = this.getRootForFilePath(filePath);
    return root ? this.getAllApps().find((a) => a.directory === root)?.id : undefined;
  }

  /** The repository of every entry kind: a kind missing here does not compile (PRODUCTCREATOR-45) */
  private repositories(): { [K in EntityKind]: BaseRepository<EntryOf[K]> } {
    return { feature: this.featureRepo, business_object: this.businessObjectRepo, workflow: this.workflowRepo, stream: this.streamRepo };
  }

  /** Catalog as plain entries with their file and component, for validation and plan checks (PRODUCTCREATOR-29) */
  modelSnapshot(): CatalogModel {
    const entries = <T,>(table: string, items: T[], idOf: (item: T) => string): ModelEntry<T>[] =>
      items.map((data) => {
        const file = this.getFilePath(table, idOf(data)) ?? undefined;
        return { data, file, component: file ? this.getAppIdForFilePath(file) : undefined };
      });
    const duplicates: CatalogModel['duplicates'] = [];
    const repos = Object.entries(this.repositories()) as [EntityKind, BaseRepository<AnyEntry>][];
    for (const [id, files] of Object.entries(this.changeRepo.getDuplicateSources())) duplicates.push({ kind: 'change', id, files });
    for (const [kind, repo] of repos) {
      for (const [id, files] of Object.entries(repo.getDuplicateSources())) duplicates.push({ kind, id, files });
    }
    return {
      features: entries('features', this.getAllFeatures(), (f) => f.id),
      workflows: entries('workflows', this.getAllWorkflows(), (w) => w.workflow),
      objects: entries('business_objects', this.getAllBusinessObjects(), (o) => o.id),
      streams: entries('streams', this.getAllStreams(), (st) => st.stream),
      changes: entries('changes', this.getAllChanges(), (c) => c.change),
      duplicates,
      context: this.designContext(),
    };
  }

  /** OpenAPI operation keys per spec file, re-read when the file changes */
  private specCache = new Map<string, { mtime: number; keys: Set<string> }>();

  /** Projects (dependsOn, actors, roots, check settings) and OpenAPI operations for design checks (PRODUCTCREATOR-34) */
  private designContext(): DesignContext | undefined {
    if (!this.manifest) return undefined;
    const projects: ProjectModel[] = [];
    for (const p of this.manifest.projects) {
      if (!p.root) continue;
      try {
        const project = readProject(p.root);
        if (project) projects.push(project);
      } catch {
        /* a broken product-creator.yml is reported elsewhere */
      }
    }
    if (!projects.length) return undefined;
    const operations = (componentId: string): Set<string> | null => {
      const project = projects.find((p) => p.components.some((c) => c.id === componentId));
      const specs = project?.components.find((c) => c.id === componentId)?.openapi ?? [];
      if (!project || !specs.length) return null;
      const keys = new Set<string>();
      for (const rel of specs) {
        const file = path.resolve(project.root, rel);
        let mtime = -1;
        try {
          mtime = fs.statSync(file).mtimeMs;
        } catch {
          continue;
        }
        let cached = this.specCache.get(file);
        if (!cached || cached.mtime !== mtime) {
          const spec = loadOpenApiSpec(file);
          cached = { mtime, keys: new Set(spec.error ? [] : spec.operations.map((o) => operationKey(o.method, o.path))) };
          this.specCache.set(file, cached);
        }
        cached.keys.forEach((k) => keys.add(k));
      }
      return keys.size ? keys : null;
    };
    return { projects, operations };
  }

  // Edges and Events
  getEdges() {
    return Object.values(this.store.getTable('edges'));
  }

  // Roots - get all unique app directories
  getRoots(): string[] {
    const apps = this.getAllApps();
    const roots = new Set<string>();
    apps.forEach(app => {
      if (app.directory) {
        roots.add(app.directory);
      }
    });
    return Array.from(roots);
  }

  getRootForFilePath(filePath: string): string | null {
    const resolved = path.resolve(filePath);
    const subdirectories = CATALOG_DIRS;
    
    // Check all app directories
    const apps = this.getAllApps();
    for (const app of apps) {
      if (!app.directory) continue;
      
      for (const subdirectory of subdirectories) {
        const targetPath = path.resolve(app.directory, subdirectory);
        if (resolved.startsWith(targetPath)) {
          return app.directory;
        }
      }
    }
    return null;
  }

  private getFilePath(tableName: string, id: string): string | null {
    const row = this.store.getRow(tableName, id);
    if (!row || !row.filePath) {
      return null;
    }
    return row.filePath as string;
  }

  /** Catalog entry by kind (PRODUCTCREATOR-33: apply-plan) */
  getEntry(kind: EntityKind, id: string): Feature | Workflow | BusinessObject | Stream | null {
    switch (kind) {
      case 'feature':
        return this.getFeatureById(id);
      case 'workflow':
        return this.getWorkflowById(id);
      case 'business_object':
        return this.getBusinessObjectById(id);
      case 'stream':
        return this.getStreamById(id);
      default:
        return assertNever(kind);
    }
  }

  /** Catalog folder (component directory) an entry is stored in */
  getEntryRoot(kind: EntityKind, id: string): string | null {
    const file = this.getFilePath(tableOf(kind), id);
    return file ? this.getRootForFilePath(file) : null;
  }

  async saveEntry(kind: EntityKind, data: unknown, targetRoot: string): Promise<{ success: boolean; error?: string }> {
    switch (kind) {
      case 'feature':
        return this.saveFeature(data as Feature, targetRoot);
      case 'workflow':
        return this.saveWorkflow(data as Workflow, targetRoot);
      case 'business_object':
        return this.saveBusinessObject(data as BusinessObject, targetRoot);
      case 'stream':
        return this.saveStream(data as Stream, targetRoot);
      default:
        return assertNever(kind);
    }
  }

  /**
   * After a failed write (catalog.change.apply R6): puts back the files of that write that still have what the
   * write left, and reads the store again from every file the write touched, whatever it holds now. A file that
   * cannot be read as an entry (someone broke it) is not in the store, as after loading a project. Returns what
   * was put back and what was not, and why.
   */
  async rollBack(journal: WriteJournal): Promise<RollbackReport> {
    const report = journal.rollBack();
    // all rows of these files go first: an entry that moved is not left under the path of the file that is gone
    for (const file of report.files) this.removeFileFromStore(file);
    for (const file of report.files) {
      if (!fs.existsSync(file)) continue;
      try {
        await this.reloadFile(file);
      } catch (error) {
        logger.error('Reading a file again after a rollback failed', { filePath: file, error });
      }
    }
    this.buildEdges();
    // events are derived from the features: those of a feature that is gone must go too
    this.store.delTable('events');
    this.indexEvents();
    return report;
  }

  /** Removes the file of a catalog entry; false if it does not exist */
  deleteEntry(kind: EntityKind, id: string): boolean {
    const deleted = this.deleteRowFile(tableOf(kind), id);
    if (deleted && kind === 'feature') {
      this.buildEdges();
      this.indexEvents();
    }
    return deleted;
  }

  private deleteRowFile(tableName: string, id: string): boolean {
    const filePath = this.getFilePath(tableName, id);
    if (!filePath) {
      return false;
    }
    const deleted = this.fileSystem.deleteFile(filePath);
    if (deleted) {
      this.store.delRow(tableName, id);
    }
    return deleted;
  }

  destroy() {
    if (this.watcher) {
      this.watcher.close();
    }
  }

  // Projects
  getAllProjects(): Project[] {
    return this.projectRepo.getAll();
  }

  getProjectById(id: string): Project | null {
    return this.projectRepo.getById(id);
  }

  /** Root folder of a project in manifest (desktop) mode; null otherwise (PRODUCTCREATOR-35) */
  getProjectRoot(id: string): string | null {
    return this.manifest?.projects.find((p) => p.id === id)?.root ?? null;
  }

  /** True when projects/apps come from project manifests (desktop mode) */
  isManifestMode(): boolean {
    return Boolean(this.manifest);
  }

  async saveProject(data: Project, targetRoot?: string) {
    if (this.manifest) return { success: false, error: MANIFEST_READONLY_ERROR };
    const root = targetRoot ?? this.configRoot;
    return await this.projectRepo.save(data, root);
  }

  async deleteProject(id: string) {
    if (this.manifest) return { success: false, error: MANIFEST_READONLY_ERROR };
    return this.deleteRowFile('projects', id);
  }

  // Apps
  getAllApps(): AppEntity[] {
    return this.appRepo.getAll();
  }

  getAppById(id: string): AppEntity | null {
    return this.appRepo.getById(id);
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async saveApp(data: AppEntity, targetRoot?: string) {
    if (this.manifest) return { success: false, error: MANIFEST_READONLY_ERROR };
    // App config files are always saved to <configRoot>/apps/
    // The directory field in AppEntity is just metadata (where app codebase lives)
    return await this.appRepo.save(data, this.configRoot);
  }

  async deleteApp(id: string) {
    if (this.manifest) return { success: false, error: MANIFEST_READONLY_ERROR };
    return this.deleteRowFile('apps', id);
  }
}

// Singleton instance
let storage: FunctionStorage | null = null;

let storagePromise: Promise<FunctionStorage> | null = null;

/** Configure the storage singleton. Takes effect on next getStorage() (call resetStorage() first if already initialized). */
export function configureStorage(options: StorageOptions) {
  storageOptions = options;
}

/** Close file watchers and drop the singleton (e.g. when the set of opened projects changes). */
export async function resetStorage() {
  const current = storage;
  storage = null;
  storagePromise = null;
  if (current) await current.close();
}

export async function getStorage(): Promise<FunctionStorage> {
  if (storage) return storage;
  if (!storagePromise) {
    storagePromise = (async () => {
      const instance = new FunctionStorage(storageOptions);
      await instance.initialize();
      storage = instance;
      return instance;
    })();
  }
  return storagePromise;
}

export { FunctionStorage };
