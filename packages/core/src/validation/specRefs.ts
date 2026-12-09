import type { Feature } from '../types';
import type { ModelEntry, ValidationIssue } from './model';

/**
 * References to spec items of other features (PRODUCTCREATOR-41, validation.spec_refs.check).
 *
 * A reference is `<featureId>#<kind><n>` with the kind R, A, C, D or Q. It is found in the texts of the spec items as
 * written (not inside `code`), and it is held by three fields: `covers` of a criterion (R<n> of its own feature or
 * <featureId>#R<n>), `refines` of a requirement (<featureId>#R<n> it details) and `supersedes` of a decision (D<n> or
 * <featureId>#D<n> it replaces). Pure functions over a list of features: the checks, the impact, the spec and the
 * agent bundle read the references from here.
 */

export type RefKind = 'R' | 'A' | 'C' | 'D' | 'Q';
export type RefVia = 'text' | 'covers' | 'refines' | 'supersedes';

/** The list of a feature that holds the items of each kind */
export const KIND_LIST = { R: 'requirements', A: 'acceptance', C: 'constraints', D: 'decisions', Q: 'open_questions' } as const;

/** The kind a field takes (covers and refines take R, supersedes takes D); a text takes any kind */
const FIELD_KIND: Record<Exclude<RefVia, 'text'>, RefKind> = { covers: 'R', refines: 'R', supersedes: 'D' };

const FEATURE_ID = '[a-z0-9_]+\\.[a-z0-9_]+\\.[a-z0-9_]+';
const ITEM = '[RACDQ][1-9][0-9]*';
/** `shop.order.create#R1` in a text: not glued to a longer word or path, not followed by more letters or digits */
const TEXT_REF = new RegExp(`(?<![A-Za-z0-9_./#-])(${FEATURE_ID})#(${ITEM})(?![A-Za-z0-9_])`, 'g');
const FIELD_REF = new RegExp(`^(?:(${FEATURE_ID})#)?(${ITEM})$`);

export interface ItemRef {
  feature: string;
  /** R1, A2, … */
  item: string;
}

/** One reference found in a feature */
export interface FoundRef {
  from: ItemRef;
  to: ItemRef;
  via: RefVia;
  /** Where it is written, e.g. `acceptance[0].covers[1]` or `requirements[2].text` */
  path: string;
  /** As written */
  raw: string;
  /** The field does not take this kind (covers: not R, supersedes: not D) */
  wrongKind?: true;
}

/** The reference in a field value; null: not a reference at all (bad syntax) */
export function parseFieldRef(value: unknown, own: string): ItemRef | null {
  if (typeof value !== 'string') return null;
  const m = FIELD_REF.exec(value);
  return m ? { feature: m[1] ?? own, item: m[2] } : null;
}

/** Text with the code spans blanked out (same length): what is in `code` is an example, not a reference */
const withoutCode = (text: string): string => text.replace(/`[^`]*`/g, (s) => ' '.repeat(s.length));

/** The references written in a text, with their place in it */
export function textRefs(text: string): { feature: string; item: string; index: number; raw: string }[] {
  const out: { feature: string; item: string; index: number; raw: string }[] = [];
  for (const m of withoutCode(text).matchAll(TEXT_REF)) out.push({ feature: m[1], item: m[2], index: m.index as number, raw: m[0] });
  return out;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** The texts of the items of a feature: where they are and which item they belong to */
export function itemTexts(f: Feature): { item: string; path: string; text: string }[] {
  const out: { item: string; path: string; text: string }[] = [];
  const add = (list: string, i: number, id: unknown, key: string, v: unknown) => {
    const text = str(v);
    if (text && typeof id === 'string') out.push({ item: id, path: `${list}[${i}].${key}`, text });
  };
  arr<Record<string, unknown>>(f.requirements).forEach((r, i) => add('requirements', i, r?.id, 'text', r?.text));
  arr<Record<string, unknown>>(f.acceptance).forEach((a, i) => {
    for (const key of ['given', 'when', 'then', 'text']) add('acceptance', i, a?.id, key, a?.[key]);
  });
  arr<Record<string, unknown>>(f.constraints).forEach((c, i) => add('constraints', i, c?.id, 'text', c?.text));
  arr<Record<string, unknown>>(f.decisions).forEach((d, i) => {
    add('decisions', i, d?.id, 'decision', d?.decision);
    add('decisions', i, d?.id, 'reason', d?.reason);
  });
  arr<Record<string, unknown>>(f.open_questions).forEach((q, i) => add('open_questions', i, q?.id, 'question', q?.question));
  return out;
}

/** Every reference of the features: in fields (covers, refines, supersedes) and in texts. A field value with bad syntax is left to the schema */
export function collectRefs(features: Feature[]): FoundRef[] {
  const out: FoundRef[] = [];
  for (const f of features) {
    const own = f.id;
    const field = (via: Exclude<RefVia, 'text'>, itemId: unknown, list: string, i: number, key: string, values: unknown) => {
      if (typeof itemId !== 'string') return;
      arr<unknown>(values).forEach((v, j) => {
        const to = parseFieldRef(v, own);
        if (!to) return;
        const wrong = !to.item.startsWith(FIELD_KIND[via]);
        out.push({ from: { feature: own, item: itemId }, to, via, path: `${list}[${i}].${key}[${j}]`, raw: String(v), ...(wrong ? { wrongKind: true as const } : {}) });
      });
    };
    arr<Record<string, unknown>>(f.acceptance).forEach((a, i) => field('covers', a?.id, 'acceptance', i, 'covers', a?.covers));
    arr<Record<string, unknown>>(f.requirements).forEach((r, i) => field('refines', r?.id, 'requirements', i, 'refines', r?.refines));
    arr<Record<string, unknown>>(f.decisions).forEach((d, i) => field('supersedes', d?.id, 'decisions', i, 'supersedes', d?.supersedes));
    for (const t of itemTexts(f)) {
      for (const r of textRefs(t.text)) out.push({ from: { feature: own, item: t.item }, to: { feature: r.feature, item: r.item }, via: 'text', path: t.path, raw: r.raw });
    }
  }
  return out;
}

/** The ids of the items of a feature, by kind letter: `R1` … */
export function itemIds(f: Feature | undefined): Set<string> {
  const ids = new Set<string>();
  if (!f) return ids;
  for (const list of Object.values(KIND_LIST)) for (const item of arr<{ id?: unknown }>((f as unknown as Record<string, unknown>)[list])) if (typeof item?.id === 'string') ids.add(item.id);
  return ids;
}

/** Does the reference point at an existing item (feature and item); the kind of the field is checked apart */
export function resolves(features: Map<string, Feature>, to: ItemRef): boolean {
  return itemIds(features.get(to.feature)).has(to.item);
}

const key = (r: ItemRef) => `${r.feature}#${r.item}`;

