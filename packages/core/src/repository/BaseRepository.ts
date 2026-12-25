import { Store } from 'tinybase';
import * as path from 'path';
import logger from '../logger';
import { FileSystemAdapter } from './FileSystemAdapter';
import { IRepository, SaveResult, EntityConfig } from './types';

/**
 * Separator of a row key: `<project>|<id>` when the entry belongs to a project, the plain id when it does not
 * (PRODUCTCREATOR-83). Ids of catalog entries never contain `|` (id patterns: letters, digits, `_ . -`), so the
 * first `|` always separates the project.
 */
const SEP = '|';

/** Splits a row key into its project namespace ('' when the entry belongs to no project) and its id */
export function splitRowKey(key: string): { project: string; id: string } {
  const at = key.indexOf(SEP);
  return at < 0 ? { project: '', id: key } : { project: key.slice(0, at), id: key.slice(at + 1) };
}

/** The row key of an entry of a project ('' project: the plain id, like before the isolation) */
export function rowKey(project: string, id: string): string {
  return project ? `${project}${SEP}${id}` : id;
}

/** One entry as it is in the store, with its file and project (PRODUCTCREATOR-83) */
export interface StoredEntry<T> {
  data: T;
  /** YAML file (absolute) */
  file: string;
  /** Project id of the catalog file ('' when the file belongs to no open project) */
  project: string;
}

/**
 * Generic repository for any entity type
 * Implements common CRUD operations following DRY principle
 */
export class BaseRepository<T> implements IRepository<T> {
  /**
   * Catalog entities: every file that defines an id (PRODUCTCREATOR-29). Two files of one project with the same id
   * are a duplicate (e.g. a card in both functions/ and features/); the store keeps the last one read, validation
   * reports both. Files of different projects with the same id are kept separate: the store keys every entry by its
   * project and id, so one project never shadows another (PRODUCTCREATOR-83).
   */
  private sources = new Map<string, Set<string>>();

  constructor(
    private store: Store,
    private fileSystem: FileSystemAdapter,
    private config: EntityConfig<T>,
    private productRoots: string[],
    private options: { trackSources?: boolean; namespace?: (filePath: string) => string } = {}
  ) {}

  /** Project namespace of a file: the project of its catalog folder ('' when it belongs to no open project) */
  private namespaceOf(filePath: string): string {
    return this.options.namespace?.(filePath) ?? '';
  }

