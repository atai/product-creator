'use client';

import { useCallback, useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Feature } from '@pc/core/types';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import FeatureForm from '@/components/FeatureForm';
import Link from 'next/link';
import FormHelpHint from '@/components/FormHelpHint';
import ImpactPanel from '@/components/ImpactPanel';
import FeatureSpecView, { FeatureActorsGoals, FeatureLinksView, SpecBody } from '../components/FeatureSpecView';
import FeatureReviewLayout from '../components/FeatureReviewLayout';
import ClaimReviewMode from '../components/ClaimReviewMode';
import LifecycleBadge from '../components/LifecycleBadge';
import ApprovalGaps from '@/components/ApprovalGaps';
import PendingChanges from '@/components/PendingChanges';
import EntryDates from '@/components/EntryDates';
import MetaRail from '@/components/ui/MetaRail';
import SectionCard from '@/components/ui/SectionCard';
import { useReviewedItems } from '@/hooks/useReviewedItems';
import { t } from '@/i18n';
import { useScreenParams } from '@/screenState';

const VIEW = { lang: '' };
import featureSchema from '@pc/core/schema/feature.schema.json';
import { localize } from '@pc/core/i18n/text';
import { LanguageTabs, useProjectLanguages } from '@/components/TranslationEditor';
import ApproveButton from '@/components/ApproveButton';
import { useSpecRefs } from '@/components/SpecRefs';
import { appendApp } from '@/entryScope';

const TABS = [
  { id: 'overview', key: 'review.overview' as const },
  { id: 'requirements', key: 'spec.requirements' as const },
  { id: 'acceptance', key: 'spec.acceptance' as const },
  { id: 'decisions', key: 'spec.decisions' as const },
  { id: 'links', key: 'review.links' as const },
];

export default function FeatureDetail() {
  const params = useParams();
  const id = params.id as string;
  const searchParams = useSearchParams();
  const wantedField = searchParams.get('field');
  const appScope = searchParams.get('app') ?? undefined;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editMode, setEditMode] = useState(Boolean(searchParams.get('field')));
  const [feature, setFeature] = useState<Feature | null>(null);
  const [claimMode, setClaimMode] = useState(false);
  const languages = useProjectLanguages();
  const { values: view, set: setView } = useScreenParams(VIEW);
  const language = languages.includes(view.lang) ? view.lang : '';
  const setLanguage = (value: string) => setView({ lang: value === languages[0] ? null : value });

  useEffect(() => {
    if (wantedField) setEditMode(true);
  }, [wantedField]);

  const load = useCallback(() => {
    // the open form keeps its input; the card is re-read when the screen shows it (app.ui.refresh R1)
    if (editMode) return;
    fetch(appendApp(`/api/feature?id=${id}`, appScope))
      .then((res) => {
        if (!res.ok) throw new Error(t('feature.notFound'));
        return res.json();
      })
      .then((data) => {
        setFeature(data);
        setLoading(false);
      })
      .catch(() => {
        setError(t('feature.notFound'));
        setLoading(false);
      });
  }, [id, editMode, appScope]);
  useEffect(load, [load]);
  useOnCatalogRefresh(load);

  if (loading) {
    return (
      <div className="min-h-full p-8">
        <p className="text-muted">{t('common.loading')}</p>
      </div>
    );
  }

  if (error && !feature) {
    return (
      <div className="min-h-full p-8">
        <p className="text-danger">{error}</p>
        <Link href="/" className="text-accent hover:underline">
          {t('feature.backToList')}
        </Link>
      </div>
    );
  }

  if (!feature) {
    return null;
  }
  const primary = languages[0];
  const shown = language && language !== primary ? localize(feature, featureSchema, language, primary).data : feature;

  return (
    <>
      {editMode ? (
        <FeatureForm mode="edit" existingCard={feature} />
      ) : claimMode ? (
        <div className="min-h-full p-6">
          <ClaimReviewMode feature={shown} onExit={() => setClaimMode(false)} />
        </div>
      ) : (
        <FeatureReviewPage
          feature={feature}
          shown={shown}
          languages={languages}
          language={language || primary}
          setLanguage={setLanguage}
          onEdit={() => setEditMode(true)}
          onClaim={() => setClaimMode(true)}
          onLifecycle={(lifecycle) => setFeature({ ...feature, lifecycle })}
          appScope={appScope}
        />
      )}
    </>
  );
}

