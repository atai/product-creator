import { describe, expect, it } from 'vitest';
import type { ProjectModel } from '../src/project/model';
import type { BusinessObject, Change, Feature } from '../src/types';
import type { CatalogModel } from '../src/validation/model';
import { buildWorkPackage } from '../src/spec/work';
import { CHUNK_BUDGET_BYTES } from '../src/spec/agent';

const project: ProjectModel = {
  id: 'p',
  slug: 'shop',
  name: 'Shop',
  catalogRoot: 'docs/product',
  root: '/repo',
  docs: 'docs',
  languages: ['en', 'ru', 'de'],
  goals: [{ id: 'G1', name: 'Fast checkout' }],
  components: [
    { id: 'c-api', slug: 'api', name: 'API', kind: 'service', path: 'api', codeBasePath: 'api/src', catalog: 'docs/product/api' },
    { id: 'c-web', slug: 'web', name: 'Web', kind: 'service', path: 'web', catalog: 'docs/product/web' },
  ],
};

const order: BusinessObject = { id: 'order', name: 'Order', owner: 't', lifecycle: 'implemented', fields: [{ name: 'total', type: 'decimal' }] };
const create: Feature = {
  id: 'shop.order.create',
  name: 'Create order',
  bounded_context: 'shop',
  entity: 'order',
  action: 'create',
  owner: 't',
  lifecycle: 'implemented',
  description: 'Creates an order',
  goals: ['G1'],
  source_file: 'orders.ts',
  code_refs: [{ component: 'web', file: 'pages/checkout.tsx', role: 'UI' }],
  objects: [{ id: 'order', access: 'write' }],
  calls: ['shop.cart.read'],
  requirements: [{ id: 'R1', text: 'A buyer creates an order' }],
  acceptance: [{ id: 'A1', covers: ['R1'], text: 'An order exists', verify: 'pnpm test orders' }],
};
const read: Feature = { id: 'shop.cart.read', name: 'Read cart', bounded_context: 'shop', entity: 'cart', action: 'read', owner: 't', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'Shows the cart' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'The cart is shown' }] };

function model(change?: Change): CatalogModel {
  return {
    features: [
      { data: create, component: 'c-api' },
      { data: read, component: 'c-api' },
    ],
    workflows: [],
    objects: [{ data: order, component: 'c-api' }],
    ...(change ? { changes: [{ data: change, component: 'c-api' }] } : {}),
  };
}

const change: Change = {
  change: 'SHOP-7',
  name: 'Discounts',
  lifecycle: 'approved',
  tickets: ['SHOP-7'],
  entries: [
    {
      kind: 'feature',
      id: create.id,
      op: 'upsert',
      data: {
        ...create,
        description: 'Creates an order with discounts',
        requirements: [...create.requirements!, { id: 'R5', text: 'A discount code lowers the total' }],
        acceptance: [...create.acceptance!, { id: 'A5', covers: ['R5'], text: 'The total is lowered', verify: 'pnpm test discounts' }],
      },
    },
  ],
};

