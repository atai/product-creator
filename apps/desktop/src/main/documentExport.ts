import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';

/**
 * Export of a document to PDF, one PDF per page size and HTML (PRODUCTCREATOR-19, -69, spec.document.export): the file name, the atomic write of one
 * or several files and the rules of one export at a time. Free of Electron: the rendering is a function given to the
 * exporter, so every failure is tested without a window.
 */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** One part of a file name: no character forbidden on macOS, Windows or Linux, no reserved name */
export function safePart(text: string): string {
  const cleaned = text
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"'`/\\|?*]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return RESERVED.test(cleaned) ? `${cleaned}_` : cleaned;
}

export interface FileNameInput {
  name: string;
  number?: string;
  version?: string;
  language: string;
  /** The document is not ready: "draft" is in the name */
  draft: boolean;
  ext: 'pdf' | 'html';
  /** Page size of a file of by_size, e.g. A2 */
  size?: string;
}

/** The suggested name: document, number, version, language; "draft" when it is not ready; at most 120 characters before the extension */
export function exportFileName(i: FileNameInput): string {
  const parts = [i.name, i.number, i.version ? `v${i.version}` : undefined, i.language, i.size, i.draft ? 'draft' : undefined].filter((p): p is string => Boolean(p && p.trim())).map(safePart).filter(Boolean);
  let base = parts.join('-');
  if (base.length > 120) base = `${base.slice(0, 120 - (i.draft ? 6 : 0)).replace(/[-.]+$/, '')}${i.draft ? '-draft' : ''}`;
  if (!base) base = i.draft ? 'document-draft' : 'document';
  return `${RESERVED.test(base) ? `${base}_` : base}.${i.ext}`;
}

export interface OutFile {
  /** Target path */
  path: string;
  data: Buffer | string;
}

/** The temporary file next to a target */
const tempOf = (target: string) => `${target}.${randomBytes(4).toString('hex')}.tmp`;
const backupOf = (target: string) => `${target}.${randomBytes(4).toString('hex')}.bak`;

export class ExportWriteError extends Error {
  constructor(
    public readonly file: string,
    public readonly reason: string
  ) {
    super(`${path.basename(file)}: ${reason}`);
    this.name = 'ExportWriteError';
  }
}

/**
 * Writes the files: every one to a temporary file next to its target first, then all are renamed into place. A file that
 * cannot be written (open, read-only, no space) is reported with its reason and every earlier file stays as it was: the
 * files that were already replaced are restored. No temporary file is left.
 */
export function writeFilesAtomically(files: OutFile[], writeFile: (path: string, data: Buffer | string) => void = (p, d) => fs.writeFileSync(p, d)): void {
  const temps: string[] = [];
  const backups: { target: string; backup: string }[] = [];
  const done: string[] = [];
  const reasonOf = (error: unknown) => {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'EACCES' || code === 'EPERM' || code === 'EROFS' ? 'the file cannot be written (read-only or open in another program)' : code === 'ENOSPC' ? 'no space left on the device' : code === 'EBUSY' ? 'the file is open in another program' : `cannot be written (${code ?? 'error'})`;
  };
  try {
    for (const f of files) {
      const tmp = tempOf(f.path);
      temps.push(tmp);
      try {
        writeFile(tmp, f.data);
      } catch (error) {
        throw new ExportWriteError(f.path, reasonOf(error));
      }
    }
    for (const f of files) {
      try {
        if (fs.existsSync(f.path) && fs.statSync(f.path).isDirectory()) throw new ExportWriteError(f.path, 'is a folder, not a file');
        if (fs.existsSync(f.path)) {
          const backup = backupOf(f.path);
          fs.renameSync(f.path, backup);
          backups.push({ target: f.path, backup });
        }
        fs.renameSync(temps[files.indexOf(f)], f.path);
        done.push(f.path);
      } catch (error) {
        throw error instanceof ExportWriteError ? error : new ExportWriteError(f.path, reasonOf(error));
      }
    }
    for (const b of backups) fs.rmSync(b.backup, { force: true });
  } catch (error) {
    // the earlier files come back, new files that were created are removed
    for (const target of done) fs.rmSync(target, { force: true });
    for (const b of backups) {
      try {
        fs.renameSync(b.backup, b.target);
      } catch {
        /* the backup stays next to the file: better than losing it */
      }
    }
    throw error;
  } finally {
    for (const t of temps) fs.rmSync(t, { force: true });
  }
}

