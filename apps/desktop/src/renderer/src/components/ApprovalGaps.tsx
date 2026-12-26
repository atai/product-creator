import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import type { Issue } from '@/components/ValidationIssues';
import { t } from '@/i18n';

/** What a draft feature still lacks to be agreed, each with a link that opens the field (catalog.problems.show R3, PRODUCTCREATOR-53) */
export default function ApprovalGaps({ id, lifecycle }: { id: string; lifecycle: string }) {
  const [gaps, setGaps] = useState<Issue[]>([]);
  const load = useCallback(() => {
    if (lifecycle !== 'draft') {
      setGaps([]);
      return;
    }
    fetch('/api/validation')
      .then((r) => r.json())
      .then((data: { issues?: Issue[] }) => setGaps((data.issues ?? []).filter((i) => i.kind === 'feature' && i.id === id && i.approval_gap)))
      .catch(() => setGaps([]));
  }, [id, lifecycle]);
  useEffect(load, [load]);
  // a catalog write updates the gaps in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);
  if (!gaps.length) return null;
  return (
    <div className="mb-6 p-4 bg-warn-soft rounded border border-warn-border-strong" data-testid="approval-gaps">
      <h2 className="text-sm font-semibold text-warn-fg mb-2">{t('feature.approvalGaps')}</h2>
      <p className="text-xs text-meta mb-2">{t('feature.approvalGapsHint')}</p>
      <ul className="space-y-1 text-sm">
        {gaps.map((g, n) => (
          <li key={`${g.code}-${g.field}-${n}`} className="flex gap-2 items-baseline">
            <span className="px-1.5 py-0.5 rounded text-xs border border-warn-border-strong text-warn-fg">{t(`issues.severity.${g.approval_gap ?? 'warning'}`)}</span>
            <Link href={`/features/${encodeURIComponent(id)}?field=${encodeURIComponent(g.field ?? '')}`} className="font-mono text-xs text-accent hover:underline" data-testid="approval-gap-link">
              {g.field ?? g.code}
            </Link>
            <span className="text-fg-2">{g.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
