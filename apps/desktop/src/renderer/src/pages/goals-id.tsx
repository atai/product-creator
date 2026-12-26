'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { LIFECYCLES, type BusinessObject, type Feature, type Stream } from '@pc/core/types';
import type { ProductGoal } from '@pc/core/project/model';
import LifecycleBadge from '@/components/LifecycleBadge';
import { t } from '@/i18n';
import { goalPlan, type PlanEntry } from '@/goals';

/**
 * The goal page (PRODUCTCREATOR-78): what a goal of the product is and how the product reaches it. The streams that
 * name the goal with their stages, the features that serve it by bounded context, and the business objects those
 * features use; every entry links to its page. The goal itself is edited on the Goals page.
 */

const load = <T,>(url: string): Promise<T[]> =>
  fetch(url)
    .then((r) => r.json())
    .then((d: unknown) => (Array.isArray(d) ? (d as T[]) : []))
    .catch(() => []);

/** Bar colours of the lifecycles, in the order of LIFECYCLES */
const BAR: Record<string, string> = {
  draft: 'bg-warn-fill',
  approved: 'bg-accent',
  implemented: 'bg-success-fill',
  deprecated: 'bg-secondary-fill',
  removed: 'bg-surface-strong',
};

const featureHref = (id: string) => `/features/${encodeURIComponent(id)}`;
const streamHref = (id: string) => `/streams/${encodeURIComponent(id)}`;
const objectHref = (id: string) => `/business-objects?id=${encodeURIComponent(id)}`;

function Stat({ label, value, note, testId }: { label: string; value: number; note?: string; testId: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-4 py-3" data-testid={testId}>
      <div className="text-xs uppercase tracking-wide text-meta">{label}</div>
      <div className="text-2xl font-semibold text-fg">{value}</div>
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  );
}

function SectionTitle({ title, count, hint }: { title: string; count?: number; hint?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-xl font-semibold text-fg">
        {title}
        {count !== undefined && <span className="ml-2 rounded-full bg-surface-muted px-2 py-0.5 align-middle text-xs font-medium text-meta">{count}</span>}
      </h2>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
    </div>
  );
}

function FeatureCard({ entry, streamNames }: { entry: PlanEntry<Feature>; streamNames: Map<string, string> }) {
  const f = entry.feature;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm hover:border-accent-border" data-testid="goal-view-feature">
      <div className="flex items-start justify-between gap-3">
        <Link href={featureHref(f.id)} className="font-semibold text-accent-fg hover:underline">
          {f.name || f.id}
        </Link>
        <LifecycleBadge lifecycle={f.lifecycle} className="shrink-0 px-2 py-0.5" />
      </div>
      <div className="font-mono text-xs text-meta">{f.id}</div>
      {f.description && <p className="line-clamp-3 text-sm text-muted">{f.description}</p>}
      <div className="mt-auto flex flex-wrap gap-1 pt-1 text-xs">
        {entry.own && <span className="rounded bg-accent-muted px-2 py-0.5 text-accent-fg">{t('goals.view.own')}</span>}
        {entry.via.map((s) => (
          <Link key={s} href={streamHref(s)} className="rounded bg-surface-muted px-2 py-0.5 text-fg-2 hover:underline">
            {t('goals.view.via', { streams: streamNames.get(s) ?? s })}
          </Link>
        ))}
      </div>
    </li>
  );
}

