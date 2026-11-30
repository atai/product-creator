/**
 * What a change does to an entry (PRODUCTCREATOR-44, spec.change.render, catalog.change.review): items added,
 * removed and changed, field by field. Pure (no Node modules): used by the spec, the work package and the renderer.
 *
 * Nothing is cut or summarised (PRODUCTCREATOR-19, spec.work_package.build R5, spec.change.render R5,
 * catalog.change.review R7): every item carries its exact value, with all nested properties; a new order of a list
 * is a difference of its own. `applyEntryDiff` rebuilds the proposed entry from the current one and the difference,
 * which is how the work package proves it is complete. `describe` is the complete readable text of a value.
 *
 * Lists of items with an id (requirements R1…, acceptance, decisions, stages ST1…, KPIs) or a name (fields of an
 * object) are compared item by item; lists of values (emits, consumes, calls, steps, tickets, actors) value by
 * value; object references of a feature by object id; everything else as a whole value. Translations (i18n) are left
 * out: they follow the texts; so are the dates created / updated.
 */
export interface DiffItem {
  /** Field of the entry, e.g. requirements, emits, description */
  field: string;
  /** Item key inside a list (R4, ST2, a field name, an event); absent for a whole field */
  key?: string;
  /** The exact value: the whole item of a list, the value of a list of values, or the whole value of a field */
  value?: unknown;
}

export interface ChangedItem {
  field: string;
  key?: string;
  /** The exact old and new value (the whole item or the whole field) */
  from?: unknown;
  to?: unknown;
}

/** A list in a new order: the keys of the items (a list of items) or the values (a list of values), old and new */
export interface ReorderedItem {
  field: string;
  from: unknown[];
  to: unknown[];
}

export interface EntryDiff {
  added: DiffItem[];
  removed: DiffItem[];
  changed: ChangedItem[];
  reordered: ReorderedItem[];
}

// translations follow the texts; dates follow the content (PRODUCTCREATOR-59)
export const DIFF_SKIP = new Set(['i18n', 'created', 'updated']);
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** No value: nothing, an empty text or an empty list */
export const isEmptyValue = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/** Equal values; the order of the keys of an object does not matter, the order of a list does */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (isRec(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

const MAIN_TEXT = ['text', 'name', 'decision', 'question', 'title'];
const indent = (text: string) => text.replace(/^/gm, '  ');
const isPlain = (v: unknown) => v === null || typeof v !== 'object';

/**
 * The complete readable text of a value: a text as it is (new lines kept), a list of values joined, an item as its
 * main text followed by every other property (`priority: must`), nested values indented. With the key of the item
 * its own id or name is left out (it is shown next to it). Nothing is shortened.
 */
export function describe(v: unknown, key?: string): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) {
    if (v.every(isPlain)) return v.map((x) => describe(x)).join(', ');
    return v.map((x) => `- ${describe(x).replace(/\n/g, '\n  ')}`).join('\n');
  }
  const entries = Object.entries(v).filter(([k, x]) => x !== undefined && !(key !== undefined && (k === 'id' || k === 'name') && x === key));
  const main = MAIN_TEXT.find((k) => entries.some(([e, x]) => e === k && typeof x === 'string'));
  const lines: string[] = [];
  if (main) lines.push(String((v as Rec)[main]));
  for (const [k, x] of entries) {
    if (k === main) continue;
    if (isPlain(x) && !(typeof x === 'string' && x.includes('\n'))) lines.push(`${k}: ${describe(x)}`);
    else if (Array.isArray(x) && x.every(isPlain)) lines.push(`${k}: ${describe(x)}`);
    else lines.push(`${k}:\n${indent(describe(x))}`);
  }
  return lines.join('\n');
}

/**
 * How an added or removed item is shown (catalog.change.review R7): its text, and its key only where the key says
 * something the text does not. A value of a list of values (a ticket, an event) is its own key: it is shown once.
 * The key of an item (an object) is shown next to its text.
 */
export function itemText(d: { key?: string; value?: unknown }): { key?: string; text: string } {
  const text = describe(d.value, d.key);
  const isItem = typeof d.value === 'object' && d.value !== null;
  return d.key === undefined || (!isItem && text === d.key) ? { text } : { key: d.key, text };
}

/** The key of a list item: id, name (fields), or id of an object reference */
function keyOf(item: unknown): string | null {
  if (!isRec(item)) return null;
  if (typeof item.id === 'string') return item.id;
  if (typeof item.name === 'string') return item.name;
  return null;
}

const asList = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : isEmptyValue(v) ? [] : null);
const sameOrder = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => sameValue(x, b[i]));

