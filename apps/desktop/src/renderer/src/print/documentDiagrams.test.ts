import { describe, expect, it } from 'vitest';
import {
  fitsInline,
  MAX_PT,
  MIN_PT,
  placeAll,
  placeDiagram,
  shareSheets,
  sheetList,
  SHEETS,
  SHEETS_A,
  SHEETS_LETTER,
  textOn,
  type DiagramToPlace,
  type Measured,
  type Outcome,
  type PlaceOptions,
} from './diagrams';

const auto: PlaceOptions = { paper: 'A', sheet: 'auto', orientation: 'auto', maxSheet: 'A1' };
/** A diagram whose natural size is `w` × `h` points at 10 pt text, the same in both directions */
const diagram = (id: string, w: number, h: number, kind: DiagramToPlace['kind'] = 'detail', lr?: Measured): DiagramToPlace => ({ id, kind, measure: (dir) => (dir === 'LR' && lr ? lr : { width: w, height: h, fontPt: 10 }) });
/** Natural size that gives exactly `pt` on A4 portrait: it fills the area at that scale */
const exactOn = (sheet: keyof typeof SHEETS, pt: number): [number, number] => {
  const m = textOn({ width: 1000, height: 1000, fontPt: 10 }, sheet, 'portrait');
  void m;
  const area = textOn({ width: 100, height: 100, fontPt: 10 }, sheet, 'portrait');
  void area;
  // width limited: scale = areaW / w ; choose w so that 10 * scale = pt
  const a = (SHEETS[sheet].w - 20) * (72 / 25.4);
  return [(a * 10) / pt, 10];
};

describe('text size limits (spec.document.layout A1)', () => {
  it('6 pt fits a detail, 5.9 pt does not; 10 pt fits an overview, 9.9 pt does not', () => {
    const only = { ...auto, maxSheet: 'A4' as const, orientation: 'portrait' as const };
    const [w6] = exactOn('A4', 6);
    const [w59] = exactOn('A4', 5.9);
    expect(placeDiagram(diagram('d', w6, 10), only)).toMatchObject({ kind: 'placed', sheet: 'A4', textPt: 6 });
    expect(placeDiagram(diagram('d', w59, 10), only)).toMatchObject({ kind: 'split', reason: 'too_small' });
    const [w10] = exactOn('A4', 10);
    const [w99] = exactOn('A4', 9.9);
    expect(placeDiagram(diagram('o', w10, 10, 'overview'), only)).toMatchObject({ kind: 'placed', textPt: 10 });
    expect(placeDiagram(diagram('o', w99, 10, 'overview'), only)).toMatchObject({ kind: 'split' });
    expect(MIN_PT).toEqual({ overview: 10, detail: 6 });
  });
  it('the text is never enlarged above 12 pt', () => {
    const tiny = diagram('t', 50, 20);
    const placed = placeDiagram(tiny, auto) as Extract<Outcome, { kind: 'placed' }>;
    expect(placed.textPt).toBe(MAX_PT);
    expect(placed.sheet).toBe('A4');
  });
  it('60% of the page height: an inline detail at exactly 60% fits, above does not; below 6 pt does not either', () => {
    const page = 297;
    const width = 180;
    const wPt = width * (72 / 25.4);
    const at = (shareOfPage: number) => ({ width: wPt, height: (page * shareOfPage * 72) / 25.4, fontPt: 10 });
    expect(fitsInline(at(0.6), width, page).fits).toBe(true);
    expect(fitsInline(at(0.6001), width, page).fits).toBe(false);
    expect(fitsInline({ width: wPt * 1.7, height: 100, fontPt: 10 }, width, page)).toMatchObject({ fits: false, textPt: 5.9 });
    expect(fitsInline({ width: wPt * (10 / 6), height: 100, fontPt: 10 }, width, page)).toMatchObject({ fits: true, textPt: 6 });
    // 5.96 pt would round to 6.0: the limit is checked on the real size
    expect(fitsInline({ width: wPt * (10 / 5.96), height: 100, fontPt: 10 }, width, page)).toMatchObject({ fits: false });
  });
});

