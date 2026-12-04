import type { SpecModel } from '../spec/build';
import { compareEn } from '../utils/sort';

/**
 * Split diagrams (PRODUCTCREATOR-19, spec.diagram.split): instead of one diagram of everything, a document gets overviews
 * of the product (by scopes and/or goals) and detail diagrams of its streams, workflows and scopes. Features on an overview
 * lead to the diagrams they are on. Only documents are split: the Markdown spec, the agent bundle and the Diagram page
 * stay as they are. Pure functions: the same model and settings give the same parts in the same order.
 */
export const MAX_NODES = 30;
export const MAX_ARROWS = 40;

export type PartKind = 'overview_scopes' | 'overview_goals' | 'stream' | 'workflow' | 'links' | 'data' | 'map' | 'block';
export interface PartNode {
  id: string;
  label: string;
  kind: 'feature' | 'object' | 'block' | 'stage' | 'step' | 'goal' | 'context';
  /** Block (bounded context or goal) a feature stands in on an overview */
  group?: string;
  /** A feature of another part: dashed, with its id and the number of its own diagram */
  dashed?: boolean;
  /** A feature outside the scope of the document: marked, links to "Outside this scope" */
  outside?: boolean;
  /** An empty goal */
  empty?: boolean;
  /** Number of features (a map block) */
  count?: number;
  /** Numbers of the detail diagrams that cover this feature (overview nodes) */
  covers?: number[];
  /** Where the node links: the number of a diagram, `outside`, or `description` */
  link?: number | 'outside' | 'description';
  /** Feature the node stands for */
  feature?: string;
}
export interface PartEdge {
  source: string;
  target: string;
  kind: 'call' | 'event' | 'write' | 'read' | 'next' | 'between';
  label: string;
  /** An arrow that crosses to another part: the number of that part */
  link?: number;
}
export interface DiagramPart {
  /** Stable identity, e.g. `stream:shop.delivery`, `links:shop` */
  key: string;
  kind: PartKind;
  number: number;
  title: string;
  /** Part of a split diagram: 1/2 */
  part?: { index: number; total: number };
  nodes: PartNode[];
  edges: PartEdge[];
  /** Number of the overview a detail diagram links back to */
  backTo?: number;
  /** Units a diagram may be split at (entities, stages, steps), as node ids */
  units?: string[][];
  /** Over the limits and cannot be split further */
  dense?: boolean;
  /** A stream: the goals it serves; a workflow: the features it has as steps (to put the diagram near its text) */
  goals?: string[];
  features?: string[];
}
export interface PartsWarning {
  code: 'diagram_dense';
  key: string;
  message: string;
}
export interface DiagramSet {
  parts: DiagramPart[];
  warnings: PartsWarning[];
}

export interface PartsSettings {
  overview: 'scopes' | 'goals' | 'both' | 'none';
  details: ('stream' | 'workflow' | 'links' | 'data')[];
}

interface Input {
  streamGoals?: Map<string, string[]>;
  features: { id: string; name: string; context: string; entity: string; calls: string[]; emits: string[]; consumes: string[]; objects: { id: string; access: string }[]; goals: string[] }[];
  objects: Map<string, string>;
  workflows: { id: string; name: string; steps: string[] }[];
  streams: { id: string; name: string; stages: { id: string; name: string; features: string[]; workflows: string[] }[] }[];
  goals: { id: string; name: string }[];
  outside: Map<string, string>;
}

/** The facts of a spec model the diagrams are built from */
export function inputOf(spec: SpecModel): Input {
  return {
    features: spec.features.map((f) => ({ id: f.data.id, name: f.data.name, context: f.data.bounded_context, entity: f.data.entity, calls: f.data.calls ?? [], emits: f.data.emits ?? [], consumes: f.data.consumes ?? [], objects: f.data.objects ?? [], goals: f.goals })),
    objects: new Map(spec.objects.map((o) => [o.data.id, o.data.name])),
    workflows: spec.workflows.map((w) => ({ id: w.data.workflow, name: w.data.name ?? w.data.workflow, steps: w.data.steps ?? [] })),
    streams: spec.streams.map((s) => ({ id: s.data.stream, name: s.data.name ?? s.data.stream, stages: (s.data.stages ?? []).map((st) => ({ id: st.id, name: st.name, features: st.features ?? [], workflows: st.workflows ?? [] })) })),
    goals: spec.goals.map((g) => ({ id: g.id, name: g.name })),
    outside: new Map(Object.entries(spec.outsideNames ?? {})),
  };
}

