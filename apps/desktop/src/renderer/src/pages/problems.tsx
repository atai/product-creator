import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import ValidationIssues, { type Issue } from '@/components/ValidationIssues';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';

// approval gaps only shows every level (a draft's gap is a warning at most, in advisory mode info)
// the lowest severity shown and "design only" are the saved view of the screen (PRODUCTCREATOR-50)
const VIEW = { level: 'warning', design: '', gaps: '' };
const LEVELS: readonly Issue['severity'][] = ['error', 'warning', 'info'];

/** Model problems of the catalog (GET /api/validation, PRODUCTCREATOR-29) */
export default function ProblemsPage() {
  const searchParams = useSearchParams();
  const app = searchParams.get('app') || '';
  const [data, setData] = useState<{ errors: number; warnings: number; infos: number; issues: Issue[] } | null>(null);
  const { values: view, set: setView } = useScreenParams(VIEW);
  // the issues of the last ticket check (PRODUCTCREATOR-40): shown with the others until the next check
  const [tickets, setTickets] = useState<{ state: 'idle' | 'checking' | 'done' | 'none'; issues: Issue[] }>({ state: 'idle', issues: [] });
  /** lowest severity shown; an unknown value is the default */
  const level: Issue['severity'] = LEVELS.find((l) => l === view.level) ?? 'warning';
  const designOnly = view.design === '1';
  const gapsOnly = view.gaps === '1';

  useEffect(() => {
    fetch(app ? `/api/validation?app=${encodeURIComponent(app)}` : '/api/validation')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ errors: 0, warnings: 0, infos: 0, issues: [] }));
  }, [app]);

  const checkTickets = async () => {
    setTickets((x) => ({ ...x, state: 'checking' }));
    const info = await window.pc.workspace.get();
    const configured = info.projects.flatMap((p) => (p.project?.tracker?.kind && p.project.tracker.url ? [p.project] : []));
    const found: Issue[] = [];
    for (const project of configured) {
      const res = await fetch('/api/tracker/check', { method: 'POST', body: JSON.stringify({ project: project.id }) });
      if (res.ok) found.push(...(((await res.json()) as { issues: Issue[] }).issues ?? []).filter((i) => !app || !i.component || i.component === app));
    }
    setTickets({ state: configured.length ? 'done' : 'none', issues: found });
  };

  const rank: Record<Issue['severity'], number> = { error: 0, warning: 1, info: 2 };
  const issues = [...(data?.issues ?? []), ...tickets.issues].filter((i) => (gapsOnly || rank[i.severity] <= rank[level]) && (!designOnly || i.check === 'design') && (!gapsOnly || Boolean(i.approval_gap))).sort((a, b) => rank[a.severity] - rank[b.severity]);
  return (
    <CatalogPageLayout
      title={t('problems.title')}
      description={t('problems.description')}
      hintKey="problems"
      actions={
        <div className="flex items-center gap-4 text-sm">
          <button className="px-3 py-1 rounded border border-border-strong bg-surface hover:bg-bg disabled:opacity-50" disabled={tickets.state === 'checking'} onClick={() => void checkTickets()} data-testid="check-tickets">
            {tickets.state === 'checking' ? t('problems.checkingTickets') : t('problems.checkTickets')}
          </button>
          <select value={level} onChange={(e) => setView({ level: e.target.value })} className="border border-border-strong rounded px-2 py-1 bg-surface">
            <option value="error">{t('problems.errors')}</option>
            <option value="warning">{t('problems.errorsWarnings')}</option>
            <option value="info">{t('problems.everything')}</option>
          </select>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={designOnly} onChange={(e) => setView({ design: e.target.checked ? '1' : null })} />
            {t('problems.designOnly')}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" data-testid="gaps-only" checked={gapsOnly} onChange={(e) => setView({ gaps: e.target.checked ? '1' : null })} />
            {t('problems.gapsOnly')}
          </label>
        </div>
      }
    >
      {!data ? (
        <div className="text-center py-12 text-muted">{t('problems.checking')}</div>
      ) : (
        <div className="bg-surface rounded-lg shadow p-6 space-y-4">
          <div className="text-sm" data-testid="problem-counts">
            <strong>{t('problems.counts', { errors: data.errors, warnings: data.warnings, infos: data.infos ?? 0 })}</strong> {app ? t('problems.inComponent') : t('problems.inAll')}
          </div>
          {tickets.state === 'none' && <div className="text-sm text-meta" data-testid="tickets-no-tracker">{t('problems.ticketsNoTracker')}</div>}
          {tickets.state === 'done' && (
            <div className="text-sm text-meta" data-testid="tickets-checked">
              {t('problems.ticketsChecked', { warnings: tickets.issues.filter((i) => i.severity === 'warning').length, infos: tickets.issues.filter((i) => i.severity === 'info').length })}
            </div>
          )}
          {issues.length === 0 ? <div className="text-sm text-meta">{t('problems.none')}</div> : <ValidationIssues issues={issues} app={app || undefined} />}
        </div>
      )}
    </CatalogPageLayout>
  );
}
