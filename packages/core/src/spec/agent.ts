import featureSchema from '../../schema/feature.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import businessObjectSchema from '../../schema/business-object.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import { forAudience } from './audience';
import type { SpecModel } from './build';

/**
 * Agent view of the spec (PRODUCTCREATOR-35): a manifest and one small JSON chunk per feature, business object,
 * workflow and stream (PRODUCTCREATOR-43) and the graph data of the diagrams (PRODUCTCREATOR-51), so an agent reads the manifest and loads only what a task needs. Fields for agents (`x-audience`
 * agent / both) only. Every chunk carries the issues of its entry.
 */
export const AGENT_FORMAT = 'product-creator.spec/1';
/** Chunks above this size are flagged in the manifest (split the feature, or shorten it) */
export const CHUNK_BUDGET_BYTES = 16_000;
/** The manifest lists every entry, so it grows with the catalog; over this it should be split (PRODUCTCREATOR-62) */
export const MANIFEST_BUDGET_BYTES = 64_000;

/** The bundle is in the primary language: translations stay out of every chunk (PRODUCTCREATOR-62) */
const primaryOnly = <T,>(data: T): T => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const { i18n: _i18n, ...rest } = data as Record<string, unknown>;
  return rest as T;
};

export interface OverBudget {
  kind: AgentEntry['kind'] | 'manifest';
  bytes: number;
  budget: number;
  count: number;
}

