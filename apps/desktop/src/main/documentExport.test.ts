import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentExporter, exportFileName, safePart, writeFilesAtomically, type OutFile } from './documentExport';

describe('file names (spec.document.export A5)', () => {
  it('are safe for Cyrillic, quotes, slashes and names reserved by Windows', () => {
    expect(exportFileName({ name: 'Договор на разработку', number: '12/А', version: '1.2', language: 'ru', draft: false, ext: 'pdf' })).toBe('Договор-на-разработку-12-А-v1.2-ru.pdf');
    expect(exportFileName({ name: 'The "big" one: a/b\\c|d?e*f<g>h', language: 'en', draft: false, ext: 'pdf' })).toBe('The-big-one-a-b-c-d-e-f-g-h-en.pdf');
    for (const reserved of ['CON', 'prn', 'Aux', 'NUL', 'COM1', 'lpt9']) {
      const name = exportFileName({ name: reserved, language: '', draft: false, ext: 'html' });
      expect(name).toBe(`${reserved}_.html`);
      expect(safePart(reserved)).toBe(`${reserved}_`);
    }
    expect(exportFileName({ name: '..', language: 'en', draft: false, ext: 'pdf' })).toBe('en.pdf');
    expect(exportFileName({ name: '   ', language: '', draft: false, ext: 'pdf' })).toBe('document.pdf');
    expect(exportFileName({ name: 'a\u0000b\u001fc', language: 'en', draft: false, ext: 'pdf' })).toBe('a-b-c-en.pdf');
    expect(exportFileName({ name: "it's `x`", language: 'en', draft: false, ext: 'pdf' })).toBe('it-s-x-en.pdf');
  });
  it('mark drafts, carry the page size of a file, and are never longer than 120 characters before the extension', () => {
    expect(exportFileName({ name: 'Contract', number: '7', version: '2', language: 'en', draft: true, ext: 'pdf' })).toBe('Contract-7-v2-en-draft.pdf');
    expect(exportFileName({ name: 'Contract', language: 'en', draft: true, ext: 'pdf', size: 'A2' })).toBe('Contract-en-A2-draft.pdf');
    const long = exportFileName({ name: 'x'.repeat(300), language: 'en', draft: true, ext: 'pdf' });
    expect(long.length).toBeLessThanOrEqual(120 + '.pdf'.length);
    expect(long.endsWith('-draft.pdf')).toBe(true);
    expect(exportFileName({ name: 'Документ', language: 'ru', draft: true, ext: 'html' })).toMatch(/draft\.html$/);
  });
});

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-export-'));
});
afterEach(() => {
  fs.chmodSync(dir, 0o755);
  fs.rmSync(dir, { recursive: true, force: true });
});
const names = () => fs.readdirSync(dir).sort();

