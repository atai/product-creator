import { useEffect, useState } from 'react';
import type { Feature } from '@pc/core/types';
import { textRefs } from '@pc/core/validation/specRefs';
import { t } from '@/i18n';
import { GoalList } from '@/components/GoalPicker';
import { useSearchParams } from 'next/navigation';
import AcceptanceResults, { useAcceptance } from '@/components/AcceptanceResults';
import { ReferredBy, RefText, RefValues, useSpecRefs, type SpecRefsOf } from '@/components/SpecRefs';
import SpecText from '@/components/ui/SpecText';
import IdBadge from '@/components/ui/IdBadge';
import VerifyChip from '@/components/ui/VerifyChip';
import SectionCard from '@/components/ui/SectionCard';
import ItemRow from '@/components/ui/ItemRow';

/**
 * Issue link template of the open projects (PRODUCTCREATOR-33). Used only when exactly one tracker is configured:
 * with several, a key cannot be attributed to a project here and is shown without a link.
 */
export function useIssueUrl(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void window.pc.workspace.get().then((info) => {
      const urls = [...new Set(info.projects.flatMap((p) => (p.project?.tracker ? [p.project.tracker.issueUrl] : [])))];
      setUrl(urls.length === 1 ? urls[0] : null);
    });
  }, []);
  return url;
}

/** Names of the actors defined in product-creator.yml of the open projects, by id (first project wins on a clash) */
export function useActorNames(): Map<string, string> {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    void window.pc.workspace.get().then((info) => {
      const map = new Map<string, string>();
      for (const p of info.projects) for (const a of p.project?.actors ?? []) if (!map.has(a.id)) map.set(a.id, a.name);
      setNames(map);
    });
  }, []);
  return names;
}

/** Catalog prose: SpecText, unless the text holds feature#item references that must stay links */
export function SpecBody({ text, refs }: { text: string; refs: SpecRefsOf }) {
  if (textRefs(text).length) {
    return (
      <div className="pc-prose" data-testid="spec-text">
        <RefText text={text} refs={refs} />
      </div>
    );
  }
  return <SpecText text={text} />;
}

