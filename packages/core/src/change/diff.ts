/**
 * What a change does to an entry (PRODUCTCREATOR-44, spec.change.render, catalog.change.review): items added,
 * removed and changed, field by field. Pure (no Node modules): used by the spec and the renderer.
 *
 * Lists of items with an id (requirements R1…, acceptance, decisions, stages ST1…, KPIs) or a name (fields of an
 * object) are compared item by item; lists of values (emits, consumes, calls, steps, tickets, actors) as sets;
 * object references of a feature by object id; everything else as a whole value. Translations (i18n) are left
 * out: they follow the texts; so are the dates created / updated.
 */
export interface DiffItem {
  /** Field of the entry, e.g. requirements, emits, description */
  field: string;
  /** Item key inside a list (R4, ST2, a field name, an event); absent for a whole field */
  key?: string;
  /** Short text of the item: its text, name or value */
  text?: string;
}

export interface ChangedItem extends DiffItem {
  from?: string;
  to?: string;
}

export interface EntryDiff {
  added: DiffItem[];
  removed: DiffItem[];
  changed: ChangedItem[];
}

// translations follow the texts; dates follow the content (PRODUCTCREATOR-59)
const SKIP = new Set(['i18n', 'created', 'updated']);
type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (isRec(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

/** A readable one-line form of a value */
export function shortText(v: unknown, max = 160): string {
  let text: string;
  if (v === undefined || v === null) text = '';
  else if (typeof v === 'string') text = v;
  else if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) text = v.join(', ');
  else if (isRec(v)) text = String(v.text ?? v.name ?? v.decision ?? v.question ?? v.title ?? JSON.stringify(v));
  else text = JSON.stringify(v);
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** The key of a list item: id, name (fields), or id of an object reference */
function keyOf(item: unknown): string | null {
  if (!isRec(item)) return null;
  if (typeof item.id === 'string') return item.id;
  if (typeof item.name === 'string') return item.name;
  return null;
}

export function entryDiff(current: unknown, proposed: unknown): EntryDiff {
  const diff: EntryDiff = { added: [], removed: [], changed: [] };
  const a = isRec(current) ? current : {};
  const b = isRec(proposed) ? proposed : {};
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => !SKIP.has(f));
  for (const field of fields) {
    const before = a[field];
    const after = b[field];
    if (same(before, after) || ((before === undefined || before === '' || (Array.isArray(before) && !before.length)) && (after === undefined || after === '' || (Array.isArray(after) && !after.length)))) continue;
    const listA = Array.isArray(before) ? before : before === undefined ? [] : null;
    const listB = Array.isArray(after) ? after : after === undefined ? [] : null;
    if (listA && listB && [...listA, ...listB].every((x) => keyOf(x) !== null)) {
      const mapA = new Map(listA.map((x) => [keyOf(x) as string, x]));
      const mapB = new Map(listB.map((x) => [keyOf(x) as string, x]));
      // the text of an item is what it says besides its key (a field: its type and description)
      const textOf = (x: unknown, key: string) => {
        const text = shortText(x);
        if (text !== key || !isRec(x)) return text;
        return shortText([x.type, x.description].filter((v) => typeof v === 'string' && v).join(' — '));
      };
      for (const [key, x] of mapB) {
        if (!mapA.has(key)) diff.added.push({ field, key, text: textOf(x, key) });
        else if (!same(mapA.get(key), x)) diff.changed.push({ field, key, from: shortText(mapA.get(key)), to: shortText(x) });
      }
      for (const [key, x] of mapA) if (!mapB.has(key)) diff.removed.push({ field, key, text: textOf(x, key) });
      continue;
    }
    if (listA && listB && [...listA, ...listB].every((x) => typeof x !== 'object')) {
      const setA = new Set(listA.map(String));
      const setB = new Set(listB.map(String));
      for (const x of setB) if (!setA.has(x)) diff.added.push({ field, key: x });
      for (const x of setA) if (!setB.has(x)) diff.removed.push({ field, key: x });
      continue;
    }
    // an empty value is no value: '' → text is an addition, text → '' a removal
    const empty = (v: unknown) => v === undefined || v === null || v === '';
    if (empty(before)) diff.added.push({ field, text: shortText(after) });
    else if (empty(after)) diff.removed.push({ field, text: shortText(before) });
    else diff.changed.push({ field, from: shortText(before), to: shortText(after) });
  }
  return diff;
}
