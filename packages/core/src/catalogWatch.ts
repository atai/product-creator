import * as fs from 'fs';
import * as path from 'path';
import chokidar from 'chokidar';
import type { FSWatcher } from 'chokidar';
import logger from './logger';
import { PROJECT_FILE } from './project/model';
import type { AppEntity, Project } from './types';
import { FEATURES_DIR, LEGACY_FEATURES_DIR } from './repository/configs';

/** Folders of a component catalog that hold entity YAML files */
export const CATALOG_DIRS = [FEATURES_DIR, LEGACY_FEATURES_DIR, 'workflows', 'streams', 'business-objects', 'changes'];

/** A component file: `service.pc.yml`, `library.pc.yml` */
const COMPONENT_FILE_PATTERN = /\.pc\.ya?ml$/i;

export interface CatalogWatchOptions {
  /** Manifest mode (desktop): projects/apps come from project manifests; absent in config mode */
  manifest?: { projects: Project[]; apps: AppEntity[]; catalogRoots?: string[] };
  configRoot: string;
  /** Absolute catalog folders of the components */
  appDirectories: string[];
  /** product-creator.yml or a component file changed (manifest mode) */
  onProjectFilesChanged?: () => void;
  /** A YAML file was added or changed */
  onFileChanged: (filePath: string) => Promise<void>;
  /** A YAML file was removed */
  onFileRemoved: (filePath: string) => void;
}

/**
 * File watch of the catalog (PRODUCTCREATOR-74). Manifest mode: the root of every open project is watched, not the
 * component folders, so a folder that is removed and comes back (git checkout, a move away and back) or is created
 * later is read again. Only `product-creator.yml`, the folders below the catalog root, the component files and the
 * YAML files of the catalog folders are kept; node_modules, .git, build output and other files are never read and the
 * walk does not enter them. Config mode (legacy) watches the config folders and the catalog folders.
 */
export function startCatalogWatch(options: CatalogWatchOptions): { watcher: FSWatcher; ready: Promise<void> } {
  const { manifest, configRoot, appDirectories } = options;
  if (manifest) {
    const roots = manifest.projects.map((p) => p.root).filter((r): r is string => Boolean(r)).map((r) => path.resolve(r));
    return start(options, roots.filter((r) => fs.existsSync(r)), projectIgnored(roots, manifest.catalogRoots ?? [], appDirectories));
  }

  const configDirs = [path.resolve(configRoot, 'projects'), path.resolve(configRoot, 'apps')];
  const isCatalogPath = (file: string): boolean =>
    appDirectories.some((dir) => {
      const rel = path.relative(dir, file);
      if (rel === '') return true;
      if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
      return CATALOG_DIRS.includes(rel.split(path.sep)[0]);
    });
  const existing = [...configDirs, ...appDirectories].filter((p) => fs.existsSync(p));
  return start(options, existing, (file, stats) => {
    if (configDirs.some((dir) => file === dir || file.startsWith(dir + path.sep))) return Boolean(stats?.isFile() && !/\.ya?ml$/.test(file));
    if (!isCatalogPath(file)) return true;
    return Boolean(stats?.isFile() && !/\.ya?ml$/.test(file));
  });
}

function projectIgnored(roots: string[], catalogRoots: string[], catalogDirs: string[]) {
  const inside = (dir: string, file: string): string | null => {
    const rel = path.relative(dir, file);
    return rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
  };
  const SKIPPED = new Set(['node_modules', '.git']);
  const resolvedRoots = catalogRoots.map((r) => path.resolve(r));
  return (file: string, stats?: fs.Stats): boolean => {
    const isFile = Boolean(stats?.isFile());
    if (isFile && !/\.ya?ml$/i.test(file)) return true;
    const root = roots.find((r) => inside(r, file) !== null);
    if (!root) return true;
    const rel = path.relative(root, file);
    if (rel === '') return false;
    if (rel.split(path.sep).some((segment) => SKIPPED.has(segment))) return true;
    if (rel === PROJECT_FILE) return false;
    // folders on the way to a catalog root or a catalog folder
    const targets = [...resolvedRoots, ...catalogDirs];
    if (!isFile && targets.some((t) => inside(file, t) !== null)) return false;
    // below a catalog root: its folders, the component files and the YAML files of the catalog folders
    if (resolvedRoots.some((c) => inside(c, file) !== null)) {
      if (!isFile) return false;
      if (COMPONENT_FILE_PATTERN.test(file)) return false;
    }
    return !catalogDirs.some((dir) => {
      const sub = inside(dir, file);
      return sub !== null && (sub === '' || CATALOG_DIRS.includes(sub.split(path.sep)[0]));
    });
  };
}

function start(options: CatalogWatchOptions, paths: string[], ignored: (file: string, stats?: fs.Stats) => boolean) {
  const watcher = chokidar.watch(paths, { persistent: true, ignoreInitial: true, ignored });
  const ready = new Promise<void>((resolve) => watcher.once('ready', () => resolve()));

  const isProjectFile = (filePath: string): boolean =>
    Boolean(options.manifest) && (path.basename(filePath) === PROJECT_FILE || COMPONENT_FILE_PATTERN.test(filePath));

  const changed = async (what: string, filePath: string) => {
    logger.info(what, { filePath });
    if (isProjectFile(filePath)) return options.onProjectFilesChanged?.();
    await options.onFileChanged(filePath);
  };
  watcher.on('add', (filePath) => changed('File added', filePath));
  watcher.on('change', (filePath) => changed('File changed', filePath));
  watcher.on('unlink', (filePath) => {
    logger.info('File removed', { filePath });
    if (isProjectFile(filePath)) return options.onProjectFilesChanged?.();
    options.onFileRemoved(filePath);
  });
  return { watcher, ready };
}
