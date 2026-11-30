import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { PROJECT_FILE, readProject, toStorageEntities } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { generateSpec } from '../src/spec/index';
import type { AgentEntry } from '../src/spec/agent';
import { budgetCheck, expectedEntries, implementApproved } from './fixtures/implemented';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import type { CatalogModel } from '../src/validation/model';
import { compareEn } from '../src/utils/sort';

/**
 * spec.bundle.generate R8 (A8, PRODUCTCREATOR-19-gate): the agent bundle of this repository's own catalog, as it is
 * and with every approved change implemented, has no file above its block limit; a file above block in a fixture fails
 * the same check. Files above warn are listed. Nothing may vanish: the entries of the bundle are the entries expected.
 */
const repo = path.resolve(__dirname, '../../..');

afterAll(async () => resetStorage());

const entriesOf = (files: Record<string, string>): string[] =>
  (JSON.parse(files['agent/manifest.json']) as { entries: AgentEntry[] }).entries.filter((e) => e.kind !== 'diagram' && e.kind !== 'change').map((e) => `${e.kind}:${e.id}`).sort(compareEn);

async function repoModel() {
  const project = readProject(repo);
  expect(project, 'product-creator.yml of the repository').toBeTruthy();
  if (!project) throw new Error('no project');
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  return { project, model: (await getStorage()).modelSnapshot() };
}

const list = (label: string, check: ReturnType<typeof budgetCheck>) => {
  const sizes = [...check.aboveBlock, ...check.aboveWarn].map((f) => `${f.file} ${f.bytes}/${f.warn}`);
  if (sizes.length) console.info(`${label}: files above warn: ${sizes.join(', ')}`);
};

describe('agent spec of this repository within its limits', () => {
  it('as the catalog is: no file above block, no entry lost', async () => {
    const { project, model } = await repoModel();
    const generated = generateSpec(project, model, { languages: [project.languages?.[0] ?? 'en'] });
    const check = budgetCheck(project, generated);
    expect(Object.keys(generated.files).filter((f) => f.startsWith('agent/')).length, 'the catalog of the repository was read').toBeGreaterThan(50);
    expect(check.aboveBlock).toEqual([]);
    expect(check.problems).toEqual([]);
    list('as it is', check);
    expect(entriesOf(generated.files)).toEqual(expectedEntries(model, project.components.map((c) => c.id), { implemented: false }));
    // measured as compact JSON: the files are indented and larger
    const manifest = JSON.parse(generated.files['agent/manifest.json']) as { entries: AgentEntry[] };
    for (const e of manifest.entries) expect(Buffer.byteLength(generated.files[`agent/${e.file}`]), e.file).toBeGreaterThan(e.bytes);
  });

  it('with every approved change implemented: no file above block, no entry lost', async () => {
    const { project, model } = await repoModel();
    const approved = (model.changes ?? []).filter((c) => c.data.lifecycle === 'approved');
    const next = implementApproved(model);
    const ids = project.components.map((c) => c.id);
    const expected = expectedEntries(model, ids, { implemented: true });
    const generated = generateSpec(project, next, { languages: [project.languages?.[0] ?? 'en'] });
    const check = budgetCheck(project, generated);
    expect(entriesOf(generated.files)).toEqual(expected);
    expect(check.aboveBlock).toEqual([]);
    expect(check.problems).toEqual([]);
    list(`with ${approved.length} approved change(s) implemented`, check);
    // the approved changes are implemented now: they are not in the bundle any more
    for (const c of approved) expect(generated.files[`agent/changes/${c.data.change}.json`]).toBeUndefined();
    const sizes = Object.entries(generated.files).filter(([f]) => f.startsWith('agent/')).map(([f, c]) => [f, Buffer.byteLength(JSON.stringify(JSON.parse(c)))] as const).sort((a, b) => b[1] - a[1]);
    console.info(`largest with approved implemented: ${sizes.slice(0, 4).map(([f, b]) => `${f} ${b}`).join(', ')}`);
  });
});

