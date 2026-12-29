'use client';

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { BusinessObject, Feature, Stream } from '@pc/core/types';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import ImpactPanel from '@/components/ImpactPanel';
import LifecycleBadge from '../components/LifecycleBadge';
import PendingChanges from '@/components/PendingChanges';
import EntryDates, { byUpdated, ChangedHeader, formatDate } from '@/components/EntryDates';
import { breakable } from '@/components/ui/breakable';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';
import { useProductGoals } from '@/components/GoalPicker';
import { objectsOfGoal } from '@/goals';

const VIEW = { q: '', sort: '', id: '', goal: '' };
import ApproveButton from '@/components/ApproveButton';
import type { Lifecycle } from '@pc/core/types';
import { rowAppScope, scopedRowKey, type CatalogRowScope } from '@/entryScope';

export default function BusinessObjectsPage() {
  const searchParams = useSearchParams();
  const selectedApp = searchParams.get('app') || '';
  // search and sorting are the saved view of the screen (PRODUCTCREATOR-50); ?id= is a link, not saved
  const { values: view, set: setView } = useScreenParams(VIEW);
  // Changed column: newest first when on (PRODUCTCREATOR-59)
  const sortChanged = view.sort === 'changed';
  // ?id=<object id>: opened from another page (e.g. the diagram, PRODUCTCREATOR-51): that object, expanded
  const openId = view.id;
  const [expanded, setExpanded] = useState<Record<string, boolean>>(openId ? { [openId]: true } : {});
  const [expandedChildren, setExpandedChildren] = useState<Record<string, boolean>>({});
  type BusinessObjectRow = BusinessObject & CatalogRowScope & { childObjects?: BusinessObjectRow[] };
  const [businessObjects, setBusinessObjects] = useState<BusinessObjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  // the goal filter: features (and the streams that give them goals) say which objects serve a goal (PRODUCTCREATOR-71)
  const [features, setFeatures] = useState<Feature[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const goals = useProductGoals();
  const searchQuery = view.q || openId;

  const loadObjects = useCallback(async () => {
    try {
      setLoading(true);
      const endpoint = selectedApp
        ? `/api/business-objects?app=${encodeURIComponent(selectedApp)}&hierarchical=true`
        : '/api/business-objects?hierarchical=true';
      const response = await fetch(endpoint);
      if (response.ok) {
        const data = await response.json();
        setBusinessObjects(data);
      }
    } catch (error) {
      console.error(t('objects.loadFailed'), error);
    } finally {
      setLoading(false);
    }
  }, [selectedApp]);

  useEffect(() => {
    void loadObjects();
  }, [loadObjects]);

  const list = useCallback((url: string) => fetch(url).then((r) => r.json()).then((d) => (Array.isArray(d) ? d : [])).catch(() => []), []);
  const loadHelpers = useCallback(() => {
    void list('/api/features').then(setFeatures);
    void list('/api/streams').then(setStreams);
  }, [list]);
  useEffect(loadHelpers, [loadHelpers]);
  // a catalog write updates the list in place (app.ui.refresh R1); expanded rows and the search keep their state
  const reload = useCallback(() => {
    void loadObjects();
    loadHelpers();
  }, [loadObjects, loadHelpers]);
  useOnCatalogRefresh(reload);

  const ofGoal = useMemo(() => (view.goal ? objectsOfGoal(businessObjects, features, streams, view.goal) : businessObjects), [businessObjects, features, streams, view.goal]);

  // Filter items based on search query, including child objects in search
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) {
      return ofGoal;
    }

    const query = searchQuery.toLowerCase();
    return ofGoal.filter((bo) => {
      // Search in parent object
      const parentMatches =
        bo.id.toLowerCase().includes(query) ||
        bo.name.toLowerCase().includes(query) ||
        bo.owner.toLowerCase().includes(query) ||
        bo.lifecycle.toLowerCase().includes(query) ||
        (bo.description || '').toLowerCase().includes(query) ||
        bo.fields.some((f) => f.name.toLowerCase().includes(query)) ||
        (bo.tables || []).some((t) => t.name.toLowerCase().includes(query));

      // Search in child objects
      const childMatches = bo.childObjects?.some(
        (child) =>
          child.id.toLowerCase().includes(query) ||
          child.name.toLowerCase().includes(query) ||
          (child.description || '').toLowerCase().includes(query) ||
          child.fields.some((f) => f.name.toLowerCase().includes(query))
      );

      return parentMatches || childMatches;
    });
  }, [ofGoal, searchQuery]);

  /** The new status of an object approved from its row (it may be a child of another one) */
  const setLifecycle = (id: string, lifecycle: Lifecycle) => {
    const update = (list: BusinessObjectRow[]): BusinessObjectRow[] => list.map((o) => (o.id === id ? { ...o, lifecycle } : o.childObjects ? { ...o, childObjects: update(o.childObjects) } : o));
    setBusinessObjects((prev) => update(prev));
  };

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleChildExpanded = (parentId: string, childId: string) => {
    const key = `${parentId}:${childId}`;
    setExpandedChildren((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <CatalogPageLayout
      title={t('objects.title')}
      description={t('objects.description')}
      hintKey="businessObjects"
      actions={
        <div className="flex flex-col gap-2 text-right">
          <div className="text-sm text-meta">
            {selectedApp ? `${t('nav.scope')} ${selectedApp}` : t('nav.allProjects')}
          </div>
          <a
            className="inline-flex items-center gap-2 px-4 py-2 bg-accent text-on text-sm font-medium rounded-md hover:bg-accent-hover"
            href={`/business-objects/new${selectedApp ? `?app=${encodeURIComponent(selectedApp)}` : ''}`}
          >
            {t('objects.new')}
          </a>
        </div>
      }
      search={
        <div className="space-y-4">
          <input
            type="text"
            placeholder={t('objects.search')}
            value={searchQuery}
            onChange={(e) => setView({ q: e.target.value, id: null })}
            className="w-full px-4 py-2 border border-border-strong rounded-lg focus:ring-2 focus:ring-accent focus:border-transparent"
          />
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
        </div>
      }
    >
      {loading ? (
        <div className="text-center py-12 text-muted">{t('objects.loading')}</div>
      ) : filteredItems.length === 0 ? (
        <div className="text-center py-12 text-muted">
          {businessObjects.length === 0
            ? t('objects.noneInApp')
            : t('objects.noMatch')}
        </div>
      ) : (
        <div className="bg-surface rounded-lg shadow overflow-x-auto" data-testid="objects-table">
          <table className="w-full divide-y divide-border">
            <thead className="bg-bg">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('objects.colId')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.name')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.owner')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.lifecycle')}
                </th>
                <ChangedHeader sorted={sortChanged} onToggle={() => setView({ sort: sortChanged ? '' : 'changed' })} />
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.description')}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('objects.colDetails')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-surface divide-y divide-border">
              {(sortChanged ? byUpdated(filteredItems) : filteredItems).map((bo) => {
                const isExpanded = expanded[bo.id];
                const hasChildren = bo.childObjects && bo.childObjects.length > 0;
                return (
                  <Fragment key={scopedRowKey({ ...bo, id: bo.id })}>
                    <tr className="hover:bg-bg">
                      <td className="px-6 py-4 text-sm font-medium text-fg break-words">
                        {breakable(bo.id)}
                        {hasChildren && (
                          <span className="ml-2 text-xs text-meta">
                            {t('objects.childCount', { count: bo.childObjects!.length })}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-fg break-words">
                        {breakable(bo.name)}
                        {bo.kind && bo.kind !== 'entity' && <span className="ml-2 rounded bg-surface-muted px-1.5 py-0.5 text-xs text-meta">{bo.kind}</span>}
                      </td>
                      <td className="px-6 py-4 text-sm text-muted break-words">{bo.owner}</td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-2">
                          <LifecycleBadge lifecycle={bo.lifecycle} />
                          <ApproveButton compact kind="business_object" id={bo.id} lifecycle={bo.lifecycle} onDone={(lifecycle) => setLifecycle(bo.id, lifecycle)} app={rowAppScope(bo, selectedApp || undefined)} />
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-meta">{formatDate(bo.updated)}</td>
                      <td className="px-6 py-4 text-sm text-muted break-words">
                        {bo.description || '-'}
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(bo.id)}
                          className="text-accent hover:text-accent-fg font-medium"
                        >
                          {isExpanded ? t('objects.hideStructure') : t('objects.viewStructure')}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-bg">
                        <td colSpan={7} className="px-6 py-6">
                          <PendingChanges kind="business_object" id={bo.id} />
                          <EntryDates entry={bo} className="mb-4" />
                          <div className="grid gap-6 md:grid-cols-2">
                            <section>
                              <h3 className="text-sm font-semibold text-fg mb-3">
                                {t('objects.fields', { count: bo.fields.length })}
                              </h3>
                              {bo.fields.length === 0 ? (
                                <div className="text-sm text-meta">{t('objects.noFieldsDocumented')}</div>
                              ) : (
                                <div className="space-y-2">
                                  {bo.fields.map((field) => (
                                    <div
                                      key={field.name}
                                      className="border border-border rounded-lg p-3 bg-surface"
                                    >
                                      <div className="flex justify-between items-center text-sm font-medium text-fg">
                                        <span>
                                          {field.name}
                                          {field.deprecated && <span className="ml-2 text-xs font-normal text-warn-fg">{t('bo.deprecatedMark', { field: field.replaced_by ?? '—' })}</span>}
                                        </span>
                                        <span className="text-xs uppercase tracking-wide text-meta">
                                          {field.type}
                                        </span>
                                      </div>
                                      {field.description && (
                                        <p className="mt-1 text-sm text-muted">
                                          {field.description}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </section>

                            <section>
                              <h3 className="text-sm font-semibold text-fg mb-3">
                                {t('objects.tables', { count: bo.tables?.length || 0 })}
                              </h3>
                              {bo.tables && bo.tables.length > 0 ? (
                                <div className="space-y-4">
                                  {bo.tables.map((table) => (
                                    <div
                                      key={table.name}
                                      className="border border-border rounded-lg bg-surface"
                                    >
                                      <div className="p-3 border-b border-border">
                                        <div className="text-sm font-medium text-fg">
                                          {table.name}
                                        </div>
                                        {table.description && (
                                          <p className="mt-1 text-sm text-muted">
                                            {table.description}
                                          </p>
                                        )}
                                      </div>
                                      {table.columns && table.columns.length > 0 && (
                                        <div className="p-3 max-w-full overflow-x-auto">
                                          <table className="w-full table-fixed text-sm">
                                            <thead>
                                              <tr className="text-left text-xs uppercase text-meta">
                                                <th className="pb-1">{t('objects.column')}</th>
                                                <th className="pb-1">{t('objects.type')}</th>
                                                <th className="pb-1">{t('common.description')}</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {table.columns.map((column) => (
                                                <tr key={column.name} className="text-fg-2">
                                                  <td className="py-1 font-medium break-words">{breakable(column.name)}</td>
                                                  <td className="py-1 text-xs uppercase text-meta break-words">
                                                    {column.type}
                                                  </td>
                                                  <td className="py-1 text-meta break-words">
                                                    {column.description || '-'}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="text-sm text-meta">{t('objects.noTables')}</div>
                              )}
                            </section>
                          </div>

                          <ImpactPanel kind="business_object" id={bo.id} app={rowAppScope(bo, selectedApp || undefined)} />

                          {/* Table Parts Section */}
                          {hasChildren && (
                            <section className="mt-6 pt-6 border-t border-border-strong">
                              <h3 className="text-sm font-semibold text-fg mb-3">
                                {t('objects.nested', { count: bo.childObjects!.length })}
                              </h3>
                              <div className="space-y-3">
                                {bo.childObjects!.map((child) => {
                                  const childExpanded = expandedChildren[`${bo.id}:${child.id}`];
                                  return (
                                    <div
                                      key={child.id}
                                      className="border border-accent-border rounded-lg bg-accent-soft"
                                    >
                                      <div className="p-3">
                                        <div className="flex items-center justify-between">
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs text-accent font-medium">
                                              {t(`objects.kind.${child.kind ?? 'entity'}`)}
                                            </span>
                                            <span className="text-sm font-medium text-fg">
                                              {child.id}
                                            </span>
                                            <span className="text-sm text-fg-2">
                                              {child.name}
                                            </span>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => toggleChildExpanded(bo.id, child.id)}
                                            className="text-xs text-accent hover:text-accent-fg font-medium"
                                          >
                                            {childExpanded ? t('objects.hideDetails') : t('objects.showDetails')}
                                          </button>
                                        </div>
                                        {child.description && (
                                          <p className="mt-1 text-sm text-muted">
                                            {child.description}
                                          </p>
                                        )}
                                      </div>
                                      {childExpanded && (
                                        <div className="px-3 pb-3 border-t border-accent-border pt-3">
                                          <div className="grid gap-4 md:grid-cols-2">
                                            <div>
                                              <h4 className="text-xs font-semibold text-fg-2 mb-2">
                                                {t('objects.fields', { count: child.fields.length })}
                                              </h4>
                                              {child.fields.length > 0 ? (
                                                <div className="space-y-1">
                                                  {child.fields.map((field) => (
                                                    <div
                                                      key={field.name}
                                                      className="text-xs bg-surface border border-border rounded p-2"
                                                    >
                                                      <span className="font-medium text-fg">
                                                        {field.name}
                                                      </span>
                                                      {field.deprecated && <span className="ml-2 text-warn-fg">{t('bo.deprecatedMark', { field: field.replaced_by ?? '—' })}</span>}
                                                      <span className="ml-2 text-meta">
                                                        {field.type}
                                                      </span>
                                                    </div>
                                                  ))}
                                                </div>
                                              ) : (
                                                <div className="text-xs text-meta">
                                                  {t('objects.noFields')}
                                                </div>
                                              )}
                                            </div>
                                            <div>
                                              <h4 className="text-xs font-semibold text-fg-2 mb-2">
                                                {t('objects.tables', { count: child.tables?.length || 0 })}
                                              </h4>
                                              {child.tables && child.tables.length > 0 ? (
                                                <div className="space-y-2">
                                                  {child.tables.map((table) => (
                                                    <div
                                                      key={table.name}
                                                      className="text-xs bg-surface border border-border rounded p-2"
                                                    >
                                                      <div className="font-medium text-fg">
                                                        {table.name}
                                                      </div>
                                                      {table.description && (
                                                        <div className="text-muted mt-1">
                                                          {table.description}
                                                        </div>
                                                      )}
                                                    </div>
                                                  ))}
                                                </div>
                                              ) : (
                                                <div className="text-xs text-meta">
                                                  {t('objects.noTablesShort')}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </section>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </CatalogPageLayout>
  );
}

