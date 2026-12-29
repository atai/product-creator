'use client';

import { useCallback, useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Fuse from 'fuse.js';
import { LIFECYCLES, Feature, Stream } from '@pc/core/types';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import LifecycleBadge from '../components/LifecycleBadge';
import { byUpdated, formatDate } from '@/components/EntryDates';
import { t } from '@/i18n';
import { useResetScreen, useScreenParams } from '@/screenState';
import { useProductGoals } from '@/components/GoalPicker';
import { featuresOfGoal } from '@/goals';
import { appendApp, rowAppScope, scopedRowKey, type CatalogRowScope } from '@/entryScope';

// filters, search and sorting are the saved view of the screen (PRODUCTCREATOR-50)
const VIEW = { q: '', context: '', owner: '', lifecycle: '', goal: '', sort: 'default' };

export default function FeaturesPage() {
  const searchParams = useSearchParams();
  type FeatureRow = Feature & CatalogRowScope;
  const [functions, setFunctions] = useState<FeatureRow[]>([]);
  const [filteredFunctions, setFilteredFunctions] = useState<FeatureRow[]>([]);
  // streams give their goals to the features of their stages (PRODUCTCREATOR-71)
  const [streams, setStreams] = useState<Stream[]>([]);
  const goals = useProductGoals();
  const { values: view, set: setView } = useScreenParams(VIEW);
  const resetView = useResetScreen();
  const search = view.q;
  const filters = { bounded_context: view.context, owner: view.owner, lifecycle: view.lifecycle };
  const [loading, setLoading] = useState(true);
  // order of the list: as loaded, or the last changed first (PRODUCTCREATOR-59); an unknown value is the default
  const sortBy: 'default' | 'changed' = view.sort === 'changed' ? 'changed' : 'default';

  const loadStreams = useCallback(() => {
    fetch('/api/streams')
      .then((res) => res.json())
      .then((data) => setStreams(Array.isArray(data) ? data : []))
      .catch(() => setStreams([]));
  }, []);
  useEffect(loadStreams, [loadStreams]);

  const appParam = searchParams.get('app');
  const load = useCallback(() => {
    // Load functions with app filter from URL
    const url = appParam ? `/api/features?app=${encodeURIComponent(appParam)}` : '/api/features';

    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        setFunctions(data);
        setFilteredFunctions(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error(t('features.loadFailed'), err);
        setLoading(false);
      });
  }, [appParam]);
  useEffect(load, [load]);
  // a catalog write updates the list in place (app.ui.refresh R1)
  const reload = useCallback(() => {
    load();
    loadStreams();
  }, [load, loadStreams]);
  useOnCatalogRefresh(reload);

  useEffect(() => {
    let result = functions;

    // Apply facet filters
    if (filters.bounded_context) {
      result = result.filter((f) => f.bounded_context === filters.bounded_context);
    }
    if (filters.owner) {
      result = result.filter((f) => f.owner === filters.owner);
    }
    if (filters.lifecycle) {
      result = result.filter((f) => f.lifecycle === filters.lifecycle);
    }

    if (view.goal) result = featuresOfGoal(result, streams, view.goal);

    // Apply search
    if (search) {
      const fuse = new Fuse(result, {
        keys: ['id', 'name', 'tags', 'apis.path'],
        threshold: 0.3,
      });
      result = fuse.search(search).map((r) => r.item);
    }

    setFilteredFunctions(sortBy === 'changed' ? byUpdated(result) : result);
  }, [search, filters.bounded_context, filters.owner, filters.lifecycle, view.goal, streams, functions, sortBy]);

  const uniqueContexts = Array.from(new Set(functions.map((f) => f.bounded_context)));
  const uniqueOwners = Array.from(new Set(functions.map((f) => f.owner)));
  // a saved filter for a context, owner or lifecycle that no longer exists: the screen goes back to its defaults
  const stale =
    !loading &&
    functions.length > 0 &&
    ((view.context && !uniqueContexts.includes(view.context)) || (view.owner && !uniqueOwners.includes(view.owner)) || (view.lifecycle && !(LIFECYCLES as readonly string[]).includes(view.lifecycle)));
  useEffect(() => {
    if (stale) resetView();
  }, [stale, resetView]);
  const lifecycles = LIFECYCLES;

  if (loading) {
    return (
      <div className="min-h-full p-8">
        <p className="text-muted">{t('common.loading')}</p>
      </div>
    );
  }

  return (
    <CatalogPageLayout
      title={t('features.title')}
      description={t('features.description')}
      hintKey="home"
      actions={
        <Link
          href="/features/new"
          className="px-4 py-2 bg-accent text-on rounded hover:bg-accent-hover text-sm font-medium whitespace-nowrap"
        >
          {t('features.new')}
        </Link>
      }
      search={
        <div className="space-y-4">
          <input
            type="text"
            placeholder={t('features.search')}
            value={search}
            onChange={(e) => setView({ q: e.target.value })}
            className="w-full px-4 py-2 border border-border-strong rounded bg-surface text-fg placeholder-meta"
          />

          <div className="flex flex-wrap gap-4">
            <select
              value={filters.bounded_context}
              onChange={(e) => setView({ context: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
            >
              <option value="">{t('features.allContexts')}</option>
              {uniqueContexts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={filters.owner}
              onChange={(e) => setView({ owner: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
            >
              <option value="">{t('features.allOwners')}</option>
              {uniqueOwners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>

            <select
              value={filters.lifecycle}
              onChange={(e) => setView({ lifecycle: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
            >
              <option value="">{t('features.allLifecycles')}</option>
              {lifecycles.map((l) => (
                <option key={l} value={l}>
                  {t(`lifecycle.${l}`)}
                </option>
              ))}
            </select>

            <select
              value={view.goal}
              onChange={(e) => setView({ goal: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
              aria-label={t('goals.filter')}
              data-testid="goal-filter"
            >
              <option value="">{t('goals.allGoals')}</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.id} {g.name}
                </option>
              ))}
              {view.goal && !goals.some((g) => g.id === view.goal) && <option value={view.goal}>{view.goal}</option>}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setView({ sort: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
              aria-label={t('dates.sortLabel')}
            >
              <option value="default">{t('dates.sortDefault')}</option>
              <option value="changed">{t('dates.sortChanged')}</option>
            </select>
          </div>
        </div>
      }
    >
      <div className="bg-surface rounded shadow">
        {filteredFunctions.length === 0 ? (
          <p className="p-8 text-muted">{t('features.none')}</p>
        ) : (
          <div className="divide-y">
            {filteredFunctions.map((func) => (
              <Link
                key={scopedRowKey({ ...func, id: func.id })}
                href={appendApp(`/features/${encodeURIComponent(func.id)}`, rowAppScope(func, appParam ?? undefined))}
                className="block p-4 hover:bg-bg"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-lg">{func.name}</h3>
                    <p className="text-sm text-muted">{func.id}</p>
                    <p className="text-sm text-meta mt-1">{func.description}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <LifecycleBadge lifecycle={func.lifecycle} />
                    <span className="text-xs text-meta whitespace-nowrap" title={t('dates.changed')}>
                      {formatDate(func.updated)}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </CatalogPageLayout>
  );
}

