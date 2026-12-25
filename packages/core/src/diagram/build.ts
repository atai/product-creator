/**
 * Diagram data of the catalog (PRODUCTCREATOR-51, feature catalog.diagram.build): nodes and edges of one mode,
 * built from the model. One builder for the app (catalog.diagram.show and its modes), the spec
 * (spec.diagram.render) and the agent bundle. No layout: positions are the renderer's job.
 *
 * Modes:
 * - events: who emits an event and who consumes it (features, workflows, external systems, services with
 *   runtime events, stream stages); an end nobody provides is a dangling `event:<name>` node (R2);
 * - data: feature → entity (write), entity → feature (read); value objects are folded into their entity,
 *   hub objects used by many features are folded into a count (R3);
 * - calls: calls between features and consecutive workflow steps (the former event graph without events).
 *
 * Features and entities that the link checks report (feature_unlinked, object_never_read,
 * object_never_written) are returned in `unlinked`, never as free nodes (R4). Output order is stable (R5).
 *
 * Projects are isolated (PRODUCTCREATOR-83, catalog.project.isolate R4): every reference resolves within the
 * project of the referring entry, and an id that several open projects define gets one node per project — the
 * node id carries the project (`feature:<projectId>|<id>`), the label names the project, `project` carries its
 * id. Ids that only one project defines keep their plain node ids, so the diagrams of one project (the spec,
 * a scope) are unchanged.
 */
import { kindOf, type Lifecycle } from '../types';
import { validateModel, type CatalogModel, type ModelEntry, type ValidationIssue } from '../validation/model';
import { compareEn } from '../utils/sort';

export type DiagramMode = 'events' | 'data' | 'calls';
export const DIAGRAM_MODES: readonly DiagramMode[] = ['events', 'data', 'calls'];

export type DiagramNodeKind = 'feature' | 'workflow' | 'system' | 'service' | 'stage' | 'object' | 'hub' | 'event';
/** work: a stage → the feature, workflow or system that does its work */
export type DiagramEdgeKind = 'event' | 'write' | 'read' | 'calls' | 'step' | 'next' | 'work';

export interface DiagramIssue {
  code: string;
  severity: ValidationIssue['severity'];
  message: string;
}

export interface DiagramNode {
  /** `<kind>:<id>`, e.g. feature:app.error.report, system:glitchtip, stage:app.error_lifecycle/ST1; an id that
   *  several open projects define is `feature:<projectId>|<id>` (PRODUCTCREATOR-83) */
  id: string;
  kind: DiagramNodeKind;
  /** The id of the entry itself (feature id, object id, system id, component slug, event name, stage id) */
  ref: string;
  label: string;
  lifecycle?: Lifecycle;
  bounded_context?: string;
  /** Component id the entry belongs to */
  component?: string;
  /** Project of the entry, when its id is defined by more than one open project (PRODUCTCREATOR-83) */
  project?: string;
  /** Stage: its stream; the stages of a stream form its lanes in `order` */
  stream?: string;
  order?: number;
  /** Stage: features, workflows and performers; entity: the value objects it holds */
  members?: string[];
  /** Hub: how many features use the folded object */
  count?: number;
  /** Event node: nobody emits it (consumed only) or nobody consumes it (emitted only) */
  dangling?: 'no_emitter' | 'no_consumer';
  issues: DiagramIssue[];
}

export interface DiagramEdge {
  source: string;
  target: string;
  kind: DiagramEdgeKind;
  /** Event name, workflow key, or '' */
  label: string;
}

export interface UnlinkedEntry {
  kind: 'feature' | 'business_object';
  id: string;
  name: string;
  code: 'feature_unlinked' | 'object_never_read' | 'object_never_written';
  message: string;
  component?: string;
}

export interface Diagram {
  mode: DiagramMode;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** Planning gaps of the shown scope; these features are not drawn in any mode */
  unlinked: UnlinkedEntry[];
  /** Live features of the scope that this mode does not draw (no link of this mode, or unlinked) */
  notShown: number;
}