/** unknown_spec_ref and superseded_not_marked of the features (the model check of validation.spec_refs.check R2) */
export function specRefIssues(entries: ModelEntry<Feature>[], found?: FoundRef[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const features = new Map(entries.map((e) => [e.data.id, e.data]));
  const entryOf = new Map(entries.map((e) => [e.data.id, e]));
  const at = (id: string) => {
    const e = entryOf.get(id);
    return { kind: 'feature' as const, id, ...(e?.file ? { file: e.file } : {}), ...(e?.component ? { component: e.component } : {}) };
  };
  const refs = found ?? collectRefs(entries.map((e) => e.data));
  for (const r of refs) {
    const target = key(r.to);
    const where = r.via === 'text' ? `the text of ${r.from.item}` : `${r.from.item} (${r.via})`;
    let problem: string | undefined;
    if (!features.has(r.to.feature)) problem = `feature "${r.to.feature}" does not exist`;
    else if (r.via !== 'text' && r.wrongKind) problem = `${r.via} takes ${FIELD_KIND[r.via as Exclude<RefVia, 'text'>]} items, but ${r.to.item} is ${KIND_LIST[r.to.item[0] as RefKind]}`;
    else if (!resolves(features, r.to)) problem = `${r.to.feature} has no item ${r.to.item}`;
    // a bare covers of a missing requirement of the own feature is the business of unknown_requirement, which stays as it was
    if (!problem || (r.via === 'covers' && !r.raw.includes('#') && !r.wrongKind)) continue;
    issues.push({
      severity: r.via === 'text' ? 'warning' : 'error',
      code: 'unknown_spec_ref',
      ...at(r.from.feature),
      field: r.path,
      message: `${where} refers to ${target}: ${problem}. ${r.via === 'text' ? 'Fix the reference, or write it in `code` if it is not one.' : 'Use an existing item of the right kind.'}`,
    });
  }

  // a decision replaced by an accepted decision must say so itself
  for (const r of refs) {
    if (r.via !== 'supersedes' || r.wrongKind) continue;
    const by = features.get(r.from.feature)?.decisions?.find((d) => d.id === r.from.item);
    if (!by || (by.status ?? 'accepted') !== 'accepted') continue;
    const targetFeature = features.get(r.to.feature);
    const index = arr<{ id?: string }>(targetFeature?.decisions).findIndex((d) => d?.id === r.to.item);
    if (!targetFeature || index < 0) continue;
    if (targetFeature.decisions?.[index].status !== 'superseded') {
      issues.push({
        severity: 'warning',
        code: 'superseded_not_marked',
        ...at(r.to.feature),
        field: `decisions[${index}].status`,
        message: `Decision ${r.to.item} is replaced by ${key(r.from)}, but is not marked superseded. Set its status to superseded.`,
      });
    }
  }
  return issues;
}

/** Requirements of a feature that criteria of other features cover (`<featureId>#R<n>` in covers): they count as covered (R3) */
export function coveredFromOutside(features: Feature[], featureId: string): Set<string> {
  const covered = new Set<string>();
  for (const r of collectRefs(features)) if (r.via === 'covers' && r.to.feature === featureId) covered.add(r.to.item);
  return covered;
}

/** A reference with the place it is written at, for the lists of the impact, the spec and the agent bundle */
export interface RefView {
  feature: string;
  item: string;
  via: RefVia;
  /** Where in the referring feature, for a field or a text */
  path: string;
}

/** What refers to the items of one feature: item id → the items of other features that refer to it */
export function referrersOf(refs: FoundRef[], featureId: string): Map<string, RefView[]> {
  const out = new Map<string, RefView[]>();
  for (const r of refs) {
    if (r.to.feature !== featureId || r.from.feature === featureId) continue;
    const list = out.get(r.to.item) ?? [];
    list.push({ feature: r.from.feature, item: r.from.item, via: r.via, path: r.path });
    out.set(r.to.item, list);
  }
  return out;
}

/** What the items of one feature refer to in other features: item id → targets (existing or not) */
export function referencesOf(refs: FoundRef[], featureId: string): Map<string, RefView[]> {
  const out = new Map<string, RefView[]>();
  for (const r of refs) {
    if (r.from.feature !== featureId || r.to.feature === featureId) continue;
    const list = out.get(r.from.item) ?? [];
    list.push({ feature: r.to.feature, item: r.to.item, via: r.via, path: r.path });
    out.set(r.from.item, list);
  }
  return out;
}

/** An item with what refers to it, for the impact of a feature, GET /api/spec-refs and the change check */
export interface ItemReferrers {
  item: string;
  referredBy: (RefView & { name?: string; component?: string })[];
}

/** Per item of the feature (in the order of its spec) the items of other features that refer to it; items nobody refers to are left out */
export function itemReferrers(entries: ModelEntry<Feature>[], featureId: string): ItemReferrers[] {
  const target = entries.find((e) => e.data.id === featureId);
  const names = new Map(entries.map((e) => [e.data.id, e]));
  const referrers = referrersOf(collectRefs(entries.map((e) => e.data)), featureId);
  const order = target ? [...itemIds(target.data)] : [];
  // items that no longer exist but are still referred to come last
  const ids = [...order, ...[...referrers.keys()].filter((id) => !order.includes(id))];
  return ids
    .filter((id) => referrers.has(id))
    .map((item) => ({
      item,
      referredBy: (referrers.get(item) ?? []).map((r) => ({ ...r, name: names.get(r.feature)?.data.name, component: names.get(r.feature)?.component })),
    }));
}

/** The text with each valid reference replaced by what `show` makes of it; the references in `code` and unknown ones stay as written */
export function mapTextRefs(text: string, show: (ref: { feature: string; item: string; raw: string }) => string | undefined): string {
  const found = textRefs(text);
  if (!found.length) return text;
  let out = '';
  let last = 0;
  for (const r of found) {
    const shown = show(r);
    if (shown === undefined) continue;
    out += text.slice(last, r.index) + shown;
    last = r.index + r.raw.length;
  }
  return out + text.slice(last);
}

/** A reference as the API and the agent bundle give it: resolved to a feature (name) and an item */
export interface ResolvedRef extends RefView {
  name?: string;
  component?: string;
  /** The feature and the item exist */
  exists: boolean;
}

/** The references of the items of one feature, resolved, and the items of other features that refer to them (GET /api/spec-refs, validation.spec_refs.check R6) */
export interface FeatureSpecRefs {
  feature: string;
  exists: boolean;
  items: { item: string; refers: ResolvedRef[]; referredBy: ResolvedRef[] }[];
}

export function featureSpecRefs(entries: ModelEntry<Feature>[], featureId: string, found?: FoundRef[]): FeatureSpecRefs {
  const byId = new Map(entries.map((e) => [e.data.id, e]));
  const refs = found ?? collectRefs(entries.map((e) => e.data));
  const refers = referencesOf(refs, featureId);
  const referredBy = referrersOf(refs, featureId);
  const own = byId.get(featureId);
  const resolve = (r: RefView): ResolvedRef => {
    const target = byId.get(r.feature);
    return { ...r, ...(target ? { name: target.data.name } : {}), ...(target?.component ? { component: target.component } : {}), exists: itemIds(target?.data).has(r.item) };
  };
  const order = own ? [...itemIds(own.data)] : [];
  const ids = [...order, ...[...new Set([...refers.keys(), ...referredBy.keys()])].filter((id) => !order.includes(id))];
  return {
    feature: featureId,
    exists: Boolean(own),
    items: ids.filter((id) => refers.has(id) || referredBy.has(id)).map((item) => ({ item, refers: (refers.get(item) ?? []).map(resolve), referredBy: (referredBy.get(item) ?? []).map(resolve) })),
  };
}
