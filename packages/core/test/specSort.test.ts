import { describe, expect, it } from 'vitest';
import { compareEn } from '../src/utils/sort';

describe('sort order (PRODUCTCREATOR-38)', () => {
  it('is the English order whatever the system language', () => {
    expect(['b', 'a', 'B', 'A', 'ä', 'z'].sort(compareEn)).toEqual(['a', 'A', 'ä', 'b', 'B', 'z']);
    expect(compareEn('shop.order', 'shop.order.create')).toBeLessThan(0);
  });
});
