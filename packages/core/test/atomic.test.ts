import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileAtomic } from '../src/repository/atomic';
import { FileSystemAdapter } from '../src/repository/FileSystemAdapter';

// catalog.change.apply R6: a save replaces a file in one step, so it is never left partly written

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-atomic-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('writing a file in one step', () => {
  it('replaces the content, keeps the permissions of the file, leaves no temporary file', () => {
    const file = path.join(dir, 'a.yml');
    fs.writeFileSync(file, 'old\n');
    fs.chmodSync(file, 0o640);
    writeFileAtomic(file, 'new\n');
    expect(fs.readFileSync(file, 'utf8')).toBe('new\n');
    expect(fs.statSync(file).mode & 0o777).toBe(0o640);
    expect(fs.readdirSync(dir)).toEqual(['a.yml']);
  });

  it('a symbolic link stays a link and the file behind it is replaced', () => {
    const real = path.join(dir, 'real.yml');
    const link = path.join(dir, 'link.yml');
    fs.writeFileSync(real, 'old\n');
    fs.symlinkSync(real, link);
    writeFileAtomic(link, 'new\n');
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(real, 'utf8')).toBe('new\n');
  });

  it('a write that fails leaves the file as it was and no temporary file (here: a folder in the way)', () => {
    const file = path.join(dir, 'b.yml');
    fs.mkdirSync(path.join(file, 'inside'), { recursive: true });
    expect(() => writeFileAtomic(file, 'new\n')).toThrow();
    expect(fs.readdirSync(dir)).toEqual(['b.yml']);
    expect(fs.readdirSync(file)).toEqual(['inside']);
  });

  it.skipIf(process.getuid?.() === 0)('a file that cannot be written is refused and left as it is, as with a plain write, and no temporary file is left', () => {
    const adapter = new FileSystemAdapter();
    const file = path.join(dir, 'ro.yml');
    fs.writeFileSync(file, 'id: old\n');
    fs.chmodSync(file, 0o444);
    expect(adapter.saveYamlFile(file, { id: 'new' })).toBe(false);
    expect(() => writeFileAtomic(file, 'id: new\n')).toThrow(/read-only|EACCES/);
    expect(fs.readFileSync(file, 'utf8')).toBe('id: old\n');
    expect(fs.statSync(file).mode & 0o777).toBe(0o444);
    expect(fs.readdirSync(dir)).toEqual(['ro.yml']);
  });

  it('the adapter saves a new file in a new folder and reports a failure as false, without a temporary file', () => {
    const adapter = new FileSystemAdapter();
    const file = path.join(dir, 'x/y/c.yml');
    expect(adapter.saveYamlFile(file, { id: 'c' })).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toBe('id: c\n');
    const blocked = path.join(dir, 'x/y/d.yml');
    fs.mkdirSync(blocked);
    expect(adapter.saveYamlFile(blocked, { id: 'd' })).toBe(false);
    expect(fs.readdirSync(path.join(dir, 'x/y')).sort()).toEqual(['c.yml', 'd.yml']);
  });
});
