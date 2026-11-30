import * as path from 'path';
import { projectLanguages, type ComponentModel, type ProjectModel } from '../project/model';
import type { BusinessObject, Change, ChangeEntryKind, Feature, FeatureAcceptance, FeatureConstraint, FeatureDecision, FeatureQuestion, FeatureRequirement, Stream, Workflow } from '../types';
import { applyEntryDiff, DIFF_SKIP, entryDiff, isEmptyValue, sameValue, type EntryDiff } from '../change/diff';
import { currentEntry, currentModel, isLive, plannedModel } from '../change/model';
import { entriesOf, idOf, validateModel, type CatalogModel, type ValidationIssue } from '../validation/model';
import { compareEn } from '../utils/sort';
import { resolveLimits, sizeReport, type PlannedEntry, type SizeReport } from './limits';

/**
 * The work package of a change or a feature (PRODUCTCREATOR-61, spec.work_package.build): what an agent needs to
 * build it and nothing more. For a change, per entry only what the change adds, changes or removes (never the
 * full versions); the context the work touches, resolved against the planned model (so entries new in the same
 * change resolve); a checklist of the acceptance criteria with their verify commands. Nothing is written.
 *
 * Nothing is cut (PRODUCTCREATOR-19, R5, R8, R9): a new entry comes whole, a changed one has the exact old and new
 * values with all nested properties and the order of lists; no size limit removes anything. Before it is returned
 * every entry is rebuilt from the package and the current entry and compared with the planned one; a difference is
 * the error package_incomplete and no package is returned. `bytes` is the size of the compact JSON text.
 *
 * It is a complete brief (PRODUCTCREATOR-63, R7): decisions, constraints and open questions of a feature come as
 * whole items (not only as changed fields), with the description and tickets of the change and what to update
 * besides the code (the docs folder of the project, the languages whose translations to keep).
 */
export interface WorkItem<T> {
  added: T[];
  changed: { id: string; from: T; to: T }[];
  removed: string[];
  /** The ids in their new order, when the list is in another order than the current items followed by the added ones */
  order?: string[];
}

export interface WorkEntry {
  kind: ChangeEntryKind;
  id: string;
  op: 'upsert' | 'delete' | 'new';
  component?: string;
  name?: string;
  lifecycle?: string;
  requirements?: WorkItem<FeatureRequirement>;
  acceptance?: WorkItem<FeatureAcceptance>;
  /** Whole items, as the agent needs them to build (PRODUCTCREATOR-63) */
  decisions?: WorkItem<FeatureDecision>;
  constraints?: WorkItem<FeatureConstraint>;
  open_questions?: WorkItem<FeatureQuestion>;
  /** Other fields: added / removed list items and changed values (from → to), exact, with the new order of lists */
  fields?: EntryDiff;
}

export interface CodePlace {
  component: string;
  file: string;
  /** Path relative to the project root */
  path: string;
  role?: string;
}

export interface WorkPackage {
  target: { change: string } | { feature: string };
  name: string;
  lifecycle: string;
  /** The description of the change (or of the feature) */
  description?: string;
  tickets: string[];
  /** What to update besides the code: the docs folder of the project and the languages whose translations to keep */
  update: { docs?: string; languages: string[] };
  entries: WorkEntry[];
  context: {
    goals: { id: string; name: string }[];
    objects: { id: string; name?: string; access: string[]; fields?: BusinessObject['fields']; missing?: true }[];
    calls: { id: string; name?: string; missing?: true }[];
    code: CodePlace[];
  };
  checklist: { entry: string; id: string; text: string; verify?: string; missingVerify?: true }[];
  issues: { severity: string; code: string; kind: string; id: string; field?: string; message: string }[];
  /** The size in bytes (UTF-8) of this package as the compact JSON text that is returned */
  bytes: number;
  /** The report of the sizes, present when the verdict is warn (go has none; with no-go there is no package, see handOver) */
  size?: SizeReport;
}

/** The rebuilt entry differs from the planned one: the package is not complete and is not returned */
export class PackageIncompleteError extends Error {
  readonly code = 'package_incomplete';
  constructor(
    readonly entry: string,
    readonly field: string,
    readonly detail: string
  ) {
    super(`package_incomplete: ${entry}, field ${field}: ${detail}`);
  }
}

export type WorkTarget = { change: string } | { feature: string };

