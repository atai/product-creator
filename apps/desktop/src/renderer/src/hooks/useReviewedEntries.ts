import { useCallback, useEffect, useState } from 'react';
import { browserStore, type ReviewedStore } from './useReviewedItems';

export function reviewedEntriesKey(changeId: string): string {
  return `pc.reviewed.entries:${changeId}`;
}

export interface EntryReviewState {
  reviewed: string[];
}

export function loadReviewedEntries(store: ReviewedStore, changeId: string): EntryReviewState {
  try {
    const raw = store.getItem(reviewedEntriesKey(changeId));
    if (!raw) return { reviewed: [] };
    const parsed = JSON.parse(raw) as Partial<{ reviewed: unknown; questions: unknown }>;
    return {
      reviewed: Array.isArray(parsed.reviewed) ? parsed.reviewed.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { reviewed: [] };
  }
}

export function saveReviewedEntries(store: ReviewedStore, changeId: string, state: EntryReviewState): void {
  store.setItem(reviewedEntriesKey(changeId), JSON.stringify(state));
}

/** Reviewed flags of the entries of a change, local UI state only */
export function useReviewedEntries(changeId: string) {
  const [state, setState] = useState<EntryReviewState>({ reviewed: [] });

  useEffect(() => {
    setState(loadReviewedEntries(browserStore(), changeId));
  }, [changeId]);

  const toggleReviewed = useCallback(
    (key: string) => {
      setState((prev) => {
        const reviewed = prev.reviewed.includes(key) ? prev.reviewed.filter((x) => x !== key) : [...prev.reviewed, key];
        const next = { reviewed };
        saveReviewedEntries(browserStore(), changeId, next);
        return next;
      });
    },
    [changeId]
  );

  return { ...state, toggleReviewed };
}