import { useCallback, useEffect, useState } from 'react';
import { browserStore, type ReviewedStore } from './useReviewedItems';

export function reviewedEntriesKey(changeId: string): string {
  return `pc.reviewed.entries:${changeId}`;
}

export interface EntryReviewState {
  reviewed: string[];
  questions: string[];
}

export function loadReviewedEntries(store: ReviewedStore, changeId: string): EntryReviewState {
  try {
    const raw = store.getItem(reviewedEntriesKey(changeId));
    if (!raw) return { reviewed: [], questions: [] };
    const parsed = JSON.parse(raw) as Partial<EntryReviewState>;
    return {
      reviewed: Array.isArray(parsed.reviewed) ? parsed.reviewed.filter((x): x is string => typeof x === 'string') : [],
      questions: Array.isArray(parsed.questions) ? parsed.questions.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { reviewed: [], questions: [] };
  }
}

export function saveReviewedEntries(store: ReviewedStore, changeId: string, state: EntryReviewState): void {
  store.setItem(reviewedEntriesKey(changeId), JSON.stringify(state));
}

/** Reviewed / Question flags of the entries of a change, local UI state only */
export function useReviewedEntries(changeId: string) {
  const [state, setState] = useState<EntryReviewState>({ reviewed: [], questions: [] });

  useEffect(() => {
    setState(loadReviewedEntries(browserStore(), changeId));
  }, [changeId]);

  const persist = (next: EntryReviewState) => {
    saveReviewedEntries(browserStore(), changeId, next);
    setState(next);
  };

  const toggleReviewed = useCallback(
    (key: string) => {
      setState((prev) => {
        const reviewed = prev.reviewed.includes(key) ? prev.reviewed.filter((x) => x !== key) : [...prev.reviewed, key];
        const next = { ...prev, reviewed };
        saveReviewedEntries(browserStore(), changeId, next);
        return next;
      });
    },
    [changeId]
  );

  const toggleQuestion = useCallback(
    (key: string) => {
      setState((prev) => {
        const questions = prev.questions.includes(key) ? prev.questions.filter((x) => x !== key) : [...prev.questions, key];
        const next = { ...prev, questions };
        saveReviewedEntries(browserStore(), changeId, next);
        return next;
      });
    },
    [changeId]
  );

  return { ...state, toggleReviewed, toggleQuestion, persist };
}