const textOf = (a: FeatureAcceptance) => [a.given && `given ${a.given}`, a.when && `when ${a.when}`, a.then && `then ${a.then}`, a.text].filter(Boolean).join('; ');

function items<T extends { id: string }>(before: T[] | undefined, after: T[] | undefined): WorkItem<T> {
  const was = new Map((before ?? []).map((x) => [x.id, x]));
  const now = new Map((after ?? []).map((x) => [x.id, x]));
  const out: WorkItem<T> = { added: [], changed: [], removed: [] };
  for (const [id, item] of now) {
    const old = was.get(id);
    if (!old) out.added.push(item);
    else if (!sameValue(old, item)) out.changed.push({ id, from: old, to: item });
  }
  for (const id of was.keys()) if (!now.has(id)) out.removed.push(id);
  const natural = [...was.keys()].filter((id) => now.has(id)).concat([...now.keys()].filter((id) => !was.has(id)));
  if (natural.join('\n') !== [...now.keys()].join('\n')) out.order = [...now.keys()];
  return out;
}
/** The list of an entry from the current list and the whole items of the package */
function applyItems<T extends { id: string }>(list: T[] | undefined, w: WorkItem<T> | undefined): T[] | undefined {
  if (!w) return list;
  const gone = new Set(w.removed);
  const replaced = new Map(w.changed.map((c) => [c.id, c.to]));
  let out = (list ?? []).filter((x) => !gone.has(x.id)).map((x) => replaced.get(x.id) ?? x);
  out.push(...w.added);
  if (w.order) {
    const at = new Map(out.map((x) => [x.id, x]));
    out = w.order.map((id) => at.get(id)).filter((x): x is T => x !== undefined);
  }
  return out;
}
/** Spec lists of a feature that the package gives as whole items, not as changed fields */
const WHOLE_ITEMS = ['requirements', 'acceptance', 'decisions', 'constraints', 'open_questions'] as const;
/** The difference without the lists the package gives as whole items */
function otherFields(kind: ChangeEntryKind, diff: EntryDiff): EntryDiff {
  const other = (d: { field: string }) => !(kind === 'feature' && (WHOLE_ITEMS as readonly string[]).includes(d.field));
  return { added: diff.added.filter(other), removed: diff.removed.filter(other), changed: diff.changed.filter(other), reordered: diff.reordered.filter(other) };
}
const hasDiff = (d: EntryDiff) => d.added.length > 0 || d.removed.length > 0 || d.changed.length > 0 || d.reordered.length > 0;
const empty = (w: WorkItem<unknown>) => !w.added.length && !w.changed.length && !w.removed.length && !w.order;

