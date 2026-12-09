import { describe, expect, it } from 'vitest';
import { buildMatrix } from '../src/catalog/matrix';
import type { Change, Feature } from '../src/types';

// feature catalog.matrix.build (PRODUCTCREATOR-65)

const feature = (id: string, name = id): Feature => {
  const [bounded_context, entity, action] = id.split('.');
  return { id, name, bounded_context, entity, action, owner: 't', lifecycle: 'implemented' } as Feature;
};
const change = (id: string, lifecycle: Change['lifecycle'], entries: Change['entries']): Change => ({ change: id, name: id, lifecycle, entries });

describe('feature matrix (catalog.matrix.build)', () => {
  const features = [feature('orders.order.create'), feature('orders.order.cancel'), feature('billing.order.pay'), feature('billing.invoice.create')];
  const live = change('C-1', 'draft', [
    { kind: 'feature', id: 'orders.order.refund', op: 'upsert', data: { ...feature('orders.order.refund', 'Refund') } },
    { kind: 'feature', id: 'orders.order.cancel', op: 'delete' },
    { kind: 'workflow', id: 'ignored', op: 'delete' },
  ]);
  const done = change('C-0', 'implemented', [{ kind: 'feature', id: 'orders.order.ghost', op: 'upsert', data: { ...feature('orders.order.ghost') } }]);

  it('has the cells, no empty ones, and marks planned features with their change', () => {
    const m = buildMatrix(features, [live, done]);
    expect(m.contexts.map((c) => c.context)).toEqual(['billing', 'orders']);
    const orders = m.contexts[1].entities;
    expect(orders).toEqual([
      {
        entity: 'order',
        actions: [
          { action: 'cancel', features: [{ id: 'orders.order.cancel', name: 'orders.order.cancel', planned: 'removed', change: 'C-1' }] },
          { action: 'create', features: [{ id: 'orders.order.create', name: 'orders.order.create' }] },
          { action: 'refund', features: [{ id: 'orders.order.refund', name: 'Refund', planned: 'new', change: 'C-1' }] },
        ],
      },
    ]);
    for (const c of m.contexts) for (const e of c.entities) for (const a of e.actions) expect(a.features.length).toBeGreaterThan(0);
    // a change that is implemented plans nothing
    expect(JSON.stringify(m)).not.toContain('ghost');
  });

  it('one context gives only its cells; the summary counts the actions and names the shared entity', () => {
    const all = buildMatrix(features, [live]);
    const one = buildMatrix(features, [live], { context: 'billing' });
    expect(one.contexts).toEqual(all.contexts.filter((c) => c.context === 'billing'));
    expect(all.summary.actions).toEqual([
      { action: 'cancel', features: 1 },
      { action: 'create', features: 2 },
      { action: 'pay', features: 1 },
      { action: 'refund', features: 1 },
    ]);
    expect(one.summary.actions).toEqual([{ action: 'create', features: 1 }, { action: 'pay', features: 1 }]);
    expect(all.summary.shared_entities).toEqual([{ entity: 'order', contexts: ['billing', 'orders'] }]);
    expect(one.summary.shared_entities).toEqual(all.summary.shared_entities);
    expect(buildMatrix(features, [], { context: 'nothing' }).contexts).toEqual([]);
  });
});
