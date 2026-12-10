import featureSchema from '../../schema/feature.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import businessObjectSchema from '../../schema/business-object.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import { forAudience } from './audience';
import type { SpecModel } from './build';
import type { ValidationIssue } from '../validation/model';
import { fileLevel, jsonBytes, limitsView, type LimitName, type ResolvedLimits, type SizeReport } from './limits';

/**
 * Agent view of the spec (PRODUCTCREATOR-35): a manifest and one small JSON chunk per feature, business object,
 * workflow and stream (PRODUCTCREATOR-43) and the graph data of the diagrams (PRODUCTCREATOR-51), so an agent reads the manifest and loads only what a task needs. Fields for agents (`x-audience`
 * agent / both) only. Every chunk carries the issues of its entry.
 */
export const AGENT_FORMAT = 'product-creator.spec/1';
/** The bundle is in the primary language: translations stay out of every chunk (PRODUCTCREATOR-62) */
const primaryOnly = <T,>(data: T): T => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const { i18n: _i18n, ...rest } = data as Record<string, unknown>;
  return rest as T;
};

/** A file of the bundle over a limit of spec.size.check (R7): sizes are compact JSON, whatever the indentation of the file */
export interface SizeFinding {
  /** Path relative to the bundle folder */
  file: string;
  kind: AgentEntry['kind'] | 'manifest';
  /** Compact size; for a change the part that is above its limit */
  bytes: number;
  limit: LimitName;
  warn: number;
  block: number;
  /** warn: flagged in the manifest; no-go: also reported to the host */
  level: 'warn' | 'no-go';
  /** No-go only because the limit is not valid or the package is incomplete: nothing could be measured */
  unmeasured?: true;
}

export interface OverBudget {
  kind: AgentEntry['kind'] | 'manifest';
  bytes: number;
  /** The block limit */
  budget: number;
  count: number;
}

