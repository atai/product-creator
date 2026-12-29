'use client';

import { useCallback, useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import FormHelpHint from '@/components/FormHelpHint';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';

// the chosen context is the saved view of the screen (PRODUCTCREATOR-50)
const VIEW = { context: '' };

interface MatrixFeature {
  id: string;
  name: string;
  planned?: 'new' | 'removed';
  change?: string;
  /** The project of the row, when another open project defines the same id (PRODUCTCREATOR-83) */
  project?: string;
  projectName?: string;
}

interface MatrixResponse {
  contexts: { context: string; entities: { entity: string; actions: { action: string; features: MatrixFeature[] }[] }[] }[];
}

export default function MatrixPage() {
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [contexts, setContexts] = useState<string[]>([]);
  const { values: view, set: setView } = useScreenParams(VIEW);
  const [cells, setCells] = useState<Record<string, Record<string, MatrixFeature[]>>>({});
  const [entities, setEntities] = useState<string[]>([]);
  const [actions, setActions] = useState<string[]>([]);

  // the saved context while it exists, else the first one
  const selectedContext = contexts.includes(view.context) ? view.context : (contexts[0] ?? '');
  const appParam = searchParams.get('app');
  const query = (extra: Record<string, string>) => {
    const params = new URLSearchParams(extra);
    if (appParam) params.set('app', appParam);
    const text = params.toString();
    return `/api/matrix${text ? `?${text}` : ''}`;
  };

  // the contexts come from the same matrix agents read (PRODUCTCREATOR-65)
  const loadContexts = useCallback(() => {
    fetch(query({}))
      .then((res) => res.json() as Promise<MatrixResponse>)
      .then((data) => {
        setContexts(data.contexts.map((c) => c.context));
        setLoading(false);
      })
      .catch((err) => {
        console.error(t('features.loadFailed'), err);
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appParam]);
  useEffect(loadContexts, [loadContexts]);

  const loadCells = useCallback(() => {
    if (!selectedContext) {
      setCells({});
      setEntities([]);
      setActions([]);
      return;
    }
    let current = true;
    fetch(query({ context: selectedContext }))
      .then((res) => res.json() as Promise<MatrixResponse>)
      .then((data) => {
        if (!current) return;
        const grid: Record<string, Record<string, MatrixFeature[]>> = {};
        const entitySet = new Set<string>();
        const actionSet = new Set<string>();
        for (const c of data.contexts) {
          for (const e of c.entities) {
            entitySet.add(e.entity);
            for (const a of e.actions) {
              actionSet.add(a.action);
              (grid[a.action] ??= {})[e.entity] = a.features;
            }
          }
        }
        setEntities(Array.from(entitySet));
        setActions(Array.from(actionSet).sort());
        setCells(grid);
      })
      .catch((err) => console.error(t('features.loadFailed'), err));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedContext, appParam]);
  useEffect(loadCells, [loadCells]);
  // a catalog write updates the matrix in place (app.ui.refresh R1); the chosen context stays
  const reload = useCallback(() => {
    loadContexts();
    loadCells();
  }, [loadContexts, loadCells]);
  useOnCatalogRefresh(reload);

  if (loading) {
    return (
      <div className="min-h-full p-8">
        <p className="text-muted">{t('common.loading')}</p>
      </div>
    );
  }

  return (
    <div className="min-h-full p-8">
      <div className="max-w-7xl mx-auto">
        <div className="mb-6">
          <div className="mb-4 flex items-center">
            <h1 className="text-2xl font-bold">{t('matrix.title')}</h1>
            <FormHelpHint hintKey="matrix" />
          </div>
          <p className="text-muted mb-4">
            {t('matrix.lead')}
          </p>

          <div className="flex gap-4 items-center">
            <label className="text-sm font-medium text-fg-2">{t('matrix.context')}</label>
            <select
              value={selectedContext}
              onChange={(e) => setView({ context: e.target.value })}
              className="px-4 py-2 border border-border-strong rounded bg-surface text-fg"
            >
              <option value="">{t('matrix.selectContext')}</option>
              {contexts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {!selectedContext ? (
          <div className="bg-warn-soft border border-warn-border rounded p-4">
            <p className="text-warn-fg">{t('matrix.pleaseSelect')}</p>
          </div>
        ) : entities.length === 0 ? (
          <div className="bg-bg border border-border rounded p-4">
            <p className="text-muted">{t('matrix.none')}</p>
          </div>
        ) : (
          <div className="bg-surface rounded shadow overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-surface-muted">
                  <th className="border border-border-strong px-4 py-3 text-left font-semibold text-fg-2 sticky left-0 bg-surface-muted z-10">
                    {t('matrix.corner')}
                  </th>
                  {entities.map((entity) => (
                    <th
                      key={entity}
                      className="border border-border-strong px-4 py-3 text-center font-semibold text-fg-2 min-w-[120px]"
                    >
                      {entity}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {actions.map((action) => (
                  <tr key={action} className="hover:bg-bg">
                    <td className="border border-border-strong px-4 py-3 font-medium text-fg-2 sticky left-0 bg-surface">
                      {action}
                    </td>
                    {entities.map((entity) => {
                      const list = cells[action]?.[entity];
                      return (
                        <td
                          key={`${action}-${entity}`}
                          data-testid="matrix-cell"
                          data-cell={`${action}|${entity}`}
                          className={`border border-border-strong px-4 py-3 text-center ${list ? 'bg-success-muted' : 'bg-bg'}`}
                        >
                          {list ? (
                            <div className="flex flex-col gap-1">
                              {list.map((f) => (
                                <a
                                  key={`${f.id}|${f.projectName ?? ''}`}
                                  data-testid="matrix-feature"
                                  data-feature={f.id}
                                  data-planned={f.planned ?? ''}
                                  data-change={f.change ?? ''}
                                  href={`#/features/${f.id}${f.project || appParam ? `?app=${encodeURIComponent(f.project || appParam || '')}` : ''}`}
                                  className={`text-xs hover:underline ${f.planned === 'removed' ? 'text-danger-fg line-through' : 'text-success hover:text-success-strong'}`}
                                  title={f.projectName ? `${f.id} · ${f.projectName}` : f.id}
                                >
                                  ✓
                                  {f.projectName && <span className="ml-1 text-meta">{f.projectName}</span>}
                                  {f.planned && (
                                    <span className="ml-1 no-underline">
                                      {t(f.planned === 'new' ? 'matrix.planned.new' : 'matrix.planned.removed')} · {f.change}
                                    </span>
                                  )}
                                </a>
                              ))}
                            </div>
                          ) : (
                            <span className="text-meta">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedContext && entities.length > 0 && (
          <div className="mt-4 bg-accent-soft border border-accent-border rounded p-4">
            <h3 className="font-semibold text-accent-fg-strong mb-2">{t('matrix.legend')}</h3>
            <div className="text-sm text-accent-fg space-y-1">
              <p>
                <span className="inline-block w-4 h-4 bg-success-muted border border-border-strong mr-2"></span>
                {t('matrix.legend.exists')}
              </p>
              <p>
                <span className="inline-block w-4 h-4 bg-bg border border-border-strong mr-2"></span>
                {t('matrix.legend.none')}
              </p>
              <p>{t('matrix.legend.planned')}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
