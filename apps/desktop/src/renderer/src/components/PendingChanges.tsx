import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { t } from '@/i18n';

/** A row of /api/changes (PRODUCTCREATOR-44) */
export interface ChangeRow {
  change: string;
  name: string;
  lifecycle: 'draft' | 'approved' | 'implemented' | 'removed';
  tickets: string[];
  component?: string;
  entries: { kind: string; id: string; op: string }[];
  errors: number;
  warnings: number;
  /** Last change of the change file (PRODUCTCREATOR-59) */
  updated?: string;
}

/**
 * Banner of an entry page (catalog.change.review R4): every pending (draft or approved) change that proposes
 * this entry, with a link to it. Nothing when there is none.
 */
export default function PendingChanges({ kind, id, app }: { kind: 'feature' | 'business_object' | 'workflow' | 'stream'; id: string; app?: string }) {
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const load = useCallback(() => {
    if (!id || id === 'new') return;
    fetch('/api/changes')
      .then((r) => r.json())
      .then((rows: ChangeRow[]) =>
        setChanges(
          rows.filter(
            (c) =>
              (c.lifecycle === 'draft' || c.lifecycle === 'approved') &&
              c.entries.some((e) => e.kind === kind && e.id === id) &&
              (!app || c.component === app || !c.component)
          )
        )
      )
      .catch(() => setChanges([]));
  }, [kind, id, app]);
  useEffect(load, [load]);
  // a catalog write updates the banner in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);
  if (!changes.length) return null;
  return (
    <div className="mb-4 rounded border border-accent-border bg-accent-soft px-4 py-2 text-sm text-fg" role="note">
      {changes.map((c) => (
        <div key={c.change}>
          {t('changes.pendingBanner', { status: t(`changes.lifecycle.${c.lifecycle}`) })}{' '}
          <Link href={`/changes/${encodeURIComponent(c.change)}${c.component ? `?app=${encodeURIComponent(c.component)}` : ''}`} className="font-medium text-accent-fg underline">
            {c.change}: {c.name}
          </Link>
        </div>
      ))}
    </div>
  );
}
