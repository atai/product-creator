import { useEffect, useState } from 'react';
import Link from 'next/link';
import { t } from '@/i18n';
import type { ChangeRow } from '@/components/PendingChanges';

/**
 * Changes of the catalog (PRODUCTCREATOR-44, catalog.change.review R1): planned changes with status, tickets,
 * the entries they propose and their issues. A change is planned by apply_plan with `change` (MCP) or the API.
 */
const STATUS_CLASS: Record<ChangeRow['lifecycle'], string> = {
  draft: 'bg-warn-soft text-warn-fg',
  approved: 'bg-accent-soft text-accent-fg',
  implemented: 'bg-success-muted text-success-fg',
  removed: 'bg-surface-muted text-meta',
};

export default function ChangesPage() {
  const [rows, setRows] = useState<ChangeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/changes')
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? r.statusText);
        setRows(body as ChangeRow[]);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <div className="min-h-full p-8">
      <div className="max-w-7xl mx-auto">
        <h1 className="text-2xl font-bold text-fg mb-2">{t('changes.title')}</h1>
        <p className="text-sm text-fg-2 mb-6">{t('changes.intro')}</p>
        {error && <div className="mb-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg">{error}</div>}
        {!rows ? (
          <p className="text-meta">{t('common.loading')}</p>
        ) : rows.length === 0 ? (
          <p className="text-fg-2">{t('changes.none')}</p>
        ) : (
          <table className="w-full bg-surface rounded shadow text-sm">
            <thead>
              <tr className="text-left text-meta border-b border-border">
                <th className="px-4 py-2">{t('changes.change')}</th>
                <th className="px-4 py-2">{t('changes.status')}</th>
                <th className="px-4 py-2">{t('changes.tickets')}</th>
                <th className="px-4 py-2">{t('changes.entries')}</th>
                <th className="px-4 py-2">{t('changes.issues')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((c) => (
                <tr key={c.change} className="hover:bg-bg">
                  <td className="px-4 py-2">
                    <Link href={`/changes/${encodeURIComponent(c.change)}`} className="font-medium text-accent-fg underline">
                      {c.change}
                    </Link>
                    <div className="text-fg-2">{c.name}</div>
                  </td>
                  <td className="px-4 py-2">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_CLASS[c.lifecycle]}`}>{t(`changes.lifecycle.${c.lifecycle}`)}</span>
                  </td>
                  <td className="px-4 py-2 text-fg-2">{c.tickets.join(', ')}</td>
                  <td className="px-4 py-2 text-fg-2">{c.entries.length}</td>
                  <td className="px-4 py-2">
                    {c.errors > 0 && <span className="text-danger-fg">{t('changes.errors', { count: c.errors })} </span>}
                    {c.warnings > 0 && <span className="text-warn-fg">{t('changes.warnings', { count: c.warnings })}</span>}
                    {!c.errors && !c.warnings && <span className="text-meta">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