/** Tickets and other places of the implementation (PRODUCTCREATOR-33) */
export function FeatureLinksView({ feature }: { feature: Feature }) {
  const issueUrl = useIssueUrl();
  const { tickets = [], code_refs = [] } = feature;
  return (
    <>
      {tickets.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-2">{t('spec.tickets')}</h3>
          <div className="flex flex-wrap gap-2">
            {tickets.map((ticket) =>
              issueUrl ? (
                <a key={ticket} href={issueUrl.replace('{id}', encodeURIComponent(ticket.replace(/^#/, '')))} target="_blank" rel="noreferrer" className="font-mono text-sm text-accent-fg underline">
                  {ticket}
                </a>
              ) : (
                <span key={ticket} className="font-mono text-sm">
                  {ticket}
                </span>
              )
            )}
          </div>
        </div>
      )}
      {code_refs.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-2">{t('spec.alsoImplementedIn')}</h3>
          <ul className="space-y-1 text-sm">
            {code_refs.map((c) => (
              <li key={`${c.component}:${c.file}:${c.symbol ?? ''}`}>
                <span className="text-xs text-meta mr-2">{c.component}</span>
                <span className="font-mono">{c.file}</span>
                {c.symbol && <span className="font-mono text-meta"> #{c.symbol}</span>}
                {c.role && <span className="ml-2 text-xs text-meta">({c.role})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export interface FeatureSpecViewProps {
  feature: Feature;
  reviewed?: string[];
  onToggleReviewed?: (id: string) => void;
}

/** Read-only spec of a feature (PRODUCTCREATOR-32): requirements, acceptance, constraints, decisions, open questions */
export default function FeatureSpecView({ feature, reviewed = [], onToggleReviewed }: FeatureSpecViewProps) {
  const refs = useSpecRefs(feature.id);
  const accepted = useAcceptance(feature.id);
  const wanted = useSearchParams().get('item');
  useEffect(() => {
    if (wanted) document.getElementById(wanted)?.scrollIntoView({ block: 'center' });
  }, [wanted, refs]);
  const own = feature.id;
  const mark = (id: string) => id === wanted;
  const { requirements = [], acceptance = [], constraints = [], decisions = [], open_questions = [] } = feature;
  const coversOf = (requirementId: string) => acceptance.filter((a) => (a.covers ?? []).includes(requirementId)).map((a) => a.id);

  return (
    <>
      {requirements.length > 0 && (
        <SectionCard title={t('spec.requirements')} count={requirements.length} id="section-requirements">
          <p className="mb-3 text-xs text-meta">{t('review.requirementsHint')}</p>
          <ul className="space-y-2">
            {requirements.map((r) => {
              const covered = coversOf(r.id);
              const isReviewed = reviewed.includes(r.id);
              return (
                <ItemRow
                  key={r.id}
                  id={r.id}
                  marked={mark(r.id)}
                  trailing={
                    onToggleReviewed ? (
                      <button
                        type="button"
                        data-testid={`review-toggle-${r.id}`}
                        aria-pressed={isReviewed}
                        onClick={() => onToggleReviewed(r.id)}
                        className={`rounded-full border px-2 py-0.5 text-xs ${isReviewed ? 'border-success-border bg-success-muted text-success-fg' : 'border-border-strong bg-surface text-meta'}`}
                      >
                        {isReviewed ? t('review.checked') : t('review.markReviewed')}
                      </button>
                    ) : undefined
                  }
                >
                  <div className="flex flex-wrap items-start gap-2" data-testid="feature-review-requirement">
                    <IdBadge id={r.id} />
                    <div className="min-w-0 flex-1">
                      <SpecBody text={r.text} refs={refs} />
                      {r.priority && r.priority !== 'must' && <span className="ml-2 text-xs text-meta">({t(`spec.priority.${r.priority}`)})</span>}
                      {covered.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1" data-testid="coverage-chips">
                          <span className="text-xs text-meta">{t('review.coveredBy', { ids: covered.join(', ') })}</span>
                          {covered.map((id) => (
                            <span key={id} className="rounded bg-accent-muted px-1.5 py-0.5 font-mono text-xs text-accent-fg">
                              {id}
                            </span>
                          ))}
                        </div>
                      )}
                      {r.refines?.length ? (
                        <div className="ml-1 mt-1">
                          <RefValues label={t('spec.refines')} values={r.refines} own={own} refs={refs} item={r.id} />
                        </div>
                      ) : null}
                      <ReferredBy refs={refs} item={r.id} />
                    </div>
                  </div>
                </ItemRow>
              );
            })}
          </ul>
        </SectionCard>
      )}
      {acceptance.length > 0 && (
        <div className="mt-4">
          <SectionCard title={t('spec.acceptance')} count={acceptance.length} id="section-acceptance">
            <ul className="space-y-3">
              {acceptance.map((a) => (
                <li key={a.id} id={a.id} className={`rounded-md border border-border p-3 ${mark(a.id) ? 'bg-warn-soft' : ''}`} data-testid="feature-review-acceptance">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <IdBadge id={a.id} />
                    <RefValues label={t('spec.coversLabel')} values={a.covers} own={own} refs={refs} item={a.id} />
                    {(a.covers ?? []).map((id) => (
                      <span key={id} className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-fg-2">
                        {id}
                      </span>
                    ))}
                  </div>
                  {a.text && <SpecBody text={a.text} refs={refs} />}
                  {(a.given || a.when || a.then) && (
                    <div className="mt-1 text-sm text-fg-2">
                      {a.given && (
                        <div>
                          <b>{t('spec.given')}</b> <RefText text={a.given} refs={refs} />
                        </div>
                      )}
                      {a.when && (
                        <div>
                          <b>{t('spec.when')}</b> <RefText text={a.when} refs={refs} />
                        </div>
                      )}
                      {a.then && (
                        <div>
                          <b>{t('spec.then')}</b> <RefText text={a.then} refs={refs} />
                        </div>
                      )}
                    </div>
                  )}
                  {a.verify && (
                    <div className="mt-2">
                      <VerifyChip command={a.verify} />
                    </div>
                  )}
                  <AcceptanceResults feature={feature.id} criterion={a.id} acceptance={accepted} />
                  <ReferredBy refs={refs} item={a.id} />
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}
      {constraints.length > 0 && (
        <div className="mt-4">
          <SectionCard title={t('spec.constraints')} count={constraints.length} id="section-constraints">
            <ul className="space-y-2">
              {constraints.map((c) => (
                <ItemRow key={c.id} id={c.id} marked={mark(c.id)}>
                  <div className="flex flex-wrap items-start gap-2">
                    <IdBadge id={c.id} />
                    {c.kind && <span className="text-xs text-meta">{c.kind}</span>}
                    <SpecBody text={c.text} refs={refs} />
                  </div>
                  <ReferredBy refs={refs} item={c.id} />
                </ItemRow>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}
      {decisions.length > 0 && (
        <div className="mt-4">
          <SectionCard title={t('spec.decisions')} count={decisions.length} id="section-decisions">
            <ul className="space-y-2">
              {decisions.map((d) => (
                <li key={d.id} id={d.id} className={`rounded-md border border-border p-3 ${mark(d.id) ? 'bg-warn-soft' : ''}`}>
                  <span className={d.status === 'superseded' ? 'line-through text-meta' : undefined}>
                    <IdBadge id={d.id} /> <SpecBody text={d.decision} refs={refs} />
                  </span>
                  {d.date && <span className="ml-2 text-xs text-meta">{d.date}</span>}
                  {d.reason && (
                    <div className="mt-1 text-sm text-fg-2">
                      <SpecBody text={d.reason} refs={refs} />
                    </div>
                  )}
                  {d.supersedes?.length ? (
                    <div className="ml-1 mt-1">
                      <RefValues label={t('spec.supersedes')} values={d.supersedes} own={own} refs={refs} item={d.id} />
                    </div>
                  ) : null}
                  <ReferredBy refs={refs} item={d.id} />
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}
      {open_questions.length > 0 && (
        <div className="mt-4">
          <SectionCard title={t('spec.openQuestions')} count={open_questions.length} id="section-questions">
            <ul className="space-y-2">
              {open_questions.map((q) => (
                <ItemRow key={q.id} id={q.id} marked={mark(q.id)}>
                  <div className="flex flex-wrap items-start gap-2">
                    <IdBadge id={q.id} />
                    <SpecBody text={q.question} refs={refs} />
                    {q.owner && <span className="text-xs text-meta">— {q.owner}</span>}
                  </div>
                  <ReferredBy refs={refs} item={q.id} />
                </ItemRow>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}
    </>
  );
}

export function FeatureActorsGoals({ feature }: { feature: Feature }) {
  const actorNames = useActorNames();
  const { actors = [], goals = [] } = feature;
  return (
    <>
      {actors.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('spec.actors')}</h3>
          <p className="text-fg-2">
            {actors.map((id, i) => (
              <span key={id} title={id}>
                {i > 0 ? ', ' : ''}
                {actorNames.get(id) ?? id}
              </span>
            ))}
          </p>
        </div>
      )}
      {goals.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-meta mb-1">{t('goals.serves')}</h3>
          <GoalList ids={goals} />
        </div>
      )}
    </>
  );
}