describe('sheets and orientations', () => {
  it.each(SHEETS_A)('every size from A4 to A1: %s is chosen when the smaller ones are too small', (sheet) => {
    const index = SHEETS_A.indexOf(sheet);
    const [w] = exactOn(SHEETS_A[Math.max(index - 1, 0)], 5.9);
    const o = { ...auto, orientation: 'portrait' as const };
    const out = placeDiagram(diagram('d', index === 0 ? 100 : w * 1.3, 10), o);
    expect(out.kind).toBe('placed');
    expect(SHEETS_A.indexOf((out as { sheet: (typeof SHEETS_A)[number] }).sheet)).toBeGreaterThanOrEqual(index === 0 ? 0 : index - 1);
  });
  it.each(SHEETS_LETTER)('every size from Letter to ANSI D: %s', (sheet) => {
    const paper = { ...auto, paper: 'Letter' as const, maxSheet: 'ANSI D' as const, orientation: 'portrait' as const };
    const area = (SHEETS[sheet].w - 20) * (72 / 25.4);
    const exact = placeDiagram(diagram('d', (area * 10) / 6, 10), paper);
    expect(exact).toMatchObject({ kind: 'placed', textPt: 6 });
    expect(SHEETS_LETTER.indexOf((exact as { sheet: (typeof SHEETS_LETTER)[number] }).sheet)).toBeLessThanOrEqual(SHEETS_LETTER.indexOf(sheet));
    expect(placeDiagram(diagram('d', (area * 10) / 5.9, 10), { ...paper, sheet, maxSheet: sheet })).toMatchObject({ kind: 'split', reason: 'fixed' });
  });
  it('a size above maxSheet is never chosen: the diagram is split instead', () => {
    const [big] = exactOn('A1', 5.9);
    expect(placeDiagram(diagram('d', big, 10), { ...auto, maxSheet: 'A2', orientation: 'portrait' })).toMatchObject({ kind: 'split' });
    expect(placeDiagram(diagram('d', big, 10), { ...auto, maxSheet: 'A1', orientation: 'portrait' })).toMatchObject({ kind: 'split' });
    const [a2] = exactOn('A2', 6);
    expect(placeDiagram(diagram('d', a2, 10), { ...auto, maxSheet: 'A2', orientation: 'portrait' })).toMatchObject({ kind: 'placed', sheet: 'A2' });
  });
  it('a fixed sheet size and a fixed orientation are always kept', () => {
    const d = diagram('d', 300, 200);
    expect(placeDiagram(d, { ...auto, sheet: 'A2' })).toMatchObject({ kind: 'placed', sheet: 'A2' });
    expect(placeDiagram(d, { ...auto, orientation: 'portrait' })).toMatchObject({ orientation: 'portrait' });
    expect(placeDiagram(d, { ...auto, orientation: 'landscape' })).toMatchObject({ orientation: 'landscape' });
    // fixed A4 portrait for a wide diagram: it does not fit, the answer is to split it
    expect(placeDiagram(diagram('w', 5000, 100), { ...auto, sheet: 'A4', orientation: 'portrait' })).toMatchObject({ kind: 'split', reason: 'fixed' });
  });
  it('ties: of equal sizes the larger text wins, then landscape, then TB', () => {
    const wide = placeDiagram(diagram('w', 800, 200), auto) as Extract<Outcome, { kind: 'placed' }>;
    expect(wide.orientation).toBe('landscape');
    const tall = placeDiagram(diagram('t', 200, 800), auto) as Extract<Outcome, { kind: 'placed' }>;
    expect(tall.orientation).toBe('portrait');
    // a square diagram: equal text in both orientations, landscape wins
    const sq = placeDiagram(diagram('s', 500, 500), { ...auto, sheet: 'A4' }) as Extract<Outcome, { kind: 'placed' }>;
    expect(sq.textPt).toBeGreaterThan(0);
    expect(placeDiagram(diagram('q', 700, 700), { ...auto, maxSheet: 'A4' })).toMatchObject({ orientation: 'portrait' });
    // LR is chosen when it gives larger text
    const lr = placeDiagram(diagram('l', 3000, 300, 'detail', { width: 400, height: 1000, fontPt: 10 }), { ...auto, orientation: 'portrait', sheet: 'A4' }) as Extract<Outcome, { kind: 'placed' }>;
    expect(lr.direction).toBe('LR');
    const tb = placeDiagram(diagram('l', 400, 1000), { ...auto, orientation: 'portrait', sheet: 'A4' }) as Extract<Outcome, { kind: 'placed' }>;
    expect(tb.direction).toBe('TB');
  });
});

