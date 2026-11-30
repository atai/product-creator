import type { ProjectModel } from '../project/model';
import type { BusinessObject, Change, Feature, Stream, Workflow } from '../types';
import { isLive } from '../change/model';
import { referencedType, typeKey, type CatalogModel } from '../validation/model';
import { compareEn } from '../utils/sort';

/**
 * Scope of a spec or a document (PRODUCTCREATOR-38, spec.scope.select): a part of the product selected by components,
 * tickets, lifecycles or features. A value matches any item of its filter; all filters must match. The context of the
 * selected entries is included, their dependencies outside are only named.
 */
export interface ScopeFilter {
  /** Component slugs */
  components?: string[];
  /** Ticket keys */
  tickets?: string[];
  lifecycles?: string[];
  /** Feature ids */
  features?: string[];
}

/** A scope saved in spec.scopes of product-creator.yml */
export interface SavedScope extends ScopeFilter {
  id: string;
  name: string;
  i18n?: Record<string, unknown>;
}

export const SCOPE_LIFECYCLES = ['draft', 'approved', 'implemented', 'deprecated'] as const;
export const FILTER_KEYS = ['components', 'tickets', 'lifecycles', 'features'] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

export interface ScopeProblem {
  code: 'unknown_component' | 'unknown_feature' | 'unknown_lifecycle' | 'no_match' | 'empty_scope' | 'unknown_scope';
  filter?: FilterKey;
  value?: string;
  message: string;
}

export interface ScopeRef {
  /** Id of a saved scope */
  scope?: string;
  filter?: ScopeFilter;
}

export interface OutsideFeature {
  id: string;
  name: string;
}

/** What `selectScope` found; `errors` empty means a spec can be built */
export interface ScopeSelection {
  /** Id of the saved scope, absent for a filter */
  id?: string;
  /** Name of the scope (the name of a filter is its folder name) */
  name: string;
  filter: ScopeFilter;
  features: Set<string>;
  objects: Set<string>;
  workflows: Set<string>;
  streams: Set<string>;
  /** Selected by the filter itself (not only context) */
  selectedObjects: Set<string>;
  selectedWorkflows: Set<string>;
  selectedStreams: Set<string>;
  /** Entries of live changes in the scope as `<kind>:<id>` */
  proposed: Set<string>;
  /** Changes with at least one entry of the scope */
  changes: Set<string>;
  goals: Set<string>;
  actors: Set<string>;
  systems: Set<string>;
  /** Features outside that the selected ones call or are called by */
  outside: OutsideFeature[];
  /** Ids of the features outside the scope the spec names (steps of shared workflows, stages of streams, neighbours) */
  outsideIds: Set<string>;
  errors: ScopeProblem[];
  warnings: ScopeProblem[];
}

const norm = (list: string[] | undefined) => [...new Set((list ?? []).map((s) => s.trim()).filter(Boolean))].sort(compareEn);

/** The filter in its canonical form: lists sorted, empty ones dropped */
export function normalizeFilter(filter: ScopeFilter): ScopeFilter {
  const out: ScopeFilter = {};
  for (const key of FILTER_KEYS) {
    const list = norm(filter[key]);
    if (list.length) out[key] = list;
  }
  return out;
}

/** Folder name of a filter in `<output>/scopes/_<name>`: readable, safe on every system, the same in any order */
export function filterFolderName(filter: ScopeFilter): string {
  const f = normalizeFilter(filter);
  const part = (key: FilterKey, short: string) => (f[key] ? [`${short}-${f[key]?.map((v) => v.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')).join('+')}`] : []);
  const name = [...part('components', 'component'), ...part('tickets', 'tickets'), ...part('lifecycles', 'lifecycle'), ...part('features', 'feature')].join('_').slice(0, 80).replace(/[. ]+$/, '');
  return `_${name || 'all'}`;
}

/** Readable name of a filter: `components: web; tickets: A, B` */
export function describeFilter(filter: ScopeFilter): string {
  const f = normalizeFilter(filter);
  return FILTER_KEYS.filter((k) => f[k]).map((k) => `${k}: ${f[k]?.join(', ')}`).join('; ');
}

export const isFilterEmpty = (filter: ScopeFilter) => FILTER_KEYS.every((k) => !filter[k]?.length);

/** A saved scope by id */
export function savedScope(project: ProjectModel, id: string): SavedScope | undefined {
  return project.spec?.scopes?.find((s) => s.id === id);
}

/** Object ids a type names, `order.line[]` → order.line */
const typeOf = (type: string) => referencedType(type);

