import { useCallback, useEffect, useMemo, useState } from 'react';

/** localStorage-shaped store so tests can run without a DOM */
export interface ReviewedStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memory = new Map<string, string>();
const memoryStore: ReviewedStore = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
};

export function browserStore(): ReviewedStore {
  if (typeof localStorage === 'undefined') return memoryStore;
  return localStorage;
}

/** Fingerprint of the requirement texts: a change of any text starts a new review */
export function fingerprintRequirements(requirements: { id: string; text: string }[]): string {
  return requirements.map((r) => `${r.id}:${r.text}`).join('\n');
}

export function reviewedItemsKey(featureId: string, fingerprint: string): string {
  return `pc.reviewed.requirements:${featureId}:${fingerprint}`;
}

export function loadReviewedItems(store: ReviewedStore, featureId: string, fingerprint: string): string[] {
  try {
    const raw = store.getItem(reviewedItemsKey(featureId, fingerprint));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveReviewedItems(store: ReviewedStore, featureId: string, fingerprint: string, ids: string[]): void {
  store.setItem(reviewedItemsKey(featureId, fingerprint), JSON.stringify(ids));
}

/** Reviewed requirements of a feature, kept in localStorage by feature id and content fingerprint */
export function useReviewedItems(featureId: string, requirements: { id: string; text: string }[]) {
  const fingerprint = useMemo(() => fingerprintRequirements(requirements), [requirements]);
  const [reviewed, setReviewed] = useState<string[]>([]);

  useEffect(() => {
    setReviewed(loadReviewedItems(browserStore(), featureId, fingerprint));
  }, [featureId, fingerprint]);

  const toggle = useCallback(
    (id: string) => {
      setReviewed((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        saveReviewedItems(browserStore(), featureId, fingerprint, next);
        return next;
      });
    },
    [featureId, fingerprint]
  );

  return { reviewed, toggle, fingerprint, isReviewed: (id: string) => reviewed.includes(id) };
}
