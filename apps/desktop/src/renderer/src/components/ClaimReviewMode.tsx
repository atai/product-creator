import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Feature } from '@pc/core/types';
import { t } from '@/i18n';
import IdBadge from '@/components/ui/IdBadge';
import MetaRail from '@/components/ui/MetaRail';
import ReviewBar from '@/components/ui/ReviewBar';
import { mergeClaims, showWholeClaim, splitRequirementClaims, type Claim } from '@/components/claimSplit';
import { browserStore } from '@/hooks/useReviewedItems';

interface ClaimState {
  verdict?: 'correct' | 'question';
  note?: string;
}

function claimKey(featureId: string, requirementId: string): string {
  return `pc.claim.review:${featureId}:${requirementId}`;
}

function loadClaims(featureId: string, requirementId: string): Record<string, ClaimState> {
  try {
    const raw = browserStore().getItem(claimKey(featureId, requirementId));
    return raw ? (JSON.parse(raw) as Record<string, ClaimState>) : {};
  } catch {
    return {};
  }
}

function saveClaims(featureId: string, requirementId: string, state: Record<string, ClaimState>) {
  browserStore().setItem(claimKey(featureId, requirementId), JSON.stringify(state));
}

/** Experimental claim-by-claim review of a feature (catalog.feature.claim) */
export default function ClaimReviewMode({ feature, onExit }: { feature: Feature; onExit: () => void }) {
  const requirements = feature.requirements ?? [];
  const [reqIndex, setReqIndex] = useState(0);
  const requirement = requirements[reqIndex] ?? requirements[0];
  const [claims, setClaims] = useState<Claim[]>(() => (requirement ? splitRequirementClaims(requirement.text) : []));
  const [claimIndex, setClaimIndex] = useState(0);
  const [state, setState] = useState<Record<string, ClaimState>>({});
  const [noteOpen, setNoteOpen] = useState(false);

  useEffect(() => {
    if (!requirement) return;
    setClaims(splitRequirementClaims(requirement.text));
    setClaimIndex(0);
    setState(loadClaims(feature.id, requirement.id));
    setNoteOpen(false);
  }, [feature.id, requirement]);

  const claim = claims[claimIndex];

  const persist = useCallback(
    (next: Record<string, ClaimState>) => {
      if (!requirement) return;
      setState(next);
      saveClaims(feature.id, requirement.id, next);
    },
    [feature.id, requirement]
  );

  const mark = (verdict: 'correct' | 'question') => {
    if (!claim) return;
    const key = String(claim.index);
    persist({ ...state, [key]: { ...state[key], verdict, note: verdict === 'question' ? state[key]?.note ?? '' : state[key]?.note } });
    if (verdict === 'question') setNoteOpen(true);
  };

  const goNext = () => {
    if (claimIndex < claims.length - 1) setClaimIndex(claimIndex + 1);
    else if (reqIndex < requirements.length - 1) setReqIndex(reqIndex + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'y' || e.key === 'Y') mark('correct');
      if (e.key === 'q' || e.key === 'Q') mark('question');
      if (e.key === 'j' || e.key === 'J') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const summary = useMemo(() => {
    if (!requirement) return '';
    return claims
      .map((c) => {
        const row = state[String(c.index)];
        return `${feature.id} ${requirement.id} claim ${c.index}${row?.verdict ? ` ${row.verdict}` : ''}${row?.note ? `: ${row.note}` : ''}`;
      })
      .join('\n');
  }, [claims, feature.id, requirement, state]);

  if (!requirement) return null;
  const reviewedReqs = requirements.filter((r) => {
    const stored = loadClaims(feature.id, r.id);
    const split = splitRequirementClaims(r.text);
    return split.length > 0 && split.every((c) => stored[String(c.index)]?.verdict);
  }).length;

  return (
    <div data-testid="claim-review-mode">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-meta">
            <span className="font-mono">{feature.id}</span> · {t('claim.progress', { done: reviewedReqs, total: requirements.length })}
          </p>
          <h1 className="text-2xl font-bold text-fg">{feature.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-secondary-muted px-3 py-1 text-xs text-secondary-fg" data-testid="claim-experiment-badge">
            {t('claim.experiment')}
          </span>
          <button type="button" className="rounded border border-border-strong bg-surface px-3 py-1.5 text-sm" data-testid="claim-exit" onClick={onExit}>
            {t('claim.exit')}
          </button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_260px]">
        <MetaRail title={t('claim.queue')}>
          <ol className="space-y-1" data-testid="claim-queue">
            {requirements.map((r, i) => (
              <li key={r.id}>
                <button type="button" className={`w-full rounded px-2 py-1 text-left text-xs ${i === reqIndex ? 'bg-accent-soft text-accent-fg' : 'text-fg-2 hover:bg-surface-muted'}`} onClick={() => setReqIndex(i)}>
                  <IdBadge id={r.id} /> <span className="ml-1">{r.text.slice(0, 42)}</span>
                </button>
              </li>
            ))}
          </ol>
        </MetaRail>

        <div className="space-y-4">
          <section className="rounded-lg border border-border bg-surface p-4">
            <div className="mb-2 flex items-center gap-2">
              <IdBadge id={requirement.id} />
              <h2 className="text-sm font-semibold">{t('claim.source')}</h2>
              <span className="text-xs text-meta">
                {t('spec.coversLabel')} · {requirement.priority ?? 'must'}
              </span>
            </div>
            <p className="pc-prose leading-relaxed" data-testid="claim-source">
              {claims.map((c) => (
                <mark
                  key={c.index}
                  data-testid="claim-span"
                  data-claim={c.index}
                  className={`mr-1 rounded px-0.5 ${c.index === claim?.index ? 'bg-warn-muted' : 'bg-warn-soft'}`}
                >
                  <sup className="mr-0.5 font-mono text-xs">{c.index}</sup>
                  {requirement.text.slice(c.start, c.end)}
                </mark>
              ))}
            </p>
          </section>

          <section className="rounded-lg border border-border bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {t('claim.claims')} <span className="font-normal text-meta">{t('claim.splitCount', { count: claims.length })}</span>
              </h2>
              <div className="flex gap-2 text-xs">
                <span className="text-meta">{t('claim.splitAwkward')}</span>
                <button
                  type="button"
                  className="text-accent-fg underline"
                  data-testid="claim-merge"
                  onClick={() => setClaims(mergeClaims(requirement.text, claims, 1, claims.length))}
                >
                  {t('claim.merge')}
                </button>
                <button type="button" className="text-accent-fg underline" data-testid="claim-show-whole" onClick={() => setClaims(showWholeClaim(requirement.text))}>
                  {t('claim.showWhole')}
                </button>
              </div>
            </div>
            <ol className="space-y-2">
              {claims.map((c, i) => {
                const row = state[String(c.index)];
                return (
                  <li key={c.index} className={`rounded-md border px-3 py-2 ${i === claimIndex ? 'border-accent-border bg-accent-soft' : 'border-border'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm">
                        <span className="mr-2 font-mono text-meta">{c.index}</span>
                        {c.text}
                      </p>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          data-testid="claim-correct"
                          className={`rounded px-2 py-0.5 text-xs ${row?.verdict === 'correct' ? 'bg-success-muted text-success-fg' : 'border border-border-strong'}`}
                          onClick={() => {
                            setClaimIndex(i);
                            persist({ ...state, [String(c.index)]: { ...row, verdict: 'correct' } });
                          }}
                        >
                          {t('claim.correct')}
                        </button>
                        <button
                          type="button"
                          data-testid="claim-question"
                          className={`rounded px-2 py-0.5 text-xs ${row?.verdict === 'question' ? 'bg-warn-muted text-warn-fg' : 'border border-border-strong'}`}
                          onClick={() => {
                            setClaimIndex(i);
                            persist({ ...state, [String(c.index)]: { verdict: 'question', note: row?.note ?? '' } });
                            setNoteOpen(true);
                          }}
                        >
                          {t('claim.question')}
                        </button>
                      </div>
                    </div>
                    {row?.verdict === 'question' && (noteOpen || i === claimIndex) && (
                      <textarea
                        className="mt-2 w-full rounded border border-warn-border bg-warn-soft p-2 text-sm"
                        data-testid="claim-note"
                        placeholder={t('claim.notePlaceholder')}
                        value={row.note ?? ''}
                        onChange={(e) => persist({ ...state, [String(c.index)]: { verdict: 'question', note: e.target.value } })}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="rounded-lg border border-border bg-surface p-4">
            <h2 className="mb-2 text-sm font-semibold">{t('claim.feedback')}</h2>
            <pre className="whitespace-pre-wrap rounded bg-surface-muted p-2 font-mono text-xs" data-testid="claim-feedback">
              {summary}
            </pre>
            <button
              type="button"
              className="mt-2 text-xs text-accent-fg underline"
              onClick={() => void navigator.clipboard?.writeText(summary)}
            >
              {t('claim.feedbackCopy')}
            </button>
          </section>
        </div>

        <div data-testid="claim-hypothesis">
          <MetaRail title={t('claim.hypothesis')}>
            <p className="text-sm text-fg-2">{t('claim.hypothesisLead')}</p>
            <h3 className="mt-3 text-xs font-semibold uppercase text-meta">{t('claim.hypothesisWhy')}</h3>
            <p className="text-sm text-fg-2">{t('claim.hypothesisWhyText')}</p>
            <h3 className="mt-3 text-xs font-semibold uppercase text-meta">{t('claim.hypothesisNot')}</h3>
            <p className="text-sm text-fg-2">{t('claim.hypothesisNotText')}</p>
            <h3 className="mt-3 text-xs font-semibold uppercase text-meta">{t('claim.hypothesisHow')}</h3>
            <p className="text-sm text-fg-2">{t('claim.hypothesisHowText')}</p>
          </MetaRail>
        </div>
      </div>

      <div className="mt-4">
        <ReviewBar>
          <span className="text-sm text-meta">{t('claim.shortcuts')}</span>
          <button type="button" className="rounded bg-accent px-3 py-1.5 text-sm text-on" onClick={goNext}>
            {t('claim.next')}
          </button>
        </ReviewBar>
      </div>
    </div>
  );
}