/** Selects the entries of a scope; `model` may hold several projects (their entries are ignored) */
export function selectScope(project: ProjectModel, model: CatalogModel, ref: ScopeRef, probing = false): ScopeSelection {
  const saved = ref.scope ? savedScope(project, ref.scope) : undefined;
  const filter = normalizeFilter(saved ?? ref.filter ?? {});
  const result: ScopeSelection = {
    ...(saved ? { id: saved.id } : {}),
    name: saved?.name ?? describeFilter(filter),
    filter,
    features: new Set(),
    objects: new Set(),
    workflows: new Set(),
    streams: new Set(),
    selectedObjects: new Set(),
    selectedWorkflows: new Set(),
    selectedStreams: new Set(),
    proposed: new Set(),
    changes: new Set(),
    goals: new Set(),
    actors: new Set(),
    systems: new Set(),
    outside: [],
    outsideIds: new Set(),
    errors: [],
    warnings: [],
  };
  if (ref.scope && !saved) {
    result.errors.push({ code: 'unknown_scope', value: ref.scope, message: `Unknown scope "${ref.scope}"; saved scopes: ${(project.spec?.scopes ?? []).map((s) => s.id).join(', ') || 'none'}` });
    return result;
  }
  const slugOf = new Map(project.components.map((c) => [c.id, c.slug]));
  const mine = <T>(entries: { data: T; component?: string }[]) => entries.filter((e) => e.component && slugOf.has(e.component)).map((e) => ({ data: e.data, slug: slugOf.get(e.component as string) as string }));
  const features = mine<Feature>(model.features).filter((e) => e.data.lifecycle !== 'removed');
  const objects = mine<BusinessObject>(model.objects).filter((e) => e.data.lifecycle !== 'removed');
  const workflows = mine<Workflow>(model.workflows).filter((e) => e.data.lifecycle !== 'removed');
  const streams = mine<Stream>(model.streams ?? []).filter((e) => e.data.lifecycle !== 'removed');
  const changes = mine<Change>(model.changes ?? []).filter((e) => isLive(e.data));

  // unknown values are refused and named
  for (const slug of filter.components ?? []) if (![...slugOf.values()].includes(slug)) result.errors.push({ code: 'unknown_component', filter: 'components', value: slug, message: `Unknown component "${slug}"; components: ${[...slugOf.values()].join(', ')}` });
  const featureIds = new Set(features.map((f) => f.data.id));
  for (const id of filter.features ?? []) if (!featureIds.has(id)) result.errors.push({ code: 'unknown_feature', filter: 'features', value: id, message: `Unknown feature "${id}"` });
  for (const l of filter.lifecycles ?? []) if (!(SCOPE_LIFECYCLES as readonly string[]).includes(l)) result.errors.push({ code: 'unknown_lifecycle', filter: 'lifecycles', value: l, message: `Unknown lifecycle "${l}"; one of ${SCOPE_LIFECYCLES.join(', ')}` });
  if (result.errors.length) return result;

  // entries a live change of one of the tickets proposes
  const tickets = new Set(filter.tickets ?? []);
  const liveByTicket = changes.filter((c) => c.data.tickets?.some((t) => tickets.has(t)) || tickets.has(c.data.change));
  const proposedByTicket = new Set(liveByTicket.flatMap((c) => c.data.entries.map((e) => `${e.kind}:${e.id}`)));

  const has = (key: FilterKey) => (filter[key]?.length ?? 0) > 0;
  const matches = (kind: string, id: string, data: { lifecycle?: string; tickets?: string[] }, slug: string): boolean => {
    if (has('features') && (kind !== 'feature' || !filter.features?.includes(id))) return false;
    if (has('components') && !filter.components?.includes(slug)) return false;
    if (has('lifecycles') && !filter.lifecycles?.includes(String(data.lifecycle))) return false;
    if (has('tickets') && !(data.tickets?.some((t) => tickets.has(t)) || proposedByTicket.has(`${kind}:${id}`))) return false;
    return true;
  };
  const selFeatures = features.filter((e) => matches('feature', e.data.id, e.data, e.slug));
  const selObjects = objects.filter((e) => matches('business_object', e.data.id, e.data, e.slug));
  const selWorkflows = workflows.filter((e) => matches('workflow', e.data.workflow, e.data, e.slug));
  const selStreams = streams.filter((e) => matches('stream', e.data.stream, e.data, e.slug));
  for (const e of selFeatures) result.features.add(e.data.id);
  for (const e of selObjects) result.selectedObjects.add(e.data.id);
  for (const e of selWorkflows) result.selectedWorkflows.add(e.data.workflow);
  for (const e of selStreams) result.selectedStreams.add(e.data.stream);

  // proposals (live changes) in the scope: an entry of the scope, or a new entry that matches by what the change proposes
  const changeComponent = new Map((model.changes ?? []).map((c) => [c.data.change, c.component]));
  const currentOf = (kind: string, id: string) =>
    kind === 'feature' ? features.find((f) => f.data.id === id) : kind === 'business_object' ? objects.find((o) => o.data.id === id) : kind === 'workflow' ? workflows.find((w) => w.data.workflow === id) : streams.find((s) => s.data.stream === id);
  for (const c of changes) {
    for (const e of c.data.entries) {
      const current = currentOf(e.kind, e.id);
      const proposed = (e.data ?? {}) as { lifecycle?: string; tickets?: string[] };
      const slug = slugOf.get(e.component ?? changeComponent.get(c.data.change) ?? '') ?? '';
      if (current ? matches(e.kind, e.id, current.data as { lifecycle?: string; tickets?: string[] }, current.slug) : matches(e.kind, e.id, e.op === 'delete' ? {} : proposed, slug)) {
        result.proposed.add(`${e.kind}:${e.id}`);
        result.changes.add(c.data.change);
      }
    }
  }
  // a change of the ticket itself is in the scope
  for (const c of liveByTicket) result.changes.add(c.data.change);

  // context: objects of the features with their value objects at any depth, workflows and streams they are in
  const objectById = new Map(objects.map((o) => [o.data.id, o.data]));
  const objectByKey = new Map(objects.flatMap((o) => [[typeKey(o.data.id), o.data.id] as const, [typeKey(o.data.name), o.data.id] as const]));
  const addObject = (id: string) => {
    if (result.objects.has(id) || !objectById.has(id)) return;
    result.objects.add(id);
    for (const field of objectById.get(id)?.fields ?? []) {
      const ref = typeOf(field.type);
      const nested = ref ? objectByKey.get(typeKey(ref)) : undefined;
      if (nested) addObject(nested);
    }
  };
  for (const id of result.selectedObjects) addObject(id);
  for (const e of selFeatures) for (const o of e.data.objects ?? []) addObject(o.id);
  for (const w of workflows) {
    const members = [...(w.data.steps ?? []), ...Object.entries(w.data.compensations ?? {}).flat()];
    if (result.selectedWorkflows.has(w.data.workflow) || members.some((id) => result.features.has(id))) result.workflows.add(w.data.workflow);
  }
  for (const s of streams) {
    const stageFeatures = (s.data.stages ?? []).flatMap((st) => st.features ?? []);
    const stageWorkflows = (s.data.stages ?? []).flatMap((st) => st.workflows ?? []);
    if (result.selectedStreams.has(s.data.stream) || stageFeatures.some((id) => result.features.has(id)) || stageWorkflows.some((id) => result.workflows.has(id))) result.streams.add(s.data.stream);
  }
  // features named inside whole workflows and streams, and neighbours by calls, are outside: named, not described
  const nameOf = new Map(features.map((f) => [f.data.id, f.data.name]));
  const outside = new Set<string>();
  for (const w of workflows) if (result.workflows.has(w.data.workflow)) for (const id of [...(w.data.steps ?? []), ...Object.entries(w.data.compensations ?? {}).flat()]) if (!result.features.has(id)) outside.add(id);
  for (const s of streams) if (result.streams.has(s.data.stream)) for (const st of s.data.stages ?? []) for (const id of st.features ?? []) if (!result.features.has(id)) outside.add(id);
  const neighbours = new Set<string>();
  for (const f of features) {
    const calls = f.data.calls ?? [];
    if (result.features.has(f.data.id)) for (const id of calls) if (!result.features.has(id)) neighbours.add(id);
    else continue;
  }
  for (const f of features) if (!result.features.has(f.data.id) && (f.data.calls ?? []).some((id) => result.features.has(id))) neighbours.add(f.data.id);
  for (const id of neighbours) outside.add(id);
  for (const id of outside) if (nameOf.has(id)) result.outsideIds.add(id);
  result.outside = [...neighbours].filter((id) => nameOf.has(id)).sort(compareEn).map((id) => ({ id, name: nameOf.get(id) as string }));
  result.outsideIds = new Set([...result.outsideIds].sort(compareEn));

  // goals, actors and systems that are used
  const streamGoals = (id: string) => streams.find((s) => s.data.stream === id)?.data.goals ?? [];
  for (const e of selFeatures) {
    for (const g of e.data.goals ?? []) result.goals.add(g);
    for (const a of e.data.actors ?? []) result.actors.add(a);
  }
  for (const s of streams) {
    if (!result.streams.has(s.data.stream)) continue;
    for (const g of streamGoals(s.data.stream)) result.goals.add(g);
    for (const st of s.data.stages ?? []) for (const p of st.performed_by ?? []) (project.systems?.some((x) => x.id === p) ? result.systems : result.actors).add(p);
  }
  const events = new Set(selFeatures.flatMap((e) => [...(e.data.emits ?? []), ...(e.data.consumes ?? [])]));
  for (const x of project.systems ?? []) if ([...(x.emits ?? []), ...(x.consumes ?? [])].some((ev) => events.has(ev))) result.systems.add(x.id);

  // results: a ticket or lifecycle without matches is a warning, nothing at all is an error
  const total = result.features.size + result.selectedObjects.size + result.selectedWorkflows.size + result.selectedStreams.size + result.proposed.size;
  if (!probing) {
    // a value that selects nothing together with the other filters is a warning
    for (const key of ['tickets', 'lifecycles'] as const) {
      for (const v of filter[key] ?? []) {
        const probe = selectScope(project, model, { filter: { ...filter, [key]: [v] } }, true);
        if (!probe.errors.length) continue;
        result.warnings.push({ code: 'no_match', filter: key, value: v, message: key === 'tickets' ? `Ticket "${v}" has no matching entries` : `No entry has the lifecycle "${v}"` });
      }
    }
  }
  if (!total) result.errors.push({ code: 'empty_scope', message: 'The scope selects nothing: check the filters' });
  return result;
}