const featureNode = (id: string, label: string, extra: Partial<PartNode> = {}): PartNode => ({ id, label, kind: 'feature', feature: id, ...extra });

/** Arrows between features: calls and events (a emits what b consumes) */
function relations(input: Input): { source: string; target: string; kind: 'call' | 'event'; label: string }[] {
  const out: { source: string; target: string; kind: 'call' | 'event'; label: string }[] = [];
  const consumers = new Map<string, string[]>();
  for (const f of input.features) for (const e of f.consumes) consumers.set(e, [...(consumers.get(e) ?? []), f.id]);
  for (const f of input.features) {
    for (const c of f.calls) out.push({ source: f.id, target: c, kind: 'call', label: '' });
    for (const e of f.emits) for (const t of consumers.get(e) ?? []) if (t !== f.id) out.push({ source: f.id, target: t, kind: 'event', label: e });
  }
  return out;
}

const unitsOf = (nodes: PartNode[], key: (n: PartNode) => string): string[][] => {
  const groups = new Map<string, string[]>();
  for (const n of nodes) groups.set(key(n), [...(groups.get(key(n)) ?? []), n.id]);
  return [...groups.keys()].sort(compareEn).map((k) => groups.get(k) as string[]);
};

/** The parts of a document, numbered: overviews, streams, workflows, scopes (links, then data) */
export function buildParts(spec: SpecModel, settings: PartsSettings, options: { partName?: (key: string) => string; titles?: { links: string; data: string } } = {}): DiagramSet {
  const input = inputOf(spec);
  const name = new Map(input.features.map((f) => [f.id, f.name]));
  const own = new Set(input.features.map((f) => f.id));
  const raw: Omit<DiagramPart, 'number'>[] = [];
  const contexts = [...new Set(input.features.map((f) => f.context))].sort(compareEn);
  const ctxOf = new Map(input.features.map((f) => [f.id, f.context]));
  const rels = relations(input);

  // overviews
  if (settings.overview === 'scopes' || settings.overview === 'both') {
    const counts = new Map<string, number>();
    for (const r of rels) {
      const a = ctxOf.get(r.source);
      const b = ctxOf.get(r.target);
      if (a && b && a !== b) counts.set(`${a}\u0000${b}`, (counts.get(`${a}\u0000${b}`) ?? 0) + 1);
    }
    const nodes: PartNode[] = input.features.slice().sort((a, b) => compareEn(a.context + a.id, b.context + b.id)).map((f) => featureNode(f.id, f.id, { group: f.context }));
    raw.push({
      key: 'overview:scopes',
      kind: 'overview_scopes',
      title: options.partName?.('overview:scopes') ?? 'Overview by scopes',
      nodes,
      edges: [...counts.entries()].sort((a, b) => compareEn(a[0], b[0])).map(([k, n]) => { const [s, t] = k.split('\u0000'); return { source: s, target: t, kind: 'between' as const, label: String(n) }; }),
    });
  }
  if (settings.overview === 'goals' || settings.overview === 'both') {
    const nodes: PartNode[] = [];
    for (const g of input.goals) {
      const served = input.features.filter((f) => f.goals.includes(g.id)).sort((a, b) => compareEn(a.id, b.id));
      if (!served.length) nodes.push({ id: `goal:${g.id}`, label: g.name, kind: 'goal', group: g.id, empty: true });
      for (const f of served) nodes.push(featureNode(`${g.id}:${f.id}`, f.id, { group: g.id, feature: f.id }));
    }
    for (const f of input.features.filter((x) => !x.goals.length).sort((a, b) => compareEn(a.id, b.id))) nodes.push(featureNode(`none:${f.id}`, f.id, { group: '', feature: f.id }));
    raw.push({ key: 'overview:goals', kind: 'overview_goals', title: options.partName?.('overview:goals') ?? 'Overview by goals', nodes, edges: [] });
  }

  // details: streams, workflows, then per scope links and data
  const details = new Set(settings.details);
  const neighbourNode = (id: string): PartNode | null => {
    if (own.has(id)) return featureNode(id, id, { dashed: true });
    if (input.outside.has(id)) return featureNode(id, id, { outside: true });
    return null;
  };
  if (details.has('stream')) {
    for (const s of input.streams.slice().sort((a, b) => compareEn(a.id, b.id))) {
      const nodes: PartNode[] = [];
      const units: string[][] = [];
      s.stages.forEach((st) => {
        const stage: PartNode = { id: `stage:${st.id}`, label: `${st.id} ${st.name}`, kind: 'stage' };
        const members = st.features.map((f) => neighbourNode(f) ?? featureNode(f, f, { outside: true })).map((n) => (own.has(n.id) ? { ...n, dashed: false, label: name.get(n.id) ?? n.id } : n));
        nodes.push(stage, ...members.map((m) => ({ ...m, id: `${st.id}:${m.id}` })));
        units.push([stage.id, ...members.map((m) => `${st.id}:${m.id}`)]);
      });
      const edges: PartEdge[] = s.stages.slice(1).map((st, i) => ({ source: `stage:${s.stages[i].id}`, target: `stage:${st.id}`, kind: 'next', label: '' }));
      for (const st of s.stages) for (const f of st.features) edges.push({ source: `stage:${st.id}`, target: `${st.id}:${f}`, kind: 'next', label: '' });
      raw.push({ key: `stream:${s.id}`, kind: 'stream', title: s.name, nodes, edges, units, goals: spec.streams.find((x) => x.data.stream === s.id)?.data.goals ?? [] });
    }
  }
  if (details.has('workflow')) {
    for (const w of input.workflows.slice().sort((a, b) => compareEn(a.id, b.id))) {
      const nodes = w.steps.map((id, i) => ({ ...(neighbourNode(id) ?? featureNode(id, id, { outside: true })), id: `${i + 1}:${id}`, dashed: false, kind: 'feature' as const, feature: id, label: `${i + 1}. ${own.has(id) ? name.get(id) ?? id : id}` }));
      const edges: PartEdge[] = nodes.slice(1).map((n, i) => ({ source: nodes[i].id, target: n.id, kind: 'next', label: '' }));
      raw.push({ key: `workflow:${w.id}`, kind: 'workflow', title: w.name, nodes, edges, units: nodes.map((n) => [n.id]), features: w.steps });
    }
  }
  for (const ctx of contexts) {
    const mine = input.features.filter((f) => f.context === ctx).sort((a, b) => compareEn(a.id, b.id));
    if (details.has('links')) {
      const ids = new Set(mine.map((f) => f.id));
      const edges: PartEdge[] = [];
      const nodes = new Map<string, PartNode>(mine.map((f) => [f.id, featureNode(f.id, f.name, { group: f.entity })]));
      for (const r of rels) {
        if (!ids.has(r.source) && !ids.has(r.target)) continue;
        for (const id of [r.source, r.target]) if (!nodes.has(id)) { const n = neighbourNode(id); if (n) nodes.set(id, n); }
        if (nodes.has(r.source) && nodes.has(r.target)) edges.push({ source: r.source, target: r.target, kind: r.kind, label: r.label });
      }
      raw.push({ key: `links:${ctx}`, kind: 'links', title: `${ctx}: ${options.titles?.links ?? 'links'}`, nodes: [...nodes.values()], edges: dedupe(edges), units: unitsOf(mine.map((f) => nodes.get(f.id) as PartNode), (n) => n.group ?? '') });
    }
    if (details.has('data')) {
      const users = mine.filter((f) => f.objects.length);
      if (users.length) {
        const nodes = new Map<string, PartNode>();
        const edges: PartEdge[] = [];
        for (const f of users) {
          nodes.set(f.id, featureNode(f.id, f.name, { group: f.entity }));
          for (const o of f.objects) {
            nodes.set(`object:${o.id}`, { id: `object:${o.id}`, label: input.objects.get(o.id) ?? o.id, kind: 'object' });
            edges.push({ source: o.access === 'write' ? f.id : `object:${o.id}`, target: o.access === 'write' ? `object:${o.id}` : f.id, kind: o.access === 'write' ? 'write' : 'read', label: '' });
          }
        }
        raw.push({ key: `data:${ctx}`, kind: 'data', title: `${ctx}: ${options.titles?.data ?? 'data'}`, nodes: [...nodes.values()], edges: dedupe(edges), units: unitsOf(users.map((f) => nodes.get(f.id) as PartNode), (n) => n.group ?? '') });
      }
    }
  }
  void name;
  return finalize(raw.map((p) => ({ ...p })), input);
}