/** The package; an unknown change or feature is an error (thrown with a message for the caller) */
export function buildWorkPackage(project: ProjectModel, model: CatalogModel, target: WorkTarget): WorkPackage {
  const components = new Map(project.components.map((c) => [c.id, c]));
  const planned = plannedModel(model);
  const now = currentModel(model);
  const allIssues = validateModel(model);
  const pkgEntries: WorkEntry[] = [];
  const touched: { kind: ChangeEntryKind; data: Record<string, unknown>; component?: ComponentModel }[] = [];
  let head: Pick<WorkPackage, 'target' | 'name' | 'lifecycle' | 'description' | 'tickets'>;
  let issues: ValidationIssue[];

  if ('change' in target) {
    const entry = (model.changes ?? []).find((c) => c.data.change === target.change);
    if (!entry) throw new Error(`change "${target.change}" not found`);
    const change: Change = entry.data;
    head = { target, name: change.name, lifecycle: change.lifecycle, ...(change.description ? { description: change.description } : {}), tickets: change.tickets ?? [] };
    for (const e of change.entries) {
      const current = currentEntry(now, e.kind, e.id);
      const before = (current?.data ?? null) as Record<string, unknown> | null;
      const after = (e.data ?? null) as Record<string, unknown> | null;
      const componentId = e.component ?? current?.component;
      const component = componentId ? components.get(componentId) : undefined;
      const w: WorkEntry = { kind: e.kind, id: e.id, op: e.op === 'delete' ? 'delete' : current ? 'upsert' : 'new', ...(component ? { component: component.slug } : {}) };
      if (after) {
        w.name = String(after.name ?? '') || undefined;
        w.lifecycle = String(after.lifecycle ?? '') || undefined;
        touched.push({ kind: e.kind, data: after, component });
      }
      if (e.kind === 'feature' && e.op !== 'delete') {
        const b = (before ?? {}) as Partial<Feature>;
        const a = (after ?? {}) as Partial<Feature>;
        const req = items(b.requirements, a.requirements);
        const acc = items(b.acceptance, a.acceptance);
        const dec = items(b.decisions, a.decisions);
        const con = items(b.constraints, a.constraints);
        const que = items(b.open_questions, a.open_questions);
        if (!empty(req)) w.requirements = req;
        if (!empty(acc)) w.acceptance = acc;
        if (!empty(dec)) w.decisions = dec;
        if (!empty(con)) w.constraints = con;
        if (!empty(que)) w.open_questions = que;
      }
      if (e.op !== 'delete') {
        const diff = entryDiff(before, after);
        const fields = otherFields(e.kind, diff);
        if (hasDiff(fields)) w.fields = fields;
      }
      pkgEntries.push(w);
    }
    const ids = new Set(change.entries.map((e) => `${e.kind}|${e.id}`));
    issues = allIssues.filter((i) => (i.kind === 'change' && i.id === target.change) || ids.has(`${i.kind}|${i.id}`));
  } else {
    const found = entriesOf(planned, 'feature').find((e) => idOf('feature', e.data) === target.feature);
    if (!found) throw new Error(`feature "${target.feature}" not found`);
    const f = found.data as Feature;
    const component = found.component ? components.get(found.component) : undefined;
    head = { target, name: f.name, lifecycle: f.lifecycle, ...(f.description ? { description: f.description } : {}), tickets: f.tickets ?? [] };
    pkgEntries.push({
      kind: 'feature',
      id: f.id,
      op: 'upsert',
      name: f.name,
      lifecycle: f.lifecycle,
      ...(component ? { component: component.slug } : {}),
      requirements: { added: f.requirements ?? [], changed: [], removed: [] },
      acceptance: { added: f.acceptance ?? [], changed: [], removed: [] },
      ...(f.decisions?.length ? { decisions: { added: f.decisions, changed: [], removed: [] } } : {}),
      ...(f.constraints?.length ? { constraints: { added: f.constraints, changed: [], removed: [] } } : {}),
      ...(f.open_questions?.length ? { open_questions: { added: f.open_questions, changed: [], removed: [] } } : {}),
      // every other value of the feature, whole, so that the entry can be rebuilt from the package alone
      ...(hasDiff(otherFields('feature', entryDiff(null, f))) ? { fields: otherFields('feature', entryDiff(null, f)) } : {}),
    });
    touched.push({ kind: 'feature', data: f as unknown as Record<string, unknown>, component });
    issues = allIssues.filter((i) => i.kind === 'feature' && i.id === f.id);
  }

  // context, resolved against the planned model
  const goalNames = new Map((project.goals ?? []).map((g) => [g.id, g.name]));
  const objects = new Map(entriesOf(planned, 'business_object').map((e) => [idOf('business_object', e.data), e.data as BusinessObject]));
  const features = new Map(entriesOf(planned, 'feature').map((e) => [idOf('feature', e.data), e.data as Feature]));
  const goals = new Set<string>();
  const used = new Map<string, Set<string>>();
  const calls = new Set<string>();
  const code: CodePlace[] = [];
  const place = (component: ComponentModel | undefined, file: string, role?: string) => {
    if (!component) return;
    const p = path.posix.join(component.codeBasePath ?? component.path, file);
    if (!code.some((c) => c.path === p)) code.push({ component: component.slug, file, path: p, ...(role ? { role } : {}) });
  };
  for (const t of touched) {
    const data = t.data as Partial<Feature & Stream & Workflow>;
    (data.goals ?? []).forEach((g) => goals.add(g));
    if (t.kind !== 'feature') continue;
    for (const o of data.objects ?? []) used.set(o.id, (used.get(o.id) ?? new Set()).add(o.access));
    (data.calls ?? []).forEach((c) => calls.add(c));
    if (data.source_file) place(t.component, data.source_file, 'source_file');
    for (const ref of data.code_refs ?? []) place(project.components.find((c) => c.slug === ref.component || c.id === ref.component), ref.file, ref.role);
  }
  const pkg: WorkPackage = {
    ...head,
    update: { ...(project.docs ? { docs: project.docs } : {}), languages: projectLanguages(project) },
    entries: pkgEntries,
    context: {
      goals: [...goals].map((id) => ({ id, name: goalNames.get(id) ?? '' })),
      objects: [...used].map(([id, access]) => {
        const o = objects.get(id);
        return o ? { id, name: o.name, access: [...access], fields: o.fields } : { id, access: [...access], missing: true as const };
      }),
      calls: [...calls].map((id) => (features.has(id) ? { id, name: features.get(id)?.name } : { id, missing: true as const })),
      code,
    },
    checklist: pkgEntries.flatMap((e) =>
      [...(e.acceptance?.added ?? []), ...(e.acceptance?.changed.map((c) => c.to) ?? [])].map((a) => ({ entry: e.id, id: a.id, text: textOf(a), ...(a.verify ? { verify: a.verify } : { missingVerify: true as const }) }))
    ),
    issues: issues.map(({ severity, code: c, kind, id, field, message }) => ({ severity, code: c, kind, id, ...(field ? { field } : {}), message })),
    bytes: 0,
  };
  return finish(pkg, model);
}