export function entryDiff(current: unknown, proposed: unknown): EntryDiff {
  const diff: EntryDiff = { added: [], removed: [], changed: [], reordered: [] };
  const a = isRec(current) ? current : {};
  const b = isRec(proposed) ? proposed : {};
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => !DIFF_SKIP.has(f));
  for (const field of fields) {
    const before = a[field];
    const after = b[field];
    if (sameValue(before, after) || (isEmptyValue(before) && isEmptyValue(after))) continue;
    const listA = asList(before);
    const listB = asList(after);
    const keysOf = (list: unknown[]) => list.map(keyOf);
    const unique = (keys: (string | null)[]) => new Set(keys).size === keys.length;
    if (listA && listB && [...listA, ...listB].every((x) => keyOf(x) !== null) && unique(keysOf(listA)) && unique(keysOf(listB))) {
      const mapA = new Map(listA.map((x) => [keyOf(x) as string, x]));
      const mapB = new Map(listB.map((x) => [keyOf(x) as string, x]));
      for (const [key, x] of mapB) {
        if (!mapA.has(key)) diff.added.push({ field, key, value: x });
        else if (!sameValue(mapA.get(key), x)) diff.changed.push({ field, key, from: mapA.get(key), to: x });
      }
      for (const [key, x] of mapA) if (!mapB.has(key)) diff.removed.push({ field, key, value: x });
      const natural = [...[...mapA.keys()].filter((k) => mapB.has(k)), ...[...mapB.keys()].filter((k) => !mapA.has(k))];
      if (!sameOrder(natural, [...mapB.keys()])) diff.reordered.push({ field, from: [...mapA.keys()], to: [...mapB.keys()] });
      continue;
    }
    if (listA && listB && [...listA, ...listB].every(isPlain)) {
      // values, counted: a value that is in the list twice is two values
      const left = [...listA];
      const added: unknown[] = [];
      for (const x of listB) {
        const at = left.findIndex((y) => sameValue(x, y));
        if (at >= 0) left.splice(at, 1);
        else added.push(x);
      }
      for (const x of added) diff.added.push({ field, key: String(x), value: x });
      for (const x of left) diff.removed.push({ field, key: String(x), value: x });
      const rest = [...listA];
      for (const x of left) rest.splice(rest.findIndex((y) => sameValue(x, y)), 1);
      if (!sameOrder([...rest, ...added], listB)) diff.reordered.push({ field, from: [...listA], to: [...listB] });
      continue;
    }
    // an empty value is no value: '' → text is an addition, text → '' a removal
    if (isEmptyValue(before)) diff.added.push({ field, value: after });
    else if (isEmptyValue(after)) diff.removed.push({ field, value: before });
    else diff.changed.push({ field, from: before, to: after });
  }
  return diff;
}

/**
 * The proposed entry from the current one and the difference of `entryDiff` (the inverse of it): the work package
 * proves it is complete by rebuilding every entry. The result has no translations and no dates.
 */
export function applyEntryDiff(current: unknown, diff: EntryDiff): Rec {
  const out: Rec = {};
  if (isRec(current)) for (const [k, v] of Object.entries(current)) if (!DIFF_SKIP.has(k)) out[k] = structuredClone(v);
  const fields = new Set([...diff.added, ...diff.removed, ...diff.changed, ...diff.reordered].map((d) => d.field));
  for (const field of fields) {
    const added = diff.added.filter((d) => d.field === field);
    const removed = diff.removed.filter((d) => d.field === field);
    const changed = diff.changed.filter((d) => d.field === field);
    const order = diff.reordered.find((d) => d.field === field);
    const whole = [...added, ...removed, ...changed].filter((d) => d.key === undefined);
    if (whole.length) {
      if (changed.length) out[field] = structuredClone(changed[0].to);
      else if (added.length) out[field] = structuredClone(added[0].value);
      else delete out[field];
      continue;
    }
    let list = Array.isArray(out[field]) ? (out[field] as unknown[]) : [];
    const keyed = list.some(isRec) || [...added, ...removed].some((d) => isRec(d.value)) || changed.length > 0;
    if (keyed) {
      const gone = new Set(removed.map((d) => d.key));
      const replaced = new Map(changed.map((d) => [d.key, d.to]));
      list = list.filter((x) => !gone.has(keyOf(x) ?? '')).map((x) => (replaced.has(keyOf(x) ?? '') ? structuredClone(replaced.get(keyOf(x) ?? '')) : x));
      list.push(...added.map((d) => structuredClone(d.value)));
      if (order) {
        const at = new Map(list.map((x) => [keyOf(x), x]));
        list = (order.to as string[]).map((k) => at.get(k)).filter((x) => x !== undefined);
      }
    } else {
      for (const d of removed) {
        const at = list.findIndex((x) => sameValue(x, d.value));
        if (at >= 0) list.splice(at, 1);
      }
      list.push(...added.map((d) => d.value));
      if (order) list = [...order.to];
    }
    if (list.length) out[field] = list;
    else delete out[field];
  }
  return out;
}
