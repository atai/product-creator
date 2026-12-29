import { useCallback, useEffect, useState } from 'react';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { Link } from 'react-router-dom';
import type { UsageSum, UsageTotals } from '@pc/core/usage/store';
import { t, type MessageKey } from '@/i18n';
import { compareEn } from '@pc/core/utils/sort';

/**
 * The Token spent mode of the Graph page (PRODUCTCREATOR-64, catalog.usage.show): the tokens agents reported, from
 * /api/usage, grouped by feature, change, ticket, role or model, largest first. A feature shows its exact and shared
 * tokens apart; a change without records is listed as without data, never as 0.
 */
export const USAGE_GROUPS = ['feature', 'change', 'ticket', 'role', 'model'] as const;
export type UsageGroup = (typeof USAGE_GROUPS)[number];
export const isUsageGroup = (value: string | null): value is UsageGroup => USAGE_GROUPS.some((g) => g === value);
/** Table or bubbles; the table is the default */
export const USAGE_VIEWS = ['table', 'bubbles'] as const;
export type UsageView = (typeof USAGE_VIEWS)[number];
export const isUsageView = (value: string | null): value is UsageView => USAGE_VIEWS.some((v) => v === value);
/** The columns that sort: the name, the token columns (exact, shared, total), the bar (by the total of the row), the bytes sent and received, and the runs */
export type UsageSortKey = 'name' | 'exact' | 'shared' | 'total' | 'share' | 'sent' | 'received' | 'runs';
export const isUsageSortKey = (value: string | null): value is UsageSortKey => ['name', 'exact', 'shared', 'total', 'share', 'sent', 'received', 'runs'].includes(value ?? '');
export type UsageDir = 'asc' | 'desc';
export interface UsageSort {
  key: UsageSortKey;
  dir: UsageDir;
}
/** The largest first */
export const DEFAULT_USAGE_SORT: UsageSort = { key: 'share', dir: 'desc' };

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