function FeatureReviewPage({
  feature,
  shown,
  languages,
  language,
  setLanguage,
  onEdit,
  onClaim,
  onLifecycle,
  appScope,
}: {
  feature: Feature;
  shown: Feature;
  languages: string[];
  language: string;
  setLanguage: (value: string) => void;
  onEdit: () => void;
  onClaim: () => void;
  onLifecycle: (lifecycle: Feature['lifecycle']) => void;
  appScope?: string;
}) {
  const refs = useSpecRefs(feature.id, appScope);
  const requirements = shown.requirements ?? [];
  const acceptance = shown.acceptance ?? [];
  const { reviewed, toggle } = useReviewedItems(feature.id, requirements);
  const uncovered = requirements.filter((r) => !acceptance.some((a) => (a.covers ?? []).includes(r.id))).length;
  const noVerify = acceptance.filter((a) => !a.verify).length;
  const linksCount =
    (feature.tickets?.length ?? 0) + (feature.code_refs?.length ?? 0) + (feature.source_file ? 1 : 0) + (feature.objects?.length ?? 0) + (feature.calls?.length ?? 0);
  const counts: Record<string, number | undefined> = {
    overview: undefined,
    requirements: requirements.length,
    acceptance: acceptance.length,
    decisions: shown.decisions?.length ?? 0,
    links: linksCount,
  };

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });

  return (
    <div className="min-h-full">
      <div className="sticky top-0 z-30 border-b border-border bg-surface px-6 py-3" data-testid="feature-review-header">
        <PendingChanges kind="feature" id={feature.id} app={appScope} />
        <ApprovalGaps id={feature.id} lifecycle={feature.lifecycle} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-meta">
              <span className="font-mono">{feature.id}</span>
              <LifecycleBadge lifecycle={feature.lifecycle} />
              <span>{t('review.progress', { done: reviewed.length, total: requirements.length })}</span>
            </div>
            <div className="mt-1 flex items-center">
              <h1 className="text-2xl font-bold text-fg">{shown.name}</h1>
              <FormHelpHint hintKey="featureDetail" />
            </div>
            <EntryDates entry={feature} className="mt-1" />
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <button type="button" className="rounded border border-border-strong bg-surface px-3 py-2 text-sm" data-testid="claim-mode-toggle" onClick={onClaim}>
              {t('claim.toggle')}
              <span className="ml-2 rounded-full bg-secondary-muted px-2 py-0.5 text-xs text-secondary-fg">{t('claim.experimentShort')}</span>
            </button>
            <button type="button" onClick={onEdit} className="rounded border border-border-strong bg-surface px-4 py-2 text-sm">
              {t('common.edit')}
            </button>
            <ApproveButton kind="feature" id={feature.id} lifecycle={feature.lifecycle} onDone={onLifecycle} app={appScope} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1" data-testid="feature-review-tabs" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="rounded px-3 py-1 text-sm text-fg-2 hover:bg-surface-muted"
              onClick={() => jump(tab.id === 'overview' ? 'section-overview' : tab.id === 'links' ? 'section-links' : `section-${tab.id}`)}
            >
              {t(tab.key)}
              {counts[tab.id] !== undefined && <span className="ml-1 text-meta">{counts[tab.id]}</span>}
            </button>
          ))}
        </div>
        <LanguageTabs languages={languages} value={language} onChange={setLanguage} />
      </div>

      <div className="px-6 py-4">
        <FeatureReviewLayout
          feature={shown}
          reviewedCount={reviewed.length}
          outline={
            <nav className="space-y-1 text-sm">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className="block w-full rounded px-2 py-1 text-left text-fg-2 hover:bg-surface-muted"
                  onClick={() => jump(tab.id === 'overview' ? 'section-overview' : tab.id === 'links' ? 'section-links' : `section-${tab.id}`)}
                >
                  {t(tab.key)}
                  {counts[tab.id] !== undefined && <span className="ml-1 text-meta">{counts[tab.id]}</span>}
                </button>
              ))}
              <p className="mt-3 text-xs text-meta">{t('review.healthVerify', { count: noVerify })}</p>
              <p className="text-xs text-meta">{t('review.healthCoverage', { count: uncovered })}</p>
            </nav>
          }
          reading={
            <div className="space-y-4">
              <SectionCard title={t('common.description')} id="section-overview">
                {shown.description ? <SpecBody text={shown.description} refs={refs} /> : <p className="text-meta">{t('common.none')}</p>}
              </SectionCard>
              <FeatureSpecView feature={shown} reviewed={reviewed} onToggleReviewed={toggle} />
              <div id="section-links">
                <ImpactPanel kind="feature" id={feature.id} app={appScope} />
              </div>
            </div>
          }
          rail={
            <MetaRail title={t('review.properties')}>
              <dl className="space-y-2" data-testid="feature-review-properties">
                <div>
                  <dt className="text-xs text-meta">{t('common.lifecycle')}</dt>
                  <dd>
                    <LifecycleBadge lifecycle={feature.lifecycle} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-meta">{t('feature.boundedContext')}</dt>
                  <dd>{feature.bounded_context}</dd>
                </div>
                <div>
                  <dt className="text-xs text-meta">{t('feature.entity')}</dt>
                  <dd>{feature.entity}</dd>
                </div>
                <div>
                  <dt className="text-xs text-meta">{t('feature.action')}</dt>
                  <dd>{feature.action}</dd>
                </div>
                <div>
                  <dt className="text-xs text-meta">{t('common.owner')}</dt>
                  <dd>{feature.owner}</dd>
                </div>
              </dl>
              <FeatureActorsGoals feature={feature} />
              {feature.objects && feature.objects.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('feature.objects')}</h3>
                  <ul className="space-y-1 text-sm">
                    {feature.objects.map((o) => (
                      <li key={o.id}>
                        <span className="font-mono">{o.id}</span> <span className="text-xs text-meta">{t(`feature.access.${o.access}`)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <FeatureLinksView feature={feature} />
              {feature.source_file && (
                <div className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('feature.implementedIn')}</h3>
                  <p className="font-mono text-sm">{feature.source_file}</p>
                </div>
              )}
              {feature.tags && feature.tags.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('feature.tags')}</h3>
                  <div className="flex flex-wrap gap-1">
                    {feature.tags.map((tag) => (
                      <span key={tag} className="rounded bg-surface-muted px-2 py-0.5 text-xs">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {feature.apis && feature.apis.length > 0 && (
                <div className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('feature.apis')}</h3>
                  {feature.apis.map((api, i) => (
                    <div key={i} className="font-mono text-xs">
                      {api.method} {api.path}
                    </div>
                  ))}
                </div>
              )}
            </MetaRail>
          }
        />
      </div>
    </div>
  );
}
