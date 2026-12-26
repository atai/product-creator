import { describe, expect, it } from 'vitest';
import { fingerprintRequirements, loadReviewedItems, saveReviewedItems, type ReviewedStore } from './useReviewedItems';

function fakeStore(): ReviewedStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('useReviewedItems', () => {
  it('keeps a reviewed requirement for the same feature content and clears it when the fingerprint changes', () => {
    const store = fakeStore();
    const featureId = 'spec.document.layout';
    const first = fingerprintRequirements([{ id: 'R1', text: 'Original text of R1' }]);
    saveReviewedItems(store, featureId, first, ['R1']);
    expect(loadReviewedItems(store, featureId, first)).toEqual(['R1']);

    const changed = fingerprintRequirements([{ id: 'R1', text: 'Changed text of R1' }]);
    expect(changed).not.toBe(first);
    expect(loadReviewedItems(store, featureId, changed)).toEqual([]);
  });

  it('does not write catalog YAML: only the local store is touched', () => {
    const store = fakeStore();
    saveReviewedItems(store, 'app.ui.primitives', 'fp', ['R2']);
    expect([...store.data.keys()].every((k) => k.startsWith('pc.reviewed.requirements:'))).toBe(true);
    expect([...store.data.keys()].some((k) => k.endsWith('.yml') || k.includes('docs/product'))).toBe(false);
  });
});