describe('work package (PRODUCTCREATOR-61, spec.work_package.build)', () => {
  it('A1: a change holds only what it adds or changes, with verify, and a checklist of its criteria', () => {
    const pkg = buildWorkPackage(project, model(change), { change: 'SHOP-7' });
    expect(pkg).toMatchObject({ name: 'Discounts', lifecycle: 'approved', tickets: ['SHOP-7'] });
    const [entry] = pkg.entries;
    expect(entry).toMatchObject({ kind: 'feature', id: create.id, op: 'upsert', component: 'api' });
    expect(entry.requirements).toEqual({ added: [{ id: 'R5', text: 'A discount code lowers the total' }], changed: [], removed: [] });
    expect(entry.acceptance?.added).toEqual([{ id: 'A5', covers: ['R5'], text: 'The total is lowered', verify: 'pnpm test discounts' }]);
    expect(entry.fields?.changed).toEqual([expect.objectContaining({ field: 'description', from: 'Creates an order', to: 'Creates an order with discounts' })]);
    expect(JSON.stringify(pkg)).not.toContain('A buyer creates an order'); // no full versions
    expect(pkg.checklist).toEqual([{ entry: create.id, id: 'A5', text: 'The total is lowered', verify: 'pnpm test discounts' }]);
  });

  it('A2: the context names the objects with fields, the code places with component paths and the goals', () => {
    const pkg = buildWorkPackage(project, model(change), { change: 'SHOP-7' });
    expect(pkg.context.objects).toEqual([{ id: 'order', name: 'Order', access: ['write'], fields: [{ name: 'total', type: 'decimal' }] }]);
    expect(pkg.context.code).toEqual([
      { component: 'api', file: 'orders.ts', path: 'api/src/orders.ts', role: 'source_file' },
      { component: 'web', file: 'pages/checkout.tsx', path: 'web/pages/checkout.tsx', role: 'UI' },
    ]);
    expect(pkg.context.goals).toEqual([{ id: 'G1', name: 'Fast checkout' }]);
    expect(pkg.context.calls).toEqual([{ id: 'shop.cart.read', name: 'Read cart' }]);
  });

  it('A3: the package of a feature holds all its requirements and acceptance; a criterion without verify is marked', () => {
    const pkg = buildWorkPackage(project, model(), { feature: 'shop.cart.read' });
    expect(pkg.entries[0].requirements?.added).toEqual(read.requirements);
    expect(pkg.checklist).toEqual([{ entry: 'shop.cart.read', id: 'A1', text: 'The cart is shown', missingVerify: true }]);
    expect(() => buildWorkPackage(project, model(), { feature: 'no.such.thing' })).toThrow(/not found/);
    expect(() => buildWorkPackage(project, model(), { change: 'NOPE-1' })).toThrow(/not found/);
  });

  it('A4: over the budget the object fields are left out and named to read separately', () => {
    const big: BusinessObject = { ...order, fields: Array.from({ length: 400 }, (_, i) => ({ name: `field_${i}`, type: 'string', description: 'x'.repeat(40) })) };
    const m = model(change);
    m.objects = [{ data: big, component: 'c-api' }];
    const pkg = buildWorkPackage(project, m, { change: 'SHOP-7' });
    expect(pkg.overBudget).toBe(true);
    expect(pkg.readSeparately).toEqual([{ kind: 'business_object', id: 'order' }]);
    expect(pkg.context.objects[0].fields).toBeUndefined();
    expect(pkg.bytes).toBeLessThanOrEqual(CHUNK_BUDGET_BYTES);
  });

  it('A6 (PRODUCTCREATOR-63): a change that adds a decision holds it in full, the description of the change, the docs folder and the languages', () => {
    const decision = { id: 'D2', decision: 'Discounts are applied before taxes', reason: 'The law of the shop country', date: '2026-11-30' };
    const constraint = { id: 'C1', kind: 'performance' as const, text: 'The total is computed in under 50 ms' };
    const question = { id: 'Q1', question: 'Do discounts stack?', owner: 'po' };
    const withDecision: Change = {
      ...change,
      description: 'Buyers pay less with a discount code',
      entries: [{ ...change.entries[0], data: { ...(change.entries[0].data as unknown as Feature), decisions: [decision], constraints: [constraint], open_questions: [question] } }],
    };
    const pkg = buildWorkPackage(project, model(withDecision), { change: 'SHOP-7' });
    expect(pkg.description).toBe('Buyers pay less with a discount code');
    expect(pkg.tickets).toEqual(['SHOP-7']);
    expect(pkg.update).toEqual({ docs: 'docs', languages: ['en', 'ru', 'de'] });
    const [entry] = pkg.entries;
    expect(entry.decisions).toEqual({ added: [decision], changed: [], removed: [] });
    expect(entry.constraints).toEqual({ added: [constraint], changed: [], removed: [] });
    expect(entry.open_questions).toEqual({ added: [question], changed: [], removed: [] });
    // not only as changed fields: the whole items are in the package, the field diff does not repeat them
    expect(entry.fields?.added.some((d) => ['decisions', 'constraints', 'open_questions'].includes(d.field))).toBe(false);
    // a changed decision comes with both versions in full
    const was: Feature = { ...create, decisions: [{ id: 'D2', decision: 'Discounts after taxes' }] };
    const m = model(withDecision);
    m.features[0] = { data: was, component: 'c-api' };
    const changed = buildWorkPackage(project, m, { change: 'SHOP-7' });
    expect(changed.entries[0].decisions).toEqual({ added: [], changed: [{ id: 'D2', from: was.decisions![0], to: decision }], removed: [] });
    // the package of a feature: its decisions in full, its description; a project without docs names only the languages
    const f = buildWorkPackage({ ...project, docs: undefined, languages: undefined }, model(), { feature: create.id });
    expect(f.description).toBe('Creates an order');
    expect(f.update).toEqual({ languages: ['en'] });
  });
});