export type ExportOutcome =
  | { ok: true; files: string[] }
  | { ok: false; reason: 'busy' | 'cancelled' | 'timeout' | 'render_failed' | 'write_failed'; message: string };

export interface RenderControl {
  /** Report progress: resets the timeout */
  progress(message: string): void;
  /** True once the export was cancelled or timed out: the renderer stops */
  readonly stopped: boolean;
}

export interface ExporterOptions<S> {
  /** Makes the files from the snapshot; closes its window in every case (the exporter does not know it) */
  render: (snapshot: S, control: RenderControl) => Promise<OutFile[]>;
  /** Milliseconds without progress after which the export stops (two minutes; shortened in the tests) */
  timeoutMs?: number;
  onProgress?: (message: string) => void;
  /** Puts the files in place (all or none); the tests of the failures give their own */
  write?: (files: OutFile[]) => void;
}

/**
 * One export at a time. It works on the snapshot it was given at its start: later edits are not mixed in. It can be
 * cancelled and stops after two minutes without progress; a failed or cancelled export leaves the earlier files as they were.
 */
export class DocumentExporter<S> {
  private running: { cancel: () => void } | null = null;
  constructor(private readonly options: ExporterOptions<S>) {}

  get busy(): boolean {
    return this.running !== null;
  }

  cancel(): void {
    this.running?.cancel();
  }

  async run(snapshot: S): Promise<ExportOutcome> {
    if (this.running) return { ok: false, reason: 'busy', message: 'Another export is running: wait for it or cancel it' };
    const timeoutMs = this.options.timeoutMs ?? 120_000;
    let stopped: 'cancelled' | 'timeout' | null = null;
    let timer: NodeJS.Timeout | undefined;
    let abort: (outcome: ExportOutcome) => void = () => undefined;
    const stop = new Promise<ExportOutcome>((resolve) => {
      abort = resolve;
    });
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stopped = 'timeout';
        abort({ ok: false, reason: 'timeout', message: `The export made no progress for ${Math.round(timeoutMs / 1000)} s and was stopped` });
      }, timeoutMs);
    };
    this.running = {
      cancel: () => {
        stopped = 'cancelled';
        abort({ ok: false, reason: 'cancelled', message: 'The export was cancelled' });
      },
    };
    const control: RenderControl = {
      progress: (message) => {
        arm();
        this.options.onProgress?.(message);
      },
      get stopped() {
        return stopped !== null;
      },
    };
    arm();
    try {
      const rendered = this.options.render(snapshot, control).then(
        (files): ExportOutcome => {
          if (stopped) return { ok: false, reason: stopped, message: stopped === 'cancelled' ? 'The export was cancelled' : 'The export timed out' };
          try {
            (this.options.write ?? writeFilesAtomically)(files);
            return { ok: true, files: files.map((f) => f.path) };
          } catch (error) {
            return { ok: false, reason: 'write_failed', message: error instanceof Error ? error.message : String(error) };
          }
        },
        (error): ExportOutcome => ({ ok: false, reason: stopped ?? 'render_failed', message: stopped ? 'The export was stopped' : error instanceof Error ? error.message : String(error) })
      );
      const outcome = await Promise.race([rendered, stop]);
      // the renderer may still be unwinding after a cancel or a timeout: wait for it so its window is closed before we answer
      if (!outcome.ok && (outcome.reason === 'cancelled' || outcome.reason === 'timeout')) await rendered.catch(() => undefined);
      return outcome;
    } finally {
      clearTimeout(timer);
      this.running = null;
    }
  }
}
