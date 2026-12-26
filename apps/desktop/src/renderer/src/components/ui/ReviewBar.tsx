import type { ReactNode } from 'react';

export const REVIEW_BAR_CLASS = 'sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface px-4 py-3 shadow-md';

/** Sticky review / approval bar */
export default function ReviewBar({ children }: { children: ReactNode }) {
  return (
    <div className={REVIEW_BAR_CLASS} data-testid="review-bar">
      {children}
    </div>
  );
}
