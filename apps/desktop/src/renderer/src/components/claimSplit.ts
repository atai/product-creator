/** Split a requirement into checkable claims with source spans (catalog.feature.claim). */

export interface Claim {
  /** 1-based index in the current split */
  index: number;
  text: string;
  start: number;
  end: number;
}

const SPLIT = /(?<=[.!?])\s+(?=[A-ZА-ЯЁ])|(?<=;)\s+/;

function claimsFromRanges(text: string, ranges: { start: number; end: number }[]): Claim[] {
  return ranges
    .map((r) => ({ start: r.start, end: r.end, text: text.slice(r.start, r.end).trim() }))
    .filter((r) => r.text.length > 0)
    .map((r, i) => ({ ...r, index: i + 1 }));
}

/** Ordered claims of a requirement, each with the span it occupies in the original text */
export function splitRequirementClaims(text: string): Claim[] {
  const source = text ?? '';
  if (!source.trim()) return [];
  const ranges: { start: number; end: number }[] = [];
  let cursor = 0;
  const parts = source.split(SPLIT);
  if (parts.length <= 1) return [{ index: 1, text: source.trim(), start: 0, end: source.length }];
  for (const part of parts) {
    const at = source.indexOf(part, cursor);
    const start = at < 0 ? cursor : at;
    const end = start + part.length;
    ranges.push({ start, end });
    cursor = end;
  }
  const claims = claimsFromRanges(source, ranges);
  return claims.length ? claims : [{ index: 1, text: source.trim(), start: 0, end: source.length }];
}

/** One claim covering the full requirement text */
export function showWholeClaim(text: string): Claim[] {
  const source = text ?? '';
  return [{ index: 1, text: source, start: 0, end: source.length }];
}

/** Merge neighbouring claims [from, to] (1-based, inclusive) into one */
export function mergeClaims(text: string, claims: Claim[], from: number, to: number): Claim[] {
  if (!claims.length) return showWholeClaim(text);
  const a = Math.max(1, Math.min(from, to));
  const b = Math.min(claims.length, Math.max(from, to));
  const head = claims.filter((c) => c.index < a);
  const merged = claims.filter((c) => c.index >= a && c.index <= b);
  const tail = claims.filter((c) => c.index > b);
  const start = merged[0]?.start ?? 0;
  const end = merged[merged.length - 1]?.end ?? text.length;
  const next = [...head, { index: 0, text: text.slice(start, end).trim(), start, end }, ...tail];
  return next.map((c, i) => ({ ...c, index: i + 1 }));
}