function dedupe(edges: PartEdge[]): PartEdge[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const k = `${e.kind}|${e.source}|${e.target}|${e.label}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const edgesOf = (nodes: Set<string>, edges: PartEdge[]) => edges.filter((e) => nodes.has(e.source) || nodes.has(e.target));

/** Units into chunks that stay within the limits; an arrow that crosses chunks belongs to both */
function chunk(units: string[][], edges: PartEdge[], maxNodes: number, maxArrows: number): string[][][] {
  const chunks: string[][][] = [];
  let current: string[][] = [];
  const fits = (list: string[][]) => {
    const ids = new Set(list.flat());
    return ids.size <= maxNodes && edgesOf(ids, edges).length <= maxArrows;
  };
  for (const unit of units) {
    if (current.length && !fits([...current, unit])) {
      chunks.push(current);
      current = [];
    }
    current.push(unit);
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/** One part → parts that fit the limits (entities first, then features); a unit that is still too large is `dense` */
function splitToLimits(part: Omit<DiagramPart, 'number'>, maxNodes = MAX_NODES, maxArrows = MAX_ARROWS): Omit<DiagramPart, 'number'>[] {
  if (!part.units || part.kind === 'overview_scopes' || part.kind === 'overview_goals' || part.kind === 'map' || part.kind === 'block') return [part];
  const over = (ids: Set<string>) => ids.size > maxNodes || edgesOf(ids, part.edges).length > maxArrows;
  if (!over(new Set(part.nodes.map((n) => n.id)))) return [part];
  let units = part.units;
  let groups = chunk(units, part.edges, maxNodes, maxArrows);
  // an entity that is still too large is split at its features
  if (groups.some((g) => over(new Set(g.flat())))) {
    units = units.flatMap((u) => (u.length > 1 && part.kind !== 'stream' && part.kind !== 'workflow' ? u.map((id) => [id]) : [u]));
    groups = chunk(units, part.edges, maxNodes, maxArrows);
  }
  return groups.map((g, i) => makePart(part, g, i, groups.length, over));
}

function makePart(part: Omit<DiagramPart, 'number'>, group: string[][], index: number, total: number, over: (ids: Set<string>) => boolean): Omit<DiagramPart, 'number'> {
  const inside = new Set(group.flat());
  const arrows = edgesOf(inside, part.edges);
  // an arrow to a node of another part keeps its end as a stub that links there (resolved when numbers are known)
  const needed = new Set(arrows.flatMap((e) => [e.source, e.target]));
  const nodes = part.nodes.filter((n) => needed.has(n.id) || inside.has(n.id)).map((n) => (inside.has(n.id) ? n : { ...n, dashed: n.outside ? n.dashed : true }));
  const key = total > 1 ? `${part.key}#${index + 1}` : part.key;
  return { ...part, key, nodes, edges: arrows, units: group, ...(total > 1 ? { part: { index: index + 1, total } } : {}), ...(over(inside) ? { dense: true } : {}) };
}

