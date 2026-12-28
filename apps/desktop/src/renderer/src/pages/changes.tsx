import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import { byUpdated, ChangedHeader, formatDate } from '@/components/EntryDates';
import type { ChangeRow } from '@/components/PendingChanges';
import { breakable } from '@/components/ui/breakable';
import { t } from '@/i18n';
import { loadChanges } from '@/pages/changesData';
import { useScreenParams } from '@/screenState';

/**
 * Changes of the catalog (PRODUCTCREATOR-44, catalog.change.review R1): planned changes with status, tickets,
 * the entries they propose and their issues. Laid out like the other lists (CatalogPageLayout: help, search,
 * filters, the Changed sort); search, status filter and sort are the saved view of the screen (PRODUCTCREATOR-50).
 */
const STATUS_CLASS: Record<ChangeRow['lifecycle'], string> = {
  draft: 'bg-warn-soft text-warn-fg',
  approved: 'bg-accent-soft text-accent-fg',
  implemented: 'bg-success-muted text-success-fg',
  removed: 'bg-surface-muted text-meta',
};
const STATUSES: ChangeRow['lifecycle'][] = ['draft', 'approved', 'implemented', 'removed'];
const VIEW = { q: '', status: '', sort: '' };
const th = 'px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider';

export default function ChangesPage() {
  const app = useSearchParams().get('app') ?? '';
  const { values: view, set: setView } = useScreenParams(VIEW);
  const sortChanged = view.sort === 'changed';
  const [rows, setRows] = useState<ChangeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    loadChanges(app)
      .then(setRows)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [app]);
  useEffect(() => {
    load();
  }, [load]);
  // a catalog write updates the list in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);

  const shown = useMemo(() => {
    const q = view.q.trim().toLowerCase();
    const list = (rows ?? []).filter(
      (c) => (!view.status || c.lifecycle === view.status) && (!q || [c.change, c.name, ...c.tickets, ...c.entries.map((e) => e.id)].some((s) => s.toLowerCase().includes(q)))
    );
    return sortChanged ? byUpdated(list) : list;
  }, [rows, view.q, view.status, sortChanged]);

  return (
    <CatalogPageLayout
      title={t('changes.title')}
      description={t('changes.intro')}
      hintKey="changes"
      search={
        <div className="flex flex-col gap-3 md:flex-row">
          <input
            type="text"
            placeholder={t('changes.search')}
            value={view.q}
            onChange={(e) => setView({ q: e.target.value })}
            className="w-full px-4 py-2 border border-border-strong rounded-lg focus:ring-2 focus:ring-accent focus:border-transparent"
          />
          <select value={view.status} onChange={(e) => setView({ status: e.target.value })} className="px-4 py-2 border border-border-strong rounded-lg bg-surface md:w-56">
            <option value="">{t('changes.allStatuses')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`changes.lifecycle.${s}`)}
              </option>
            ))}
          </select>
        </div>
      }
    >
      {error && <div className="mb-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg">{error}</div>}
      {!rows ? (
        <div className="text-center py-12">
          <p className="text-muted">{t('common.loading')}</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-muted">{rows.length === 0 ? t('changes.none') : t('changes.noMatch')}</p>
        </div>
      ) : (
        <div className="bg-surface rounded-lg shadow overflow-x-auto" data-testid="changes-table">
          <table className="w-full divide-y divide-border">
            <thead className="bg-bg">
              <tr>
                <th className={th}>{t('changes.change')}</th>
                <th className={th}>{t('changes.status')}</th>
                <ChangedHeader sorted={sortChanged} onToggle={() => setView({ sort: sortChanged ? '' : 'changed' })} />
                <th className={th}>{t('changes.tickets')}</th>
                <th className={th}>{t('changes.entries')}</th>
                <th className={th}>{t('changes.issues')}</th>
              </tr>
            </thead>
            <tbody className="bg-surface divide-y divide-border">
              {shown.map((c) => (
                <tr key={c.change} className="hover:bg-bg">
                  <td className="px-6 py-4 break-words">
                    <Link href={`/changes/${encodeURIComponent(c.change)}`} className="text-accent hover:text-accent-fg-strong font-medium">
                      {breakable(c.change)}
                    </Link>
                    <div className="text-sm text-muted break-words">{breakable(c.name)}</div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`inline-block rounded px-2 py-1 text-xs font-medium ${STATUS_CLASS[c.lifecycle]}`}>{t(`changes.lifecycle.${c.lifecycle}`)}</span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-meta">{formatDate(c.updated)}</td>
                  <td className="px-6 py-4 text-sm text-muted break-words">{c.tickets.join(', ') || '—'}</td>
                  <td className="px-6 py-4 text-sm text-muted">{c.entries.length}</td>
                  <td className="px-6 py-4 text-sm">
                    {c.errors > 0 && <span className="text-danger-fg">{t('changes.errors', { count: c.errors })} </span>}
                    {c.warnings > 0 && <span className="text-warn-fg">{t('changes.warnings', { count: c.warnings })}</span>}
                    {!c.errors && !c.warnings && <span className="text-meta">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </CatalogPageLayout>
  );
}
