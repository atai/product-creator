import type { ProjectModel } from '../../project/model';
import { primaryLanguage } from '../../project/model';
import {
  OPTIONAL_SECTIONS,
  REQUIRED_SECTIONS,
  localizedEntry,
  pageDefaults,
  type Brand,
  type DiagramSettings,
  type DocumentSettings,
  type DocumentsFile,
  type PageSettings,
  type Party,
  type ProfileId,
  type Role,
} from '../../project/documents';
import { currentModel, entryFingerprint, plannedModel } from '../../change/model';
import { describe, entryDiff, type EntryDiff } from '../../change/diff';
import type { Change, ChangeEntryKind } from '../../types';
import type { CatalogModel } from '../../validation/model';
import { buildSpec, type SpecModel } from '../build';
import { forAudience } from '../audience';
import { catalogSchemas } from '../../validation/schemas';
import { validateModel } from '../../validation/model';
import { selectScope, type ScopeSelection } from '../scope';
import { messagesFor, type Messages } from '../messages';
import { compareEn } from '../../utils/sort';
import { entriesOf, idOf } from '../../validation/model';

/**
 * Profiles (PRODUCTCREATOR-19, spec.profile.resolve): three situations, three decisions: review (work it out together),
 * contract (agree and sign), overview (decide whether to do it). A profile differs in content, order and rules; a document
 * changes its page, its diagram settings and its optional sections.
 */
export type ItemState = 'new' | 'changed' | 'in_place';
export interface EntrySubject {
  state: ItemState;
  /** `requirements.R1` → state, for requirements and acceptance criteria */
  items: Record<string, ItemState>;
  /** Items an approved change removes, with their complete text (every property, nothing cut) */
  removed: { field: string; key?: string; text?: string }[];
  /** The approved change that applies to the entry */
  change?: string;
}
export interface Subject {
  /** `<kind>:<id>` */
  entries: Map<string, EntrySubject>;
}

export interface ResolvedPage {
  size: 'A4' | 'Letter';
  orientation: 'landscape' | 'portrait';
  columns: 1 | 2;
  bindingMm: number;
}
export interface ResolvedDiagrams {
  overview: 'scopes' | 'goals' | 'both' | 'none';
  details: ('stream' | 'workflow' | 'links' | 'data')[];
  place: 'appendix' | 'inline';
  overviewSheet: 'auto' | string;
  detailSheet: 'auto' | string;
  orientation: 'auto' | 'landscape' | 'portrait';
  maxSheet: string;
  files: 'one' | 'by_size';
}