/** The compact JSON text of a package: what the three ways to get it return */
export const packageText = (pkg: WorkPackage): string => JSON.stringify(pkg);

/** Sets bytes to the size of the compact text, which holds that number itself; checks the package */
function finish(pkg: WorkPackage, model: CatalogModel): WorkPackage {
  pkg.bytes = settledBytes(pkg);
  verifyWorkPackage(model, pkg);
  return pkg;
}

function settledBytes(pkg: WorkPackage): number {
  let bytes = 0;
  for (let i = 0; i < 8; i++) {
    const next = Buffer.byteLength(packageText({ ...pkg, bytes }));
    if (next === bytes) break;
    bytes = next;
  }
  return bytes;
}

/** What the work hands over: the report always, the package only when the verdict is not no-go (spec.size.check R4) */
export interface HandOver {
  target: WorkTarget;
  size: SizeReport;
  package?: WorkPackage;
}

/** The planned (proposed) versions of the entries of the target, whole */
function plannedEntries(model: CatalogModel, target: WorkTarget): PlannedEntry[] {
  if ('change' in target) {
    const change = (model.changes ?? []).find((c) => c.data.change === target.change)?.data;
    return (change?.entries ?? []).map((e) => ({ kind: e.kind, id: e.id, data: e.op === 'delete' ? null : ((e.data ?? null) as Record<string, unknown> | null) }));
  }
  const found = entriesOf(plannedModel(model), 'feature').find((e) => idOf('feature', e.data) === target.feature);
  return found ? [{ kind: 'feature', id: target.feature, data: found.data as unknown as Record<string, unknown> }] : [];
}

/**
 * The only way to get the work of a change or a feature (spec.size.check R4): the package is built whole and
 * measured against the limits of the project; with no-go (a part above block, an incomplete package, an invalid
 * limit) there is no package, only the report. The limits are read from the project on every call. An unknown
 * change or feature is an error.
 */
export function handOver(project: ProjectModel, model: CatalogModel, target: WorkTarget, build: typeof buildWorkPackage = buildWorkPackage): HandOver {
  const resolved = resolveLimits(project.limits);
  let pkg: WorkPackage | undefined;
  let incomplete: SizeReport['incomplete'];
  try {
    pkg = build(project, model, target);
  } catch (error) {
    if (!(error instanceof PackageIncompleteError)) throw error;
    incomplete = { entry: error.entry, field: error.field, detail: error.detail };
  }
  const size = sizeReport(resolved, { bytes: pkg?.bytes ?? 0, entries: plannedEntries(model, target), criteria: pkg?.checklist.length ?? 0, ...(incomplete ? { incomplete } : {}) });
  // a feature that a live change proposes is as blocked as that change (the package of a feature has the planned text)
  if ('feature' in target) {
    const blocked = (model.changes ?? [])
      .filter((c) => isLive(c.data) && c.data.entries.some((e) => e.kind === 'feature' && e.id === target.feature))
      .sort((a, b) => compareEn(a.data.change, b.data.change))
      .map((c) => ({ change: c.data.change, size: handOver(project, model, { change: c.data.change }, build).size }))
      .filter((b) => b.size.verdict === 'no-go');
    if (blocked.length) return { target, size: { ...size, verdict: 'no-go', blockedBy: blocked } };
  }
  if (!pkg || size.verdict === 'no-go') return { target, size };
  if (size.verdict === 'warn') {
    pkg.size = size;
    // the report is part of the text that is returned: bytes is its size
    pkg.bytes = settledBytes(pkg);
  }
  return { target, size, package: pkg };
}

