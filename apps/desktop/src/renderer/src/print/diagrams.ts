/**
 * Placement of diagrams on sheets (PRODUCTCREATOR-19, spec.document.layout R2–R7): pure, so its limits are tested without
 * a browser. A diagram is measured in the directions TB and LR (natural size at a base font); `auto` takes the smallest
 * sheet from A4 to `maxSheet` where the text is at least 10 pt on an overview and 6 pt on a detail; of equal sizes the
 * larger text wins, then landscape. A fixed sheet size or orientation is always kept: a diagram that does not fit it is
 * split further and measured again. Diagrams are never enlarged above 12 pt.
 */
export const SHEETS = {
  A4: { w: 210, h: 297 },
  A3: { w: 297, h: 420 },
  A2: { w: 420, h: 594 },
  A1: { w: 594, h: 841 },
  Letter: { w: 215.9, h: 279.4 },
  Tabloid: { w: 279.4, h: 431.8 },
  'ANSI C': { w: 431.8, h: 558.8 },
  'ANSI D': { w: 558.8, h: 863.6 },
} as const;
export type SheetName = keyof typeof SHEETS;
export const SHEETS_A: SheetName[] = ['A4', 'A3', 'A2', 'A1'];
export const SHEETS_LETTER: SheetName[] = ['Letter', 'Tabloid', 'ANSI C', 'ANSI D'];
export type Paper = 'A' | 'Letter';
export const sheetsOf = (paper: Paper): SheetName[] => (paper === 'Letter' ? SHEETS_LETTER : SHEETS_A);

export const MIN_PT = { overview: 10, detail: 6 } as const;
export const MAX_PT = 12;
/** A detail diagram stays inline when it takes at most this share of the page height */
export const INLINE_MAX_HEIGHT = 0.6;
/** Margin of a sheet and the space of the title and legend, in mm */
export const SHEET_MARGIN_MM = 10;
export const SHEET_HEAD_MM = 16;
const PT_PER_MM = 72 / 25.4;

export type Direction = 'TB' | 'LR';
export type Orientation = 'landscape' | 'portrait';

/** Natural size of a diagram in one direction, at `fontPt` */
export interface Measured {
  /** Points */
  width: number;
  height: number;
  /** Size of the text in these points */
  fontPt: number;
}
export interface DiagramToPlace {
  id: string;
  kind: 'overview' | 'detail';
  /** Nothing to draw: the diagram is left out */
  empty?: boolean;
  /** It cannot be drawn: its source is shown with the error */
  broken?: string;
  measure: (direction: Direction) => Measured;
}
export interface PlaceOptions {
  paper: Paper;
  /** auto, or one size that is always kept */
  sheet: 'auto' | SheetName;
  orientation: 'auto' | Orientation;
  maxSheet: SheetName;
}

export interface Placed {
  id: string;
  kind: 'placed';
  sheet: SheetName;
  orientation: Orientation;
  direction: Direction;
  /** Size of the text on the sheet, rounded to 0.1 pt */
  textPt: number;
  /** Height the diagram takes on the sheet, mm */
  heightMm: number;
}
export type Outcome =
  | Placed
  | { id: string; kind: 'empty' }
  | { id: string; kind: 'broken'; error: string }
  /** Does not fit the sheet it must keep or the largest allowed one: split it further */
  | { id: string; kind: 'split'; reason: 'fixed' | 'too_small'; textPt: number }
  /** Cannot be split further and is still too small: placed whole on the largest allowed sheet (diagram_small) */
  | (Omit<Placed, 'kind'> & { kind: 'small'; neededSheet?: string });

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Printable area of a sheet in points, less the title and legend */
function areaOf(sheet: SheetName, orientation: Orientation) {
  const { w, h } = SHEETS[sheet];
  const [pw, ph] = orientation === 'landscape' ? [h, w] : [w, h];
  return { w: (pw - 2 * SHEET_MARGIN_MM) * PT_PER_MM, h: (ph - 2 * SHEET_MARGIN_MM - SHEET_HEAD_MM) * PT_PER_MM };
}

/** Size of the text when a diagram is fitted to a sheet: never enlarged above 12 pt */
export function textOn(m: Measured, sheet: SheetName, orientation: Orientation): { textPt: number; heightMm: number; rawPt: number } {
  const a = areaOf(sheet, orientation);
  const scale = Math.min(a.w / m.width, a.h / m.height, MAX_PT / m.fontPt);
  return { textPt: round1(m.fontPt * scale), rawPt: m.fontPt * scale, heightMm: (m.height * scale) / PT_PER_MM };
}

interface Candidate {
  sheet: SheetName;
  orientation: Orientation;
  direction: Direction;
  textPt: number;
  /** Unrounded: the limits are checked on this */
  rawPt: number;
  heightMm: number;
}

