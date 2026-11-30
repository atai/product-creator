import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSpec } from '../src/spec/freshness';
import { generateSpec, writeSpec } from '../src/spec/index';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import type { ProjectModel } from '../src/project/model';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'] }] } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const out = () => path.join(root, 'docs/spec');
const tree = (dir: string): Record<string, string> => {
  const result: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else result[r] = fs.readFileSync(path.join(dir, r), 'latin1');
    }
  };
  walk('');
  return result;
};
const write = (scopeFilters: { components?: string[] }[] = []) => {
  writeSpec(project, generateSpec(project, fixtureModel()));
  writeSpec(project, generateSpec(project, fixtureModel(), { scope: { scope: 'web-part' } }));
  for (const filter of scopeFilters) writeSpec(project, generateSpec(project, fixtureModel(), { scope: { filter } }));
};
const check = () => checkSpec(project, fixtureModel());

describe('freshness (spec.output.check A1)', () => {
  it('a spec just written is up to date, and nothing is written by the check', () => {
    write([{ components: ['api'] }]);
    const before = tree(out());
    const r = check();
    expect(r).toMatchObject({ upToDate: true, missing: [], different: [], extra: [], broken: [] });
    expect(tree(out())).toEqual(before);
    expect(r.update).toBe('product-creator spec');
  });
  it('a spec that was never written has every file missing', () => {
    const r = check();
    expect(r.upToDate).toBe(false);
    expect(r.missing).toContain('en/spec.md');
    expect(r.missing).toContain('scopes/web-part/en/spec.md');
    expect(fs.existsSync(out())).toBe(true); // only the images of the fixture
    expect(fs.existsSync(path.join(out(), 'en'))).toBe(false);
  });
  it('a missing, a different, an extra and a foreign file', () => {
    write();
    fs.rmSync(path.join(out(), 'agent/features/web.page.show.json'));
    fs.writeFileSync(path.join(out(), 'ru/spec.md'), fs.readFileSync(path.join(out(), 'ru/spec.md'), 'utf8').replace('Оформление', 'Оформлениe'));
    fs.writeFileSync(path.join(out(), 'agent/features/gone.json'), '{}');
    fs.writeFileSync(path.join(out(), 'de-note.txt'), 'mine');
    fs.mkdirSync(path.join(out(), 'notes'), { recursive: true });
    fs.writeFileSync(path.join(out(), 'notes/readme.md'), 'mine');
    const before = tree(out());
    const r = check();
    expect(r.missing).toEqual(['agent/features/web.page.show.json']);
    expect(r.different).toHaveLength(1);
    expect(r.different[0]).toMatchObject({ file: 'ru/spec.md' });
    expect(r.different[0].line).toBeGreaterThan(0);
    expect(r.different[0].expected).not.toBe(r.different[0].actual);
    expect(r.extra).toEqual(['agent/features/gone.json']);
    expect(r.upToDate).toBe(false);
    expect(tree(out())).toEqual(before);
  });
  it('a language the project no longer has is extra', () => {
    write();
    fs.mkdirSync(path.join(out(), 'de'));
    fs.writeFileSync(path.join(out(), 'de/spec.md'), '# old');
    expect(check().extra).toEqual(['de/spec.md']);
  });
  it('line endings do not matter', () => {
    write();
    const file = path.join(out(), 'en/spec.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    expect(check().upToDate).toBe(true);
  });
  it('images are not compared, but whether one exists is: the spec shows it', () => {
    write();
    fs.writeFileSync(path.join(out(), 'screens/shop.order.create/S1.png'), 'another image');
    expect(check().upToDate).toBe(true);
    fs.rmSync(path.join(out(), 'screens/shop.order.create/S1.png'));
    const r = check();
    expect(r.upToDate).toBe(false);
    expect(r.different.map((d) => d.file)).toContain('en/spec.md');
    // an image that is added changes nothing the spec says about a feature without screens
    fs.writeFileSync(path.join(out(), 'screens/extra.png'), 'x');
    expect(check().extra).toEqual([]);
  });
  it('a changed scope, a deleted scope, a filter and a broken manifest', () => {
    write([{ components: ['api'] }]);
    expect(check().upToDate).toBe(true);
    // the definition of a saved scope changed
    const changed = { ...project, spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web', 'api'] }] } };
    expect(checkSpec(changed, fixtureModel()).different.map((d) => d.file)).toContain('scopes/web-part/en/spec.md');
    // the scope is deleted: its folder is out of date
    const deleted = { ...project, spec: undefined };
    const r = checkSpec(deleted, fixtureModel());
    expect(r.extra).toContain('scopes/web-part/en/spec.md');
    expect(r.extra).toContain('scopes/web-part/agent/manifest.json');
    // a filter is compared by the scope in its manifest: the catalog changed under it
    const m = fixtureModel();
    m.features[0] = { ...m.features[0], data: { ...m.features[0].data, name: 'renamed' } };
    expect(checkSpec(project, m).different.map((d) => d.file).some((f) => f.startsWith('scopes/_component-api/'))).toBe(true);
    // a manifest that cannot be read is named
    fs.writeFileSync(path.join(out(), 'scopes/_component-api/agent/manifest.json'), '{ not json');
    const b = check();
    expect(b.broken).toEqual([{ folder: 'scopes/_component-api', reason: expect.stringContaining('manifest.json cannot be read') }]);
    expect(b.upToDate).toBe(false);
    // a scope that selects nothing now is named too
    const empty = { ...project, spec: { scopes: [{ id: 'web-part', name: 'Web part', tickets: ['NOPE-1'] }] } };
    expect(checkSpec(empty, fixtureModel()).broken[0]).toMatchObject({ folder: 'scopes/web-part' });
  });
  it('the output folder is not changed by any of these', () => {
    write([{ components: ['api'] }]);
    fs.writeFileSync(path.join(out(), 'en/spec.md'), 'stale');
    const before = tree(out());
    check();
    expect(tree(out())).toEqual(before);
  });
});

describe('the same bytes on any computer (spec.output.check A3)', () => {
  it('processes with LC_ALL=en_US.UTF-8 and cs_CZ.UTF-8, in different folders, give byte-identical files for this repository, and no file has an absolute path', () => {
    const repo = path.resolve(__dirname, '../../..');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fresh-'));
    try {
      const run = (locale: string, name: string) => {
        const clone = path.join(work, name, 'repo');
        execFileSync('git', ['clone', '-q', '--local', repo, clone]);
        const outDir = path.join(work, name, 'out');
        const vitest = path.join(__dirname, '../node_modules/vitest/vitest.mjs');
        const bin = fs.existsSync(vitest) ? vitest : require.resolve('vitest/vitest.mjs');
        execFileSync(process.execPath, [bin, 'run', '--config', 'vitest.child.config.ts'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, LC_ALL: locale, LANG: locale, PC_CHILD_PROJECT: clone, PC_CHILD_OUT: outDir, PC_LOG_DIR: path.join(work, name, 'logs') }, stdio: 'pipe' });
        return { out: outDir, clone };
      };
      const a = run('en_US.UTF-8', 'a');
      const b = run('cs_CZ.UTF-8', 'b');
      const ta = tree(a.out);
      const tb = tree(b.out);
      expect(Object.keys(ta).length).toBeGreaterThan(20);
      expect(Object.keys(tb)).toEqual(Object.keys(ta));
      for (const [file, content] of Object.entries(ta)) {
        expect(tb[file], file).toBe(content);
        expect(content, `${file} has an absolute path`).not.toContain(a.clone);
        expect(content).not.toContain(b.clone);
        expect(content).not.toContain(os.tmpdir());
        expect(content).not.toMatch(/"(generated|generatedAt|timestamp)"/);
      }
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }, 120_000);
});

describe('CI (spec.output.check A4)', () => {
  it('ci.yml runs pnpm spec:check after the catalog lint, and the script exists', () => {
    const repo = path.resolve(__dirname, '../../..');
    const ci = fs.readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8');
    const lint = ci.indexOf('pnpm catalog:lint');
    const spec = ci.indexOf('pnpm spec:check');
    expect(lint).toBeGreaterThan(0);
    expect(spec).toBeGreaterThan(lint);
    const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts['spec:check']).toContain('spec --check');
  });
});
