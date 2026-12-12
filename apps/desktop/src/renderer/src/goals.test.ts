import { describe, expect, it } from 'vitest';
import { entriesNamingGoal, featureGoalIds, featuresOfGoal, goalPlan, goalUsage, nextGoalId, objectsOfGoal } from '@/goals';

/** project.goals.edit A1: own goals, goals through a stream, a feature without goals */
const features = [
  { id: 'a.own', goals: ['G1'], objects: [{ id: 'order', access: 'write' as const }] },
  { id: 'b.viaStream', objects: [{ id: 'invoice', access: 'read' as const }, { id: 'order', access: 'read' as const }] },
  { id: 'c.both', goals: ['G2'], objects: [{ id: 'customer', access: 'read' as const }] },
  { id: 'd.none', objects: [{ id: 'orphan', access: 'read' as const }] },
];
const streams = [
  { stream: 'checkout', goals: ['G1', 'G3'], stages: [{ id: 'ST1', name: 's', entry_events: [], exit_events: [], features: ['b.viaStream', 'c.both'] }] },
  { stream: 'empty', goals: ['G1'], stages: [] },
];
const objects = [{ id: 'order' }, { id: 'invoice' }, { id: 'customer', childObjects: [{ id: 'address' }] }, { id: 'orphan' }, { id: 'unused' }];

describe('goals of features and streams', () => {
  it('a feature serves its own goals and the goals of the stream it is a stage step of', () => {
    expect(featureGoalIds(features[0], streams)).toEqual(['G1']);
    expect(featureGoalIds(features[1], streams).sort()).toEqual(['G1', 'G3']);
    expect(featureGoalIds(features[2], streams).sort()).toEqual(['G1', 'G2', 'G3']);
    expect(featureGoalIds(features[3], streams)).toEqual([]);
  });

  it('features, streams and business objects of each goal', () => {
    const usage = goalUsage(['G1', 'G2', 'G3', 'G4'], features, streams);
    expect(usage.G1.features).toEqual(['a.own', 'b.viaStream', 'c.both']);
    expect(usage.G1.streams).toEqual(['checkout', 'empty']);
    expect(usage.G1.objects.sort()).toEqual(['customer', 'invoice', 'order']);
    expect(usage.G2).toEqual({ features: ['c.both'], streams: [], objects: ['customer'] });
    expect(usage.G3).toEqual({ features: ['b.viaStream', 'c.both'], streams: ['checkout'], objects: ['invoice', 'order', 'customer'] });
    expect(usage.G4).toEqual({ features: [], streams: [], objects: [] });
  });

  it('the goal filter of the features list', () => {
    expect(featuresOfGoal(features, streams, 'G2').map((f) => f.id)).toEqual(['c.both']);
    expect(featuresOfGoal(features, streams, 'G3').map((f) => f.id)).toEqual(['b.viaStream', 'c.both']);
    expect(featuresOfGoal(features, streams, 'G9')).toEqual([]);
  });

  it('the goal filter of the business objects list: used by a feature of the goal; a parent also through a child', () => {
    expect(objectsOfGoal(objects, features, streams, 'G2').map((o) => o.id)).toEqual(['customer']);
    expect(objectsOfGoal(objects, features, streams, 'G1').map((o) => o.id)).toEqual(['order', 'invoice', 'customer']);
    expect(objectsOfGoal(objects, features, [], 'G1').map((o) => o.id)).toEqual(['order']);
    const viaChild = [{ id: 'cust', goals: ['G5'], objects: [{ id: 'address', access: 'read' as const }] }];
    expect(objectsOfGoal(objects, viaChild, [], 'G5').map((o) => o.id)).toEqual(['customer']);
  });

  it('entries that name a goal themselves, and the next goal id', () => {
    expect(entriesNamingGoal('G1', features, streams)).toEqual({ features: ['a.own'], streams: ['checkout', 'empty'] });
    expect(entriesNamingGoal('G4', features, streams)).toEqual({ features: [], streams: [] });
    expect(nextGoalId([])).toBe('G1');
    expect(nextGoalId(['G1', 'G7', 'x'])).toBe('G8');
  });

  it('the goal page: streams with the features of their stages, features by bounded context with own/through-stream, objects, lifecycles', () => {
    const named = [
      { ...features[0], name: 'Own', bounded_context: 'sales', lifecycle: 'implemented' as const },
      { ...features[1], name: 'Via stream', bounded_context: 'billing', lifecycle: 'draft' as const },
      { ...features[2], name: 'Both', bounded_context: 'sales', lifecycle: 'implemented' as const },
      { ...features[3], name: 'None', bounded_context: 'sales', lifecycle: 'draft' as const },
    ];
    const named_streams = streams.map((s) => ({ ...s, name: s.stream }));
    const plan = goalPlan('G1', named, named_streams);
    expect(plan.total).toBe(3);
    expect(plan.lifecycles).toEqual({ implemented: 2, draft: 1 });
    expect(plan.streams.map((s) => [s.stream.stream, s.stages.map((st) => st.features.map((f) => f.id))])).toEqual([['checkout', [['b.viaStream', 'c.both']]], ['empty', []]]);
    expect(plan.contexts.map((c) => [c.context, c.entries.map((e) => [e.feature.id, e.own, e.via])])).toEqual([
      ['billing', [['b.viaStream', false, ['checkout']]]],
      ['sales', [['c.both', false, ['checkout']], ['a.own', true, []]]],
    ]);
    expect(plan.objects).toEqual(['customer', 'invoice', 'order']);
    expect(goalPlan('G4', named, named_streams)).toMatchObject({ total: 0, streams: [], contexts: [], objects: [] });
  });
});
