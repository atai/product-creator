import type { ReactNode } from 'react';
import { t } from '@/i18n';
import ReviewBar from '@/components/ui/ReviewBar';

export interface ChangeSummary {
  entries: number;
  created: number;
  modified: number;
  addedRequirements: number;
  addedAcceptance: number;
  issues: number;
  verdict: string;
  reviewed: number;
}

export interface SidebarEntry {
  key: string;
  id: string;
  name: string;
  status: string;
  delta: string;
  reviewed: boolean;
}

/** Structured review of a change: summary strip, entry sidebar, focused entry, sticky approval bar */
export default function ChangeReviewLayout({
  summary,
  sidebar,
  checklist,
  focused,
  collapsed,
  bar,
  focusKey,
  onFocus,
}: {
  summary: ChangeSummary;
  sidebar: SidebarEntry[];
  checklist: ReactNode;
  focused: ReactNode;
  collapsed: ReactNode;
  bar: ReactNode;
  focusKey: string;
  onFocus: (key: string) => void;
}) {
  return (
    <div data-testid="change-review-layout">
      <div className="mb-4 flex flex-wrap gap-2" data-testid="change-review-summary">
        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs" data-testid="change-chip-entries">
          {t('changeReview.entries', { count: summary.entries })}
        </span>
        <span className="rounded-full bg-success-muted px-3 py-1 text-xs text-success-fg" data-testid="change-chip-new">
          {t('changeReview.new', { count: summary.created })}
        </span>
        <span className="rounded-full bg-accent-muted px-3 py-1 text-xs text-accent-fg" data-testid="change-chip-modified">
          {t('changeReview.modified', { count: summary.modified })}
        </span>
        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs" data-testid="change-chip-requirements">
          {t('changeReview.addedRequirements', { count: summary.addedRequirements })}
        </span>
        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs" data-testid="change-chip-acceptance">
          {t('changeReview.addedCriteria', { count: summary.addedAcceptance })}
        </span>
        <span className="rounded-full bg-warn-soft px-3 py-1 text-xs text-warn-fg" data-testid="change-chip-issues">
          {t('changeReview.issues', { count: summary.issues })}
        </span>
        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs" data-testid="change-chip-size">
          {t('changeReview.size', { verdict: summary.verdict })}
        </span>
        <span className="rounded-full bg-accent-soft px-3 py-1 text-xs text-accent-fg" data-testid="change-chip-progress">
          {t('changeReview.progress', { done: summary.reviewed, total: summary.entries })}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="rounded-lg border border-border bg-surface p-3" data-testid="change-review-sidebar">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-meta">{t('changes.entries')}</h2>
          <ul className="space-y-1">
            {sidebar.map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  data-testid="change-sidebar-entry"
                  data-focused={e.key === focusKey ? 'true' : 'false'}
                  onClick={() => onFocus(e.key)}
                  className={`w-full rounded border px-2 py-1.5 text-left text-sm ${e.key === focusKey ? 'border-accent-border bg-accent-muted' : 'border-border hover:bg-surface-muted'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{e.name}</span>
                    <span className="text-xs text-meta">{e.status}</span>
                  </div>
                  <div className="text-xs text-meta">
                    <code>{e.id}</code> · {e.delta}
                    {e.reviewed ? ` · ${t('changeReview.reviewed')}` : ''}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3" data-testid="change-review-checklist">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-meta">{t('changeReview.checklist')}</h3>
            {checklist}
          </div>
        </aside>
        <div className="space-y-3">
          {focused}
          {collapsed}
        </div>
      </div>
      <div className="mt-4">
        <ReviewBar>{bar}</ReviewBar>
      </div>
    </div>
  );
}