/** Chunks over their budget, one line per kind (the largest), for the host to report */
export function overBudgetOf(files: Record<string, string>, entries: AgentEntry[]): OverBudget[] {
  const byKind = new Map<OverBudget['kind'], OverBudget>();
  const add = (kind: OverBudget['kind'], bytes: number, budget: number) => {
    const seen = byKind.get(kind);
    byKind.set(kind, { kind, budget, bytes: Math.max(bytes, seen?.bytes ?? 0), count: (seen?.count ?? 0) + 1 });
  };
  for (const e of entries) if (e.overBudget) add(e.kind, e.bytes, CHUNK_BUDGET_BYTES);
  const manifest = files['manifest.json'];
  if (manifest && Buffer.byteLength(manifest) > MANIFEST_BUDGET_BYTES) add('manifest', Buffer.byteLength(manifest), MANIFEST_BUDGET_BYTES);
  return [...byKind.values()];
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const fileName = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json';

export interface AgentEntry {
  kind: 'feature' | 'business_object' | 'workflow' | 'stream' | 'diagram' | 'change';
  id: string;
  name: string;
  lifecycle: string;
  component: string;
  /** Path of the chunk relative to the manifest */
  file: string;
  bytes: number;
  overBudget?: true;
  issues: number;
}

/** Files of the bundle, keyed by path relative to the bundle folder (manifest.json, features/…, objects/…, workflows/…) */
export function renderAgent(spec: SpecModel, meta: { labelsLanguage: string; labelsFallback: boolean }): Record<string, string> {
  const files: Record<string, string> = {};
  const entries: AgentEntry[] = [];
  const objects = new Map(spec.objects.map((o) => [o.data.id, o.data]));
  // goals with names (PRODUCTCREATOR-46): a feature carries its own and those of its streams
  const goalById = new Map(spec.goals.map((g) => [g.id, g]));
  const goalsOf = (ids: string[] | undefined) => (ids ?? []).map((id) => (goalById.has(id) ? { id, name: goalById.get(id)?.name } : { id, missing: true }));
  const add = (kind: AgentEntry['kind'], id: string, name: string, lifecycle: string, component: string, folder: string, chunk: unknown, issues: number) => {
    const file = `${folder}/${fileName(id)}`;
    files[file] = json(chunk);
    const bytes = Buffer.byteLength(files[file]);
    entries.push({ kind, id, name, lifecycle, component, file, bytes, ...(bytes > CHUNK_BUDGET_BYTES ? { overBudget: true as const } : {}), issues });
  };

  for (const f of spec.features) {
    const feature = primaryOnly(forAudience(f.data, featureSchema, 'agent'));
    const used = (f.data.objects ?? []).map((ref) => {
      const o = objects.get(ref.id);
      return { id: ref.id, access: ref.access, ...(o ? { name: o.name, fields: o.fields } : { missing: true }) };
    });
    add('feature', f.data.id, f.data.name, f.data.lifecycle, f.component.slug, 'features', { kind: 'feature', component: f.component.slug, feature, goals: goalsOf(f.goals), objects: used, calledBy: f.calledBy, workflows: f.workflows, ...(f.screens.length ? { screenshots: f.screens.map((s) => ({ id: s.screen.id, title: s.screen.title, path: s.screen.path, file: s.file, exists: s.exists, ...(s.error ? { error: s.error } : {}) })) } : {}), issues: f.issues }, f.issues.length);
  }
  for (const o of spec.objects) {
    add('business_object', o.data.id, o.data.name, o.data.lifecycle, o.component.slug, 'objects', { kind: 'business_object', component: o.component.slug, object: primaryOnly(forAudience(o.data, businessObjectSchema, 'agent')), usedBy: o.usedBy, issues: o.issues }, o.issues.length);
  }
  for (const w of spec.workflows) {
    add('workflow', w.data.workflow, w.data.name ?? w.data.workflow, w.data.lifecycle, w.component.slug, 'workflows', { kind: 'workflow', component: w.component.slug, workflow: primaryOnly(forAudience(w.data, workflowSchema, 'agent')), issues: w.issues }, w.issues.length);
  }

  // streams (PRODUCTCREATOR-43): every stage with the features, workflows and performers it names, resolved
  const featureById = new Map(spec.features.map((f) => [f.data.id, f.data]));
  const workflowById = new Map(spec.workflows.map((w) => [w.data.workflow, w.data]));
  const performers = new Map<string, unknown>([
    ...(spec.project.actors ?? []).map((a) => [a.id, { kind: 'actor', ...a }] as const),
    ...(spec.project.systems ?? []).map((x) => [x.id, { kind: 'system', ...x }] as const),
  ]);
  for (const st of spec.streams) {
    const stages = (st.data.stages ?? []).map((stage) => ({
      ...stage,
      features: (stage.features ?? []).map((id) => {
        const f = featureById.get(id);
        return f ? { id, name: f.name, lifecycle: f.lifecycle, component: spec.features.find((x) => x.data.id === id)?.component.slug, emits: f.emits, consumes: f.consumes } : spec.outsideNames?.[id] ? { id, name: spec.outsideNames[id], outside: true } : { id, missing: true };
      }),
      workflows: (stage.workflows ?? []).map((id) => {
        const w = workflowById.get(id);
        return w ? { id, name: w.name, lifecycle: w.lifecycle, steps: w.steps } : { id, missing: true };
      }),
      performed_by: (stage.performed_by ?? []).map((id) => performers.get(id) ?? { id, missing: true }),
    }));
    const stream = { ...primaryOnly(forAudience(st.data, streamSchema, 'agent')), stages };
    add('stream', st.data.stream, st.data.name ?? st.data.stream, st.data.lifecycle, st.component.slug, 'streams', { kind: 'stream', component: st.component.slug, stream, goals: goalsOf(st.data.goals), issues: st.issues }, st.issues.length);
  }

  // pending changes (spec.change.render R3, PRODUCTCREATOR-62): the work package of each change — only what it adds,
  // changes or removes, the context and the checklist; the full versions are read with get_catalog_entry / get_change
  for (const c of spec.changes) {
    const { entries: _entries, i18n: _i18n, ...change } = c.data;
    const work = c.work ? { entries: c.work.entries, context: c.work.context, checklist: c.work.checklist, ...(c.work.readSeparately ? { readSeparately: c.work.readSeparately } : {}) } : { entries: c.entries.map((e) => ({ kind: e.kind, id: e.id, op: e.op, new: e.isNew, stale: e.stale, diff: e.diff })) };
    add('change', c.data.change, c.data.name, c.data.lifecycle, c.component.slug, 'changes', { kind: 'change', component: c.component.slug, change, ...work, stale: c.entries.filter((e) => e.stale).map((e) => `${e.kind}:${e.id}`), issues: c.issues }, c.issues.length);
  }

  // graph data of the event and data modes (PRODUCTCREATOR-51, spec.diagram.render R3): nodes and edges, no layout;
  // node issues as codes (the messages are in the chunks of the entries)
  for (const [mode, diagram] of [['events', spec.diagrams.events], ['data', spec.diagrams.data]] as const) {
    const nodes = diagram.nodes.map(({ issues, ...n }) => ({ ...n, ...(issues.length ? { issues: issues.map((i) => i.code) } : {}) }));
    const unlinked = diagram.unlinked.map(({ kind, id, code }) => ({ kind, id, code }));
    add('diagram', mode, mode, 'implemented', '', 'diagrams', { kind: 'diagram', mode, nodes, edges: diagram.edges, unlinked, notShown: diagram.notShown }, diagram.nodes.filter((n) => n.issues.length).length);
  }

  const manifest = {
    format: AGENT_FORMAT,
    project: spec.project,
    goals: spec.goals,
    language: spec.language,
    labels: { language: meta.labelsLanguage, ...(meta.labelsFallback ? { fallback: true } : {}) },
    ...(spec.scope ? { scope: { ...(spec.scope.id ? { id: spec.scope.id } : {}), name: spec.scope.name, filter: spec.scope.filter, part: true, note: 'A part of the product, not the whole product', outside: spec.scope.outside } } : {}),
    components: spec.components,
    ready: spec.counts.errors === 0,
    counts: { ...spec.counts, features: spec.features.length, objects: spec.objects.length, workflows: spec.workflows.length, streams: spec.streams.length, changes: spec.changes.length },
    chunkBudgetBytes: CHUNK_BUDGET_BYTES,
    manifestBudgetBytes: MANIFEST_BUDGET_BYTES,
    /** screenshots[].file are relative to the spec folder (the parent of this bundle) */
    screenshotsBase: spec.imageBase,
    entries,
    issues: spec.issues.map(({ severity, code, kind, id, field, message }) => ({ severity, code, kind, id, ...(field ? { field } : {}), message })),
  };
  files['manifest.json'] = json(manifest);
  // the manifest over its budget says so itself
  if (Buffer.byteLength(files['manifest.json']) > MANIFEST_BUDGET_BYTES) files['manifest.json'] = json({ ...manifest, overBudget: true });
  return files;
}
