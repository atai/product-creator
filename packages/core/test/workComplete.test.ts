import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { base, KINDS, LONG, reverse, skipped, type Json } from './fixtures/schemaGen';
import { dispatch } from '../src/http/router';
import { PROJECT_FILE, openProject, readProject, toStorageEntities, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { buildWorkPackage, PackageIncompleteError, packageText, verifyWorkPackage, type WorkPackage } from '../src/spec/work';
import type { Change, ChangeEntry } from '../src/types';
import type { CatalogModel } from '../src/validation/model';

/**
 * PRODUCTCREATOR-19, spec.work_package.build R5, R8, R9 (A7, A8): the package is rebuilt exactly, for every entry of
 * every change of this repository and for entries generated from the schemas with every property of every kind of
 * difference; a damaged package is refused with its field; the three ways to get it return the same compact text.
 */
afterAll(async () => resetStorage());

const repo = path.resolve(__dirname, '../../..');
async function repoModel() {
  const project = readProject(repo);
  if (!project) throw new Error('product-creator.yml of the repository');
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  return { project, model: (await getStorage()).modelSnapshot() };
}

describe('every entry of every change of this repository is rebuilt exactly (A7)', () => {
  it('each change and each feature without a change gives a complete package', async () => {
    const { project, model } = await repoModel();
    const changes = model.changes ?? [];
    expect(changes.length, 'the changes of the repository were read').toBeGreaterThan(10);
    let entries = 0;
    for (const c of changes) {
      const pkg = buildWorkPackage(project, model, { change: c.data.change }); // verifies itself; throws package_incomplete
      entries += pkg.entries.length;
      expect(Buffer.byteLength(packageText(pkg))).toBe(pkg.bytes);
      expect(() => verifyWorkPackage(model, pkg)).not.toThrow();
    }
    expect(entries).toBeGreaterThan(30);
    for (const f of model.features.slice(0, 80)) expect(() => buildWorkPackage(project, model, { feature: f.data.id })).not.toThrow();
  }, 120_000);
});

const project: ProjectModel = { id: 'p', slug: 'gen', name: 'Gen', catalogRoot: 'docs/product', root: '/repo', languages: ['en', 'ru'], components: [{ id: 'c', slug: 'api', name: 'API', kind: 'service', path: 'api', catalog: 'docs/product/api' }] };
function generated(): { model: CatalogModel; change: Change } {
  const model: CatalogModel = { features: [], workflows: [], objects: [], streams: [], changes: [] };
  const entries: ChangeEntry[] = [];
  for (const k of KINDS) {
    const list = model[k.list] as { data: unknown; component: string }[];
    const put = (id: string, data: Json) => list.push({ data, component: 'c' });
    const mode = (id: string, current: Json | null, after: Json | null, op: 'upsert' | 'delete' = 'upsert') => {
      if (current) put(id, current);
      entries.push({ kind: k.kind, id, op, ...(after ? { data: after } : {}), component: 'c' } as ChangeEntry);
    };
    mode(`${k.kind}.new`.replace(/[^a-z.]/g, '.'), null, base(k, `${k.kind}.new`.replace(/[^a-z.]/g, '.'), 1)); // new: every value is an addition
    const changed = `${k.kind}.changed`.replace(/[^a-z.]/g, '.');
    mode(changed, base(k, changed, 0), base(k, changed, 1)); // changed: every text, number and list
    const reordered = `${k.kind}.reordered`.replace(/[^a-z.]/g, '.');
    mode(reordered, base(k, reordered, 0), { ...(reverse(base(k, reordered, 0)) as Json), [k.idKey]: reordered }); // the same values in another order
    const removed = `${k.kind}.removed`.replace(/[^a-z.]/g, '.');
    const full = base(k, removed, 0);
    mode(removed, full, Object.fromEntries(Object.entries(full).filter(([key], i) => key === k.idKey || key === 'name' || i % 2 === 0))); // values taken away
    const deleted = `${k.kind}.deleted`.replace(/[^a-z.]/g, '.');
    mode(deleted, base(k, deleted, 0), null, 'delete');
  }
  return { model, change: { change: 'GEN-1', name: 'Generated', lifecycle: 'approved', entries } as Change };
}

describe('a generated change with every property of every kind (A7)', () => {
  const { model, change } = generated();
  model.changes = [{ data: change, component: 'c' }];
  const pkg = buildWorkPackage(project, model, { change: 'GEN-1' });
  const text = packageText(pkg);

  it('every kind of difference of every kind of entry is rebuilt exactly', () => {
    expect(pkg.entries).toHaveLength(KINDS.length * 5);
    expect(pkg.entries.map((e) => e.op)).toEqual(KINDS.flatMap(() => ['new', 'upsert', 'upsert', 'upsert', 'delete']));
    expect(() => verifyWorkPackage(model, pkg)).not.toThrow();
    // reordered lists are a difference of their own
    for (const e of pkg.entries.filter((x) => x.id.endsWith('.reordered'))) expect(e.fields?.reordered?.length || e.requirements?.order || e.acceptance?.order, e.id).toBeTruthy();
    // translations and dates are not in the package
    expect(text).not.toContain('"i18n"');
    expect(text).not.toContain('2026-01-0');
  });

  it('every long text of the entries is in the package whole', () => {
    const leaves = (v: unknown, out: string[] = []): string[] => {
      if (typeof v === 'string') out.push(v);
      else if (Array.isArray(v)) v.forEach((x) => leaves(x, out));
      else if (v && typeof v === 'object') Object.entries(v).filter(([k]) => !skipped.has(k)).forEach(([, x]) => leaves(x, out));
      return out;
    };
    const long = change.entries.flatMap((e) => (e.data ? leaves(e.data) : [])).filter((s) => s.length > 5000);
    expect(long.length).toBeGreaterThan(20);
    for (const s of long) expect(text, s.slice(0, 40)).toContain(JSON.stringify(s).slice(1, -1));
    expect(JSON.stringify(pkg.entries)).not.toContain('…'); // nothing is shortened with an ellipsis
  }, 30_000); // slow on the CI runner (PRODUCTCREATOR-72)

  it('a damaged package is refused with its field and not returned', () => {
    const damage = (edit: (p: WorkPackage) => void): PackageIncompleteError => {
      const copy = JSON.parse(text) as WorkPackage;
      edit(copy);
      try {
        verifyWorkPackage(model, copy);
      } catch (error) {
        expect(error).toBeInstanceOf(PackageIncompleteError);
        return error as PackageIncompleteError;
      }
      throw new Error('the damaged package was accepted');
    };
    const entry = (p: WorkPackage, id: string) => p.entries.find((e) => e.id === id)!;
    // a text cut
    const cut = damage((p) => {
      const c = entry(p, 'feature.changed').fields!.changed.find((x) => x.field === 'description')!;
      c.to = String(c.to).slice(0, 160);
    });
    expect([cut.entry, cut.field, cut.code]).toEqual(['feature feature.changed', 'description', 'package_incomplete']);
    // a nested property lost
    const nested = damage((p) => {
      const c = entry(p, 'stream.changed').fields!.changed.find((x) => x.field === 'stages')!;
      const to = c.to as Json;
      delete to[Object.keys(to).find((k) => k !== 'id')!];
    });
    expect([nested.entry, nested.field]).toEqual(['stream stream.changed', 'stages']);
    // a new order lost
    const order = damage((p) => {
      entry(p, 'workflow.reordered').fields!.reordered = [];
    });
    expect([order.entry, order.field]).toEqual(['workflow workflow.reordered', 'steps']);
    // an item of a list of whole items cut, and a missing entry
    const item = damage((p) => {
      const added = entry(p, 'feature.new').requirements!.added[0];
      added.text = added.text.slice(0, 100);
    });
    expect([item.entry, item.field]).toEqual(['feature feature.new', 'requirements']);
    expect(damage((p) => p.entries.pop()).field).toBe('entries');
  });
});

describe('a feature without a change is rebuilt exactly (A7)', () => {
  it('every kind of value of a generated feature', () => {
    const k = KINDS[0];
    const data = base(k, 'gen.feature.one', 1);
    const model: CatalogModel = { features: [{ data: data as never, component: 'c' }], workflows: [], objects: [] };
    const pkg = buildWorkPackage(project, model, { feature: 'gen.feature.one' });
    expect(() => verifyWorkPackage(model, pkg)).not.toThrow();
    expect(packageText(pkg)).toContain(JSON.stringify(String(data.description)).slice(1, -1));
    const damaged = JSON.parse(packageText(pkg)) as WorkPackage;
    delete (damaged.entries[0].fields?.added.find((d) => d.field === 'goals') ?? ({} as { value?: unknown })).value;
    expect(() => verifyWorkPackage(model, damaged)).toThrow(PackageIncompleteError);
  });
});

describe('the three ways to get the package return the same compact text (A8)', () => {
  it('the API route returns exactly packageText, whose UTF-8 size is bytes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-work-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    try {
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true }));
      const opened = openProject(root).project;
      const file = path.join(root, opened.components[0].catalog, 'features/orders/order.create.yml');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'id: orders.order.create\nname: Create\nbounded_context: orders\nentity: order\naction: create\nowner: t\nlifecycle: implemented\n');
      await resetStorage();
      configureStorage({ manifest: { ...toStorageEntities([opened]), source: PROJECT_FILE }, watch: false });
      const storage = await getStorage();
      const proposed = { ...storage.getFeatureById('orders.order.create'), description: `Ünï — 日本語\n${LONG}` };
      const applied = await dispatch(new Request('http://pc.local/api/apply-plan', { method: 'POST', body: JSON.stringify({ change: 'PRJ-1', changes: [{ kind: 'feature', data: proposed }] }), headers: { 'content-type': 'application/json' } }));
      expect(applied.status).toBe(200);
      const res = await dispatch(new Request('http://pc.local/api/work-package?change=PRJ-1'));
      const body = await res.text();
      expect(res.status).toBe(200);
      const pkg = buildWorkPackage(opened, (await getStorage()).modelSnapshot(), { change: 'PRJ-1' });
      expect(body).toBe(packageText(pkg));
      expect(body).not.toMatch(/\n/);
      expect(Buffer.byteLength(body)).toBe(pkg.bytes);
      expect(body).toContain(JSON.stringify(proposed.description).slice(1, -1));
    } finally {
      await resetStorage();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