  /** The id defined by more than one file of one project, with those files; the key is the row key (`<project>|<id>`) */
  getDuplicateSources(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const [key, files] of this.sources) if (files.size > 1) out[key] = [...files].sort();
    return out;
  }

  /** A file no longer defines `exceptKey`'s siblings: drop it from the sources and from the store, re-read a remaining duplicate */
  private forgetFile(filePath: string, exceptKey?: string): void {
    for (const [key, files] of [...this.sources]) {
      if (key === exceptKey || !files.delete(filePath)) continue;
      const row = this.store.getRow(this.config.tableName, key);
      const shown = row?.filePath === filePath;
      if (files.size === 0) {
        this.sources.delete(key);
        if (shown) this.store.delRow(this.config.tableName, key);
      } else if (shown) {
        this.store.delRow(this.config.tableName, key);
        const [other] = files;
        const data = this.fileSystem.loadYamlFile<T>(other);
        if (data) this.loadData(data, other);
      }
    }
  }

  /**
   * Load all entities from all product roots
   * For product entities (functions, workflows, etc.), this is called with specific directories
   * For config entities (projects, apps), this loads from CONFIG_ROOTS
   */
  async loadAll(): Promise<number> {
    let totalLoaded = 0;

    // If no productRoots specified, this is a product entity that will be loaded from app directories
    // Only load from productRoots if they are specified (for config entities)
    if (this.productRoots.length === 0) {
      return 0; // Product entities are loaded separately from app directories
    }

    for (const productRoot of this.productRoots) {
      const entityPath = path.resolve(productRoot, this.config.subdirectory);

      if (this.fileSystem.directoryExists(entityPath)) {
        const files = this.fileSystem.getAllYamlFiles(entityPath);
        logger.info(
          `Found ${files.length} ${this.config.tableName} YAML files in ${entityPath}`
        );

        totalLoaded += files.length;

        for (const file of files) {
          await this.loadFile(file);
        }
      } else {
        logger.info(`${this.config.subdirectory} directory does not exist, creating`, {
          path: entityPath,
        });
        this.fileSystem.ensureDirectoryExists(entityPath);
      }
    }

    return totalLoaded;
  }

  /**
   * Load single file
   */
  async loadFile(filePath: string): Promise<void> {
    const data = this.fileSystem.loadYamlFile<T>(filePath);

    if (!data) {
      return;
    }

    this.loadData(data, filePath);
  }

  /**
   * Put an entity that was not read from its own YAML file (e.g. from a project manifest) into the store
   */
  loadData(data: T, filePath: string, validate = true): void {
    // Validate required fields (skipped for entities generated by Product Creator itself)
    const validationError = validate ? this.config.validateRequired(data) : null;
    if (validationError) {
      logger.warn(validationError, { filePath });
      return;
    }

    // Store in TinyBase, keyed by the project of the file and the entry id (PRODUCTCREATOR-83)
    const id = this.config.getIdField(data);
    const key = rowKey(this.namespaceOf(filePath), id);
    const row = this.config.toRow(data, filePath);
    if (this.options.trackSources) {
      this.forgetFile(filePath, key);
      const files = this.sources.get(key) ?? new Set<string>();
      files.add(filePath);
      this.sources.set(key, files);
      if (files.size > 1) logger.warn(`Duplicate ${this.config.tableName} id`, { id, key, files: [...files] });
    }

    this.store.setRow(this.config.tableName, key, row as Record<string, string | number | boolean>);

    logger.debug(`Loaded ${this.config.tableName}`, { id, filePath });
  }

  /** Every entry in the store, with the file and project of each; with a project, only its entries */
  entries(project?: string): StoredEntry<T>[] {
    const out: StoredEntry<T>[] = [];
    for (const [key, row] of Object.entries(this.store.getTable(this.config.tableName))) {
      const { project: ns, id } = splitRowKey(key);
      if (project !== undefined && ns !== project) continue;
      const data = this.config.fromRow(row as Record<string, unknown>);
      if (id !== this.config.getIdField(data)) continue; // never happens; keeps the types honest
      const file = row.filePath as string;
      if (!file) continue;
      out.push({ data, file, project: ns });
    }
    return out;
  }

  /**
   * Get all entities (of one project, when its id is given)
   */
  getAll(project?: string): T[] {
    return this.entries(project).map((e) => e.data);
  }

  /**
   * Get entity by ID. With a project, the lookup stays in that project (PRODUCTCREATOR-83); without one, an id
   * defined by exactly one project is found, an id defined by several is not (the caller must name the project).
   */
  getById(id: string, project?: string): T | null {
    if (project !== undefined) {
      const row = this.store.getRow(this.config.tableName, rowKey(project, id));
      return row && row[Object.keys(row)[0]] ? this.config.fromRow(row) : null;
    }
    const hits = this.entries().filter((e) => this.config.getIdField(e.data) === id);
    if (hits.length === 1) return hits[0].data;
    if (hits.length > 1) {
      logger.warn(`Id "${id}" is defined by ${hits.length} projects; name the project to look it up`, { id });
    }
    return null;
  }

  /** File of an entry (of one project, when its id is given); null when the store does not have it */
  getFileOf(id: string, project?: string): string | null {
    if (project !== undefined) {
      const row = this.store.getRow(this.config.tableName, rowKey(project, id));
      return row && row.filePath ? (row.filePath as string) : null;
    }
    const hits = this.entries().filter((e) => this.config.getIdField(e.data) === id);
    return hits.length === 1 ? hits[0].file : null;
  }

  /**
   * Save entity
   */
  async save(data: T, targetRoot?: string): Promise<SaveResult> {
    try {
      // Validate required fields
      const validationError = this.config.validateRequired(data);
      if (validationError) {
        logger.error(validationError);
        return { success: false, error: validationError };
      }

      // Validate targetRoot
      if (!targetRoot) {
        logger.error('Target root directory is required');
        return { success: false, error: 'Target root directory is required' };
      }

      // For config entities (projects, apps), validate against CONFIG_ROOTS
      // For product entities (functions, workflows, etc.), accept any valid directory path
      if (this.productRoots.length > 0 && !this.productRoots.includes(targetRoot)) {
        logger.error('Invalid target root', {
          targetRoot,
          availableRoots: this.productRoots,
        });
        return { success: false, error: 'Invalid target root directory' };
      }

      // Calculate file path (use custom path builder if provided)
      const newFilePath = this.config.getFilePath
        ? this.config.getFilePath(data, targetRoot, this.config.subdirectory)
        : path.resolve(targetRoot, this.config.subdirectory, this.config.getFileName(data));

      // Check for duplicate ID with different path (within the project of the target, PRODUCTCREATOR-83)
      const id = this.config.getIdField(data);
      const key = rowKey(this.namespaceOf(targetRoot), id);
      const existing = this.store.getRow(this.config.tableName, key);

      if (existing && existing.filePath) {
        // Normalize both paths for proper comparison
        // Use normalize after resolve to handle edge cases like trailing slashes, ./, ../
        const existingFilePath = path.normalize(path.resolve(existing.filePath as string));
        const normalizedNewPath = path.normalize(path.resolve(newFilePath));

        // Compare paths (case-insensitive on case-insensitive file systems like macOS/Windows)
        // On case-sensitive systems (Linux), this will still work correctly
        const pathsMatch =
          existingFilePath === normalizedNewPath ||
          existingFilePath.toLowerCase() === normalizedNewPath.toLowerCase();

        if (!pathsMatch) {
          // Paths are different but ID matches - this is a file rename/migration scenario
          // This can happen when:
          // 1. File was created with wrong name and needs to be renamed to match ID
          // 2. Entity ID changed and file needs to be moved/renamed
          // Allow the update by deleting the old file and saving to the new path
          logger.info(`Renaming ${this.config.tableName} file to match ID`, {
            id,
            oldPath: existingFilePath,
            newPath: normalizedNewPath,
          });

          // Delete the old file since we're migrating to the new path
          this.fileSystem.deleteFile(existingFilePath);
          if (this.options.trackSources) this.sources.get(key)?.delete(existing.filePath as string);

          // Remove the old entry from store (it will be reloaded with new path after save)
          this.store.delRow(this.config.tableName, key);
        } else {
          // Paths match - this is an update to the same file, allow it
          logger.debug(`Updating existing ${this.config.tableName}`, {
            id,
            filePath: normalizedNewPath,
          });
        }
      }

      // Save file
      const saved = this.fileSystem.saveYamlFile(newFilePath, data);

      if (!saved) {
        return { success: false, error: 'Failed to write file' };
      }

      // Reload into store
      await this.loadFile(newFilePath);

      return { success: true };
    } catch (error) {
      logger.error(`Failed to save ${this.config.tableName}`, { error });
      return { success: false, error: String(error) };
    }
  }

  /**
   * Remove entity from store by file path
   */
  removeByFilePath(filePath: string): boolean {
    if (this.options.trackSources) {
      const known = [...this.sources.values()].some((files) => files.has(filePath));
      this.forgetFile(filePath);
      if (known) logger.debug(`Removed ${this.config.tableName} file`, { filePath });
      return known;
    }
    const table = this.store.getTable(this.config.tableName);

    for (const [key, data] of Object.entries(table)) {
      if (data.filePath === filePath) {
        this.store.delRow(this.config.tableName, key);
        logger.debug(`Removed ${this.config.tableName}`, { key, filePath });
        return true;
      }
    }

    return false;
  }
}
