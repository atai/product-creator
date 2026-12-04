import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildParts, danglingReferences, splitFurther, MAX_ARROWS, MAX_NODES, type DiagramSet, type PartsSettings } from '../src/diagram/parts';
import { buildSpec, type SpecModel } from '../src/spec/build';
import { selectScope } from '../src/spec/scope';
import type { ProjectModel } from '../src/project/model';
import type { Feature, Stream, Workflow } from '../src/types';
import type { CatalogModel } from '../src/validation/model';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { goals: [{ id: 'G1', name: 'One' }, { id: 'G2', name: 'Two' }, { id: 'G3', name: 'Empty' }, { id: 'G4', name: 'Stream goal' }] });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const f = (id: string, extra: Partial<Feature> = {}): { data: Feature; component: string } => {
  const [bounded_context, entity, action] = id.split('.');
  return { data: { id, name: id, bounded_context, entity, action, owner: 'x', lifecycle: 'implemented', ...extra }, component: 'c1' };
};
const specOf = (m: CatalogModel, p = project): SpecModel => buildSpec(p, m, {});
const ALL: PartsSettings = { overview: 'both', details: ['stream', 'workflow', 'links', 'data'] };
const edgesCount = (set: DiagramSet, key: string) => set.parts.filter((p) => p.key.replace(/#\d+$/, '') === key);

/** Three scopes with calls and events between them, goals, a stream and a workflow */
function small(): CatalogModel {
  const stream: Stream = { stream: 'a.flow', name: 'Flow', goal: 'g', lifecycle: 'implemented', goals: ['G4'], stages: [{ id: 'ST1', name: 'One', entry_events: [], exit_events: [], features: ['b.x.one'] }, { id: 'ST2', name: 'Two', entry_events: [], exit_events: [], features: ['b.y.two'] }] };
  const wf: Workflow = { workflow: 'a.wf', name: 'WF', lifecycle: 'implemented', steps: ['a.x.one', 'b.x.one', 'c.z.three'] };
  return {
    features: [
      f('a.x.one', { calls: ['b.x.one'], emits: ['e.one'], goals: ['G1', 'G2'], objects: [{ id: 'order', access: 'write' }] }),
      f('a.x.two', { calls: ['b.y.two', 'c.z.three'], goals: ['G1'] }),
      f('b.x.one', { consumes: ['e.one'] }),
      f('b.y.two', { calls: ['c.z.three'], objects: [{ id: 'order', access: 'read' }] }),
      f('c.z.three', { calls: ['a.x.one'] }),
      f('c.z.lonely'),
    ],
    workflows: [{ data: wf, component: 'c1' }],
    objects: [{ data: { id: 'order', name: 'Order', owner: 'x', lifecycle: 'implemented', fields: [] }, component: 'c1' }],
    streams: [{ data: stream, component: 'c1' }],
  };
}

describe('overviews (spec.diagram.split A1)', () => {
  it('every feature is once on the overview by scopes; arrows carry the number of calls and events between scopes', () => {
    const set = buildParts(specOf(small()), ALL);
    const overview = set.parts.find((p) => p.kind === 'overview_scopes')!;
    expect(overview.nodes.map((n) => n.id).sort()).toEqual(['a.x.one', 'a.x.two', 'b.x.one', 'b.y.two', 'c.z.lonely', 'c.z.three']);
    const arrows = Object.fromEntries(overview.edges.map((e) => [`${e.source}>${e.target}`, e.label]));
    // calls a→b: a.x.one→b.x.one, a.x.two→b.y.two; the event e.one a.x.one→b.x.one is a third; a→c: 1; b→c: 1; c→a: 1
    expect(arrows).toEqual({ 'a>b': '3', 'a>c': '1', 'b>c': '1', 'c>a': '1' });
    expect(overview.nodes.find((n) => n.id === 'a.x.one')?.group).toBe('a');
  });
  it('by goals: a feature of two goals is in each, the features of a stream goal and without a goal are drawn, an empty goal is marked', () => {
    const m = small();
    const set = buildParts(specOf(m), ALL);
    const goals = set.parts.find((p) => p.kind === 'overview_goals')!;
    const inGoal = (g: string) => goals.nodes.filter((n) => n.group === g && n.kind === 'feature').map((n) => n.feature);
    expect(inGoal('G1')).toEqual(['a.x.one', 'a.x.two']);
    expect(inGoal('G2')).toEqual(['a.x.one']);
    expect(inGoal('G4')).toEqual(['b.x.one', 'b.y.two']);
    expect(inGoal('')).toEqual(['b.x.one', 'b.y.two', 'c.z.lonely', 'c.z.three'].filter((id) => !['b.x.one', 'b.y.two'].includes(id)));
    expect(goals.nodes.find((n) => n.id === 'goal:G3')).toMatchObject({ empty: true, kind: 'goal' });
  });
  it('overview none has no overview and the details have no way back', () => {
    const set = buildParts(specOf(small()), { overview: 'none', details: ['links'] });
    expect(set.parts.some((p) => p.kind.startsWith('overview'))).toBe(false);
    expect(set.parts.every((p) => p.backTo === undefined)).toBe(true);
  });
});

describe('links to the description (spec.diagram.split A5)', () => {
  it('a feature node of a detail part links to its description; dashed, outside and other nodes keep theirs', () => {
    const m = small();
    const set = buildParts(specOf(m), ALL);
    const details = set.parts.filter((p) => ['stream', 'workflow', 'links', 'data'].includes(p.kind));
    expect(details.length).toBeGreaterThan(0);
    for (const p of details) {
      for (const n of p.nodes) {
        if (n.kind !== 'feature') expect(n.link, `${p.key} ${n.id}`).toBeUndefined();
        else if (n.outside) expect(n.link).toBe('outside');
        else if (n.dashed) expect(typeof n.link === 'number' || n.link === 'description', `${p.key} ${n.id}`).toBe(true);
        else expect(n.link, `${p.key} ${n.id}`).toBe('description');
      }
    }
    expect(details.some((p) => p.nodes.some((n) => n.link === 'description'))).toBe(true);
    expect(details.some((p) => p.nodes.some((n) => n.dashed && typeof n.link === 'number'))).toBe(true);
  });
});

describe('links (spec.diagram.split A2)', () => {
  const subsets = (all: ('stream' | 'workflow' | 'links' | 'data')[]): typeof all[] => all.reduce<typeof all[]>((acc, x) => [...acc, ...acc.map((s) => [...s, x])], [[]]);
  it.each(subsets(['stream', 'workflow', 'links', 'data']).map((d, i) => [i, d] as const))('every link has a target for the detail kinds #%i', (_i, details) => {
    const spec = specOf(small());
    const set = buildParts(spec, { overview: 'both', details });
    expect(danglingReferences(set)).toEqual([]);
    const numbers = new Set(set.parts.map((p) => p.number));
    for (const p of set.parts.filter((x) => x.kind.startsWith('overview'))) {
      for (const n of p.nodes.filter((x) => x.kind === 'feature')) {
        expect(n.link === 'description' || numbers.has(n.link as number), `${p.key} ${n.id}`).toBe(true);
        // no detail diagram covers it: it links to its description
        if (!n.covers?.length) expect(n.link).toBe('description');
        else expect(n.link).toBe(n.covers[0]);
      }
    }
    for (const p of set.parts.filter((x) => ['stream', 'workflow', 'links', 'data'].includes(x.kind))) expect(numbers.has(p.backTo as number)).toBe(true);
    if (details.includes('links')) {
      const covered = new Set(set.parts.filter((p) => p.kind === 'links').flatMap((p) => p.nodes.filter((n) => !n.dashed && !n.outside).map((n) => n.feature)));
      for (const feature of spec.features) expect(covered.has(feature.data.id), feature.data.id).toBe(true);
    }
  });
  it('a stream or workflow comes before the scope: the first link of an overview feature', () => {
    const set = buildParts(specOf(small()), ALL);
    const overview = set.parts.find((p) => p.kind === 'overview_scopes')!;
    const first = (id: string) => set.parts.find((p) => p.number === overview.nodes.find((n) => n.id === id)?.link)!;
    expect(first('b.x.one').kind).toBe('stream');
    expect(first('a.x.one').kind).toBe('workflow');
    expect(first('a.x.two').kind).toBe('links');
    expect(overview.nodes.find((n) => n.id === 'b.x.one')?.covers?.length).toBeGreaterThan(1);
  });
  it('a feature of another part is dashed and links to its own diagram; a feature outside the scope is marked and links to the outside section', () => {
    const m = small();
    const full = specOf(m);
    const scoped = buildSpec(project, m, { scope: selectScope(project, m, { filter: { components: ['api'], features: ['a.x.one', 'a.x.two'] } }) });
    expect(scoped.features.map((x) => x.data.id)).toEqual(['a.x.one', 'a.x.two']);
    const set = buildParts(scoped, { overview: 'scopes', details: ['links'] });
    const links = set.parts.find((p) => p.key === 'links:a')!;
    const outside = links.nodes.filter((n) => n.outside);
    expect(outside.map((n) => n.id).sort()).toEqual(['b.x.one', 'b.y.two', 'c.z.three']);
    expect(outside.every((n) => n.link === 'outside')).toBe(true);
    const whole = buildParts(full, { overview: 'scopes', details: ['links'] });
    const a = whole.parts.find((p) => p.key === 'links:a')!;
    const dashed = a.nodes.filter((n) => n.dashed);
    expect(dashed.map((n) => n.id).sort()).toEqual(['b.x.one', 'b.y.two', 'c.z.three']);
    for (const n of dashed) expect(whole.parts.find((p) => p.number === n.link)?.key).toBe(`links:${n.id[0]}`);
    expect(a.backTo).toBe(1);
    expect(set.parts.find((p) => p.kind === 'overview_scopes')!.nodes.map((n) => n.id).sort()).toEqual(['a.x.one', 'a.x.two']);
  });
});

/** n features of one scope in entities of size `per`, each calling the next */
function chain(n: number, per: number, extra: (i: number) => Partial<Feature> = () => ({})): CatalogModel {
  return { features: Array.from({ length: n }, (_, i) => f(`big.e${Math.floor(i / per)}.a${i}`, { calls: i + 1 < n ? [`big.e${Math.floor((i + 1) / per)}.a${i + 1}`] : [], ...extra(i) })), workflows: [], objects: [], streams: [] };
}

describe('limits (spec.diagram.split A3)', () => {
  const links = (set: DiagramSet) => set.parts.filter((p) => p.kind === 'links');
  it('30 nodes and 40 arrows stay whole, 31 nodes and 41 arrows split at entities, and every arrow is kept', () => {
    expect(links(buildParts(specOf(chain(MAX_NODES, 5)), { overview: 'none', details: ['links'] }))).toHaveLength(1);
    const over = buildParts(specOf(chain(MAX_NODES + 1, 5)), { overview: 'none', details: ['links'] });
    expect(links(over).length).toBeGreaterThan(1);
    expect(links(over).map((p) => p.part)).toEqual(links(over).map((_, i) => ({ index: i + 1, total: links(over).length })));
    // entities stay whole (5 features each) when they fit
    for (const p of links(over)) expect(new Set(p.units?.flat().map((id) => id.split('.')[1])).size).toBeLessThanOrEqual(p.units!.length);
    const all = specOf(chain(MAX_NODES + 1, 5)).features;
    const arrows = new Set(links(over).flatMap((p) => p.edges.map((e) => `${e.source}>${e.target}`)));
    for (const feature of all) for (const c of feature.data.calls ?? []) expect(arrows.has(`${feature.data.id}>${c}`)).toBe(true);
    // an arrow that crosses parts is on both with a link to the other
    const crossing = links(over).flatMap((p) => p.edges.filter((e) => e.link !== undefined));
    expect(crossing.length).toBeGreaterThan(0);
    // arrows: 12 features (4 entities) with 4 calls each are 48 arrows on 12 nodes: over the arrow limit; 40 arrows stay whole
    const id = (j: number) => `big.e${Math.floor(j / 3)}.a${j}`;
    const calls = (total: number, n: (i: number) => number) => (i: number): Partial<Feature> => ({ calls: Array.from({ length: n(i) }, (_, k) => id((i + k + 1) % total)) });
    const arrowsOf = (set: DiagramSet) => links(set).reduce((sum, p) => sum + p.edges.length, 0);
    const forty = buildParts(specOf(chain(10, 3, calls(10, () => 4))), { overview: 'none', details: ['links'] });
    expect(links(forty)).toHaveLength(1);
    expect(links(forty)[0].edges).toHaveLength(MAX_ARROWS);
    const fortyOne = buildParts(specOf(chain(11, 3, calls(11, (i) => (i < 10 ? 4 : 1)))), { overview: 'none', details: ['links'] });
    expect(links(fortyOne).length).toBeGreaterThan(1);
    expect(arrowsOf(fortyOne)).toBeGreaterThanOrEqual(41);
  });
  it('an entity that is too large is split at its features; one feature with its neighbours is not split and gets diagram_dense', () => {
    const one = buildParts(specOf(chain(40, 40)), { overview: 'none', details: ['links'] });
    expect(links(one).length).toBe(2);
    expect(one.warnings).toEqual([]);
    const star: CatalogModel = { features: [f('hub.e.centre', { calls: Array.from({ length: 45 }, (_, i) => `hub.n${i}.x${i}`) }), ...Array.from({ length: 45 }, (_, i) => f(`hub.n${i}.x${i}`))], workflows: [], objects: [], streams: [] };
    const set = buildParts(specOf(star), { overview: 'none', details: ['links'] });
    expect(set.warnings.length).toBeGreaterThan(0);
    expect(set.warnings[0]).toMatchObject({ code: 'diagram_dense' });
    expect(set.parts.some((p) => p.dense)).toBe(true);
    expect(MAX_ARROWS).toBe(40);
  });
  it('a stream is split between stages and a workflow between steps', () => {
    const features = Array.from({ length: 40 }, (_, i) => f(`s.e${i}.a`));
    const stream: Stream = { stream: 's.big', name: 'Big', goal: 'g', lifecycle: 'implemented', stages: Array.from({ length: 40 }, (_, i) => ({ id: `ST${i}`, name: `S${i}`, entry_events: [], exit_events: [], features: [`s.e${i}.a`] })) };
    const wf: Workflow = { workflow: 's.wf', name: 'WF', lifecycle: 'implemented', steps: features.map((x) => x.data.id) };
    const set = buildParts(specOf({ features, workflows: [{ data: wf, component: 'c1' }], objects: [], streams: [{ data: stream, component: 'c1' }] }), { overview: 'none', details: ['stream', 'workflow'] });
    const streams = set.parts.filter((p) => p.kind === 'stream');
    const steps = set.parts.filter((p) => p.kind === 'workflow');
    expect(streams.length).toBeGreaterThan(1);
    expect(steps.length).toBe(2);
    for (const p of streams) expect(p.nodes.filter((n) => !n.dashed).length).toBeLessThanOrEqual(MAX_NODES + 1);
    expect(set.warnings).toEqual([]);
  });
  it('asked again, a part splits down to the smallest', () => {
    const spec = specOf(chain(12, 3));
    const settings: PartsSettings = { overview: 'none', details: ['links'] };
    let set = buildParts(spec, settings);
    expect(set.parts).toHaveLength(1);
    let guard = 0;
    for (;;) {
      const target = set.parts.find((p) => (p.units?.length ?? 0) > 1 || (p.units?.[0]?.length ?? 0) > 1);
      if (!target) break;
      const next = splitFurther(set, spec, settings, target.key);
      if (!next) break;
      set = next;
      expect(danglingReferences(set)).toEqual([]);
      if (++guard > 40) throw new Error('does not end');
    }
    // the smallest: one feature with its neighbours
    expect(set.parts.every((p) => (p.units ?? []).flat().length <= 1)).toBe(true);
    expect(set.parts).toHaveLength(12);
    const arrows = new Set(set.parts.flatMap((p) => p.edges.map((e) => `${e.source}>${e.target}`)));
    expect(arrows.size).toBe(11);
    expect(splitFurther(set, spec, settings, set.parts[0].key)).toBeNull();
    expect(splitFurther(set, spec, settings, 'nope')).toBeNull();
  });
  it('an overview that does not fit becomes a map of its blocks with a sheet per block', () => {
    const spec = specOf(small());
    const set = buildParts(spec, { overview: 'scopes', details: ['links'] });
    const next = splitFurther(set, spec, { overview: 'scopes', details: ['links'] }, 'overview:scopes')!;
    const map = next.parts.find((p) => p.kind === 'map')!;
    expect(map.nodes.map((n) => [n.label, n.count])).toEqual([['a', 2], ['b', 2], ['c', 2]]);
    expect(next.parts.filter((p) => p.kind === 'block').map((p) => p.title)).toEqual(['a', 'b', 'c']);
    expect(next.parts.some((p) => p.kind === 'overview_scopes')).toBe(false);
    expect(danglingReferences(next)).toEqual([]);
    expect(map.number).toBe(1);
  });
});

describe('numbers and equality (spec.diagram.split A4)', () => {
  it('two builds are equal; numbers are consecutive, overviews first, then streams, workflows and scopes', () => {
    const a = buildParts(specOf(small()), ALL);
    const b = buildParts(specOf(small()), ALL);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.parts.map((p) => p.number)).toEqual(a.parts.map((_, i) => i + 1));
    const rank = ['overview_scopes', 'overview_goals', 'stream', 'workflow', 'links', 'data'];
    const kinds = a.parts.map((p) => rank.indexOf(p.kind));
    expect(kinds).toEqual([...kinds].sort((x, y) => x - y));
    expect(a.parts.filter((p) => p.kind === 'links').map((p) => p.key)).toEqual(['links:a', 'links:b', 'links:c']);
  });
  it('every reference uses the number after the splits', () => {
    const spec = specOf(chain(MAX_NODES + 10, 5));
    const set = buildParts(spec, { overview: 'scopes', details: ['links'] });
    expect(danglingReferences(set)).toEqual([]);
    const overview = set.parts.find((p) => p.kind === 'overview_scopes')!;
    const total = set.parts.filter((p) => p.kind === 'links').length;
    expect(total).toBeGreaterThan(1);
    for (const node of overview.nodes) {
      const target = set.parts.find((p) => p.number === node.link)!;
      expect(target.nodes.some((n) => n.feature === node.feature && !n.dashed), node.id).toBe(true);
    }
    for (const p of set.parts.filter((x) => x.kind === 'links')) expect(p.backTo).toBe(overview.number);
    expect(edgesCount(set, 'links:big')).toHaveLength(total);
    void fixtureModel;
  });
});
