import * as path from 'path';
import type { ProjectModel, ProductContext } from '../project/model';
import { primaryLanguage } from '../project/model';
import { localize } from '../i18n';
import { catalogSchemas } from '../validation/schemas';
import productSchema from '../../schema/product.schema.json';
import type { BusinessObject, Change, ChangeEntryKind, Feature, Stream, Workflow } from '../types';
import { changeSchema } from '../validation/schemas';
import { currentEntry, currentModel, entryFingerprint, isLive } from '../change/model';
import { entryDiff, type EntryDiff } from '../change/diff';
import { validateModel, type CatalogModel, type ValidationIssue } from '../validation/model';
import { buildDiagram, type Diagram } from '../diagram/build';
import { buildWorkPackage, type WorkPackage } from './work';
import { readScreensResult, screenFile, screensDir, SCREENS_DIR } from '../screens/index';
import * as fs from 'fs';
import type { FeatureScreen } from '../types';

/**
 * The spec of a project as data (PRODUCTCREATOR-35): one model, rendered as the human view (human.ts) and the
 * agent bundle (agent.ts). Validation issues are part of it, next to the entries they belong to: a model with
 * problems never yields a clean-looking spec. Removed entries are left out.
 */
export interface SpecComponent {
  id: string;
  slug: string;
  name: string;
  kind: 'service' | 'library';
  /** Runtime events of the running component (PRODUCTCREATOR-43) */
  emits?: string[];
}

export interface SpecEntry<T> {
  data: T;
  component: SpecComponent;
  issues: ValidationIssue[];
}

/** A declared screenshot and its image (PRODUCTCREATOR-36) */
export interface SpecScreen {
  screen: FeatureScreen;
  /** Path relative to the spec output folder (screens/<feature>/<id>.png) */
  file: string;
  exists: boolean;
  /** Error of the last capture */
  error?: string;
}

export interface SpecFeature extends SpecEntry<Feature> {
  /** Goals the feature serves: its own, then those of the streams it is a stage of (PRODUCTCREATOR-46) */
  goals: string[];
  screens: SpecScreen[];
  /** Features of the project that call this one */
  calledBy: string[];
  /** Workflows that have this feature as a step or compensation */
  workflows: string[];
}

export interface SpecObject extends SpecEntry<BusinessObject> {
  usedBy: { id: string; access: 'read' | 'write' }[];
}

/** One entry of a pending change in the spec (PRODUCTCREATOR-44): both versions in the spec language and the difference */
export interface SpecChangeEntry {
  kind: ChangeEntryKind;
  id: string;
  op: 'upsert' | 'delete';
  /** The entry is new (no current version) */
  isNew: boolean;
  /** The entry was edited after the proposal */
  stale: boolean;
  current: Record<string, unknown> | null;
  proposed: Record<string, unknown> | null;
  diff: EntryDiff;
}

export interface SpecChange {
  data: Change;
  component: SpecComponent;
  issues: ValidationIssue[];
  entries: SpecChangeEntry[];
  /** The work package of the change: its agent chunk (PRODUCTCREATOR-62); built for the primary language only */
  work?: WorkPackage;
}

/** A goal of the product with what serves it (PRODUCTCREATOR-46); a feature in a stream counts for the stream's goals */
export interface SpecGoal {
  id: string;
  name: string;
  description?: string;
  features: string[];
  streams: string[];
}

export interface SpecModel {
  /** Goals in the spec language with the features and streams that serve them */
  goals: SpecGoal[];
  project: { id: string; slug: string; name: string; description?: string } & Omit<ProductContext, 'spec'>;
  /** Language of this spec (PRODUCTCREATOR-37) */
  language: string;
  /** Primary language of the project (its normal fields) */
  primary: string;
  /** Texts shown in the primary language because they are not translated into `language` */
  untranslated: number;
  components: SpecComponent[];
  features: SpecFeature[];
  objects: SpecObject[];
  workflows: SpecEntry<Workflow>[];
  /** Streams across stages (PRODUCTCREATOR-43) */
  streams: SpecEntry<Stream>[];
  /** Diagrams of the spec (PRODUCTCREATOR-51): events and streams of the product, data, one per stream; labels in `language` */
  diagrams: { events: Diagram; data: Diagram; streams: Record<string, Diagram> };
  /** Pending (draft and approved) changes of the project (PRODUCTCREATOR-44) */
  changes: SpecChange[];
  /** `<kind>:<id>` → ids of the pending changes that propose that entry */
  pending: Record<string, string[]>;
  /** All issues of the project's entries */
  issues: ValidationIssue[];
  counts: { errors: number; warnings: number; infos: number };
}

const byId = <T extends { data: { id?: string; workflow?: string; stream?: string } }>(a: T, b: T) =>
  String(a.data.id ?? a.data.workflow ?? a.data.stream).localeCompare(String(b.data.id ?? b.data.workflow ?? b.data.stream));

/** `model` may hold several projects (references resolve across them); the spec holds the entries of `project` */
export interface BuildOptions {
  /** Language of the spec (default: the primary language) */
  language?: string;
  /** How an untranslated text is marked in a translated spec */
  mark?: (text: string) => string;
}