const ORDER: PartKind[] = ['overview_scopes', 'overview_goals', 'map', 'block', 'stream', 'workflow', 'links', 'data'];

function finalize(raw: Omit<DiagramPart, 'number'>[], input: Input): DiagramSet {
  const split = raw.flatMap((p) => splitToLimits(p));
  return number(split, input);
}

/** Numbers parts in the required order and resolves every reference to the number after the splits */
function number(parts: Omit<DiagramPart, 'number'>[], input: Input): DiagramSet {
  const rank = (p: Omit<DiagramPart, 'number'>) => ORDER.indexOf(p.kind);
  const ordered = parts.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
  const numbered: DiagramPart[] = ordered.map((p, i) => ({ ...p, number: i + 1 }));
  const overviews = numbered.filter((p) => p.kind === 'overview_scopes' || p.kind === 'overview_goals' || p.kind === 'map');
  const details = numbered.filter((p) => ['stream', 'workflow', 'links', 'data'].includes(p.kind));
  // numbers of the detail diagrams that cover a feature: the part where it stands whole
  const covers = new Map<string, number[]>();
  for (const d of details) for (const n of d.nodes) if (n.feature && !n.dashed && !n.outside) covers.set(n.feature, [...new Set([...(covers.get(n.feature) ?? []), d.number])]);
  const homeOf = new Map<string, number>();
  for (const d of details) for (const n of d.nodes) if (n.feature && !n.dashed && !n.outside && !homeOf.has(n.feature)) homeOf.set(n.feature, d.number);
  // the part an id of the units stands in (for crossing arrows)
  const partOfNode = new Map<string, number>();
  const result = numbered.map((p) => {
    for (const n of p.nodes) if (!n.dashed) partOfNode.set(`${p.key.replace(/#\d+$/, '')}|${n.id}`, p.number);
    return p;
  });
  for (const p of result) {
    const base = p.key.replace(/#\d+$/, '');
    p.nodes = p.nodes.map((n) => {
      const out: PartNode = { ...n };
      if (n.feature && (p.kind === 'overview_scopes' || p.kind === 'overview_goals' || p.kind === 'map' || p.kind === 'block')) {
        const c = (covers.get(n.feature) ?? []).sort((a, b) => a - b);
        out.covers = c;
        out.link = c[0] ?? 'description';
      } else if (n.outside) out.link = 'outside';
      else if (n.dashed && n.feature) out.link = homeOf.get(n.feature) ?? 'description';
      else if (n.dashed) out.link = partOfNode.get(`${base}|${n.id}`) ?? undefined;
      // a feature drawn on a detail diagram leads back to its description in the text (R9)
      else if (n.feature && n.kind === 'feature') out.link = 'description';
      return out;
    });
    p.edges = p.edges.map((e) => {
      const crossing = !p.nodes.some((n) => n.id === e.source && !n.dashed) || !p.nodes.some((n) => n.id === e.target && !n.dashed);
      if (!crossing) return e;
      const otherId = p.nodes.find((n) => (n.id === e.source || n.id === e.target) && n.dashed)?.id;
      const link = otherId ? partOfNode.get(`${base}|${otherId}`) : undefined;
      return link && link !== p.number ? { ...e, link } : e;
    });
    if (details.includes(p) && overviews.length) p.backTo = overviews[0].number;
  }
  const warnings: PartsWarning[] = result.filter((p) => p.dense).map((p) => ({ code: 'diagram_dense' as const, key: p.key, message: `Diagram ${p.number} (${p.title}) is over ${MAX_NODES} nodes or ${MAX_ARROWS} arrows and cannot be split further` }));
  void input;
  return { parts: result, warnings };
}

/**
 * The layout asks to split a part that does not fit its sheet (R7): its units are halved; an overview becomes a map of
 * its blocks with the number of features in each and one sheet per block. Returns the set with every number renewed,
 * or null when the part cannot be split further.
 */
export function splitFurther(set: DiagramSet, input: { goals: { id: string; name: string }[] }, settings: PartsSettings, key: string): DiagramSet | null {
  const idx = set.parts.findIndex((p) => p.key === key);
  if (idx < 0) return null;
  const part = set.parts[idx];
  const raw = set.parts.map(({ number: _n, ...rest }) => rest) as Omit<DiagramPart, 'number'>[];
  void settings;
  const facts = { goals: input.goals } as unknown as Input;
  if (part.kind === 'overview_scopes' || part.kind === 'overview_goals') {
    const groups = [...new Set(part.nodes.map((n) => n.group ?? ''))];
    if (groups.length < 2 && part.nodes.length < 2) return null;
    const label = (g: string) => (part.kind === 'overview_goals' ? facts.goals.find((x) => x.id === g)?.name ?? (g || 'no goal') : g);
    const map: Omit<DiagramPart, 'number'> = {
      key: `map:${part.key}`,
      kind: 'map',
      title: part.title,
      nodes: groups.map((g) => ({ id: `block:${g}`, label: label(g), kind: 'block' as const, count: part.nodes.filter((n) => n.group === g && n.kind === 'feature').length, group: g })),
      edges: part.edges,
    };
    const blocks: Omit<DiagramPart, 'number'>[] = groups.map((g) => ({ key: `block:${part.key}:${g}`, kind: 'block', title: label(g), nodes: part.nodes.filter((n) => n.group === g), edges: [] }));
    const next = raw.filter((_, i) => i !== idx);
    return number([...next, map, ...blocks], facts);
  }
  if (part.kind === 'map' || part.kind === 'block') return null;
  // a detail part: halve its units (the whole diagram of the same entity again)
  const units = part.units ?? [];
  const flat = units.length >= 2 ? units : units.flatMap((u) => (u.length > 1 ? u.map((id) => [id]) : [u]));
  if (flat.length < 2) return null;
  const base: Omit<DiagramPart, 'number'> = { ...raw[idx], key: part.key.replace(/#\d+$/, '') };
  const wholeKeyed = raw.filter((p) => p.key.replace(/#\d+$/, '') === base.key);
  const allNodes = new Map(wholeKeyed.flatMap((p) => p.nodes.map((n) => [n.id, n] as const)));
  const allEdges = dedupe(wholeKeyed.flatMap((p) => p.edges));
  const allUnits = wholeKeyed.flatMap((p) => p.units ?? []);
  const unitsNow = allUnits.length >= 2 ? allUnits : flat;
  // halve the part that was asked for; the others of its diagram stay
  const mine = part.units ?? [];
  const half = Math.ceil((mine.length >= 2 ? mine : flat).length / 2);
  const source = mine.length >= 2 ? mine : flat;
  const groups = [source.slice(0, half), source.slice(half)];
  const whole: Omit<DiagramPart, 'number'> = { ...base, nodes: [...allNodes.values()], edges: allEdges, units: unitsNow };
  const rebuilt = [
    ...wholeKeyed.filter((p) => p.key !== part.key).map((p) => p),
    ...groups.map((g, i) => makePart(whole, g, i, groups.length, () => false)),
  ];
  const renamed = rebuilt.map((p, i) => ({ ...p, key: `${base.key}#${i + 1}`, part: { index: i + 1, total: rebuilt.length } }));
  const rest = raw.filter((p) => p.key.replace(/#\d+$/, '') !== base.key);
  return number([...rest, ...renamed], facts);
}

/** Every reference of a set has a target: used by the tests and by the layout before it places the sheets */
export function danglingReferences(set: DiagramSet): string[] {
  const numbers = new Set(set.parts.map((p) => p.number));
  const out: string[] = [];
  for (const p of set.parts) {
    if (p.backTo !== undefined && !numbers.has(p.backTo)) out.push(`${p.number}: back link to ${p.backTo}`);
    for (const n of p.nodes) if (typeof n.link === 'number' && !numbers.has(n.link)) out.push(`${p.number}: ${n.id} links to ${n.link}`);
    for (const e of p.edges) if (e.link !== undefined && !numbers.has(e.link)) out.push(`${p.number}: arrow ${e.source}->${e.target} links to ${e.link}`);
  }
  return out;
}
