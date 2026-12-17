import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../../../apps/desktop/src/main/cli';

// PRODUCTCREATOR-68 (release.npm.publish A1): the packed package, installed with npm into an empty folder
const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(pkgDir, '../..');
let tmp = '';
let bin = '';
let installed = '';

function run(args: string[], cwd: string) {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, INIT_CWD: cwd } });
  return { code: r.status, out: r.stdout.trimEnd(), err: r.stderr.trimEnd() };
}

async function desktop(args: string[], cwd: string) {
  const out: string[] = [];
  const code = await runCli(args, { log: (l) => out.push(l), error: () => undefined, cwd });
  return { code, out: out.join('\n') };
}

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pc-npm-'));
  const packDir = path.join(tmp, 'pack');
  fs.mkdirSync(packDir);
  const file = execFileSync('npm', ['pack', '--pack-destination', packDir, '--silent'], { cwd: pkgDir, encoding: 'utf8', timeout: 120_000 }).trim().split('\n').pop() as string;
  const empty = path.join(tmp, 'empty');
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(empty, 'package.json'), '{"name":"try","private":true}');
  execFileSync('npm', ['install', path.join(packDir, file), '--no-audit', '--no-fund', '--loglevel=error'], { cwd: empty, stdio: 'pipe', timeout: 170_000 });
  installed = path.join(empty, 'node_modules/@atai-ecooz/product-creator');
  bin = path.join(empty, 'node_modules/.bin/product-creator');
  bin = fs.realpathSync(bin);
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('@atai-ecooz/product-creator, packed and installed', () => {
  it('has the fields of the package and the version of the app', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8')) as Record<string, unknown> & { bin: Record<string, string>; engines: { node: string }; repository: { url: string }; files: string[]; dependencies: Record<string, string> };
    const root = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { version: string };
    expect(pkg.name).toBe('@atai-ecooz/product-creator');
    expect(pkg.version).toBe(root.version);
    expect(pkg.bin['product-creator']).toBe('bin/product-creator.mjs');
    expect(pkg.engines.node).toBe('>=22');
    for (const field of ['description', 'keywords', 'homepage', 'license']) expect(pkg[field], field).toBeTruthy();
    expect(pkg.repository.url).toContain('atai/product-creator');
    expect(pkg.files.length).toBeGreaterThan(0);
    expect(Object.keys(pkg.dependencies).filter((d) => d.startsWith('@pc/') || d === 'electron')).toEqual([]);
    expect(fs.readdirSync(installed).sort()).toEqual(['README.md', 'bin', 'dist', 'package.json']);
  });

  it('has its own README and the npm page fields', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8')) as { homepage: string; description: string; repository: { url: string }; bugs: { url: string } };
    const readme = fs.readFileSync(path.join(installed, 'README.md'), 'utf8');
    expect(readme).not.toBe(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'));
    expect(readme).toContain('https://github.com/atai/product-creator');
    expect(readme).toContain('https://ecooz.net/support/docs/product-creator');
    for (const cmd of ['init', 'lint', 'spec', 'migrate', 'skill']) expect(readme, cmd).toContain(`\`${cmd}`);
    const links = [...readme.matchAll(/\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1]);
    expect(links.filter((l) => !/^(https?:|mailto:)/.test(l))).toEqual([]);
    expect(pkg.homepage).toBe('https://ecooz.net/support/docs/product-creator');
    expect(pkg.repository.url).toContain('https://github.com/atai/product-creator');
    expect(pkg.bugs.url).toContain('https://github.com/atai/product-creator');
    expect(pkg.description).toMatch(/feature catalog/i);
    expect(pkg.description).toMatch(/specification/i);
  });

  it('has no electron in its node_modules', () => {
    const modules = path.join(tmp, 'empty/node_modules');
    expect(fs.existsSync(path.join(modules, 'electron'))).toBe(false);
    expect(fs.existsSync(path.join(modules, '@pc'))).toBe(false);
    expect(fs.existsSync(path.join(installed, 'node_modules/electron'))).toBe(false);
  });

  it('lint --warnings on this repository gives the counts and the exit code of the desktop CLI', async () => {
    const mine = run(['lint', '.', '--warnings'], repo);
    const theirs = await desktop(['lint', '.', '--warnings'], repo);
    expect(mine.out).toMatch(/\d+ error\(s\), \d+ warning\(s\)/);
    expect(mine.out).toBe(theirs.out);
    expect(mine.code).toBe(theirs.code);
  });

  it('spec --check . on this repository gives the answer of the desktop CLI', async () => {
    const mine = run(['spec', '--check', '.'], repo);
    const theirs = await desktop(['spec', '--check', '.'], repo);
    expect(mine.out).toBe(theirs.out);
    expect(mine.code).toBe(theirs.code);
  });

  it('spec writes the spec (screenshots only when configured; --no-screens is opt-out) and spec --check reports it up to date', () => {
    const ws = path.join(tmp, 'workspace');
    fs.mkdirSync(ws);
    fs.writeFileSync(path.join(ws, 'package.json'), '{"name":"demo"}');
    expect(run(['init', ws, '--name', 'Demo'], tmp).code).toBe(0);
    const written = run(['spec', ws], tmp);
    expect(written.code).toBe(0);
    expect(written.err).not.toContain('screenshots are skipped');
    expect(written.err).not.toContain('capturing them needs the Product Creator desktop app');
    const check = run(['spec', '--check', ws], tmp);
    expect(check.code).toBe(0);
    expect(check.out).toMatch(/up to date/);
    const noScreens = run(['spec', ws, '--no-screens'], tmp);
    expect(noScreens.code).toBe(0);
  });

  it('subcommand --help exits 0 outside a project; unknown options exit 2 (PRODUCTCREATOR-79)', () => {
    for (const cmd of ['init', 'migrate', 'lint', 'spec', 'skill']) {
      const help = run([cmd, '--help'], tmp);
      expect(help.code, cmd).toBe(0);
      expect(help.out + help.err).toMatch(new RegExp(`Usage: product-creator ${cmd}`));
      const bad = run([cmd, '--not-a-real-flag'], tmp);
      expect(bad.code, cmd).toBe(2);
      expect(bad.err + bad.out).toContain('Unknown option --not-a-real-flag');
    }
  });

  it('skill prints the skill', () => {
    const r = run(['skill'], tmp);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^---\nname: product-creator\n/);
    expect(r.out).toContain(`version`);
  });

  it('init --dry-run lists the files of a temporary workspace and writes nothing', () => {
    const ws = path.join(tmp, 'dry');
    fs.mkdirSync(ws);
    fs.writeFileSync(path.join(ws, 'package.json'), '{"name":"dry"}');
    const r = run(['init', '--dry-run', ws], tmp);
    expect(r.code).toBe(0);
    expect(r.out).toContain('Would write:');
    expect(r.out).toContain('product-creator.yml');
    expect(fs.readdirSync(ws)).toEqual(['package.json']);
  });

  it('without a command prints the usage and that the window needs the desktop app', () => {
    const r = run([], tmp);
    expect(r.code).toBe(2);
    expect(r.err).toContain('Usage: product-creator');
    expect(r.err).toContain('window needs the Product Creator desktop app');
  });
});
