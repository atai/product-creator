import { AsyncLocalStorage } from 'async_hooks';
import * as fs from 'fs';
import * as path from 'path';
import logger from '../logger';
import { compareEn } from '../utils/sort';
import { isWritable, stageFile } from './atomic';

/** The content of a file: its bytes, or null when there is no file */
type State = Buffer | null;

const same = (a: State, b: State): boolean => (a === null || b === null ? a === b : a.equals(b));

/** A file that was not put back, and why */
export interface NotPutBack {
  file: string;
  reason: string;
}

export interface RollbackReport {
  /** Every file this write touched (also those that needed nothing): the store is read again from them */
  files: string[];
  /** Files put back to what they were */
  putBack: string[];
  /** Files left as they are: someone changed them after this write, or putting them back failed */
  notPutBack: NotPutBack[];
}

interface Touched {
  /** What the file was before this write first touched it */
  before: State;
  /** What this write meant to leave: every state it wrote or removed to, in order */
  afters: State[];
}

/**
 * What one write does to files (catalog.change.apply R6). The adapter notes every file BEFORE it writes or removes
 * it: what it was, and the bytes it is about to leave. After a failure a file is put back only while it still has
 * exactly what this write left (or what it had before: then there is nothing to do). Any other content is a change
 * by someone else, or a file that is only partly written: it is neither overwritten nor deleted, and it is named.
 */
export class WriteJournal {
  private touched = new Map<string, Touched>();
  private madeDirs: string[] = [];

  /** Called before `file` is written (`after` = the bytes) or removed (`after` = null) */
  willChange(file: string, after: State): void {
    const key = path.resolve(file);
    const entry = this.touched.get(key);
    if (entry) {
      entry.afters.push(after);
      return;
    }
    // unreadable now: the caller fails before it changes anything, and nothing of the file is lost
    this.touched.set(key, { before: readState(key), afters: [after] });
  }

  /** Called when the write created the folder `dir` */
  madeDir(dir: string): void {
    this.madeDirs.push(path.resolve(dir));
  }

  /** The files of this write, in the order they were first touched */
  files(): string[] {
    return [...this.touched.keys()];
  }

  /**
   * Puts the files back, last touched first. Each file is checked right before it is changed: the new content is
   * staged first, then the file is read once more and replaced in the same step, so the time in which someone can
   * still write in between is as short as the rename. It is not zero.
   */
  rollBack(): RollbackReport {
    const putBack: string[] = [];
    const notPutBack: NotPutBack[] = [];
    for (const [file, touched] of [...this.touched].reverse()) {
      const outcome = putFileBack(file, touched);
      if (outcome === 'put') putBack.push(file);
      else if (outcome !== 'same') notPutBack.push({ file, reason: outcome });
    }
    // folders this write created: only when empty (rmdir never removes a file), deepest first
    for (const dir of [...new Set(this.madeDirs)].sort((a, b) => b.length - a.length || compareEn(a, b))) {
      try {
        fs.rmdirSync(dir);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        // not empty: it holds a file of someone else, or one named above; gone: nothing to do
        if (code !== 'ENOTEMPTY' && code !== 'EEXIST' && code !== 'ENOENT') notPutBack.push({ file: dir, reason: `the folder this write created could not be removed: ${errorText(error)}` });
      }
    }
    return { files: this.files(), putBack, notPutBack: notPutBack.sort((a, b) => compareEn(a.file, b.file)) };
  }
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function readState(file: string): State {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** 'put' | 'same' (nothing to do) | the reason it was left */
function putFileBack(file: string, touched: Touched): 'put' | 'same' | string {
  let staged: ReturnType<typeof stageFile> | null = null;
  /** 'same' (nothing to do), 'ours' (it has what this write left), or the reason it is left alone */
  const judge = (current: State): 'same' | 'ours' | string => {
    if (same(current, touched.before)) return 'same';
    if (touched.afters.some((after) => same(current, after))) return 'ours';
    if (current === null) return 'it was removed after this write; left removed';
    return touched.afters.every((after) => after === null)
      ? 'a file was created there after this write removed the old one; left as it is'
      : 'it differs from what this write left: changed by someone else, or only partly written; left as it is';
  };
  try {
    // compare first: nothing is staged or created for a file that needs nothing or must be left alone
    const first = judge(readState(file));
    if (first !== 'ours') return first;
    // a file that someone made read-only is theirs to decide about: it is neither replaced nor deleted
    if (!isWritable(file)) return 'it is read-only now; left as it is';
    if (touched.before) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      staged = stageFile(file, touched.before);
    }
    // the second check, right before the change (the window is the time between this read and the rename)
    const second = judge(readState(file));
    if (second !== 'ours') {
      staged?.discard();
      return second;
    }
    if (staged) staged.commit();
    else fs.unlinkSync(file);
    return 'put';
  } catch (error) {
    try {
      staged?.discard();
    } catch {
      /* the first error is the one to report */
    }
    logger.error('Putting a file back failed', { file, error });
    return `could not be put back: ${errorText(error)}`;
  }
}

const active = new AsyncLocalStorage<WriteJournal>();

/** The journal of the write that is running in this call chain; other saves (a person in the app) have none */
export const activeJournal = (): WriteJournal | undefined => active.getStore();

/** Runs `fn`; every file it writes or removes through the adapter is noted in `journal` */
export function journaled<T>(journal: WriteJournal, fn: () => Promise<T>): Promise<T> {
  return active.run(journal, fn);
}
