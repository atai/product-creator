/**
 * The feature matrix (PRODUCTCREATOR-65, catalog.matrix.build): bounded context → entity → action → features, built from
 * the model. Features that are only planned in a live change (draft or approved) are in it too, marked `new` or
 * `removed` with the id of their change. A cell exists only when it has a feature. The summary counts the features per
 * action and names the entities that are in several contexts; it judges nothing.
 */
import type { Change, Feature } from '../types';
import { isLive } from '../change/model';
import { compareEn } from '../utils/sort';

export interface MatrixFeature {
  id: string;
  name: string;
  /** Set only for a feature that exists in a live change but not (yet) in the catalog (`new`) or is removed by it (`removed`) */
  planned?: 'new' | 'removed';
  /** The live change that plans it */
  change?: string;
  /** Project of the feature, when the same id is defined by more than one open project (PRODUCTCREATOR-83, R4) */
  project?: string;
  /** The name of that project, for the row label */
  projectName?: string;
}

export interface MatrixAction {
  action: string;
  features: MatrixFeature[];
}

export interface MatrixEntity {
  entity: string;
  actions: MatrixAction[];
}

export interface MatrixContext {
  context: string;
  entities: MatrixEntity[];
}

export interface MatrixSummary {
  /** Features per action over the matrix returned, by action name */
  actions: { action: string; features: number }[];
  /** Entities that are in more than one context (over all contexts, also when the matrix is of one) */
  shared_entities: { entity: string; contexts: string[] }[];
}

export interface FeatureMatrix {
  contexts: MatrixContext[];
  summary: MatrixSummary;
}

export interface MatrixOptions {
  /** Only this bounded context */
  context?: string;
  /** Only existing features with these ids (the catalog of a component); features planned as new stay */
  only?: Set<string>;
  /** The project of the scope: rows of the other projects stay out, also with the same id (PRODUCTCREATOR-83) */
  onlyProject?: string;
  /** The project of a feature; rows are attributed to it when the id is defined by more than one project */
  projectOf?: (f: Feature) => { id: string; name?: string } | undefined;
}

interface Placed {
  context: string;
  entity: string;
  action: string;
  feature: MatrixFeature;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** The matrix of the features and of the live changes; unknown context: `contexts` is empty */
export function buildMatrix(features: Feature[], changes: Change[], options: MatrixOptions = {}): FeatureMatrix {
  const byId = new Map(features.map((f) => [f.id, f]));
  const placed: Placed[] = [];
  const marks = new Map<string, { planned: 'new' | 'removed'; change: string }>();
  const planned: Placed[] = [];

  for (const change of changes.filter(isLive).sort((a, b) => compareEn(a.change, b.change))) {
    for (const entry of change.entries) {
      if (entry.kind !== 'feature') continue;
      const existing = byId.get(entry.id);
      if (entry.op === 'delete') {
        if (existing && !marks.has(entry.id)) marks.set(entry.id, { planned: 'removed', change: change.change });
        continue;
      }
      if (existing || marks.has(entry.id) || planned.some((p) => p.feature.id === entry.id)) continue;
      const data = entry.data ?? {};
      const [context, entity, action] = [text(data.bounded_context), text(data.entity), text(data.action)];
      if (!context || !entity || !action) continue;
      planned.push({ context, entity, action, feature: { id: entry.id, name: text(data.name) ?? entry.id, planned: 'new', change: change.change } });
    }
  }

  // the ids that more than one project defines get their project on the row (PRODUCTCREATOR-83, R4)
  const projectOf = (f: Feature): { id: string; name?: string } | undefined => {
    const project = options.projectOf?.(f);
    if (!project) return undefined;
    if (options.onlyProject !== undefined && project.id !== options.onlyProject) return undefined;
    return project;
  };
  const projectsOfId = new Map<string, Set<string>>();
  if (options.projectOf) {
    for (const f of features) {
      if (options.only && !options.only.has(f.id)) continue;
      const project = options.projectOf(f);
      if (project) projectsOfId.set(f.id, (projectsOfId.get(f.id) ?? new Set()).add(project.id));
    }
  }
  const shared = (id: string) => (projectsOfId.get(id)?.size ?? 0) > 1;

  for (const f of features) {
    if (options.only && !options.only.has(f.id)) continue;
    const project = projectOf(f);
    if (options.onlyProject !== undefined && (project?.id ?? '') !== options.onlyProject) continue;
    const mark = marks.get(f.id);
    const attributed = project && shared(f.id) ? { project: project.id, ...(project.name ? { projectName: project.name } : {}) } : {};
    placed.push({ context: f.bounded_context, entity: f.entity, action: f.action, feature: { id: f.id, name: f.name, ...attributed, ...(mark ?? {}) } });
  }
  placed.push(...planned);

  // shared entities are named over all contexts
  const contextsOf = new Map<string, Set<string>>();
  for (const p of placed) contextsOf.set(p.entity, (contextsOf.get(p.entity) ?? new Set()).add(p.context));
  const shared_entities = [...contextsOf]
    .filter(([, contexts]) => contexts.size > 1)
    .map(([entity, contexts]) => ({ entity, contexts: [...contexts].sort(compareEn) }))
    .sort((a, b) => compareEn(a.entity, b.entity));

  const shown = options.context ? placed.filter((p) => p.context === options.context) : placed;
  const tree = new Map<string, Map<string, Map<string, MatrixFeature[]>>>();
  for (const p of shown) {
    const entities = tree.get(p.context) ?? new Map<string, Map<string, MatrixFeature[]>>();
    const actions = entities.get(p.entity) ?? new Map<string, MatrixFeature[]>();
    actions.set(p.action, [...(actions.get(p.action) ?? []), p.feature]);
    entities.set(p.entity, actions);
    tree.set(p.context, entities);
  }
  const sorted = <T>(map: Map<string, T>): [string, T][] => [...map].sort(([a], [b]) => compareEn(a, b));
  const contexts: MatrixContext[] = sorted(tree).map(([context, entities]) => ({
    context,
    entities: sorted(entities).map(([entity, actions]) => ({
      entity,
      actions: sorted(actions).map(([action, list]) => ({ action, features: list.sort((a, b) => compareEn(a.id, b.id)) })),
    })),
  }));

  const perAction = new Map<string, number>();
  for (const p of shown) perAction.set(p.action, (perAction.get(p.action) ?? 0) + 1);
  const actions = sorted(perAction).map(([action, count]) => ({ action, features: count }));
  return { contexts, summary: { actions, shared_entities } };
}