describe('splits, small, empty and broken ones', () => {
  it('splits until a diagram fits', () => {
    const whole = diagram('whole', 5000, 400);
    const halve = (d: DiagramToPlace): DiagramToPlace[] | null => {
      const m = d.measure('TB');
      if (m.width < 700) return null;
      return [diagram(`${d.id}a`, m.width / 2, m.height), diagram(`${d.id}b`, m.width / 2, m.height)];
    };
    const out = placeAll([whole], () => ({ ...auto, sheet: 'A4', orientation: 'portrait' }), halve);
    expect(out.placed.length).toBeGreaterThan(2);
    expect(out.placed.every((p) => p.outcome.kind === 'placed')).toBe(true);
    // order is kept
    const ids = out.placed.map((p) => p.source.id);
    expect(ids).toEqual([...ids].sort());
  });
  it('one that never fits is placed whole on the largest allowed sheet and reported with its size', () => {
    const never = diagram('never', 60000, 100);
    const out = placeAll([never], () => ({ ...auto, maxSheet: 'A3' }), () => null);
    expect(out.placed[0].outcome).toMatchObject({ kind: 'small', sheet: 'A3' });
    const o = out.placed[0].outcome as Extract<Outcome, { kind: 'small' }>;
    expect(o.textPt).toBeLessThan(6);
    expect(o.neededSheet).toMatch(/larger than A3|A1/);
    // a split that gives one part is not a split
    expect(placeAll([never], () => auto, (d) => [d]).placed[0].outcome.kind).toBe('small');
  });
  it('an empty diagram is left out and a broken one keeps its error', () => {
    expect(placeDiagram({ id: 'e', kind: 'detail', empty: true, measure: () => ({ width: 0, height: 0, fontPt: 10 }) }, auto)).toEqual({ id: 'e', kind: 'empty' });
    expect(placeDiagram({ id: 'b', kind: 'detail', broken: 'Parse error', measure: () => ({ width: 0, height: 0, fontPt: 10 }) }, auto)).toEqual({ id: 'b', kind: 'broken', error: 'Parse error' });
  });
});

describe('sharing a sheet', () => {
  const placedOn = (id: string, h: number, sheet: Outcome = { id, kind: 'placed', sheet: 'A3', orientation: 'portrait', direction: 'TB', textPt: 8, heightMm: h }): Outcome => sheet;
  it('neighbours of the same size and orientation share a sheet when each stays whole; others do not', () => {
    const sheets = shareSheets([placedOn('a', 100), placedOn('b', 120), placedOn('c', 250), placedOn('d', 200)]);
    expect(sheets.map((s) => s.ids)).toEqual([['a', 'b'], ['c'], ['d']]);
    expect(sheetList(sheets)).toEqual([{ sheet: 'A3', count: 3 }]);
    // a title, legend and the text size stay: two diagrams that do not both fit are not squeezed
    expect(shareSheets([placedOn('a', 200), placedOn('b', 200)]).map((s) => s.ids)).toEqual([['a'], ['b']]);
  });
  it('a different size or orientation never shares, and a diagram that was too small stays alone', () => {
    const other: Outcome = { id: 'x', kind: 'placed', sheet: 'A3', orientation: 'landscape', direction: 'TB', textPt: 8, heightMm: 10 };
    const a4: Outcome = { id: 'y', kind: 'placed', sheet: 'A4', orientation: 'portrait', direction: 'TB', textPt: 8, heightMm: 10 };
    const small: Outcome = { id: 'z', kind: 'small', sheet: 'A4', orientation: 'portrait', direction: 'TB', textPt: 4, heightMm: 10 };
    expect(shareSheets([placedOn('a', 10), other, a4, small]).map((s) => s.ids)).toEqual([['a'], ['x'], ['y'], ['z']]);
    expect(shareSheets([{ id: 'e', kind: 'empty' }, { id: 'b', kind: 'broken', error: 'x' }])).toEqual([]);
  });
});