/** The text of a hand-over: the package, or at no-go only the target and the report */
export const handOverText = (h: HandOver): string => (h.package ? packageText(h.package) : JSON.stringify({ target: h.target, size: h.size }));

/** The report of a change as it is in the model (validate_plan, apply_plan, the change page and the hand-over give the same) */
export function changeSize(project: ProjectModel, model: CatalogModel, change: string): SizeReport {
  return handOver(project, model, { change }).size;
}

/**
 * Rebuilds every entry of the package from it and the current entries and compares it with the planned one (for a
 * feature, its entry with the planned one). Any difference is a PackageIncompleteError that names the entry and the
 * field; the package is then not returned (spec.work_package.build R8).
 */
export function verifyWorkPackage(model: CatalogModel, pkg: WorkPackage): void {
  const now = currentModel(model);
  const planned: { kind: ChangeEntryKind; id: string; op: string; current: Record<string, unknown> | null; after: Record<string, unknown> | null }[] = [];
  if ('change' in pkg.target) {
    const target = pkg.target.change;
    const change = (model.changes ?? []).find((c) => c.data.change === target)?.data;
    if (!change) throw new PackageIncompleteError(target, 'change', 'the change is not in the model');
    if (change.entries.length !== pkg.entries.length) throw new PackageIncompleteError(target, 'entries', `the change has ${change.entries.length} entries, the package ${pkg.entries.length}`);
    for (const e of change.entries) planned.push({ kind: e.kind, id: e.id, op: e.op ?? 'upsert', current: (currentEntry(now, e.kind, e.id)?.data ?? null) as Record<string, unknown> | null, after: (e.data ?? null) as Record<string, unknown> | null });
  } else {
    const id = pkg.target.feature;
    const found = entriesOf(plannedModel(model), 'feature').find((e) => idOf('feature', e.data) === id);
    if (!found) throw new PackageIncompleteError(id, 'feature', 'the feature is not in the model');
    planned.push({ kind: 'feature', id, op: 'upsert', current: null, after: found.data as unknown as Record<string, unknown> });
  }
  planned.forEach((p, i) => {
    const w = pkg.entries[i];
    const where = `${p.kind} ${p.id}`;
    if (!w || w.kind !== p.kind || w.id !== p.id) throw new PackageIncompleteError(where, 'id', `the package has ${w ? `${w.kind} ${w.id}` : 'nothing'} in its place`);
    if (p.op === 'delete') {
      if (w.op !== 'delete') throw new PackageIncompleteError(where, 'op', `delete is ${w.op} in the package`);
      return;
    }
    const rebuilt = rebuildEntry(p.current, w);
    const want = withoutEmpty(p.after ?? {});
    const got = withoutEmpty(rebuilt);
    for (const field of [...new Set([...Object.keys(want), ...Object.keys(got)])]) {
      if (!sameValue(want[field], got[field])) throw new PackageIncompleteError(where, field, 'the rebuilt value differs from the planned one');
    }
    if (w.name !== (String(p.after?.name ?? '') || undefined)) throw new PackageIncompleteError(where, 'name', 'differs from the planned one');
  });
}

/** An entry from its current version and what the package says about it */
function rebuildEntry(current: Record<string, unknown> | null, w: WorkEntry): Record<string, unknown> {
  const out = applyEntryDiff(current, w.fields ?? { added: [], removed: [], changed: [], reordered: [] });
  if (w.kind === 'feature') {
    for (const field of WHOLE_ITEMS) {
      const list = applyItems(current?.[field] as { id: string }[] | undefined, w[field] as WorkItem<{ id: string }> | undefined);
      if (list?.length) out[field] = list;
      else delete out[field];
    }
  }
  return out;
}

/** Without translations and dates, and without the values that are no values (nothing, '' and []) */
function withoutEmpty(entry: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entry).filter(([k, v]) => !DIFF_SKIP.has(k) && !isEmptyValue(v)));
}
