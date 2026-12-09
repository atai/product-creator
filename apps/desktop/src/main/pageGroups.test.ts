import { describe, expect, it } from 'vitest';
import { groupPages, pageSizeOf, rangesOf, sizedPath, sizeLabels } from './pageGroups';

describe('page groups (spec.document.export R8)', () => {
  it('names the size of a page, whatever its orientation', () => {
    expect(pageSizeOf(297, 210)).toEqual({ name: 'A4', orientation: 'landscape' });
    expect(pageSizeOf(420.2, 593.8)).toEqual({ name: 'A2', orientation: 'portrait' });
    expect(pageSizeOf(215.9, 279.4).name).toBe('Letter');
    expect(pageSizeOf(100, 200).name).toBe('100x200');
  });
  it('groups the pages of the whole document by size, in the order the sizes appear, with their numbers', () => {
    const a4 = { widthMm: 297, heightMm: 210 };
    const a2 = { widthMm: 594, heightMm: 420 };
    const groups = groupPages([a4, a4, a2, a4, a2]);
    expect(groups.map((g) => [g.name, g.pages])).toEqual([
      ['A4', [1, 2, 4]],
      ['A2', [3, 5]],
    ]);
    expect(rangesOf([1, 2, 4])).toBe('1-2,4');
    expect(rangesOf([3, 4, 5, 9, 10, 12])).toBe('3-5,9-10,12');
    expect(rangesOf([7])).toBe('7');
  });
  it('names the files by size, with the orientation only where a size is on both', () => {
    expect(sizeLabels([{ name: 'A4', orientation: 'landscape' }, { name: 'A2', orientation: 'landscape' }])).toEqual(['A4', 'A2']);
    expect(sizeLabels([{ name: 'A3', orientation: 'landscape' }, { name: 'A3', orientation: 'portrait' }, { name: 'ANSI C', orientation: 'landscape' }])).toEqual(['A3-landscape', 'A3-portrait', 'ANSI-C']);
  });
  it('puts the size in the file name before the extension and before the mark of a draft', () => {
    expect(sizedPath('/x/Doc-en.pdf', 'A2')).toBe('/x/Doc-en-A2.pdf');
    expect(sizedPath('/x/Doc-en-draft.pdf', 'A2')).toBe('/x/Doc-en-A2-draft.pdf');
    expect(sizedPath('/x.y/Doc', 'A2')).toBe('/x.y/Doc-A2');
  });
});