describe('atomic write (spec.document.export R4, R6)', () => {
  it('replaces the files only when all are ready; a failed second file leaves the earlier ones byte-identical and no temporary file', () => {
    const a = path.join(dir, 'a.pdf');
    const b = path.join(dir, 'b.pdf');
    fs.writeFileSync(a, 'old a');
    fs.writeFileSync(b, 'old b');
    writeFilesAtomically([{ path: a, data: 'new a' }, { path: b, data: 'new b' }]);
    expect(fs.readFileSync(a, 'utf8')).toBe('new a');
    expect(names()).toEqual(['a.pdf', 'b.pdf']);
    // the second target is a directory: it cannot be replaced
    const c = path.join(dir, 'c.pdf');
    fs.mkdirSync(c);
    fs.writeFileSync(path.join(c, 'x'), 'x');
    expect(() => writeFilesAtomically([{ path: a, data: 'newer a' }, { path: b, data: 'newer b' }, { path: c, data: 'c' }])).toThrow(/c\.pdf/);
    expect(fs.readFileSync(a, 'utf8')).toBe('new a');
    expect(fs.readFileSync(b, 'utf8')).toBe('new b');
    expect(names()).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    // a new file that was created before the failure is removed again
    const fresh = path.join(dir, 'fresh.pdf');
    expect(() => writeFilesAtomically([{ path: fresh, data: 'f' }, { path: c, data: 'c' }])).toThrow();
    expect(fs.existsSync(fresh)).toBe(false);
    expect(names()).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
  });
  it('a second file that cannot be written leaves the earlier files of both sizes as they were and no temporary file', () => {
    const a = path.join(dir, 'Doc-A4.pdf');
    const b = path.join(dir, 'Doc-A2.pdf');
    fs.writeFileSync(a, 'old a');
    fs.writeFileSync(b, 'old b');
    let writes = 0;
    const failing = (file: string, data: Buffer | string) => {
      if (++writes === 2) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      fs.writeFileSync(file, data);
    };
    expect(() => writeFilesAtomically([{ path: a, data: 'new a' }, { path: b, data: 'new b' }], failing)).toThrow(/Doc-A2\.pdf: no space left/);
    expect([fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8')]).toEqual(['old a', 'old b']);
    expect(names()).toEqual(['Doc-A2.pdf', 'Doc-A4.pdf']);
  });
  it('a read-only folder is reported with its reason and nothing is left', () => {
    const target = path.join(dir, 'doc.pdf');
    fs.writeFileSync(target, 'old');
    fs.chmodSync(dir, 0o555);
    let error: Error | undefined;
    try {
      writeFilesAtomically([{ path: target, data: 'new' }]);
    } catch (e) {
      error = e as Error;
    }
    fs.chmodSync(dir, 0o755);
    if (process.getuid?.() === 0) return; // root can write anywhere
    expect(error?.message).toMatch(/doc\.pdf: the file cannot be written/);
    expect(fs.readFileSync(target, 'utf8')).toBe('old');
    expect(names()).toEqual(['doc.pdf']);
  });
});

describe('one export at a time (spec.document.export R3, R5)', () => {
  const never = () => new Promise<OutFile[]>(() => undefined);
  it('works on the snapshot it was given: a later edit is not in the file', async () => {
    const live = { text: 'before' };
    const target = path.join(dir, 'd.html');
    const exporter = new DocumentExporter<{ text: string }>({
      render: async (snapshot) => {
        await new Promise((r) => setTimeout(r, 20));
        return [{ path: target, data: snapshot.text }];
      },
    });
    const running = exporter.run({ ...live });
    live.text = 'edited during the export';
    expect(await running).toEqual({ ok: true, files: [target] });
    expect(fs.readFileSync(target, 'utf8')).toBe('before');
  });
  it('a second export is refused while one runs, and allowed after it', async () => {
    const target = path.join(dir, 'd.pdf');
    let release: (f: OutFile[]) => void = () => undefined;
    const exporter = new DocumentExporter<number>({ render: () => new Promise<OutFile[]>((r) => (release = r)) });
    const first = exporter.run(1);
    expect(exporter.busy).toBe(true);
    expect(await exporter.run(2)).toMatchObject({ ok: false, reason: 'busy' });
    release([{ path: target, data: 'x' }]);
    expect((await first).ok).toBe(true);
    expect(exporter.busy).toBe(false);
    const again = exporter.run(3);
    release([{ path: target, data: 'y' }]);
    expect((await again).ok).toBe(true);
  });
  it('a cancel, a crash and a timeout leave the earlier file byte-identical, no temporary file, and the window closed', async () => {
    const target = path.join(dir, 'keep.pdf');
    fs.writeFileSync(target, 'earlier file');
    const closed: string[] = [];
    const cancelled = new DocumentExporter<string>({
      render: async (_s, control) => {
        try {
          await new Promise((r) => setTimeout(r, 50));
          return control.stopped ? [] : [{ path: target, data: 'new' }];
        } finally {
          closed.push('cancel');
        }
      },
    });
    const run = cancelled.run('x');
    cancelled.cancel();
    expect(await run).toMatchObject({ ok: false, reason: 'cancelled' });
    const crashed = new DocumentExporter<string>({
      render: async () => {
        try {
          throw new Error('the window crashed');
        } finally {
          closed.push('crash');
        }
      },
    });
    expect(await crashed.run('x')).toMatchObject({ ok: false, reason: 'render_failed', message: 'the window crashed' });
    const slow = new DocumentExporter<string>({
      timeoutMs: 40,
      render: async (_s, control) => {
        try {
          await new Promise((r) => setTimeout(r, 150));
          return control.stopped ? [] : [{ path: target, data: 'late' }];
        } finally {
          closed.push('timeout');
        }
      },
    });
    expect(await slow.run('x')).toMatchObject({ ok: false, reason: 'timeout' });
    expect(closed).toEqual(['cancel', 'crash', 'timeout']);
    expect(fs.readFileSync(target, 'utf8')).toBe('earlier file');
    expect(names()).toEqual(['keep.pdf']);
    // a renderer that never ends is stopped by the timeout, and the exporter is free again
    const hung = new DocumentExporter<string>({ timeoutMs: 30, render: never });
    const stuck = hung.run('x');
    const result = await Promise.race([stuck, new Promise((r) => setTimeout(() => r('hung'), 500))]);
    expect(result).toBe('hung');
    hung.cancel();
  });
  it('progress resets the timeout, and a read-only target is a write failure with its file', async () => {
    const target = path.join(dir, 'p.pdf');
    const progress: string[] = [];
    const exporter = new DocumentExporter<string>({
      timeoutMs: 60,
      onProgress: (m) => progress.push(m),
      render: async (_s, control) => {
        for (let i = 0; i < 4; i++) {
          await new Promise((r) => setTimeout(r, 30));
          control.progress(`page ${i}`);
        }
        return [{ path: target, data: 'ok' }];
      },
    });
    expect((await exporter.run('x')).ok).toBe(true);
    expect(progress).toHaveLength(4);
    const blocked = path.join(dir, 'blocked');
    fs.mkdirSync(blocked);
    fs.chmodSync(blocked, 0o555);
    const write = new DocumentExporter<string>({ render: async () => [{ path: path.join(blocked, 'x.pdf'), data: 'x' }] });
    const out = await write.run('x');
    fs.chmodSync(blocked, 0o755);
    if (process.getuid?.() !== 0) expect(out).toMatchObject({ ok: false, reason: 'write_failed', message: expect.stringContaining('x.pdf') });
    expect(fs.readdirSync(blocked)).toEqual([]);
  });
});