export default function GoalViewPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [goal, setGoal] = useState<ProductGoal | null | undefined>(undefined);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [objects, setObjects] = useState<BusinessObject[]>([]);

  const reload = useCallback(() => {
    void window.pc.workspace.get().then((info) => {
      // first project wins on a clash of ids, as in the goal pickers
      const found = info.projects.flatMap((p) => p.project?.goals ?? []).find((g) => g.id === id);
      setGoal(found ?? null);
    });
    void Promise.all([load<Feature>('/api/features'), load<Stream>('/api/streams'), load<BusinessObject>('/api/business-objects')]).then(([f, s, o]) => {
      setFeatures(f);
      setStreams(s);
      setObjects(o);
    });
  }, [id]);
  useEffect(reload, [reload]);
  // a catalog write updates the goal page in place (app.ui.refresh R1)
  useOnCatalogRefresh(reload);

  const plan = useMemo(() => goalPlan(id, features, streams), [id, features, streams]);
  const streamNames = useMemo(() => new Map(streams.map((s) => [s.stream, s.name])), [streams]);
  const objectNames = useMemo(() => new Map(objects.map((o) => [o.id, o.name])), [objects]);
  const done = plan.lifecycles.implemented ?? 0;
  const lifecycles = [...LIFECYCLES.filter((l) => plan.lifecycles[l]), ...Object.keys(plan.lifecycles).filter((l) => !(LIFECYCLES as readonly string[]).includes(l))];

  if (goal === undefined) return <div className="max-w-7xl mx-auto px-8 py-8 text-muted">{t('common.loading')}</div>;
  if (goal === null)
    return (
      <div className="max-w-7xl mx-auto px-8 py-8 space-y-3" data-testid="goal-view-missing">
        <p className="text-muted">{t('goals.view.notFound', { id })}</p>
        <Link href="/goals" className="text-accent hover:underline">
          {t('goals.title')}
        </Link>
      </div>
    );

  return (
    <div className="min-h-full bg-bg" data-testid="goal-view">
      <div className="max-w-7xl mx-auto px-8 py-8 space-y-10">
        <header className="rounded-xl border border-border bg-surface p-6 shadow">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-4">
              <span className="rounded-lg bg-accent px-3 py-2 font-mono text-lg font-semibold text-on" data-testid="goal-view-id">
                {goal.id}
              </span>
              <div>
                <h1 className="text-3xl font-bold text-fg" data-testid="goal-view-name">
                  {goal.name}
                </h1>
                {goal.description && <p className="mt-2 max-w-3xl text-muted">{goal.description}</p>}
              </div>
            </div>
            <Link href="/goals" className="shrink-0 rounded border border-border-strong bg-surface px-3 py-1.5 text-sm hover:bg-bg">
              {t('goals.view.edit')}
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat testId="goal-view-stat-features" label={t('goals.features')} value={plan.total} note={plan.total ? t('goals.view.implemented', { done, total: plan.total }) : undefined} />
            <Stat testId="goal-view-stat-streams" label={t('goals.streams')} value={plan.streams.length} />
            <Stat testId="goal-view-stat-objects" label={t('goals.objects')} value={plan.objects.length} />
            <Stat testId="goal-view-stat-contexts" label={t('goals.view.contexts')} value={plan.contexts.length} />
          </div>

          {plan.total > 0 && (
            <div className="mt-5" data-testid="goal-view-progress">
              <div className="mb-1 text-xs text-meta">{t('goals.view.progress')}</div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-muted">
                {lifecycles.map((l) => (
                  <div key={l} className={BAR[l] ?? 'bg-danger-fill'} style={{ width: `${(plan.lifecycles[l] / plan.total) * 100}%` }} title={`${l}: ${plan.lifecycles[l]}`} />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
                {lifecycles.map((l) => (
                  <span key={l} className="inline-flex items-center gap-1">
                    <LifecycleBadge lifecycle={l} className="px-1.5 py-0" />
                    {plan.lifecycles[l]}
                  </span>
                ))}
              </div>
            </div>
          )}
        </header>

        {plan.streams.length > 0 && (
          <section data-testid="goal-view-streams">
            <SectionTitle title={t('goals.view.streams')} count={plan.streams.length} hint={t('goals.view.streamsHint')} />
            <ul className="space-y-4">
              {plan.streams.map(({ stream, stages }) => (
                <li key={stream.stream} className="rounded-lg border border-border bg-surface p-5 shadow-sm" data-testid="goal-view-stream">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <Link href={streamHref(stream.stream)} className="text-lg font-semibold text-accent-fg hover:underline">
                      {stream.name || stream.stream}
                    </Link>
                    <span className="font-mono text-xs text-meta">{stream.stream}</span>
                    {stream.lifecycle && <LifecycleBadge lifecycle={stream.lifecycle} className="px-2 py-0.5" />}
                  </div>
                  {(stream.goal || stream.description) && <p className="mt-1 text-sm text-muted">{stream.goal || stream.description}</p>}
                  {stages.length > 0 && (
                    <ol className="mt-4 flex flex-wrap items-stretch gap-2">
                      {stages.map((stage, i) => (
                        <Fragment key={stage.id}>
                          {i > 0 && (
                            <li className="flex items-center text-meta" aria-hidden>
                              →
                            </li>
                          )}
                          <li className="min-w-[12rem] max-w-xs flex-1 rounded-md border border-border bg-bg p-3">
                            <div className="text-xs text-meta">
                              <span className="font-mono">{stage.id}</span>
                            </div>
                            <div className="text-sm font-medium text-fg">{stage.name}</div>
                            {stage.features.length ? (
                              <ul className="mt-2 space-y-1">
                                {stage.features.map((f) => (
                                  <li key={f.id} className="text-sm">
                                    <Link href={featureHref(f.id)} className="text-accent hover:underline" title={f.id}>
                                      {f.name || f.id}
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="mt-2 text-xs text-meta">{t('goals.view.noStageFeatures')}</div>
                            )}
                          </li>
                        </Fragment>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section data-testid="goal-view-features">
          <SectionTitle title={t('goals.view.features')} count={plan.total} hint={plan.total ? t('goals.view.featuresHint') : undefined} />
          {!plan.total ? (
            <p className="rounded-lg border border-dashed border-border-strong p-6 text-center text-muted">{t('goals.view.noFeatures')}</p>
          ) : (
            <div className="space-y-6">
              {plan.contexts.map(({ context, entries }) => (
                <div key={context || '-'} data-testid="goal-view-context">
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-fg-2">
                    {context ? (
                      <Link href={`/features?context=${encodeURIComponent(context)}`} className="hover:underline">
                        {context}
                      </Link>
                    ) : (
                      t('goals.view.noContext')
                    )}
                    <span className="text-xs font-normal text-meta">{entries.length}</span>
                  </h3>
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {entries.map((e) => (
                      <FeatureCard key={e.feature.id} entry={e} streamNames={streamNames} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {plan.objects.length > 0 && (
          <section data-testid="goal-view-objects">
            <SectionTitle title={t('goals.view.objects')} count={plan.objects.length} />
            <ul className="flex flex-wrap gap-2">
              {plan.objects.map((o) => (
                <li key={o}>
                  <Link href={objectHref(o)} className="inline-flex items-baseline gap-2 rounded-full border border-border bg-surface px-3 py-1 text-sm text-accent-fg hover:border-accent-border hover:underline">
                    {objectNames.get(o) ?? o}
                    <span className="font-mono text-xs text-meta">{o}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
