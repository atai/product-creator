import type { ReactNode } from 'react';
import type { Feature } from '@pc/core/types';
import { t } from '@/i18n';
import MetaRail from '@/components/ui/MetaRail';

export interface FeatureReviewLayoutProps {
  feature: Feature;
  reviewedCount: number;
  outline: ReactNode;
  reading: ReactNode;
  rail: ReactNode;
}

/** Three-column review of a feature: outline, ~72ch reading column, metadata rail */
export default function FeatureReviewLayout({ feature, reviewedCount, outline, reading, rail }: FeatureReviewLayoutProps) {
  const total = feature.requirements?.length ?? 0;
  return (
    <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,72ch)_minmax(220px,280px)]" data-testid="feature-review-layout">
      <div data-testid="feature-review-outline" className="min-w-0">
        <MetaRail title={t('review.onThisPage')}>
          {outline}
          <div className="mt-4">
            <p className="text-xs text-meta">{t('review.progress', { done: reviewedCount, total })}</p>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-surface-muted">
              <div className="h-full bg-accent" style={{ width: total ? `${Math.round((reviewedCount / total) * 100)}%` : '0%' }} />
            </div>
          </div>
        </MetaRail>
      </div>
      <div data-testid="feature-review-reading" className="pc-prose min-w-0">
        {reading}
      </div>
      <div data-testid="feature-review-rail" className="min-w-0">
        {rail}
      </div>
    </div>
  );
}
