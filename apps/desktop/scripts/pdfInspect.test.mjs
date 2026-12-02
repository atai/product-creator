import { describe, expect, it } from 'vitest';
import { borderFindings, tablePartProblems } from './pdfInspect.mjs';

const H = { t: 'H' };
const R = (k) => ({ t: 'R', k });

describe('tablePartProblems', () => {
  it('finds nothing where every table part has its header once', () => {
    expect(tablePartProblems([H, R(1), R(1), H, R(2), R(2)])).toEqual([]);
    expect(tablePartProblems([])).toEqual([]);
  });
  it('finds a table that goes on at the top of a column without its header', () => {
    expect(tablePartProblems([R(1), R(1)])).toEqual(['rows of table 1 with no header above them']);
  });
  it('finds a table that starts under another table without its header', () => {
    expect(tablePartProblems([H, R(1), R(2)])).toEqual(['table 2 starts without a header']);
  });
  it('finds a header printed again in the middle of a table (header, row, header, rows)', () => {
    expect(tablePartProblems([H, R(1), H, R(1), R(1)])).toEqual(['the header of table 1 again in the middle of it']);
  });
  it('finds a header with no row under it', () => {
    expect(tablePartProblems([H, R(1), H])).toEqual(['a header with no row under it']);
    expect(tablePartProblems([H, H, R(1)])).toEqual(['a header with no row under it']);
  });
});

const W = 0.75; // one pixel of the print in pt
const h = (x0, x1, y) => ({ x0, x1, y0: y, y1: y + W });
const v = (x, y0, y1) => ({ x0: x, x1: x + W, y0, y1 });

/** A table of 2 columns and the given row boundaries: every line once, all four sides */
function table(rows, { top = true, bottom = true } = {}) {
  const first = rows[0];
  const last = rows[rows.length - 1];
  const lines = [v(10, first, last), v(60, first, last), v(110, first, last)];
  rows.forEach((y, i) => {
    if ((i === 0 && !top) || (i === rows.length - 1 && !bottom)) return;
    lines.push(h(10, 110, y));
  });
  return lines;
}

describe('borderFindings', () => {
  it('finds nothing in a table whose lines are all there once', () => {
    expect(borderFindings(table([100, 120, 140]))).toEqual({ double: [], open: [] });
  });

  it('finds a missing top line (the first row of a table without a header)', () => {
    const f = borderFindings(table([100, 120, 140], { top: false }));
    expect(f.open.map((o) => o.side)).toContain('top');
  });

  it('finds a missing bottom line (the last row at a page break)', () => {
    const f = borderFindings(table([100, 120, 140], { bottom: false }));
    expect(f.open.map((o) => o.side)).toContain('bottom');
  });

  it('finds a side that is cut: a line that has a vertical line at one end and none at the other', () => {
    const lines = table([100, 120, 140]).filter((l) => !(l.x0 === 110));
    expect(borderFindings(lines).open.map((o) => o.side)).toContain('right');
  });

  it('finds a top line of one cell only (the top of a table drawn by the header cell of the first column)', () => {
    const lines = [v(10, 100, 140), v(60, 100, 140), v(110, 100, 140), h(10, 60, 100), h(10, 110, 120), h(10, 110, 140)];
    expect(borderFindings(lines).open.some((o) => o.side === 'top' && o.x > 100)).toBe(true);
  });

  it('finds a line that is drawn twice side by side (the bottom of a row and the top of the next)', () => {
    const lines = [...table([100, 120, 140]), h(10, 110, 120 + W)];
    const f = borderFindings(lines);
    expect(f.double.map((d) => d.direction)).toEqual(['horizontal']);
  });

  it('does not count a line that is drawn twice in the same place', () => {
    expect(borderFindings([...table([100, 120, 140]), h(10, 110, 120)]).double).toEqual([]);
  });

  it('leaves the rule under a heading alone, and the lines inside the places of images', () => {
    expect(borderFindings([h(10, 110, 50)])).toEqual({ double: [], open: [] });
    const cut = table([100, 120, 140], { bottom: false });
    expect(borderFindings(cut, [{ x0: 0, y0: 90, x1: 200, y1: 150 }])).toEqual({ double: [], open: [] });
  });
});
