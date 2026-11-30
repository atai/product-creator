import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ProjectModel } from '../../src/project/model';
import type { BusinessObject, Change, Feature, Stream, Workflow } from '../../src/types';
import type { CatalogModel } from '../../src/validation/model';

/**
 * One fixture with every kind of entry the spec renders: features in all lifecycles, objects of all kinds, workflows,
 * streams, systems, goals, translations (ru), screens, problems, draft and approved changes (PRODUCTCREATOR-19, -38).
 * The files under test/fixtures/baseline were made from it by the generator as it was before that change.
 */
export function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-fixture-'));
  fs.mkdirSync(path.join(root, 'docs/spec/screens/shop.order.create'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/spec/screens/shop.order.create/S1.png'), 'png');
  return root;
}

export function fixtureProject(root: string, extra: Partial<ProjectModel> = {}): ProjectModel {
  return {
    id: 'p1',
    slug: 'shop',
    name: 'Shop',
    catalogRoot: 'docs/product',
    root,
    languages: ['en', 'ru'],
    components: [
      { id: 'c1', slug: 'api', name: 'API', kind: 'service', path: 'api', catalog: 'docs/product/api', emits: ['cart.ready'] },
      { id: 'c2', slug: 'web', name: 'Web', kind: 'service', path: 'web', catalog: 'docs/product/web' },
      { id: 'c3', slug: 'Admin', name: 'Admin', kind: 'library', path: 'admin', catalog: 'docs/product/admin' },
    ],
    description: 'A small shop',
    vision: 'Sell things',
    goals: [
      { id: 'G1', name: 'Checkout in one minute', description: 'From cart to order' },
      { id: 'G2', name: 'Fewer mistakes' },
      { id: 'G3', name: 'Nothing here yet' },
    ],
    actors: [{ id: 'buyer', name: 'Buyer' }, { id: 'clerk', name: 'Clerk' }],
    systems: [{ id: 'carrier', name: 'Carrier', emits: ['parcel.delivered'], consumes: ['order.created'] }],
    glossary: [{ term: 'Cart', definition: 'What a buyer collects' }],
    tracker: { issueUrl: 'https://t.example/issue/{id}' },
    i18n: { ru: { vision: 'Продавать', goals: { G1: { name: 'Оформление за минуту' } } } },
    ...extra,
  };
}

const feature = (id: string, extra: Partial<Feature> = {}): Feature => {
  const [bounded_context, entity, action] = id.split('.');
  return { id, name: `${entity} ${action}`, bounded_context, entity, action, owner: 'team-x', lifecycle: 'implemented', ...extra };
};

export function fixtureModel(): CatalogModel {
  const order: BusinessObject = {
    id: 'order', name: 'Order', owner: 'team-x', lifecycle: 'implemented',
    fields: [{ name: 'total', type: 'decimal', description: 'Sum' }, { name: 'lines', type: 'order.line[]' }, { name: 'sum', type: 'decimal', deprecated: true, replaced_by: 'total' }],
  };
  const line: BusinessObject = { id: 'order.line', name: 'Order line', owner: 'team-x', lifecycle: 'implemented', kind: 'value', fields: [{ name: 'qty', type: 'int' }] };
  const totals: BusinessObject = { id: 'order_total', name: 'Order total', owner: 'team-x', lifecycle: 'implemented', kind: 'computed', computedBy: ['shop.order.create'], fields: [{ name: 'sum', type: 'decimal' }] };
  const checkout: Workflow = { workflow: 'shop.checkout', name: 'Checkout', lifecycle: 'approved', steps: ['shop.order.create', 'shop.order.refund'] };
  const delivery: Stream = {
    stream: 'shop.delivery', name: 'From order to delivery', goal: 'Orders arrive on time', goals: ['G1'], lifecycle: 'draft',
    kpis: [{ id: 'K1', name: 'Delivered on time', target: '95%' }],
    stages: [
      { id: 'ST1', name: 'Ordered', entry_events: ['cart.ready'], exit_events: ['order.created'], features: ['shop.order.create'], workflows: ['shop.checkout'] },
      { id: 'ST2', name: 'Shipped', entry_events: ['order.created'], exit_events: ['parcel.delivered'], performed_by: ['carrier'] },
    ],
    i18n: { ru: { name: 'От заказа до доставки', stages: { ST2: { name: 'Отправлен' } } } },
  };
  const create = feature('shop.order.create', {
    goals: ['G2'],
    actors: ['buyer'],
    tickets: ['SHOP-1'],
    source_file: 'orders.ts',
    objects: [{ id: 'order', access: 'write' }],
    calls: ['shop.cart.read'],
    requirements: [{ id: 'R1', text: 'A buyer creates an order' }],
    acceptance: [{ id: 'A1', covers: ['R1'], given: 'a cart', when: 'the buyer pays', then: 'an order exists', verify: 'pnpm test -- orders' }],
    screens: [{ id: 'S1', title: 'Order form', path: '/orders/new' }, { id: 'S2', title: 'Receipt', path: '/orders/receipt' }],
    i18n: { ru: { name: 'Создать заказ', requirements: { R1: { text: 'Покупатель создаёт заказ' } } } },
  });
  const proposed = { ...create, requirements: [...(create.requirements ?? []), { id: 'R2', text: 'A buyer gets a receipt' }] };
  const changes: Change[] = [
    { change: 'SHOP-9', name: 'Receipts', lifecycle: 'draft', entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: { ...proposed } }] },
    { change: 'SHOP-10', name: 'Remove legacy and add refunds', lifecycle: 'approved', tickets: ['SHOP-10'], entries: [
      { kind: 'feature', id: 'shop.order.legacy', op: 'delete' },
      { kind: 'feature', id: 'shop.order.cancel', op: 'upsert', component: 'c1', data: { ...feature('shop.order.cancel', { lifecycle: 'draft', requirements: [{ id: 'R1', text: 'A buyer cancels' }] }) } },
    ] },
  ];
  return {
    features: [
      { data: create, component: 'c1' },
      { data: feature('shop.cart.read', { calls: ['shop.order.missing'], emits: ['cart.ready'] }), component: 'c1' },
      { data: feature('shop.order.refund', { lifecycle: 'draft', calls: ['shop.order.missing'], open_questions: [{ id: 'Q1', question: 'Partial refunds?' }], objects: [{ id: 'order', access: 'read' }] }), component: 'c1' },
      { data: feature('shop.order.legacy', { lifecycle: 'removed' }), component: 'c1' },
      { data: feature('web.page.show', { lifecycle: 'approved', goals: ['G1'], decisions: [{ id: 'D1', decision: 'Static', reason: 'Fast', date: '2026-01-01', status: 'accepted' }], constraints: [{ id: 'C1', kind: 'performance', text: 'Under 1 s' }] }), component: 'c2' },
      { data: feature('web.page.old', { lifecycle: 'deprecated' }), component: 'c2' },
      { data: feature('admin.user.list', { calls: ['shop.order.create'] }), component: 'c3' },
      { data: feature('other.thing.do'), component: 'elsewhere' },
    ],
    workflows: [{ data: checkout, component: 'c1' }],
    objects: [{ data: order, component: 'c1' }, { data: line, component: 'c1' }, { data: totals, component: 'c1' }],
    streams: [{ data: delivery, component: 'c1' }, { data: { ...delivery, stream: 'shop.old', name: 'Old', lifecycle: 'removed' }, component: 'c1' }],
    changes: changes.map((data) => ({ data, component: 'c1' })),
  };
}