describe('the check itself', () => {
  const root = makeRoot();
  const withApproved = (model: CatalogModel): CatalogModel => {
    const m = structuredClone(model);
    const base = m.features[0].data;
    m.changes = [
      ...(m.changes ?? []).filter((c) => c.data.lifecycle !== 'approved'),
      {
        data: {
          change: 'GATE-1',
          name: 'An approved change',
          lifecycle: 'approved',
          entries: [
            { kind: 'feature', id: base.id, op: 'upsert', base: 'x', data: { ...base, description: 'Changed by GATE-1' } },
            { kind: 'feature', id: 'shop.gate.new', op: 'upsert', component: 'c1', data: { id: 'shop.gate.new', name: 'gate new', bounded_context: 'shop', entity: 'gate', action: 'new', owner: 'team-x', lifecycle: 'draft' } },
          ],
        },
        component: 'c1',
      },
    ];
    return m;
  };

  it('a fixture with an approved change: implemented in memory, nothing lost (the plan of an approved change adds and changes entries)', () => {
    const project = fixtureProject(root);
    const model = withApproved(fixtureModel());
    expect((model.changes ?? []).some((c) => c.data.lifecycle === 'approved')).toBe(true);
    const next = implementApproved(model);
    const generated = generateSpec(project, next);
    const ids = project.components.map((c) => c.id);
    const expected = expectedEntries(model, ids, { implemented: true });
    expect(expected).toContain('feature:shop.gate.new');
    expect(entriesOf(generated.files)).toEqual(expected);
    expect(JSON.parse(generated.files['agent/features/shop.cart.read.json']).feature).toBeDefined();
    expect(generated.files['agent/changes/GATE-1.json']).toBeUndefined();
    expect(budgetCheck(project, generated).problems).toEqual([]);
    // a new entry without a component id (a slug is not an id) would vanish: the comparison names it
    const lost = structuredClone(model);
    (lost.changes ?? []).find((c) => c.data.change === 'GATE-1')!.data.entries[1].component = 'api';
    expect(entriesOf(generateSpec(project, implementApproved(lost)).files)).not.toEqual(expectedEntries(model, ids, { implemented: true }));
  });

  it('a file put above block in a fixture fails the same check, and one above warn is only listed', () => {
    const project = fixtureProject(root);
    const model = fixtureModel();
    const fine = budgetCheck(project, generateSpec(project, model));
    expect(fine.aboveBlock).toEqual([]);
    expect(fine.problems).toEqual([]);
    const m = structuredClone(model);
    const long = 'x'.repeat(400);
    m.features[1] = { ...m.features[1], data: { ...m.features[1].data, requirements: Array.from({ length: 60 }, (_, i) => ({ id: `R${i + 1}`, text: long })) } };
    // 24 KB: above warn (16000) and within block (64000): listed, not a failure
    const warned = budgetCheck(project, generateSpec(project, m));
    expect(warned.aboveWarn.map((f) => f.file)).toEqual(['agent/features/shop.cart.read.json']);
    expect(warned.aboveBlock).toEqual([]);
    expect(warned.problems).toEqual([]);
    // the same file above block: the check fails
    const blocked = fixtureProject(root, { limits: { chunk: { warn: 5_000, block: 20_000 } } });
    const failed = budgetCheck(blocked, generateSpec(blocked, m));
    expect(failed.aboveBlock.map((f) => f.file)).toEqual(['agent/features/shop.cart.read.json']);
    expect(failed.problems.length).toBeGreaterThan(0);
    // and the manifest above its block
    const small = fixtureProject(root, { limits: { manifest: { warn: 1_000, block: 2_000 } } });
    expect(budgetCheck(small, generateSpec(small, model)).aboveBlock.map((f) => f.file)).toEqual(['agent/manifest.json']);
  });
});
