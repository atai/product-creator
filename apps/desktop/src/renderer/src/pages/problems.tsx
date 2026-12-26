import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import type { TranslationList, TranslationRow } from '@pc/core/i18n/list';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import ValidationIssues, { entryHref, type Issue } from '@/components/ValidationIssues';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';

// approval gaps only shows every level (a draft's gap is a warning at most, in advisory mode info)
// the lowest severity shown and "design only" are the saved view of the screen (PRODUCTCREATOR-50)
const VIEW = { level: 'warning', design: '', gaps: '', translations: '' };
const PAGE = 100;

/** The page of a text that is not translated: a feature opens its form in that language at the field, other entries their page (catalog.problems.show R5) */
const rowHref = (row: TranslationRow, language: string, app?: string): string => {
  const field = row.path.split('.')[2] ?? '';
  return row.kind === 'feature' ? `/features/${encodeURIComponent(row.id)}?field=${encodeURIComponent(field)}&lang=${encodeURIComponent(language)}` : entryHref(row.kind, row.id, app);
};

interface OpenProject {
  id: string;
  languages: string[];
  components: { id: string; slug: string }[];
}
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
  const [projects, setProjects] = useState<OpenProject[]>([]);
  // translation languages of the open projects (every language but the primary one of its project)
  const languages = [...new Set(projects.flatMap((p) => p.languages.slice(1)))];
  const language = languages.includes(view.translations) ? view.translations : '';
  const [missing, setMissing] = useState<{ rows: TranslationRow[]; missing: number; stale: number; shown: number } | null>(null);
  const designOnly = view.design === '1';
  const gapsOnly = view.gaps === '1';

  const load = useCallback(() => {
    fetch(app ? `/api/validation?app=${encodeURIComponent(app)}` : '/api/validation')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ errors: 0, warnings: 0, infos: 0, issues: [] }));
  }, [app]);
  useEffect(load, [load]);

  const loadProjects = useCallback(() => {
    void window.pc.workspace.get().then((info) =>
      setProjects(info.projects.flatMap((p) => (p.project ? [{ id: p.project.id, languages: p.project.languages?.length ? p.project.languages : [p.project.spec?.language ?? 'en'], components: p.project.components.map((c) => ({ id: c.id, slug: c.slug })) }] : [])))
    );
  }, []);
  useEffect(loadProjects, [loadProjects]);
  // a catalog write updates the issues in place (app.ui.refresh R1); the ticket check result stays until the next check
  const reload = useCallback(() => {
    load();
    loadProjects();
  }, [load, loadProjects]);
  useOnCatalogRefresh(reload);

  // the texts of the chosen language that are not translated (GET /api/translations), of the projects that translate into it
  useEffect(() => {
    if (!language) {
      setMissing(null);
      return;
    }
    let current = true;
    void Promise.all(
      projects
        .filter((p) => p.languages.slice(1).includes(language))
        .map(async (p) => {
          const res = await fetch(`/api/translations?project=${encodeURIComponent(p.id)}&language=${encodeURIComponent(language)}&state=missing&limit=500`);
          if (!res.ok) return null;
          const list = (await res.json()) as TranslationList;
          const slugs = new Map(p.components.map((c) => [c.slug, c.id]));
          return { list, rows: list.rows.filter((r) => !app || (r.component !== undefined && slugs.get(r.component) === app)) };
        })
    ).then((lists) => {
      if (!current) return;
      const found = lists.flatMap((l) => (l ? [l] : []));
      setMissing({ rows: found.flatMap((l) => l.rows), missing: found.reduce((n, l) => n + l.list.missing, 0), stale: found.reduce((n, l) => n + l.list.stale, 0), shown: PAGE });
    });
    return () => {
      current = false;
    };
  }, [language, projects, app]);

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
  // a chosen language shows only the translation problems of that language (the others are not its business)
  const ofLanguage = (i: Issue) => !language || !i.code.startsWith('translation_') || i.field === `i18n.${language}` || (i.field ?? '').startsWith(`i18n.${language}.`);
  const issues = [...(data?.issues ?? []), ...tickets.issues].filter((i) => ofLanguage(i) && (gapsOnly || rank[i.severity] <= rank[level]) && (!designOnly || i.check === 'design') && (!gapsOnly || Boolean(i.approval_gap))).sort((a, b) => rank[a.severity] - rank[b.severity]);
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
          {languages.length > 0 && (
            <select value={language} onChange={(e) => setView({ translations: e.target.value })} className="border border-border-strong rounded px-2 py-1 bg-surface" data-testid="translations-language" aria-label={t('problems.translations')}>
              <option value="">{t('problems.allLanguages')}</option>
              {languages.map((l) => (
                <option key={l} value={l}>
                  {t('problems.translationsOf', { language: l })}
                </option>
              ))}
            </select>
          )}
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
          {language && missing && (
            <section className="space-y-2 border-t border-border pt-4" data-testid="missing-translations">
              <div className="text-sm">
                <strong data-testid="missing-count" data-missing={missing.missing} data-stale={missing.stale}>
                  {t('problems.missingTexts', { language, missing: missing.missing, stale: missing.stale })}
                </strong>
              </div>
              {missing.rows.length === 0 ? (
                <div className="text-sm text-meta">{t('problems.missingNone', { language })}</div>
              ) : (
                <ul className="space-y-1 text-sm">
                  {missing.rows.slice(0, missing.shown).map((r) => (
                    <li key={`${r.kind}:${r.id}:${r.path}`} className="flex gap-2 items-baseline" data-testid="missing-translation" data-path={r.path}>
                      <Link href={rowHref(r, language, app || undefined)} className="font-mono text-xs text-accent hover:underline" data-testid="missing-translation-link">
                        {r.id}
                      </Link>
                      <span className="font-mono text-xs text-meta">{r.path.split('.').slice(2).join('.')}:</span>
                      <span className="text-fg-2">{r.text}</span>
                    </li>
                  ))}
                </ul>
              )}
              {missing.rows.length > missing.shown && (
                <button className="px-3 py-1 text-sm rounded border border-border-strong bg-surface hover:bg-bg" onClick={() => setMissing({ ...missing, shown: missing.shown + PAGE })} data-testid="missing-more">
                  {t('problems.showMore', { shown: Math.min(missing.shown, missing.rows.length), total: missing.rows.length })}
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </CatalogPageLayout>
  );
}
