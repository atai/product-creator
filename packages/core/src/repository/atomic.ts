import * as fs from 'fs';
import { randomBytes } from 'crypto';

/** A file ready to replace `file`: written next to it under a temporary name, not yet in place */
export interface StagedFile {
  /** Moves it over the file in one step (rename) */
  commit(): void;
  /** Removes the temporary file */
  discard(): void;
}

/** Where a write to `file` really goes: a symbolic link is followed, so that it stays a link */
function targetOf(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

/** False when `file` exists and cannot be written (a rename would replace it all the same: it needs only the folder) */
export function isWritable(file: string): boolean {
  try {
    fs.accessSync(targetOf(file), fs.constants.W_OK);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
}

/**
 * Writes `bytes` to a temporary file next to `file`. A file that exists and cannot be written is refused and left
 * as it is (as a plain write would): the replace by rename must not get around the permission. The name does not end in .yml, so neither the catalog nor
 * the watcher takes it for an entry. A failure removes the temporary file.
 */
export function stageFile(file: string, bytes: Buffer | string): StagedFile {
  const target = targetOf(file);
  if (!isWritable(file)) throw Object.assign(new Error(`EACCES: permission denied, ${file} is read-only`), { code: 'EACCES' });
  const tmp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
  const discard = () => fs.rmSync(tmp, { force: true });
  try {
    fs.writeFileSync(tmp, bytes);
    try {
      // an existing file keeps its permissions
      fs.chmodSync(tmp, fs.statSync(target).mode & 0o7777);
    } catch {
      /* a new file: the default */
    }
  } catch (error) {
    try {
      discard();
    } catch {
      /* the first error is the one to report */
    }
    throw error;
  }
  return {
    commit: () => {
      try {
        fs.renameSync(tmp, target);
      } catch (error) {
        try {
          discard();
        } catch {
          /* the first error is the one to report */
        }
        throw error;
      }
    },
    discard,
  };
}

/** The file is either as it was or complete: never partly written (a temporary file, renamed over it) */
export function writeFileAtomic(file: string, bytes: Buffer | string): void {
  stageFile(file, bytes).commit();
}