/** A size in bytes, readable: 512 B, 1.5 KB, 2.0 MB (1 KB = 1024 B); the same digits in every language */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(1)} ${units[i]}`;
}

function Bytes({ value, kind }: { value: number | null; kind: string }) {
  return (
    <td className={`px-4 py-3 text-sm ${value === null ? 'text-meta' : ''}`} data-testid="usage-bytes" data-kind={kind} data-bytes={value ?? ''}>
      {value === null ? '–' : formatBytes(value)}
    </td>
  );
}

function Sum({ usage, kind }: { usage: UsageSum | null; kind: string }) {
  if (!usage) {
    return (
      <td className="px-4 py-3 text-sm text-meta" data-testid="usage-cell" data-kind={kind} data-total="">
        {t('usage.noData')}
      </td>
    );
  }
  const parts = PARTS.filter((p) => usage[p.part] !== null).map((p) => `${t(p.title)} ${count(usage[p.part] as number)}`);
  const totalKnown = usage.total !== null;
  return (
    <td className="px-4 py-3 text-sm" data-testid="usage-cell" data-kind={kind} data-total={totalKnown ? usage.total! : ''} data-runs={usage.runs}>
      <div className={`font-medium ${totalKnown ? 'text-fg' : 'text-meta'}`}>{totalKnown ? count(usage.total as number) : t('usage.noData')}</div>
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
  /** Bytes sent to the agents and received from them, summed over the cells; null when no record carries them */
  sent: number | null;
  received: number | null;
}

/** Sum of a byte field over the cells; null when none of them has it (never 0) */
const bytesOf = (cells: { usage: UsageSum | null }[], field: 'sent_bytes' | 'received_bytes'): number | null =>
  cells.reduce<number | null>((n, c) => (c.usage?.[field] == null ? n : (n ?? 0) + c.usage[field]), null);
const withBytes = (r: Omit<Row, 'sent' | 'received'>): Row => ({ ...r, sent: bytesOf(r.cells, 'sent_bytes'), received: bytesOf(r.cells, 'received_bytes') });

/** Known token total for sorting and bars; rows without a known total count as 0 in the bar */
const rowTotal = (r: Row) => r.cells.reduce((n, c) => n + (c.usage?.total ?? 0), 0);
const rowTotalKnown = (r: Row) => r.cells.some((c) => c.usage && c.usage.total !== null);
const cellTotal = (r: Row, kind: string) => r.cells.find((c) => c.kind === kind)?.usage?.total ?? null;

/** Sorts by the column; equal values keep the largest first, then the name, so that the order is the same on every computer */
function sortRows(rows: Row[], sort: UsageSort): Row[] {
  const value = (r: Row): number | string | null => {
    switch (sort.key) {
      case 'name':
        return r.label;
      case 'runs':
        return r.runs;
      case 'share':
        return rowTotal(r);
      case 'sent':
        return r.sent;
      case 'received':
        return r.received;
      default:
        return cellTotal(r, sort.key);
    }
  };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    // a cell with no data is last in both directions
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    if (sort.key === 'share' || sort.key === 'total') {
      const xk = rowTotalKnown(a);
      const yk = rowTotalKnown(b);
      if (xk !== yk) return xk ? -1 : 1;
    }
    let c = 0;
    if (typeof x === 'string' && typeof y === 'string') c = compareEn(x, y);
    else if (x !== null && y !== null) c = (x as number) - (y as number);
    return sign * c || rowTotal(b) - rowTotal(a) || compareEn(a.label, b.label);
  });
}

function rowsOf(group: UsageGroup, totals: UsageTotals, app: string): { rows: Row[]; without: Row[] } {
  const q = app ? `?app=${encodeURIComponent(app)}` : '';
  switch (group) {
    case 'feature':
      return {
        rows: totals.features
          .map((f) => withBytes({ key: f.feature, label: f.feature, to: `/features/${encodeURIComponent(f.feature)}${q}`, cells: [{ kind: 'exact', usage: f.exact }, { kind: 'shared', usage: f.shared }], runs: (f.exact?.runs ?? 0) + (f.shared?.runs ?? 0) }))
          ,
        without: [],
      };
    case 'change': {
      const rows: Row[] = [];
      const without: Row[] = [];
      for (const c of totals.changes) {
        const main = withBytes({ key: c.change, label: `${c.change} ${c.name}`, to: `/changes/${encodeURIComponent(c.change)}`, cells: [{ kind: 'total', usage: c.usage }], runs: c.usage?.runs ?? 0 });
        if (!c.usage) {
          without.push(main);
          continue;
        }
        rows.push(main);
        for (const role of c.roles) {
          rows.push(withBytes({ key: `${c.change}\t${role.role}`, label: `↳ ${role.role}`, cells: [{ kind: 'total', usage: role.usage }], runs: role.usage.runs }));
          for (const m of role.models) {
            const name = m.model === '' ? t('usage.unknownModel') : m.model;
            rows.push(withBytes({ key: `${c.change}\t${role.role}\t${m.model}`, label: `↳↳ ${name}`, cells: [{ kind: 'total', usage: m.usage }], runs: m.usage.runs }));
          }
        }
      }
      return { rows, without };
    }
    case 'ticket':
      return { rows: totals.tickets.map((x) => withBytes({ key: x.ticket, label: x.ticket, to: `/changes?q=${encodeURIComponent(x.ticket)}`, cells: [{ kind: 'total', usage: x.usage }], runs: x.usage.runs })), without: [] };
    case 'role':
      return { rows: totals.roles.map((x) => withBytes({ key: x.role, label: x.role, cells: [{ kind: 'total', usage: x.usage }], runs: x.usage.runs })), without: [] };
    case 'model':
      return {
        rows: totals.models.map((x) =>
          withBytes({
            key: x.model,
            label: x.model === '' ? t('usage.unknownModel') : x.model,
            cells: [{ kind: 'total', usage: x.usage }],
            runs: x.usage.runs,
          }),
        ),
        without: [],
      };
  }
}

interface Props {
  group: UsageGroup;
  view: UsageView;
  sort: UsageSort;
  app: string;
  onGroup: (group: UsageGroup) => void;
  onView: (view: UsageView) => void;
  onSort: (sort: UsageSort) => void;
}

const VIEW_TITLE: Record<UsageView, MessageKey> = { table: 'usage.view.table', bubbles: 'usage.view.bubbles' };
const BUBBLE_MAX = 160;

export default function UsageReport({ group, view, sort, app, onGroup, onView, onSort }: Props) {
  const [totals, setTotals] = useState<UsageTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    fetch('/api/usage')
      .then(async (r) => {
        const body = (await r.json()) as UsageTotals & { error?: string };
        if (!r.ok) throw new Error(body.error ?? r.statusText);
        setTotals(body);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(load, [load]);
  // a catalog write updates the usage in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);

  const built = totals ? rowsOf(group, totals, app) : { rows: [], without: [] };
  const rows = sortRows(built.rows, sort);
  const without = built.without;
  const largest = Math.max(0, ...rows.map(rowTotal));
  /** Percent of the largest total of the grouping; the largest row is 100 */
  const percent = (r: Row) => (largest > 0 ? Math.round((rowTotal(r) / largest) * 1000) / 10 : 0);
  const clickSort = (key: UsageSortKey) => onSort(sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' });
  const head = (key: UsageSortKey, label: string, title?: string) => (
    <th key={key} className={th} title={title} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="uppercase font-medium" onClick={() => clickSort(key)} data-testid="usage-sort" data-sort={key} data-active={sort.key === key ? sort.dir : ''}>
        {label}
        {sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
  const th = 'px-4 py-3 text-left text-xs font-medium uppercase text-meta';
  const kinds: ('exact' | 'shared' | 'total')[] = group === 'feature' ? ['exact', 'shared'] : ['total'];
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
      <label className="mb-4 inline-flex items-center gap-2 text-sm">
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
      <div className="mb-4 inline-flex ml-4 rounded border border-border-strong overflow-hidden text-sm" role="group" data-testid="usage-view" data-view={view}>
        {USAGE_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => onView(v)}
            className={`px-3 py-2 ${view === v ? 'bg-accent text-accent-on' : 'bg-surface text-fg'}`}
            data-testid={`usage-view-${v}`}
          >
            {t(VIEW_TITLE[v])}
          </button>
        ))}
      </div>
      {error && <div className="mb-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg">{error}</div>}
      {!totals && !error ? (
        <p className="text-meta">{t('common.loading')}</p>
      ) : totals && rows.length === 0 && without.length === 0 ? (
        <p className="text-fg-2" data-testid="usage-empty">
          {t('usage.empty')}
        </p>
      ) : totals ? (
        <>
          {view === 'bubbles' ? (
            <div className="flex flex-wrap items-end gap-6 py-2" data-testid="usage-bubbles" data-group={group}>
              {(group === 'change' ? rows.filter((r) => !r.key.includes('\t')) : rows).map((r) => {
                const total = rowTotal(r);
                // the area is in proportion to the total: the diameter follows the square root
                const d = largest > 0 ? BUBBLE_MAX * Math.sqrt(total / largest) : 0;
                const circle = (
                  <span className="block rounded-full bg-accent-soft border border-accent-border" style={{ width: d, height: d }} data-testid="usage-bubble-circle" />
                );
                const label = (
                  <span className="mt-1 block max-w-[10rem] text-center text-xs">
                    <span className="block font-medium break-words">{r.label}</span>
                    <span className="block text-fg-2">{count(total)}</span>
                  </span>
                );
                const attrs = { 'data-testid': 'usage-bubble', 'data-key': r.key, 'data-total': total, 'data-diameter': d.toFixed(2), className: 'flex flex-col items-center' };
                return r.to ? (
                  <Link key={r.key} to={r.to} {...attrs} className="flex flex-col items-center text-accent-fg">
                    {circle}
                    {label}
                  </Link>
                ) : (
                  <div key={r.key} {...attrs}>
                    {circle}
                    {label}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="max-w-full overflow-x-auto" data-testid="usage-table">
              <table className="w-full">
                <thead>
                  <tr>
                    {head('name', t(GROUP_TITLE[group]))}
                    {kinds.map((k) => head(k, k === 'exact' ? t('usage.exact') : k === 'shared' ? t('usage.shared') : t('usage.total'), k === 'exact' ? t('usage.exactHint') : k === 'shared' ? t('usage.sharedHint') : undefined))}
                    {head('share', t('usage.share'), t('usage.shareHint'))}
                    {head('sent', t('usage.sent'), t('usage.sentHint'))}
                    {head('received', t('usage.received'), t('usage.receivedHint'))}
                    {head('runs', t('usage.runs'))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.key} data-testid="usage-row" data-key={r.key}>
                      <td className="px-4 py-3 text-sm">{link(r)}</td>
                      {r.cells.map((c) => (
                        <Sum key={c.kind} usage={c.usage} kind={c.kind} />
                      ))}
                      <td className="px-4 py-3 text-sm w-48" data-testid="usage-share" data-percent={percent(r)}>
                        <div className="flex items-center gap-2">
                          <div className="h-2 flex-1 rounded bg-surface-muted overflow-hidden">
                            <div className="h-2 bg-accent" style={{ width: `${percent(r)}%` }} data-testid="usage-bar" />
                          </div>
                          <span className="w-14 text-right text-xs text-fg-2">{percent(r)}%</span>
                        </div>
                      </td>
                      <Bytes value={r.sent} kind="sent" />
                      <Bytes value={r.received} kind="received" />
                      <td className="px-4 py-3 text-sm">{r.runs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