/** Where a diagram goes: the smallest sheet where its text is large enough, or a request to split it */
export function placeDiagram(d: DiagramToPlace, o: PlaceOptions, options: { canSplit?: boolean } = {}): Outcome {
  if (d.empty) return { id: d.id, kind: 'empty' };
  if (d.broken !== undefined) return { id: d.id, kind: 'broken', error: d.broken };
  const min = MIN_PT[d.kind];
  const allowed = sheetsOf(o.paper);
  const sheets = o.sheet === 'auto' ? allowed.slice(0, allowed.indexOf(o.maxSheet) + 1) : [o.sheet];
  const orientations: Orientation[] = o.orientation === 'auto' ? ['landscape', 'portrait'] : [o.orientation];
  const measured = { TB: d.measure('TB'), LR: d.measure('LR') };
  const candidates: Candidate[] = [];
  for (const sheet of sheets) for (const orientation of orientations) for (const direction of ['TB', 'LR'] as const) candidates.push({ sheet, orientation, direction, ...textOn(measured[direction], sheet, orientation) });
  const fit = candidates.filter((c) => c.rawPt >= min - 1e-9);
  if (fit.length) {
    // the smallest sheet; of equal sizes the larger text, then landscape, then the direction TB
    const rank = (c: Candidate) => sheets.indexOf(c.sheet);
    const best = fit.sort((a, b) => rank(a) - rank(b) || b.textPt - a.textPt || (a.orientation === b.orientation ? 0 : a.orientation === 'landscape' ? -1 : 1) || (a.direction === b.direction ? 0 : a.direction === 'TB' ? -1 : 1))[0];
    return { id: d.id, kind: 'placed', ...best };
  }
  // nothing fits: split further, or place it whole on the largest allowed sheet and say so (R6)
  const largest = candidates.filter((c) => c.sheet === sheets[sheets.length - 1]).sort((a, b) => b.textPt - a.textPt)[0];
  if (options.canSplit !== false) return { id: d.id, kind: 'split', reason: o.sheet === 'auto' ? 'too_small' : 'fixed', textPt: largest.textPt };
  const needed = candidates.length ? sheetsOf(o.paper).find((s) => (['landscape', 'portrait'] as const).some((or) => (['TB', 'LR'] as const).some((dir) => textOn(measured[dir], s, or).rawPt >= min - 1e-9))) : undefined;
  return { id: d.id, kind: 'small', sheet: largest.sheet, orientation: largest.orientation, direction: largest.direction, textPt: largest.textPt, heightMm: largest.heightMm, ...(needed ? { neededSheet: needed } : { neededSheet: `larger than ${sheets[sheets.length - 1]}` }) };
}

/** Whether a detail diagram can stay in the text (place: inline): at least 6 pt at the full width of the text and at most 60% of the page height */
export function fitsInline(m: Measured, textWidthMm: number, pageHeightMm: number): { fits: boolean; textPt: number; heightMm: number } {
  const scale = Math.min((textWidthMm * PT_PER_MM) / m.width, MAX_PT / m.fontPt);
  const heightMm = (m.height * scale) / PT_PER_MM;
  return { fits: m.fontPt * scale >= MIN_PT.detail - 1e-9 && heightMm <= pageHeightMm * INLINE_MAX_HEIGHT + 1e-9, textPt: round1(m.fontPt * scale), heightMm };
}

export interface SplitResult<T> {
  /** The diagrams after every split, in order */
  placed: { source: T; outcome: Outcome }[];
}

/**
 * Places diagrams; one that does not fit is replaced by its parts (`split` returns them, or null when it cannot be split
 * further) and measured again, until it fits or cannot be split. Order is kept.
 */
export function placeAll<T extends DiagramToPlace>(diagrams: T[], o: (d: T) => PlaceOptions, split: (d: T) => T[] | null, depth = 0): SplitResult<T> {
  const placed: SplitResult<T>['placed'] = [];
  for (const d of diagrams) {
    const first = placeDiagram(d, o(d), { canSplit: true });
    if (first.kind === 'split') {
      const parts = depth < 12 ? split(d) : null;
      if (parts && parts.length > 1) {
        placed.push(...placeAll(parts, o, split, depth + 1).placed);
        continue;
      }
      placed.push({ source: d, outcome: placeDiagram(d, o(d), { canSplit: false }) });
      continue;
    }
    placed.push({ source: d, outcome: first });
  }
  return { placed };
}

export interface Sheet {
  sheet: SheetName;
  orientation: Orientation;
  /** Ids of the diagrams on it, in order */
  ids: string[];
}

/**
 * Neighbouring diagrams on sheets of the same size and orientation share a sheet when each stays whole with its title,
 * legend and size of text (R4): they are stacked, each taking the height it needs.
 */
export function shareSheets(outcomes: Outcome[]): Sheet[] {
  const sheets: Sheet[] = [];
  let used = 0;
  for (const o of outcomes) {
    if (o.kind !== 'placed' && o.kind !== 'small') continue;
    const area = areaOf(o.sheet, o.orientation).h / PT_PER_MM + SHEET_HEAD_MM;
    const need = o.heightMm + SHEET_HEAD_MM;
    const last = sheets[sheets.length - 1];
    if (last && last.sheet === o.sheet && last.orientation === o.orientation && used + need <= area && o.kind === 'placed') {
      last.ids.push(o.id);
      used += need;
    } else {
      sheets.push({ sheet: o.sheet, orientation: o.orientation, ids: [o.id] });
      used = need;
    }
  }
  return sheets;
}

/** Sheets per size, for the list before export (spec.document.preview R3) */
export function sheetList(sheets: Sheet[]): { sheet: SheetName; count: number }[] {
  const counts = new Map<SheetName, number>();
  for (const s of sheets) counts.set(s.sheet, (counts.get(s.sheet) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => SHEETS[a[0]].w * SHEETS[a[0]].h - SHEETS[b[0]].w * SHEETS[b[0]].h).map(([sheet, count]) => ({ sheet, count }));
}