export function buildSpec(project: ProjectModel, model: CatalogModel, options: BuildOptions = {}): SpecModel {
  const primary = primaryLanguage(project);
  const language = options.language ?? primary;
  let untranslated = 0;
  const tr = <T,>(data: T, schema: object): T => {
    const l = localize(data, schema, language, primary, options.mark);
    untranslated += l.untranslated;
    return l.data;
  };
  const components = new Map<string, SpecComponent>(project.components.map((c) => [c.id, { id: c.id, slug: c.slug, name: c.name, kind: c.kind, ...(c.emits?.length ? { emits: c.emits } : {}) }]));
  // issues of the project's entries; duplicate ids carry files instead of a component
  const inProject = (i: ValidationIssue) => (i.component !== undefined && components.has(i.component)) || (!!i.file && path.resolve(i.file).startsWith(path.resolve(project.root) + path.sep));
  const issues = validateModel(model).filter(inProject);

  // screenshots: image present? last capture failed? Problems are warnings of the spec, next to the feature
  let outputDir: string | null = null;
  try {
    outputDir = screensDir(project);
  } catch {
    outputDir = null;
  }
  // a translated spec uses screenshots of its language when they were captured (screenshots.perLanguage)
  const localDir = outputDir && language !== primary ? path.join(outputDir, language) : null;
  const captured = new Map(readScreensResultSafe(project).map((r) => [`${r.feature}#${r.id}`, r]));
  const screensOf = (e: { data: Feature; component: string }): SpecScreen[] =>
    (Array.isArray(e.data.screens) ? e.data.screens : []).map((screen) => {
      const file = screenFile(e.data.id, screen.id);
      const exists = outputDir ? fs.existsSync(path.join(outputDir, file)) : false;
      const localized = localDir ? fs.existsSync(path.join(localDir, file)) : false;
      const result = captured.get(`${e.data.id}#${screen.id}`);
      return { screen, file: localized ? `${SCREENS_DIR}/${language}/${file}` : `${SCREENS_DIR}/${file}`, exists: exists || localized, ...(result && !result.ok ? { error: result.error ?? 'capture failed' } : {}) };
    });
  const issuesOf = (kind: ValidationIssue['kind'], id: string) => issues.filter((i) => i.kind === kind && i.id === id);
  const mine = <T>(entries: CatalogModel['features' | 'objects' | 'workflows'] | NonNullable<CatalogModel['streams']> | NonNullable<CatalogModel['changes']>) =>
    (entries as { data: T; component?: string }[]).filter((e) => e.component && components.has(e.component)) as { data: T; component: string }[];

  const features = mine<Feature>(model.features).filter((e) => e.data.lifecycle !== 'removed');
  for (const e of features) {
    for (const s of screensOf(e)) {
      if (s.error) issues.push({ severity: 'warning', code: 'screen_failed', kind: 'feature', id: e.data.id, field: `screens.${s.screen.id}`, message: `Screenshot ${s.screen.id} "${s.screen.title}" was not captured: ${s.error}`, component: e.component });
      else if (!s.exists) issues.push({ severity: 'warning', code: 'screen_missing', kind: 'feature', id: e.data.id, field: `screens.${s.screen.id}`, message: `Screenshot ${s.screen.id} "${s.screen.title}" has no image: run the capture (product-creator spec)`, component: e.component });
    }
  }
  const objects = mine<BusinessObject>(model.objects).filter((e) => e.data.lifecycle !== 'removed');
  const workflows = mine<Workflow>(model.workflows).filter((e) => e.data.lifecycle !== 'removed');
  const streams = mine<Stream>(model.streams ?? []).filter((e) => e.data.lifecycle !== 'removed');

  const context = tr(project, productSchema);
  const localFeature = new Map(features.map((e) => [e.data.id, tr(e.data, catalogSchemas.feature)]));
  const localScreens = (e: { data: Feature; component: string }) => {
    const titles = new Map((localFeature.get(e.data.id)?.screens ?? []).map((s) => [s.id, s.title]));
    return screensOf(e).map((s) => ({ ...s, screen: { ...s.screen, title: titles.get(s.screen.id) ?? s.screen.title } }));
  };
  // goals a feature serves: its own and those of the streams whose stages name it (PRODUCTCREATOR-46)
  const goalsOfFeature = (f: Feature): string[] => [
    ...new Set([...(f.goals ?? []), ...streams.filter((st) => st.data.stages?.some((s) => s.features?.includes(f.id))).flatMap((st) => st.data.goals ?? [])]),
  ];
  const result: SpecModel = {
    goals: [],
    project: {
      id: project.id,
      slug: project.slug,
      name: project.name,
      description: context.description,
      vision: context.vision,
      goals: context.goals,
      actors: context.actors,
      systems: context.systems,
      glossary: context.glossary,
      tracker: project.tracker,
    },
    language,
    primary,
    untranslated: 0,
    components: [...components.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
    features: features
      .map((e) => ({
        data: localFeature.get(e.data.id) as Feature,
        component: components.get(e.component) as SpecComponent,
        issues: issuesOf('feature', e.data.id),
        goals: goalsOfFeature(e.data),
        screens: localScreens(e),
        calledBy: features.filter((f) => f.data.calls?.includes(e.data.id)).map((f) => f.data.id).sort(),
        workflows: workflows
          .filter((w) => w.data.steps?.includes(e.data.id) || Object.entries(w.data.compensations ?? {}).some(([step, comp]) => step === e.data.id || comp === e.data.id))
          .map((w) => w.data.workflow)
          .sort(),
      }))
      .sort((a, b) => a.data.bounded_context.localeCompare(b.data.bounded_context) || byId(a, b)),
    objects: objects
      .map((e) => ({
        data: tr(e.data, catalogSchemas.business_object),
        component: components.get(e.component) as SpecComponent,
        issues: issuesOf('business_object', e.data.id),
        usedBy: features
          .flatMap((f) => (f.data.objects ?? []).filter((o) => o.id === e.data.id).map((o) => ({ id: f.data.id, access: o.access })))
          .sort((a, b) => a.id.localeCompare(b.id)),
      }))
      .sort(byId),
    workflows: workflows.map((e) => ({ data: tr(e.data, catalogSchemas.workflow), component: components.get(e.component) as SpecComponent, issues: issuesOf('workflow', e.data.workflow) })).sort(byId),
    streams: streams.map((e) => ({ data: tr(e.data, catalogSchemas.stream), component: components.get(e.component) as SpecComponent, issues: issuesOf('stream', e.data.stream) })).sort(byId),
    diagrams: { events: emptyDiagram('events'), data: emptyDiagram('data'), streams: {} },
    changes: [],
    pending: {},
    issues,
    counts: { errors: issues.filter((i) => i.severity === 'error').length, warnings: issues.filter((i) => i.severity === 'warning').length, infos: issues.filter((i) => i.severity === 'info').length },
  };
  // pending changes (PRODUCTCREATOR-44): what each proposes, against the current entries, in this language
  const now = currentModel(model);
  for (const c of mine<Change>(model.changes ?? []).filter((e) => isLive(e.data)).sort((a, b) => a.data.change.localeCompare(b.data.change))) {
    const entries: SpecChangeEntry[] = c.data.entries.map((e) => {
      const current = currentEntry(now, e.kind, e.id);
      const schema = catalogSchemas[e.kind];
      const proposed = e.op === 'delete' || !e.data ? null : (tr(e.data, schema) as Record<string, unknown>);
      const before = current ? (tr(current.data, schema) as Record<string, unknown>) : null;
      return { kind: e.kind, id: e.id, op: e.op ?? 'upsert', isNew: !current, stale: Boolean(current && e.base && entryFingerprint(current.data) !== e.base), current: before, proposed, diff: entryDiff(before, proposed) };
    });
    for (const e of entries) (result.pending[`${e.kind}:${e.id}`] ??= []).push(c.data.change);
    result.changes.push({
      data: tr(c.data, changeSchema),
      component: components.get(c.component) as SpecComponent,
      issues: issuesOf('change', c.data.change),
      entries,
      ...(language === primary ? { work: buildWorkPackage(project, model, { change: c.data.change }) } : {}),
    });
  }
  result.untranslated = untranslated;
  result.goals = (result.project.goals ?? []).map((g) => ({
    ...g,
    features: result.features.filter((f) => f.goals.includes(g.id)).map((f) => f.data.id),
    streams: result.streams.filter((st) => st.data.goals?.includes(g.id)).map((st) => st.data.stream),
  }));

  // diagrams from the same model (catalog.diagram.build), relabelled with the names of this language
  const labels = new Map<string, string>([
    ...result.features.map((f) => [`feature:${f.data.id}`, f.data.name] as const),
    ...result.objects.flatMap((o) => [[`object:${o.data.id}`, o.data.name] as const, [`hub:${o.data.id}`, o.data.name] as const]),
    ...result.workflows.map((w) => [`workflow:${w.data.workflow}`, w.data.name ?? w.data.workflow] as const),
    ...(result.project.systems ?? []).map((x) => [`system:${x.id}`, x.name] as const),
    ...result.streams.flatMap((st) => (st.data.stages ?? []).map((stage) => [`stage:${st.data.stream}/${stage.id}`, stage.name] as const)),
  ]);
  const scope = { components: project.components.map((c) => c.id), issues };
  const relabel = (d: Diagram): Diagram => ({ ...d, nodes: d.nodes.map((n) => ({ ...n, label: labels.get(n.id) ?? n.label })) });
  result.diagrams = {
    events: relabel(buildDiagram(model, 'events', scope)),
    data: relabel(buildDiagram(model, 'data', scope)),
    streams: Object.fromEntries(result.streams.map((st) => [st.data.stream, relabel(buildDiagram(model, 'events', { ...scope, stream: st.data.stream }))])),
  };
  return result;
}

function emptyDiagram(mode: Diagram['mode']): Diagram {
  return { mode, nodes: [], edges: [], unlinked: [], notShown: 0 };
}

function readScreensResultSafe(project: ProjectModel) {
  try {
    return readScreensResult(project).screens;
  } catch {
    return [];
  }
}
