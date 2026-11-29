/**
 * Creation and change dates of catalog entries (PRODUCTCREATOR-59, catalog.entry.stamp). The storage stamps them
 * on every save — the one place writes from the app, MCP, plans and implemented changes go through:
 * - created: set on the first save, kept afterwards (also when the entry moves to another component);
 * - updated: set when the content changed; a save that changes nothing keeps both dates as they are;
 * - values sent by a client are ignored.
 * ISO 8601 date-time in UTC without milliseconds: 2026-11-28T17:46:42Z.
 */
export const DATE_FIELDS = ['created', 'updated'] as const;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

export function isoNow(now: Date = new Date()): string {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** The entry without its dates */
export function withoutDates<T>(data: T): T {
  if (!isRec(data)) return data;
  const { created: _created, updated: _updated, ...rest } = data;
  return rest as T;
}

/** Content for comparison: no dates, no empty values ('' [] {} undefined), keys in order */
function content(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(content);
  if (!isRec(v)) return v;
  const out: Rec = {};
  for (const key of Object.keys(v).sort()) {
    const value = content(v[key]);
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length) || (isRec(value) && !Object.keys(value).length)) continue;
    out[key] = value;
  }
  return out;
}

export function sameContent(a: unknown, b: unknown): boolean {
  return JSON.stringify(content(withoutDates(a))) === JSON.stringify(content(withoutDates(b)));
}

/** The entry to write, with the dates the storage sets; the dates go before the translations (i18n) */
export function stampDates<T extends object>(previous: T | null | undefined, next: T, now: Date = new Date()): T {
  const prev = (previous ?? null) as Rec | null;
  const { i18n, ...rest } = withoutDates(next) as Rec;
  let dates: Rec;
  if (prev && sameContent(prev, next)) {
    // nothing changed: the dates stay as they are (an entry saved before the dates existed stays without them)
    dates = { ...(prev.created ? { created: prev.created } : {}), ...(prev.updated ? { updated: prev.updated } : {}) };
  } else {
    const stamp = isoNow(now);
    dates = { created: prev?.created ?? stamp, updated: stamp };
  }
  return { ...rest, ...dates, ...(i18n !== undefined ? { i18n } : {}) } as T;
}
