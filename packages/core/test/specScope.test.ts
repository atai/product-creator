import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateSpec, scopeFolder, ScopeError, selectScope, writeSpec, filterFolderName, type ScopeFilter } from '../src/spec/index';
import { setProblemReporter } from '../src/problems';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import { readBaseline } from './fixtures/baseline';

let root: string;
beforeEach(() => {
  root = makeRoot();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const ids = (set: Set<string>) => [...set].sort();
const select = (filter: ScopeFilter) => selectScope(fixtureProject(root), fixtureModel(), { filter });

describe('scope selection (spec.scope.select A1)', () => {
  it('a component selects its features, objects, workflows and streams', () => {
    const s = select({ components: ['api'] });
    expect(ids(s.features)).toEqual(['shop.cart.read', 'shop.order.create', 'shop.order.refund']);
    expect(ids(s.selectedObjects)).toEqual(['order', 'order.line', 'order_total']);
    expect(ids(s.selectedWorkflows)).toEqual(['shop.checkout']);
    expect(ids(s.selectedStreams)).toEqual(['shop.delivery']);
    expect(s.errors).toEqual([]);
  });
  it('lifecycles and features filters, and all filters together', () => {
    expect(ids(select({ lifecycles: ['approved'] }).features)).toEqual(['web.page.show']);
    expect(ids(select({ features: ['shop.order.create', 'web.page.show'] }).features)).toEqual(['shop.order.create', 'web.page.show']);
    // a features filter selects only features
    expect(select({ features: ['shop.order.create'] }).selectedObjects.size).toBe(0);
    expect(ids(select({ components: ['api'], lifecycles: ['draft'] }).features)).toEqual(['shop.order.refund']);
    expect(ids(select({ components: ['web'], features: ['shop.order.create'] }).features)).toEqual([]);
  });
  it('a ticket selects entries with it and the entries a live change of the ticket proposes', () => {
    const s = select({ tickets: ['SHOP-10'] });
    expect(s.proposed.has('feature:shop.order.legacy')).toBe(true);
    expect(s.proposed.has('feature:shop.order.cancel')).toBe(true);
    expect(ids(s.changes)).toEqual(['SHOP-10']);
    expect(ids(select({ tickets: ['SHOP-1'] }).features)).toEqual(['shop.order.create']);
    const draft = select({ tickets: ['SHOP-9'] });
    expect(draft.proposed.has('feature:shop.order.create')).toBe(true);
    expect(ids(draft.features)).toEqual(['shop.order.create']);
  });
  it('unknown values are errors and named; values without matches are warnings; nothing selected is an error', () => {
    expect(select({ components: ['nope'] }).errors).toMatchObject([{ code: 'unknown_component', value: 'nope' }]);
    expect(select({ features: ['x.y.z'] }).errors).toMatchObject([{ code: 'unknown_feature', value: 'x.y.z' }]);
    expect(select({ lifecycles: ['wip'] }).errors).toMatchObject([{ code: 'unknown_lifecycle', value: 'wip' }]);
    const none = select({ tickets: ['NOPE-1'] });
    expect(none.warnings).toMatchObject([{ code: 'no_match', filter: 'tickets', value: 'NOPE-1' }]);
    expect(none.errors).toMatchObject([{ code: 'empty_scope' }]);
    expect(select({ components: ['api'], lifecycles: ['deprecated'] }).warnings).toMatchObject([{ code: 'no_match', filter: 'lifecycles', value: 'deprecated' }]);
    expect(select({ tickets: ['SHOP-1', 'NOPE-1'] }).warnings).toMatchObject([{ code: 'no_match', value: 'NOPE-1' }]);
    expect(() => generateSpec(fixtureProject(root), fixtureModel(), { scope: { filter: { tickets: ['NOPE-1'] } } })).toThrow(ScopeError);
    expect(selectScope(fixtureProject(root), fixtureModel(), { scope: 'ghost' }).errors).toMatchObject([{ code: 'unknown_scope' }]);
  });
});

describe('the spec of a scope (spec.scope.select A2)', () => {
  const project = () => fixtureProject(root);
  it('has the context, marks outside parts, names the outside features and says it is a part', () => {
    const m = fixtureModel();
    m.objects.push({ data: { id: 'address', name: 'Address', owner: 'x', lifecycle: 'implemented', kind: 'value', fields: [{ name: 'city', type: 'string' }] }, component: 'c1' });
    m.objects[1] = { ...m.objects[1], data: { ...m.objects[1].data, fields: [...m.objects[1].data.fields, { name: 'ship_to', type: 'address' }] } };
    const { files, scope } = generateSpec(project(), m, { scope: { filter: { components: ['web'] } } });
    expect(scope?.errors).toEqual([]);
    const en = files['en/spec.md'];
    expect(en).toContain('This spec covers a part of the product, not the whole product');
    expect(en).toContain('page show (`web.page.show`)');
    expect(en).not.toContain('shop.order.refund');
    expect(en).toContain('## 6. Outside this scope');
    const ru = files['ru/spec.md'];
    expect(ru).toContain('Это ТЗ описывает часть продукта');
    expect(ru).toContain('Вне этой области');
    const manifest = JSON.parse(files['agent/manifest.json']);
    expect(manifest.scope).toMatchObject({ part: true, filter: { components: ['web'] } });
    expect(manifest.entries.map((e: { id: string }) => e.id)).toContain('web.page.show');
    expect(manifest.entries.some((e: { id: string }) => e.id === 'shop.order.create')).toBe(false);
  });
  it('nested value objects, a shared workflow with marked outside steps, outside features by name, no dead links', () => {
    const m = fixtureModel();
    m.objects.push({ data: { id: 'address', name: 'Address', owner: 'x', lifecycle: 'implemented', kind: 'value', fields: [{ name: 'city', type: 'string' }] }, component: 'c1' });
    m.objects[1] = { ...m.objects[1], data: { ...m.objects[1].data, fields: [...m.objects[1].data.fields, { name: 'ship_to', type: 'address' }] } };
    const { files } = generateSpec(project(), m, { scope: { filter: { features: ['shop.order.create'] } } });
    const en = files['en/spec.md'];
    // order (used) → order.line (value) → address (value of a value, any depth)
    expect(en).toContain('### Order (`order`)');
    expect(en).toContain('### Order line (`order.line`)');
    expect(en).toContain('### Address (`address`)');
    expect(en).not.toContain('### Order total');
    // the shared workflow is whole; its other step is named and marked
    expect(en).toContain('order refund (`shop.order.refund`) *(outside this scope)*');
    expect(en).toMatch(/- cart read \(`shop.cart.read`\)/);
    expect(en).toMatch(/- user list \(`admin.user.list`\)/);
    // links: every `](#anchor)` and image path has a target
    for (const m1 of en.matchAll(/\]\(#([^)]+)\)/g)) expect(en.toLowerCase()).toContain(m1[1].split('-')[0]);
    expect(en).toContain('](../../../screens/shop.order.create/S1.png)');
  });
  it('only the issues and the change entries of the scope', () => {
    const { files, spec } = generateSpec(project(), fixtureModel(), { scope: { filter: { features: ['shop.order.create'] } } });
    expect(spec.issues.every((i) => i.id === 'shop.order.create' || i.kind !== 'feature')).toBe(true);
    expect(files['en/spec.md']).not.toContain('shop.order.missing');
    const rest = generateSpec(project(), fixtureModel(), { scope: { filter: { tickets: ['SHOP-10'] } } });
    expect(rest.spec.changes.map((c) => c.data.change)).toEqual(['SHOP-10']);
    const m = fixtureModel();
    const two = generateSpec(project(), m, { scope: { filter: { features: ['shop.order.create'] } } });
    expect(two.spec.changes.map((c) => c.data.change)).toEqual(['SHOP-9']);
  });
  it('the name of a saved scope is translated', () => {
    const p = fixtureProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'], i18n: { ru: { name: 'Веб-часть' } } }] } });
    const { files } = generateSpec(p, fixtureModel(), { scope: { scope: 'web-part' } });
    expect(files['en/spec.md']).toContain(': Web part.');
    expect(files['ru/spec.md']).toContain(': Веб-часть.');
  });
});

describe('scope bundle (spec.bundle.generate A9)', () => {
  it('has the chunks of the entries of one component and their context and no others, its scope, and flags a chunk above warn and reports one above block', () => {
    const m = fixtureModel();
    const long = 'x'.repeat(400);
    m.features[1] = { ...m.features[1], data: { ...m.features[1].data, requirements: Array.from({ length: 60 }, (_, i) => ({ id: `R${i + 1}`, text: long })) } };
    const previous = setProblemReporter(() => undefined);
    try {
      const { files, overBudget } = generateSpec(fixtureProject(root), m, { scope: { filter: { components: ['web'] } } });
      const manifest = JSON.parse(files['agent/manifest.json']);
      const entries = manifest.entries.filter((e: { kind: string }) => e.kind !== 'diagram').map((e: { kind: string; id: string }) => `${e.kind}:${e.id}`);
      expect(entries).toEqual(["feature:web.page.old", "feature:web.page.show"]);
      expect(manifest.scope.filter).toEqual({ components: ['web'] });
      expect(overBudget).toEqual([]);
      const big = generateSpec(fixtureProject(root), m, { scope: { filter: { components: ['api'] } } });
      // above warn: flagged; above block (a limit of the project): reported
      expect(big.overBudget).toEqual([]);
      expect(JSON.parse(big.files['agent/manifest.json']).entries.find((e: { id: string }) => e.id === 'shop.cart.read').overBudget).toBe(true);
      const own = generateSpec(fixtureProject(root, { limits: { chunk: { block: 20_000 } } }), m, { scope: { filter: { components: ['api'] } } });
      expect(own.overBudget).toEqual([expect.objectContaining({ kind: 'feature', count: 1, budget: 20_000 })]);
    } finally {
      setProblemReporter(previous);
    }
  });
});

describe('without a scope (spec.scope.select A7)', () => {
  it('all files of the fixture are byte-identical to the ones stored before the change, in en and ru', () => {
    const baseline = readBaseline();
    const { files } = generateSpec(fixtureProject(root), fixtureModel());
    expect(Object.keys(files).sort()).toEqual(Object.keys(baseline).sort());
    for (const [file, content] of Object.entries(baseline)) expect(files[file], file).toBe(content);
  });
});

describe('writing a scope', () => {
  it('goes to scopes/<id> or scopes/_<name>, the same filter in any order gives the same folder, and nothing else changes', () => {
    const p = fixtureProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'] }] } });
    const whole = writeSpec(p, generateSpec(p, fixtureModel()));
    const before = fs.readFileSync(path.join(whole.dir, 'en/spec.md'), 'utf8');
    const saved = writeSpec(p, generateSpec(p, fixtureModel(), { scope: { scope: 'web-part' } }));
    expect(saved.files).toContain('scopes/web-part/en/spec.md');
    const f1 = scopeFolder({ filter: { components: ['web', 'api'], tickets: ['B', 'A'] } });
    const f2 = scopeFolder({ filter: { tickets: ['A', 'B'], components: ['api', 'web'] } });
    expect(f1).toBe(f2);
    expect(f1).toBe('scopes/_component-api+web_tickets-A+B');
    expect(filterFolderName({ features: ['a/b'] })).toBe('_feature-a-b');
    const filtered = writeSpec(p, generateSpec(p, fixtureModel(), { scope: { filter: { components: ['web'] } } }));
    expect(filtered.files[0]).toMatch(/^scopes\/_component-web\//);
    expect(fs.readFileSync(path.join(whole.dir, 'en/spec.md'), 'utf8')).toBe(before);
    // writing the whole spec again keeps the scopes
    writeSpec(p, generateSpec(p, fixtureModel()));
    expect(fs.existsSync(path.join(whole.dir, 'scopes/web-part/en/spec.md'))).toBe(true);
    expect(fs.existsSync(path.join(whole.dir, 'scopes/_component-web/agent/manifest.json'))).toBe(true);
  });
});