const DIAGRAM_DEFAULTS: Record<ProfileId, ResolvedDiagrams> = {
  review: { overview: 'scopes', details: ['stream', 'workflow', 'links', 'data'], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' },
  contract: { overview: 'scopes', details: ['stream', 'workflow', 'links', 'data'], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' },
  overview: { overview: 'goals', details: ['stream', 'workflow'], place: 'inline', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' },
};

/** Sections of a profile in their order of reading */
export const SECTION_ORDER: Record<ProfileId, string[]> = {
  review: ['cover', 'parties', 'contents', 'product', 'features', 'data', 'workflows', 'streams', 'changes', 'drafts', 'outside', 'problems'],
  contract: ['cover', 'parties', 'control', 'contents', 'product', 'subject', 'features', 'data', 'processes', 'acceptance', 'outside', 'signatures'],
  overview: ['cover', 'parties', 'contents', 'goals', 'key_screens', 'streams', 'outside'],
};
/** Sections that are always there and have no switch */
const FIXED = new Set(['cover', 'contents', 'features', 'goals', 'outside']);

export interface ResolvedParty {
  party: Party;
  role: Role;
  roleLabel: string;
  /** The label the document gives the role */
  label?: string;
}

/** Everything a document is built from: the profile with the settings of the document applied */
export interface ResolvedDocument {
  document: DocumentSettings;
  profile: ProfileId;
  language: string;
  page: ResolvedPage;
  diagrams: ResolvedDiagrams;
  /** Sections in the order of reading */
  sections: string[];
  parties: ResolvedParty[];
  brand?: Brand;
  spec: SpecModel;
  messages: Messages;
  scope?: ScopeSelection;
  subject?: Subject;
  /** contract: draft entries and draft changes that were left out */
  leftOut: { drafts: number; draftChanges: number };
  /** contract: entries that need one that is not in the agreed model, with the entry, what it needs and where it is */
  incomplete: { entry: string; needs: string; where: 'draft' | 'change' | 'missing'; change?: string }[];
  /** contract: included entries with an approved change that is not applied */
  otherChanges: { entry: string; change: string }[];
  /** contract: applied changes that are stale or conflict */
  badChanges: { change: string; entry: string; reason: 'stale' | 'conflict' }[];
  /** Ids of the approved changes that were applied */
  applied: string[];
}

const roleName = (m: Messages, role: Role) => m.doc.roles[role];

/** Sections after the optional ones are switched on or off */
export function sectionsOf(profile: ProfileId, overrides: Record<string, boolean> | undefined, scoped: boolean): string[] {
  const required = new Set(REQUIRED_SECTIONS[profile]);
  const optional = new Set(OPTIONAL_SECTIONS[profile]);
  return SECTION_ORDER[profile].filter((s) => {
    if (s === 'outside') return scoped;
    if (FIXED.has(s) || required.has(s)) return true;
    if (!optional.has(s)) return true;
    return overrides?.[s] !== false;
  });
}

export function pageOf(profile: ProfileId, page?: PageSettings): ResolvedPage {
  return { ...pageDefaults(profile), ...Object.fromEntries(Object.entries(page ?? {}).filter(([, v]) => v !== undefined)) } as ResolvedPage;
}
export function diagramsOf(profile: ProfileId, d?: DiagramSettings): ResolvedDiagrams {
  return { ...DIAGRAM_DEFAULTS[profile], ...Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => v !== undefined)) } as ResolvedDiagrams;
}

/** The fields of an entry that a contract contains */
const CONTRACT_FIELDS = new Set(['requirements', 'acceptance', 'constraints']);
/** A removed item as the contract shows current ones: the text of a requirement, given / when / then and text of a criterion with the labels of the language */
function removedText(m: Messages, field: string, value: unknown, key?: string): string {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  if (field === 'acceptance') return [str('given') && `**${m.given}** ${str('given')}`, str('when') && `**${m.when}** ${str('when')}`, str('then') && `**${m.then}** ${str('then')}`, str('text')].filter(Boolean).join('; ');
  if (field === 'constraints') return `${str('kind') ? `*${str('kind')}* ` : ''}${str('text')}`;
  if (field === 'requirements') return str('text');
  return describe(value, key);
}
const itemKey = (field: string, key?: string) => `${field}.${key ?? ''}`;

/** The change applies to the scope: without tickets in the scope, every approved change; with tickets, the changes of those tickets */
function applicable(change: Change, tickets: string[] | undefined): boolean {
  if (!tickets?.length) return true;
  return tickets.includes(change.change) || (change.tickets ?? []).some((t) => tickets.includes(t));
}

/** Resolves a document of a project: the entry set, the sections, the page, the diagram settings and the parties */
export function resolveDocument(project: ProjectModel, model: CatalogModel, files: DocumentsFile, document: DocumentSettings): ResolvedDocument {
  const profile = document.profile;
  const primary = primaryLanguage(project);
  const language = document.language;
  const { messages } = messagesFor(language);
  const savedScope = document.scope ? project.spec?.scopes?.find((s) => s.id === document.scope) : undefined;
  const mark = (text: string) => `${text} [${messages.untranslatedMark(primary)}]`;
  const out: Omit<ResolvedDocument, 'spec' | 'scope' | 'subject'> = {
    document: localizedEntry('document', document, language, primary),
    profile,
    language,
    page: pageOf(profile, document.page),
    diagrams: diagramsOf(profile, document.diagrams),
    sections: sectionsOf(profile, document.sections, Boolean(savedScope)),
    parties: (document.parties ?? [])
      .map((ref, i) => ({ ref, i, party: files.parties.find((p) => p.id === ref.party) }))
      .filter((x): x is { ref: NonNullable<DocumentSettings['parties']>[number]; i: number; party: Party } => Boolean(x.party))
      .map(({ ref, i, party }) => {
        const own = localizedEntry('document', document, language, primary).parties?.[i]?.label;
        return { party: localizedEntry('party', party, language, primary), role: ref.role, roleLabel: own ?? roleName(messages, ref.role), ...(own ? { label: own } : {}) };
      }),
    brand: document.brand ? ((): Brand | undefined => { const b = files.brands.find((x) => x.id === document.brand); return b ? localizedEntry('brand', b, language, primary) : undefined; })() : undefined,
    messages,
    leftOut: { drafts: 0, draftChanges: 0 },
    incomplete: [],
    otherChanges: [],
    badChanges: [],
    applied: [],
  };
  const filter = savedScope ? { scope: savedScope.id } : undefined;

  if (profile === 'review') {
    const scope = filter ? selectScope(project, model, filter) : undefined;
    const spec = buildSpec(project, model, { language, mark, ...(scope && !scope.errors.length ? { scope } : {}) });
    return { ...out, spec, ...(scope ? { scope } : {}) };
  }

  if (profile === 'overview') {
    // what is live and decided: no drafts, no deprecated entries; the planned changes are not shown
    const live = filterLifecycles(currentModel(model), (l) => l === 'approved' || l === 'implemented');
    const scope = filter ? selectScope(project, { ...live, changes: model.changes }, filter) : undefined;
    const spec = buildSpec(project, live, { language, mark, issues: validateModel(currentModel(model)), ...(scope && !scope.errors.length ? { scope } : {}) });
    return { ...out, spec, ...(scope ? { scope } : {}) };
  }

  // contract: the agreed state — approved and implemented entries with the approved changes applied
  const tickets = savedScope?.tickets;
  const approved = (model.changes ?? []).filter((c) => c.data.lifecycle === 'approved');
  const applied = approved.filter((c) => applicable(c.data, tickets));
  const notApplied = approved.filter((c) => !applied.includes(c));
  const draftChanges = (model.changes ?? []).filter((c) => c.data.lifecycle === 'draft').length;
  const current = currentModel(model);
  const planned = plannedModel(model, { only: applied.map((c) => c.data.change) });
  const newFromApproved = new Set<string>();
  const currentIds = (kind: ChangeEntryKind) => new Set(entriesOf(current, kind).map((e) => idOf(kind, e.data)));
  const have: Record<ChangeEntryKind, Set<string>> = { feature: currentIds('feature'), business_object: currentIds('business_object'), workflow: currentIds('workflow'), stream: currentIds('stream') };
  for (const c of applied) for (const e of c.data.entries) if (e.op !== 'delete' && !have[e.kind].has(e.id)) newFromApproved.add(`${e.kind}:${e.id}`);
  const agreedLifecycle = (kind: string, id: string, lifecycle: string) => lifecycle === 'approved' || lifecycle === 'implemented' || newFromApproved.has(`${kind}:${id}`);
  const agreed: CatalogModel = {
    ...planned,
    features: planned.features.filter((e) => agreedLifecycle('feature', e.data.id, e.data.lifecycle)).map((e) => (e.data.lifecycle === 'draft' ? { ...e, data: { ...e.data, lifecycle: 'approved' as const } } : e)),
    objects: planned.objects.filter((e) => agreedLifecycle('business_object', e.data.id, e.data.lifecycle)).map((e) => (e.data.lifecycle === 'draft' ? { ...e, data: { ...e.data, lifecycle: 'approved' as const } } : e)),
    workflows: planned.workflows.filter((e) => agreedLifecycle('workflow', e.data.workflow, e.data.lifecycle ?? 'draft')).map((e) => (e.data.lifecycle === 'draft' ? { ...e, data: { ...e.data, lifecycle: 'approved' as const } } : e)),
    streams: (planned.streams ?? []).filter((e) => agreedLifecycle('stream', e.data.stream, e.data.lifecycle ?? 'draft')).map((e) => (e.data.lifecycle === 'draft' ? { ...e, data: { ...e.data, lifecycle: 'approved' as const } } : e)),
    changes: [],
  };
  const scopeModel: CatalogModel = { ...agreed, changes: applied.map((c) => c) };
  const scope = filter ? selectScope(project, scopeModel, filter) : undefined;
  const spec = buildSpec(project, agreed, { language, mark, issues: validateModel(planned), ...(scope && !scope.errors.length ? { scope } : {}) });

  // the subject of the work: what the applied changes add, change and remove, against the entries now (R7)
  const subject: Subject = { entries: new Map() };
  const included = (kind: string, id: string) =>
    kind === 'feature' ? spec.features.some((f) => f.data.id === id) : kind === 'business_object' ? spec.objects.some((o) => o.data.id === id) : kind === 'workflow' ? spec.workflows.some((w) => w.data.workflow === id) : spec.streams.some((s) => s.data.stream === id);
  const dataOf = (m: CatalogModel, kind: ChangeEntryKind, id: string) => entriesOf(m, kind).find((e) => idOf(kind, e.data) === id)?.data as Record<string, unknown> | undefined;
  const markAll = (data: Record<string, unknown> | undefined, state: ItemState): Record<string, ItemState> => {
    const items: Record<string, ItemState> = {};
    for (const field of ['requirements', 'acceptance', 'constraints'] as const) for (const it of (data?.[field] as { id: string }[] | undefined) ?? []) items[itemKey(field, it.id)] = state;
    return items;
  };
  const entryKinds: [ChangeEntryKind, string[]][] = [
    ['feature', spec.features.map((f) => f.data.id)],
    ['business_object', spec.objects.map((o) => o.data.id)],
    ['workflow', spec.workflows.map((w) => w.data.workflow)],
    ['stream', spec.streams.map((s) => s.data.stream)],
  ];
  for (const [kind, ids] of entryKinds) {
    for (const id of ids) {
      const key = `${kind}:${id}`;
      const now = dataOf(current, kind, id);
      const ofChanges = applied.filter((c) => c.data.entries.some((e) => e.kind === kind && e.id === id));
      const after = dataOf(planned, kind, id);
      if (newFromApproved.has(key)) {
        subject.entries.set(key, { state: 'new', items: markAll(after, 'new'), removed: [], change: ofChanges[0]?.data.change });
      } else if ((now?.lifecycle ?? 'implemented') === 'approved') {
        subject.entries.set(key, { state: 'new', items: markAll(after, 'new'), removed: [] });
      } else if (ofChanges.length && now) {
        // what a contract contains: requirements, acceptance and constraints; tickets, decisions and the like are not its subject
        const keep = (d: { field: string }) => CONTRACT_FIELDS.has(d.field);
        // what people read: both versions without the fields for agents (x-audience, nested too) before the difference is taken
        const schema = catalogSchemas[kind];
        const full: EntryDiff = entryDiff(forAudience(now, schema, 'human'), forAudience(after ?? now, schema, 'human'));
        const diff: EntryDiff = { added: full.added.filter(keep), removed: full.removed.filter(keep), changed: full.changed.filter(keep), reordered: full.reordered.filter(keep) };
        const items = markAll(after, 'in_place');
        for (const d of diff.added) if (d.key) items[itemKey(d.field, d.key)] = 'new';
        for (const d of diff.changed) if (d.key) items[itemKey(d.field, d.key)] = 'changed';
        const wholeFieldChanged = diff.added.length + diff.changed.length + diff.removed.length + diff.reordered.length > 0;
        subject.entries.set(key, { state: wholeFieldChanged ? 'changed' : 'in_place', items, removed: diff.removed.map((d) => ({ field: d.field, key: d.key, text: removedText(messages, d.field, d.value, d.key) })), change: ofChanges[0].data.change });
        // an entry deleted by a change is not in the agreed model; nothing to mark
      } else {
        subject.entries.set(key, { state: 'in_place', items: markAll(after, 'in_place'), removed: [] });
      }
    }
  }
  // entries a change removes are named in the subject with their text, whether or not they are in the model any more
  for (const c of applied) {
    for (const e of c.data.entries) {
      if (e.op !== 'delete') continue;
      const old = dataOf(current, e.kind, e.id) as { name?: string } | undefined;
      if (!old) continue;
      subject.entries.set(`${e.kind}:${e.id}`, { state: 'changed', items: {}, removed: [{ field: e.kind, key: e.id, text: String(old.name ?? e.id) }], change: c.data.change });
    }
  }

  // what an included entry needs and the agreed model does not have (R6 of spec.document.check)
  const incomplete: ResolvedDocument['incomplete'] = [];
  const known = (kind: ChangeEntryKind, id: string) => included(kind, id) || dataOf(agreed, kind, id) !== undefined;
  const whereIs = (kind: ChangeEntryKind, id: string): Pick<ResolvedDocument['incomplete'][number], 'where' | 'change'> => {
    if (dataOf(current, kind, id)) return { where: 'draft' };
    const other = notApplied.find((c) => c.data.entries.some((e) => e.kind === kind && e.id === id && e.op !== 'delete'));
    return other ? { where: 'change', change: other.data.change } : { where: 'missing' };
  };
  const need = (entry: string, kind: ChangeEntryKind, id: string) => {
    if (!known(kind, id)) incomplete.push({ entry, needs: `${kind}:${id}`, ...whereIs(kind, id) });
  };
  for (const f of spec.features) {
    for (const id of f.data.calls ?? []) if (!scope || scope.features.has(id) || !scope.outsideIds.has(id)) need(f.data.id, 'feature', id);
    for (const o of f.data.objects ?? []) need(f.data.id, 'business_object', o.id);
  }
  // a workflow of a scope is context: its steps outside the scope are named, not needed
  for (const w of spec.workflows) for (const id of w.data.steps ?? []) if (!scope || scope.features.has(id)) need(w.data.workflow, 'feature', id);

  const otherChanges: ResolvedDocument['otherChanges'] = [];
  for (const c of notApplied) for (const e of c.data.entries) if (included(e.kind, e.id)) otherChanges.push({ entry: `${e.kind}:${e.id}`, change: c.data.change });
  const badChanges: ResolvedDocument['badChanges'] = [];
  const seen = new Map<string, string>();
  for (const c of applied) {
    for (const e of c.data.entries) {
      const cur = dataOf(current, e.kind, e.id);
      if (e.base && cur && entryFingerprint(cur) !== e.base) badChanges.push({ change: c.data.change, entry: `${e.kind}:${e.id}`, reason: 'stale' });
      const prior = seen.get(`${e.kind}:${e.id}`);
      if (prior && prior !== c.data.change) badChanges.push({ change: c.data.change, entry: `${e.kind}:${e.id}`, reason: 'conflict' });
      seen.set(`${e.kind}:${e.id}`, c.data.change);
    }
  }
  // drafts left out: those the scope would select (all of them without a scope)
  const everything = filter ? selectScope(project, { ...planned, changes: applied }, filter) : undefined;
  const draftsOut = planned.features.filter((e) => e.data.lifecycle === 'draft' && !newFromApproved.has(`feature:${e.data.id}`) && (!everything || everything.features.has(e.data.id))).length;
  const leftOut = { drafts: draftsOut, draftChanges };
  return { ...out, spec, ...(scope ? { scope } : {}), subject, leftOut, incomplete: incomplete.sort((a, b) => compareEn(a.entry + a.needs, b.entry + b.needs)), otherChanges, badChanges, applied: applied.map((c) => c.data.change) };
}

function filterLifecycles(model: CatalogModel, keep: (l: string) => boolean): CatalogModel {
  return {
    ...model,
    features: model.features.filter((e) => keep(e.data.lifecycle)),
    objects: model.objects.filter((e) => keep(e.data.lifecycle)),
    workflows: model.workflows.filter((e) => keep(e.data.lifecycle ?? 'draft')),
    streams: (model.streams ?? []).filter((e) => keep(e.data.lifecycle ?? 'draft')),
    changes: [],
  };
}