/** Files above block, one line per kind (the largest), for the host to report */
export function overBudgetOf(findings: SizeFinding[]): OverBudget[] {
  const byKind = new Map<OverBudget['kind'], OverBudget>();
  for (const f of findings) {
    if (f.level !== 'no-go' || f.unmeasured) continue;
    const seen = byKind.get(f.kind);
    byKind.set(f.kind, { kind: f.kind, budget: f.block, bytes: Math.max(f.bytes, seen?.bytes ?? 0), count: (seen?.count ?? 0) + 1 });
  }
  return [...byKind.values()];
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
/** An issue as the bundle writes it: no file path (an absolute path would differ between computers, spec.output.check A3) */
const issueView = ({ file: _file, ...issue }: ValidationIssue) => issue;
const fileName = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json';

export interface AgentEntry {
  kind: 'feature' | 'business_object' | 'workflow' | 'stream' | 'diagram' | 'change';
  id: string;
  name: string;
  lifecycle: string;
  component: string;
  /** Path of the chunk relative to the manifest */
  file: string;
  /** Compact JSON size of the file (what the limits measure; the file itself is indented and larger) */
  bytes: number;
  /** Above warn */
  overBudget?: true;
  /** Above block: for a change its work cannot be handed over, the file has only the report */
  noGo?: true;
  issues: number;
}

/** Files of the bundle, keyed by path relative to the bundle folder (manifest.json, features/…, objects/…, workflows/…), and the files over a limit */
export function renderAgent(spec: SpecModel, meta: { labelsLanguage: string; labelsFallback: boolean; limits: ResolvedLimits }): { files: Record<string, string>; findings: SizeFinding[] } {
  const files: Record<string, string> = {};
  const entries: AgentEntry[] = [];
  const findings: SizeFinding[] = [];
  const { limits, invalid } = meta.limits;
  const unusable = (name: LimitName) => invalid.some((i) => i.path === 'limits' || i.path === name || i.path.startsWith(`${name}.`));
  const objects = new Map(spec.objects.map((o) => [o.data.id, o.data]));
  // goals with names (PRODUCTCREATOR-46): a feature carries its own and those of its streams
  const goalById = new Map(spec.goals.map((g) => [g.id, g]));
  const goalsOf = (ids: string[] | undefined) => (ids ?? []).map((id) => (goalById.has(id) ? { id, name: goalById.get(id)?.name } : { id, missing: true }));
  /** `work`: the size report of a change, which decides together with the size of its file */
  const add = (kind: AgentEntry['kind'], id: string, name: string, lifecycle: string, component: string, folder: string, chunk: unknown, issues: number, work?: SizeReport, measured: unknown = chunk) => {
    const file = `${folder}/${fileName(id)}`;
    files[file] = json(chunk);
    // measured as compact JSON, so the indentation of the file makes no difference
    // (a change file that carries the report is measured without it, like the manifest without its own flag)
    const bytes = jsonBytes(measured);
    const name_: LimitName = kind === 'change' ? 'package' : 'chunk';
    const bad = unusable(name_);
    const bySize = bad ? undefined : fileLevel(bytes, limits[name_]);
    const byWork = work?.verdict === 'no-go' ? 'no-go' : work?.verdict === 'warn' ? 'warn' : undefined;
    const level = bySize === 'no-go' || byWork === 'no-go' || bad ? 'no-go' : bySize ?? byWork;
    if (level) {
      // for a change that is no-go by a part, the part that is above its block limit
      const worst = bySize === 'no-go' || !work ? undefined : work.parts.find((p) => p.level === 'no-go');
      findings.push({
        file,
        kind,
        bytes: worst?.size ?? bytes,
        limit: worst?.limit ?? name_,
        warn: worst?.warn ?? limits[worst?.limit ?? name_].warn,
        block: worst?.block ?? limits[name_].block,
        level,
        ...(bad || (level === 'no-go' && bySize !== 'no-go' && !worst) ? { unmeasured: true as const } : {}),
      });
    }
    entries.push({ kind, id, name, lifecycle, component, file, bytes, ...(level ? { overBudget: true as const } : {}), ...(level === 'no-go' ? { noGo: true as const } : {}), issues });
  };

  for (const f of spec.features) {
    const feature = primaryOnly(forAudience(f.data, featureSchema, 'agent'));
    const used = (f.data.objects ?? []).map((ref) => {
      const o = objects.get(ref.id);
      return { id: ref.id, access: ref.access, ...(o ? { name: o.name, fields: o.fields } : { missing: true }) };
    });
    add('feature', f.data.id, f.data.name, f.data.lifecycle, f.component.slug, 'features', { kind: 'feature', component: f.component.slug, feature, goals: goalsOf(f.goals), objects: used, calledBy: f.calledBy, workflows: f.workflows, ...(Object.keys(f.references).length ? { references: f.references } : {}), ...(f.acceptance ? { acceptance: f.acceptance.criteria.map((c) => ({ id: c.id, state: c.state, ...(c.latest ? { latest: c.latest } : {}) })), accepted: f.acceptance.accepted } : {}), ...(f.screens.length ? { screenshots: f.screens.map((s) => ({ id: s.screen.id, title: s.screen.title, path: s.screen.path, file: s.file, exists: s.exists, ...(s.error ? { error: s.error } : {}) })) } : {}), issues: f.issues.map(issueView) }, f.issues.length);
  }
  for (const o of spec.objects) {
    add('business_object', o.data.id, o.data.name, o.data.lifecycle, o.component.slug, 'objects', { kind: 'business_object', component: o.component.slug, object: primaryOnly(forAudience(o.data, businessObjectSchema, 'agent')), usedBy: o.usedBy, issues: o.issues.map(issueView) }, o.issues.length);
  }
  for (const w of spec.workflows) {
    add('workflow', w.data.workflow, w.data.name ?? w.data.workflow, w.data.lifecycle, w.component.slug, 'workflows', { kind: 'workflow', component: w.component.slug, workflow: primaryOnly(forAudience(w.data, workflowSchema, 'agent')), issues: w.issues.map(issueView) }, w.issues.length);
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
    add('stream', st.data.stream, st.data.name ?? st.data.stream, st.data.lifecycle, st.component.slug, 'streams', { kind: 'stream', component: st.component.slug, stream, goals: goalsOf(st.data.goals), issues: st.issues.map(issueView) }, st.issues.length);
  }

  // pending changes (spec.change.render R3, PRODUCTCREATOR-62): the work package of each change — only what it adds,
  // changes or removes, the context and the checklist; the full versions are read with get_catalog_entry / get_change
  for (const c of spec.changes) {
    const { entries: _entries, i18n: _i18n, ...change } = c.data;
    const hand = c.work;
    // no-go (spec.size.check R4): the work of the change is not handed over, the file has only the report
    if (hand && !hand.package) {
      add('change', c.data.change, c.data.name, c.data.lifecycle, c.component.slug, 'changes', { kind: 'change', component: c.component.slug, change: { change: c.data.change }, size: hand.size }, c.issues.length, hand.size);
      continue;
    }
    const work = hand?.package ? { entries: hand.package.entries, context: hand.package.context, checklist: hand.package.checklist } : { entries: c.entries.map((e) => ({ kind: e.kind, id: e.id, op: e.op, new: e.isNew, stale: e.stale, diff: e.diff })) };
    const rest = { stale: c.entries.filter((e) => e.stale).map((e) => `${e.kind}:${e.id}`), issues: c.issues.map(issueView) };
    const measured = { kind: 'change', component: c.component.slug, change, ...work, ...rest };
    // above warn the file carries the report of its sizes
    add('change', c.data.change, c.data.name, c.data.lifecycle, c.component.slug, 'changes', hand?.package?.size ? { ...measured, size: hand.package.size } : measured, c.issues.length, hand?.size, measured);
  }

  // graph data of the event and data modes (PRODUCTCREATOR-51, spec.diagram.render R3): nodes and edges, no layout;
  // node issues as codes (the messages are in the chunks of the entries)
  for (const [mode, diagram] of [['events', spec.diagrams.events], ['data', spec.diagrams.data]] as const) {
    const nodes = diagram.nodes.map(({ issues, ...n }) => ({ ...n, ...(issues.length ? { issues: issues.map((i) => i.code) } : {}) }));
    const unlinked = diagram.unlinked.map(({ kind, id, code }) => ({ kind, id, code }));
    add('diagram', mode, mode, 'implemented', '', 'diagrams', { kind: 'diagram', mode, nodes, edges: diagram.edges, unlinked, notShown: diagram.notShown }, diagram.nodes.filter((n) => n.issues.length).length);
  }

  const view = limitsView(meta.limits);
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
    // the limits in use, warn / block, of the files of this bundle (spec.size.check): chunk, package (change files), manifest
    limits: { chunk: view.inUse.chunk, package: view.inUse.package, manifest: view.inUse.manifest },
    ...(invalid.length ? { limitsInvalid: invalid } : {}),
    /** screenshots[].file are relative to the spec folder (the parent of this bundle) */
    screenshotsBase: spec.imageBase,
    entries,
    issues: spec.issues.map(({ severity, code, kind, id, field, message }) => ({ severity, code, kind, id, ...(field ? { field } : {}), message })),
  };
  files['manifest.json'] = json(manifest);
  // the manifest above a limit says so itself; its size is measured without that mark
  const bad = unusable('manifest');
  const level = bad ? 'no-go' : fileLevel(jsonBytes(manifest), limits.manifest);
  if (level) {
    files['manifest.json'] = json({ ...manifest, overBudget: true, ...(level === 'no-go' ? { noGo: true } : {}) });
    findings.push({ file: 'manifest.json', kind: 'manifest', bytes: jsonBytes(manifest), limit: 'manifest', ...limits.manifest, level, ...(bad ? { unmeasured: true as const } : {}) });
  }
  return { files, findings };
}
