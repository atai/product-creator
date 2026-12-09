import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { UsageSum, UsageTotals } from '@pc/core/usage/store';
import { t, type MessageKey } from '@/i18n';

/**
 * The Token spent mode of the Graph page (PRODUCTCREATOR-64, catalog.usage.show): the tokens agents reported, from
 * /api/usage, grouped by feature, change, ticket, role or model, largest first. A feature shows its exact and shared
 * tokens apart; a change without records is listed as without data, never as 0.
 */
export const USAGE_GROUPS = ['feature', 'change', 'ticket', 'role', 'model'] as const;
export type UsageGroup = (typeof USAGE_GROUPS)[number];
export const isUsageGroup = (value: string | null): value is UsageGroup => USAGE_GROUPS.some((g) => g === value);

const GROUP_TITLE: Record<UsageGroup, MessageKey> = {
  feature: 'usage.group.feature',
  change: 'usage.group.change',
  ticket: 'usage.group.ticket',
  role: 'usage.group.role',
  model: 'usage.group.model',
};
const PARTS: { part: 'input' | 'output' | 'cache_read' | 'cache_write'; title: MessageKey }[] = [
  { part: 'input', title: 'usage.input' },
  { part: 'output', title: 'usage.output' },
  { part: 'cache_read', title: 'usage.cacheRead' },
  { part: 'cache_write', title: 'usage.cacheWrite' },
];

/** Same digits in every language, so that a report reads the same on every computer */
const count = (n: number) => n.toLocaleString('en-US');

function Sum({ usage, kind }: { usage: UsageSum | null; kind: string }) {
  if (!usage) {
    return (
      <td className="px-4 py-3 text-sm text-meta" data-testid="usage-cell" data-kind={kind} data-total="">
        {t('usage.noData')}
      </td>
    );
  }
  const parts = PARTS.filter((p) => usage[p.part] !== null).map((p) => `${t(p.title)} ${count(usage[p.part] as number)}`);
  return (
    <td className="px-4 py-3 text-sm" data-testid="usage-cell" data-kind={kind} data-total={usage.total} data-runs={usage.runs}>
      <div className="font-medium text-fg">{count(usage.total)}</div>
      {parts.length > 0 && <div className="text-xs text-fg-2">{parts.join(' · ')}</div>}
    </td>
  );
}

interface Row {
  key: string;
  label: string;
  to?: string;
  cells: { kind: string; usage: UsageSum | null }[];
  runs: number;
}

const byTotal = (a: Row, b: Row) => a.cells.reduce((n, c) => n + (c.usage?.total ?? 0), 0) < b.cells.reduce((n, c) => n + (c.usage?.total ?? 0), 0) ? 1 : -1;

function rowsOf(group: UsageGroup, totals: UsageTotals, app: string): { rows: Row[]; without: Row[] } {
  const q = app ? `?app=${encodeURIComponent(app)}` : '';
  switch (group) {
    case 'feature':
      return {
        rows: totals.features
          .map((f) => ({ key: f.feature, label: f.feature, to: `/features/${encodeURIComponent(f.feature)}${q}`, cells: [{ kind: 'exact', usage: f.exact }, { kind: 'shared', usage: f.shared }], runs: (f.exact?.runs ?? 0) + (f.shared?.runs ?? 0) }))
          .sort(byTotal),
        without: [],
      };
    case 'change': {
      const all = totals.changes.map((c) => ({ key: c.change, label: `${c.change} ${c.name}`, to: `/changes/${encodeURIComponent(c.change)}`, cells: [{ kind: 'total', usage: c.usage }], runs: c.usage?.runs ?? 0 }));
      return { rows: all.filter((r) => r.cells[0].usage).sort(byTotal), without: all.filter((r) => !r.cells[0].usage) };
    }
    case 'ticket':
      return { rows: totals.tickets.map((x) => ({ key: x.ticket, label: x.ticket, to: `/changes?q=${encodeURIComponent(x.ticket)}`, cells: [{ kind: 'total', usage: x.usage }], runs: x.usage.runs })).sort(byTotal), without: [] };
    case 'role':
      return { rows: totals.roles.map((x) => ({ key: x.role, label: x.role, cells: [{ kind: 'total', usage: x.usage }], runs: x.usage.runs })).sort(byTotal), without: [] };
    case 'model':
      return { rows: totals.models.map((x) => ({ key: x.model, label: x.model, cells: [{ kind: 'total', usage: x.usage }], runs: x.usage.runs })).sort(byTotal), without: [] };
  }
}

export default function UsageReport({ group, app, onGroup }: { group: UsageGroup; app: string; onGroup: (group: UsageGroup) => void }) {
  const [totals, setTotals] = useState<UsageTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    fetch('/api/usage')
      .then(async (r) => {
        const body = (await r.json()) as UsageTotals & { error?: string };
        if (!r.ok) throw new Error(body.error ?? r.statusText);
        setTotals(body);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const { rows, without } = totals ? rowsOf(group, totals, app) : { rows: [], without: [] };
  const th = 'px-4 py-3 text-left text-xs font-medium uppercase text-meta';
  const kinds = group === 'feature' ? ['exact', 'shared'] : ['total'];
  const link = (r: Row) =>
    r.to ? (
      <Link to={r.to} className="font-medium text-accent-fg underline" data-testid="usage-link">
        {r.label}
      </Link>
    ) : (
      <span className="font-medium">{r.label}</span>
    );
  return (
    <div className="bg-surface rounded shadow p-4" data-testid="usage-report" data-group={group}>
      <p className="text-sm text-fg-2 mb-3">{t('usage.intro')}</p>
      <label className="mb-4 flex items-center gap-2 text-sm">
        {t('usage.group')}
        <select
          value={group}
          onChange={(e) => isUsageGroup(e.target.value) && onGroup(e.target.value)}
          className="px-3 py-2 border border-border-strong rounded bg-surface text-fg text-sm"
          data-testid="usage-group"
        >
          {USAGE_GROUPS.map((g) => (
            <option key={g} value={g}>
              {t(GROUP_TITLE[g])}
            </option>
          ))}
        </select>
      </label>
      {error && <div className="mb-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg">{error}</div>}
      {!totals && !error ? (
        <p className="text-meta">{t('common.loading')}</p>
      ) : totals && rows.length === 0 && without.length === 0 ? (
        <p className="text-fg-2" data-testid="usage-empty">
          {t('usage.empty')}
        </p>
      ) : totals ? (
        <>
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>{t(GROUP_TITLE[group])}</th>
                {kinds.map((k) => (
                  <th key={k} className={th} title={k === 'exact' ? t('usage.exactHint') : k === 'shared' ? t('usage.sharedHint') : undefined}>
                    {k === 'exact' ? t('usage.exact') : k === 'shared' ? t('usage.shared') : t('usage.total')}
                  </th>
                ))}
                <th className={th}>{t('usage.runs')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.key} data-testid="usage-row" data-key={r.key}>
                  <td className="px-4 py-3 text-sm">{link(r)}</td>
                  {r.cells.map((c) => (
                    <Sum key={c.kind} usage={c.usage} kind={c.kind} />
                  ))}
                  <td className="px-4 py-3 text-sm">{r.runs}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {without.length > 0 && (
            <div className="mt-4" data-testid="usage-without">
              <h3 className="font-semibold mb-2">{t('usage.withoutData')}</h3>
              <ul className="text-sm divide-y divide-border">
                {without.map((r) => (
                  <li key={r.key} className="py-2" data-testid="usage-without-row" data-key={r.key}>
                    {link(r)} <span className="ml-2 text-meta">{t('usage.noData')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
