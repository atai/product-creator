'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Stream } from '@pc/core/types';
import { useEntityList } from '@/hooks/useEntityList';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import { byUpdated, ChangedHeader, formatDate } from '@/components/EntryDates';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';

// search and sorting are the saved view of the screen (PRODUCTCREATOR-50)
const VIEW = { q: '', sort: '' };
import LifecycleBadge from '@/components/LifecycleBadge';
import { appendApp, rowAppScope, type CatalogRowScope } from '@/entryScope';

export default function StreamsPage() {
  const searchParams = useSearchParams();
  const selectedApp = searchParams.get('app') || '';
  // Changed column: newest first when on (PRODUCTCREATOR-59)
  const { values: view, set: setView } = useScreenParams(VIEW);
  const sortChanged = view.sort === 'changed';

  // Refactored to use generic hook - eliminates duplication
  const {
    items: streams,
    filteredItems: filteredStreams,
    loading,
  } = useEntityList<Stream & CatalogRowScope>(
    '/api/streams',
    (stream) => [
    stream.stream,
    stream.name || '',
    stream.goal,
    ],
    { app: selectedApp, query: view.q }
  );

  return (
    <CatalogPageLayout
      title={t('streams.title')}
      description={t('streams.description')}
      hintKey="streams"
      actions={
        <Link
          href={`/streams/new${selectedApp ? `?app=${encodeURIComponent(selectedApp)}` : ''}`}
          className="px-4 py-2 bg-accent text-on rounded hover:bg-accent-hover text-sm font-medium"
        >
          {t('streams.new')}
        </Link>
      }
      search={
        <input
          type="text"
          placeholder={t('streams.search')}
          value={view.q}
          onChange={(e) => setView({ q: e.target.value })}
          className="w-full px-4 py-2 border border-border-strong rounded-lg focus:ring-2 focus:ring-accent focus:border-transparent"
        />
      }
    >
      {loading ? (
        <div className="text-center py-12">
          <p className="text-muted">{t('streams.loading')}</p>
        </div>
      ) : filteredStreams.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-muted">
            {streams.length === 0 ? t('streams.noneYet') : t('streams.noMatch')}
          </p>
        </div>
      ) : (
        <div className="bg-surface rounded-lg shadow overflow-hidden">
          <table className="w-full table-fixed divide-y divide-border" data-testid="streams-table">
            <colgroup>
              <col className="w-[17%]" />
              <col className="w-[13%]" />
              <col className="w-32" />
              <col className="w-56" />
              <col />
              <col className="w-24" />
              <col className="w-[15%]" />
              <col className="w-28" />
            </colgroup>
            <thead className="bg-bg">
              <tr>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('streams.colId')}
                </th>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.name')}
                </th>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('streams.colLifecycle')}
                </th>
                <ChangedHeader sorted={sortChanged} onToggle={() => setView({ sort: sortChanged ? '' : 'changed' })} />
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('streams.colGoal')}
                </th>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('streams.colStages')}
                </th>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('streams.colKpis')}
                </th>
                <th className="px-3 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider">
                  {t('common.actions')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-surface divide-y divide-border">
              {(sortChanged ? byUpdated(filteredStreams) : filteredStreams).map((stream) => {
                const app = rowAppScope(stream, selectedApp || undefined);
                const href = appendApp(`/streams/${encodeURIComponent(stream.stream)}`, app);
                return (
                <tr key={`${stream.project ?? ''}:${stream.stream}`} className="hover:bg-bg">
                  <td className="px-3 py-4 whitespace-nowrap truncate" title={stream.stream}>
                    <Link
                      href={href}
                      className="text-accent hover:text-accent-fg-strong font-medium"
                    >
                      {stream.stream}
                    </Link>
                  </td>
                  <td className="px-3 py-4 whitespace-nowrap truncate text-fg" title={stream.name || undefined}>
                    {stream.name || '-'}
                  </td>
                  <td className="px-3 py-4 whitespace-nowrap">
                    {stream.lifecycle ? <LifecycleBadge lifecycle={stream.lifecycle} /> : <span className="text-xs text-danger">{t('workflows.missing')}</span>}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap truncate text-sm text-meta" title={formatDate(stream.updated)}>{formatDate(stream.updated)}</td>
                  <td className="px-3 py-4">
                    <div className="text-sm text-muted truncate" title={stream.goal}>
                      {stream.goal}
                    </div>
                  </td>
                  <td className="px-3 py-4 whitespace-nowrap">
                    <div className="text-sm text-muted">
                      {t('streams.stages', { count: stream.stages.length })}
                    </div>
                  </td>
                  <td className="px-3 py-4">
                    <div
                      className="flex gap-1 overflow-hidden whitespace-nowrap"
                      title={stream.kpis?.map((kpi) => (kpi.target ? `${kpi.name}: ${kpi.target}` : kpi.name)).join('\n') || undefined}
                    >
                      {stream.kpis && stream.kpis.length > 0 ? (
                        stream.kpis.map((kpi) => (
                          <span
                            key={kpi.id}
                            className="inline-block px-2 py-1 text-xs font-medium bg-success-muted text-success-fg rounded"
                          >
                            {kpi.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-sm text-meta">{t('common.none')}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-4 whitespace-nowrap text-sm">
                    <Link
                      href={href}
                      className="text-accent hover:text-accent-fg-strong"
                    >
                      {t('common.edit')}
                    </Link>
                  </td>
                </tr>
              );})}
            </tbody>
          </table>
        </div>
      )}
    </CatalogPageLayout>
  );
}