export interface DiagramOptions {
  bounded_context?: string;
  /** Component id */
  component?: string;
  /** Component ids of one project (a spec): entries, services, systems and streams of these components only */
  components?: string[];
  /** events mode: one stream — its stages, what is wired to them and the features of its stages */
  stream?: string;
  lifecycle?: Lifecycle;
  /** Node id (`feature:<id>`, `object:<id>`, ...): the node and its direct neighbours only */
  focus?: string;
  /** data mode: an object used by more features than this is folded (default 6) */
  hubThreshold?: number;
  /** data mode: object ids to show unfolded even when they are hubs */
  expand?: string[];
  /** Issues of the model; computed with validateModel when not given */
  issues?: ValidationIssue[];
}

const LINK_CODES = new Set(['feature_unlinked', 'object_never_read', 'object_never_written']);

/** Project namespace of an entry: its project ('' when the catalog belongs to no open project) */
const rawNsOf = (e: ModelEntry<unknown>): string => e.project ?? '';

export function buildDiagram(model: CatalogModel, mode: DiagramMode, options: DiagramOptions = {}): Diagram {
  const issues = options.issues ?? validateModel(model);
  const issuesOf = new Map<string, DiagramIssue[]>();
  for (const i of issues) {
    const key = `${i.kind === 'business_object' ? 'object' : i.kind}:${i.id}`;
    issuesOf.set(key, [...(issuesOf.get(key) ?? []), { code: i.code, severity: i.severity, message: i.message }]);
  }

  const live = <T extends { lifecycle?: Lifecycle }>(e: { data: T }) => e.data.lifecycle !== 'removed';
  const scope = options.components ? new Set(options.components) : null;
  const ofScope = (component: string | undefined) => (!options.component || component === options.component) && (!scope || (component !== undefined && scope.has(component)));
  const features = model.features.filter(live);
  const inScope = (f: (typeof features)[number]) =>
    (!options.bounded_context || f.data.bounded_context === options.bounded_context) &&
    ofScope(f.component) &&
    (!options.lifecycle || f.data.lifecycle === options.lifecycle);
  const scoped = features.filter(inScope);

  // The project namespace of an entry (PRODUCTCREATOR-83). A model in which no entry carries a project (a
  // hand-built model, config mode) is one namespace: everything stays unqualified, as in one project.
  const anyProject = [...model.features, ...model.objects, ...model.workflows, ...(model.streams ?? [])].some((e) => rawNsOf(e) !== '');
  const nsOf = (e: ModelEntry<unknown>): string => (anyProject ? rawNsOf(e) : '');

  // PROJECTCREATOR-83: ids that several open projects define are drawn once per project. Shared is computed
  // over the shown scope, so the diagram of one project keeps the plain node ids.
  const componentProjects = new Map<string, string>();
  for (const p of model.context?.projects ?? []) for (const c of p.components) componentProjects.set(c.id, p.id);
  const projectName = new Map<string, string>((model.context?.projects ?? []).map((p) => [p.id, p.name]));
  const sharedIds = <T>(entries: ModelEntry<T>[], idOf: (e: ModelEntry<T>) => string): Set<string> => {
    const namespaces = new Map<string, Set<string>>();
    for (const e of entries) namespaces.set(idOf(e), (namespaces.get(idOf(e)) ?? new Set()).add(nsOf(e)));
    return new Set([...namespaces].filter(([, set]) => set.size > 1).map(([id]) => id));
  };
  const sharedFeatures = sharedIds(scoped, (e) => e.data.id);
  const sharedObjects = sharedIds(model.objects.filter(live).filter((e) => ofScope(e.component)), (e) => e.data.id);
  const sharedWorkflows = sharedIds(model.workflows.filter(live).filter((e) => ofScope(e.component)), (e) => e.data.workflow);
  const sharedStreams = sharedIds((model.streams ?? []).filter(live).filter((e) => ofScope(e.component)), (e) => e.data.stream);
  /** The map key of an entry of project `n`: qualified only when the id is defined by several projects */
  const keyOf = (shared: Set<string>, n: string, id: string): string => (shared.has(id) ? `${n}|${id}` : id);
  const fkey = (n: string, id: string) => keyOf(sharedFeatures, n, id);
  const okey = (n: string, id: string) => keyOf(sharedObjects, n, id);
  const wkey = (n: string, id: string) => keyOf(sharedWorkflows, n, id);
  const skey = (n: string, id: string) => keyOf(sharedStreams, n, id);
  /** The label names the project when the id is defined by several projects (R4) */
  const labelOf = (shared: Set<string>, n: string, id: string, label: string): string =>
    shared.has(id) ? `${label} · ${projectName.get(n) ?? n}` : label;
  const projectOf = (shared: Set<string>, n: string, id: string): string | undefined =>
    shared.has(id) ? n || undefined : undefined;

  const featureByKey = new Map<string, (typeof features)[number]>();
  for (const f of features) featureByKey.set(fkey(nsOf(f), f.data.id), f);
  /** The feature an entry of project `n` refers to: its own project's entry */
  const featureOf = (n: string, id: string) => featureByKey.get(fkey(n, id)) ?? featureByKey.get(id);

  const unlinked: UnlinkedEntry[] = [];
  const unlinkedFeatures = new Set<string>();
  for (const i of issues) {
    if (!LINK_CODES.has(i.code)) continue;
    // the project of the entry the check names (design checks carry its component)
    const issueNs = (i.component && componentProjects.get(i.component)) ?? '';
    if (i.kind === 'feature') {
      const key = fkey(issueNs, i.id);
      const f = featureByKey.get(key);
      if (!f || !inScope(f)) continue;
      unlinkedFeatures.add(key);
      unlinked.push({ kind: 'feature', id: i.id, name: f.data.name ?? i.id, code: i.code as UnlinkedEntry['code'], message: i.message, component: i.component });
    } else if (i.kind === 'business_object') {
      const o = model.objects.find((e) => e.data.id === i.id && nsOf(e) === issueNs) ?? model.objects.find((e) => e.data.id === i.id);
      if (!o || !ofScope(o.component)) continue;
      unlinked.push({ kind: 'business_object', id: i.id, name: o.data.name ?? i.id, code: i.code as UnlinkedEntry['code'], message: i.message, component: i.component });
    }
  }

  const nodes = new Map<string, DiagramNode>();
  const edges = new Map<string, DiagramEdge>();
  const node = (n: Omit<DiagramNode, 'issues'>) => {
    if (!nodes.has(n.id)) nodes.set(n.id, { ...n, issues: issuesOf.get(n.id) ?? [] });
    return n.id;
  };
  const edge = (e: DiagramEdge) => {
    if (e.source === e.target) return;
    edges.set(`${e.kind}|${e.source}|${e.target}|${e.label}`, e);
  };
  type NodeSpec = Omit<DiagramNode, 'issues'>;
  const featureSpec = (n: string, id: string): NodeSpec | null => {
    const f = featureOf(n, id);
    if (!f || !inScope(f) || unlinkedFeatures.has(fkey(nsOf(f), f.data.id))) return null;
    return {
      id: `feature:${fkey(n, id)}`,
      kind: 'feature',
      ref: f.data.id,
      label: labelOf(sharedFeatures, nsOf(f), f.data.id, f.data.name || f.data.id),
      lifecycle: f.data.lifecycle,
      bounded_context: f.data.bounded_context,
      component: f.component,
      project: projectOf(sharedFeatures, nsOf(f), f.data.id),
    };
  };
  const featureNode = (n: string, id: string) => {
    const spec = featureSpec(n, id);
    return spec ? node(spec) : null;
  };
  const workflowSpec = (n: string, w: (typeof model.workflows)[number]): NodeSpec => ({
    id: `workflow:${wkey(n, w.data.workflow)}`,
    kind: 'workflow',
    ref: w.data.workflow,
    label: labelOf(sharedWorkflows, n, w.data.workflow, w.data.name || w.data.workflow),
    lifecycle: w.data.lifecycle,
    component: w.component,
    project: projectOf(sharedWorkflows, n, w.data.workflow),
  });

  if (mode === 'events') buildEvents();
  else if (mode === 'data') buildData();
  else buildCalls();

  function buildEvents() {
    // ends are specs: a node is created only together with an edge, so nothing floats free.
    // Ends of one project are wired to each other (PRODUCTCREATOR-83): ends carry the project of their entry.
    type End = () => NodeSpec | null;
    const emitters = new Map<string, End[]>();
    const consumers = new Map<string, End[]>();
    const push = (map: Map<string, End[]>, wireKey: string, end: End) => map.set(wireKey, [...(map.get(wireKey) ?? []), end]);
    for (const f of features) {
      const n = nsOf(f);
      for (const ev of f.data.emits ?? []) push(emitters, `${n}|${ev}`, () => featureSpec(n, f.data.id));
      for (const ev of f.data.consumes ?? []) push(consumers, `${n}|${ev}`, () => featureSpec(n, f.data.id));
    }
    for (const w of model.workflows.filter(live)) {
      const n = nsOf(w);
      for (const ev of w.data.emits ?? []) push(emitters, `${n}|${ev}`, () => workflowSpec(n, w));
    }
    for (const project of model.context?.projects ?? []) {
      if (scope && !project.components.some((c) => scope.has(c.id))) continue;
      // services and systems sit in the namespace of their project's catalog entries (PRODUCTCREATOR-83)
      const n = anyProject ? project.id : '';
      for (const c of project.components) {
        if (c.kind === 'library' || !ofScope(c.id)) continue;
        for (const ev of c.emits ?? []) push(emitters, `${n}|${ev}`, () => ({ id: `service:${c.slug}`, kind: 'service', ref: c.slug, label: c.name, component: c.id }));
      }
      for (const s of project.systems ?? []) {
        const sys = (): NodeSpec => ({ id: `system:${s.id}`, kind: 'system', ref: s.id, label: s.name });
        for (const ev of s.emits ?? []) push(emitters, `${n}|${ev}`, sys);
        for (const ev of s.consumes ?? []) push(consumers, `${n}|${ev}`, sys);
      }
    }
    const streams = (model.streams ?? []).filter(live);
    for (const st of streams) {
      if (!ofScope(st.component) || (options.stream && st.data.stream !== options.stream)) continue;
      const n = nsOf(st);
      const stages = st.data.stages ?? [];
      stages.forEach((stage, i) => {
        const stageSpec = (): NodeSpec => ({
          id: `stage:${skey(n, st.data.stream)}/${stage.id}`,
          kind: 'stage',
          ref: stage.id,
          label: stage.name,
          stream: st.data.stream,
          order: i,
          lifecycle: st.data.lifecycle,
          component: st.component,
          members: [...(stage.features ?? []), ...(stage.workflows ?? []), ...(stage.performed_by ?? [])],
        });
        for (const ev of stage.entry_events ?? []) push(consumers, `${n}|${ev}`, stageSpec);
        // an exit event ends the stage: counted as consumed (like the check), drawn by the `next` edge
        for (const ev of stage.exit_events ?? []) if (!consumers.has(`${n}|${ev}`)) consumers.set(`${n}|${ev}`, []);
        // the lanes of a stream are drawn even before anything is wired to them
        const stageId = node(stageSpec());
        for (const id of stage.features ?? []) {
          const f = featureNode(n, id);
          if (f) edge({ source: stageId, target: f, kind: 'work', label: '' });
        }
        for (const id of stage.workflows ?? []) {
          const w = model.workflows.find((x) => x.data.workflow === id && nsOf(x) === n && live(x));
          if (w) edge({ source: stageId, target: node(workflowSpec(n, w)), kind: 'work', label: '' });
        }
        const systems = new Map((model.context?.projects ?? []).flatMap((p) => (p.systems ?? []).map((x) => [x.id, x] as const)));
        for (const id of stage.performed_by ?? []) {
          const x = systems.get(id);
          if (x) edge({ source: stageId, target: node({ id: `system:${x.id}`, kind: 'system', ref: x.id, label: x.name }), kind: 'work', label: '' });
        }
        if (i > 0) edge({ source: `stage:${skey(n, st.data.stream)}/${stages[i - 1].id}`, target: `stage:${skey(n, st.data.stream)}/${stage.id}`, kind: 'next', label: (stages[i - 1].exit_events ?? []).filter((ev) => (stage.entry_events ?? []).includes(ev)).join(', ') });
      });
    }
    // ends of one project are wired to each other; an end nobody provides is a dangling event node of that project
    for (const wireKey of [...new Set([...emitters.keys(), ...consumers.keys()])].sort()) {
      const ev = wireKey.slice(wireKey.indexOf('|') + 1);
      const n = wireKey.slice(0, wireKey.indexOf('|'));
      const from = (emitters.get(wireKey) ?? []).map((end) => end()).filter((x): x is NodeSpec => x !== null);
      const to = (consumers.get(wireKey) ?? []).map((end) => end()).filter((x): x is NodeSpec => x !== null);
      const link = (s: NodeSpec, t: NodeSpec) => edge({ source: node(s), target: node(t), kind: 'event', label: ev });
      // an event of no open project keeps its plain node id (PRODUCTCREATOR-83: only shared ids are qualified)
      const eventId = `event:${n ? `${n}|${ev}` : ev}`;
      if (!emitters.has(wireKey)) to.forEach((t) => link({ id: eventId, kind: 'event', ref: ev, label: ev, dangling: 'no_emitter' }, t));
      else if (!consumers.has(wireKey)) from.forEach((f) => link(f, { id: eventId, kind: 'event', ref: ev, label: ev, dangling: 'no_consumer' }));
      else for (const f of from) for (const t of to) link(f, t);
    }
  }

  function buildData() {
    const threshold = options.hubThreshold ?? 6;
    const objects = model.objects.filter(live);
    const objectByKey = new Map<string, (typeof objects)[number]>();
    for (const o of objects) objectByKey.set(okey(nsOf(o), o.data.id), o);
    const objectOf = (n: string, id: string) => objectByKey.get(okey(n, id)) ?? objectByKey.get(id);
    const users = new Map<string, Set<string>>();
    for (const f of scoped) {
      const n = nsOf(f);
      for (const ref of f.data.objects ?? []) users.set(okey(n, ref.id), (users.get(okey(n, ref.id)) ?? new Set()).add(fkey(n, f.data.id)));
    }
    const focusObject = options.focus?.startsWith('object:') || options.focus?.startsWith('hub:') ? options.focus.slice(options.focus.indexOf(':') + 1) : undefined;
    for (const f of [...scoped].sort((a, b) => compareEn(a.data.id, b.data.id))) {
      const n = nsOf(f);
      for (const ref of f.data.objects ?? []) {
        const o = objectOf(n, ref.id);
        if (!o || kindOf(o.data) === 'value' || !ofScope(o.component)) continue;
        const on = nsOf(o);
        const oidKey = okey(on, o.data.id);
        const count = users.get(oidKey)?.size ?? 0;
        const folded = count > threshold && !(options.expand ?? []).includes(ref.id) && !(options.expand ?? []).includes(oidKey) && focusObject !== oidKey;
        if (folded) {
          node({ id: `hub:${oidKey}`, kind: 'hub', ref: o.data.id, label: labelOf(sharedObjects, on, o.data.id, o.data.name || o.data.id), lifecycle: o.data.lifecycle, component: o.component, count, project: projectOf(sharedObjects, on, o.data.id) });
          continue;
        }
        const fid = featureNode(n, f.data.id);
        if (!fid) continue;
        const values = (o.data.fields ?? [])
          .map((field) => objectOf(on, String(field.type ?? '').replace(/\[\]$|\?$/g, '')))
          .filter((v): v is NonNullable<typeof v> => v !== undefined && kindOf(v.data) === 'value')
          .map((v) => v.data.id);
        const oid = node({ id: `object:${oidKey}`, kind: 'object', ref: o.data.id, label: labelOf(sharedObjects, on, o.data.id, o.data.name || o.data.id), lifecycle: o.data.lifecycle, component: o.component, project: projectOf(sharedObjects, on, o.data.id), ...(values.length ? { members: [...new Set(values)].sort() } : {}) });
        if (ref.access === 'write') edge({ source: fid, target: oid, kind: 'write', label: '' });
        else edge({ source: oid, target: fid, kind: 'read', label: '' });
      }
    }
  }

  function buildCalls() {
    for (const f of scoped) {
      const n = nsOf(f);
      for (const target of f.data.calls ?? []) {
        const s = featureNode(n, f.data.id);
        const t = featureNode(n, target);
        if (s && t) edge({ source: s, target: t, kind: 'calls', label: '' });
      }
    }
    for (const w of model.workflows.filter(live)) {
      const n = nsOf(w);
      const steps = w.data.steps ?? [];
      for (let i = 1; i < steps.length; i++) {
        const s = featureNode(n, steps[i - 1]);
        const t = featureNode(n, steps[i]);
        if (s && t) edge({ source: s, target: t, kind: 'step', label: labelOf(sharedWorkflows, n, w.data.workflow, w.data.workflow) });
      }
    }
  }

  let nodeList = [...nodes.values()];
  let edgeList = [...edges.values()];
  if (mode === 'events' && options.stream) {
    // one stream: its stages, the ends wired to them, and the features of its stages with their own events
    const stages = new Set(nodeList.filter((n) => n.kind === 'stage' && n.stream === options.stream).map((n) => n.id));
    // the project of the stream gives the keys of its member features (PRODUCTCREATOR-83)
    const st = (model.streams ?? []).find((s) => s.data.stream === options.stream);
    const streamNs = st ? nsOf(st) : '';
    const members = new Set(
      nodeList.filter((x) => stages.has(x.id)).flatMap((x) => (x.members ?? []).map((m) => `feature:${fkey(streamNs, m)}`)),
    );
    const keep = new Set([...stages, ...members]);
    for (const e of edgeList) if (stages.has(e.source) || stages.has(e.target) || members.has(e.source) || members.has(e.target)) [e.source, e.target].forEach((id) => keep.add(id));
    nodeList = nodeList.filter((n) => keep.has(n.id));
    edgeList = edgeList.filter((e) => keep.has(e.source) && keep.has(e.target));
  }
  if (options.focus && nodes.has(options.focus)) {
    const keep = new Set([options.focus]);
    for (const e of edgeList) {
      if (e.source === options.focus) keep.add(e.target);
      if (e.target === options.focus) keep.add(e.source);
    }
    nodeList = nodeList.filter((n) => keep.has(n.id));
    edgeList = edgeList.filter((e) => keep.has(e.source) && keep.has(e.target));
  }
  nodeList.sort((a, b) => compareEn(a.id, b.id));
  edgeList.sort((a, b) => compareEn(`${a.kind}|${a.source}|${a.target}|${a.label}`, `${b.kind}|${b.source}|${b.target}|${b.label}`));
  unlinked.sort((a, b) => compareEn(`${a.kind}|${a.id}|${a.code}`, `${b.kind}|${b.id}|${b.code}`));
  const drawn = new Set(nodeList.filter((n) => n.kind === 'feature').map((n) => n.ref));
  return { mode, nodes: nodeList, edges: edgeList, unlinked, notShown: scoped.filter((f) => !drawn.has(f.data.id)).length };
}
