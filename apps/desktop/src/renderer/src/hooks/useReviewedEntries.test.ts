import { describe, expect, it } from 'vitest';
import { loadReviewedEntries, reviewedEntriesKey, saveReviewedEntries, type EntryReviewState } from './useReviewedEntries';
import type { ReviewedStore } from './useReviewedItems';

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

describe('useReviewedEntries', () => {
  it('persists reviewed entry keys and drops legacy questions from storage', () => {
    const store = fakeStore();
    const changeId = 'PRODUCTCREATOR-92';
    store.setItem(reviewedEntriesKey(changeId), JSON.stringify({ reviewed: ['feature|a.b.c'], questions: ['feature|a.b.c'] }));
    expect(loadReviewedEntries(store, changeId)).toEqual({ reviewed: ['feature|a.b.c'] });

    const next: EntryReviewState = { reviewed: ['feature|a.b.c', 'feature|d.e.f'] };
    saveReviewedEntries(store, changeId, next);
    const raw = store.getItem(reviewedEntriesKey(changeId));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toEqual({ reviewed: ['feature|a.b.c', 'feature|d.e.f'] });
    expect(raw).not.toContain('questions');
  });

  it('does not write catalog YAML: only the local store is touched', () => {
    const store = fakeStore();
    saveReviewedEntries(store, 'SMOKE-REVIEW', { reviewed: ['feature|x.y.z'] });
    expect([...store.data.keys()].every((k) => k.startsWith('pc.reviewed.entries:'))).toBe(true);
    expect([...store.data.keys()].some((k) => k.endsWith('.yml') || k.includes('docs/product'))).toBe(false);
  });
});