import { describe, expect, it } from 'vitest';
import { mergeClaims, showWholeClaim, splitRequirementClaims } from './claimSplit';

const R8 =
  'A table is wide when it has four or more columns or its cells do not fit a column. Tables with only headings between them form a group: when one of them is wide, all of them are. Every column gets at least the width of its longest word.';

describe('claimSplit', () => {
  it('turns a multi-clause requirement into ordered claims with source spans', () => {
    const claims = splitRequirementClaims(R8);
    expect(claims.length).toBeGreaterThan(1);
    expect(claims.map((c) => c.index)).toEqual(claims.map((_, i) => i + 1));
    for (const claim of claims) {
      expect(claim.end).toBeGreaterThan(claim.start);
      expect(R8.slice(claim.start, claim.end).trim()).toBe(claim.text);
    }
    expect(claims[0].start).toBe(0);
  });

  it('merge and show-whole return one claim covering the full text', () => {
    const claims = splitRequirementClaims(R8);
    const merged = mergeClaims(R8, claims, 1, claims.length);
    expect(merged).toHaveLength(1);
    expect(merged[0].start).toBe(0);
    expect(merged[0].end).toBe(R8.length);
    const whole = showWholeClaim(R8);
    expect(whole).toHaveLength(1);
    expect(whole[0].start).toBe(0);
    expect(whole[0].end).toBe(R8.length);
    expect(whole[0].text).toBe(R8);
  });
});
