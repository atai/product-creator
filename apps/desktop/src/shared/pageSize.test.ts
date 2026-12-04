import { describe, expect, it } from 'vitest';
import { sizeName } from './pageSize';

describe('page size names', () => {
  it('names the standard sizes with their orientation and any other size by millimetres', () => {
    expect(sizeName(297, 210)).toBe('A4 landscape');
    expect(sizeName(210, 297)).toBe('A4 portrait');
    expect(sizeName(215.9, 279.4)).toBe('Letter portrait');
    expect(sizeName(841, 594)).toBe('A1 landscape');
    expect(sizeName(200, 300)).toBe('200x300');
  });
});
