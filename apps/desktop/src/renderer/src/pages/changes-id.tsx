import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { describe, entryDiff, itemText, type EntryDiff } from '@pc/core/change/diff';
import { approvedByImplementing, entryWhenImplemented } from '@pc/core/change/resulting';
import { t, type MessageKey } from '@/i18n';
import ValidationIssues, { entryHref, type Issue } from '@/components/ValidationIssues';
import FormHelpHint from '@/components/FormHelpHint';
import EntryDates from '@/components/EntryDates';
import { loadChange } from '@/pages/changesData';
import type { SizeReport } from '@pc/core/spec/limits';
import { invalidText } from '@/components/limitText';
import ChangeReviewLayout from '@/components/ChangeReviewLayout';
import { diffWords } from '@/components/changeDiffWords';
import { useReviewedEntries } from '@/hooks/useReviewedEntries';
import { ChangeOpenQuestionsSection, NewFeatureSpec, nextOpenQuestionId } from '@/components/ChangeNewFeatureSpec';
import type { FeatureQuestion } from '@pc/core/types';

/**
 * A change of the catalog (PRODUCTCREATOR-44, catalog.change.review): structured review of new entries,
 * before/after word diffs of modified ones, approve, back to draft, drop, implement.
 */
type Lifecycle = 'draft' | 'approved' | 'implemented' | 'removed';
type Kind = 'feature' | 'business_object' | 'workflow' | 'stream';
interface Entry {
  kind: Kind;
  id: string;
  op: 'upsert' | 'delete';
  base?: string;
  stale: boolean;
  current: Record<string, unknown> | null;
  data?: Record<string, unknown>;
  component?: string;
}
interface ChangeView {
  change: { change: string; name: string; description?: string; lifecycle: Lifecycle; tickets?: string[]; entries: Entry[]; created?: string; updated?: string };
  component?: string;
  issues: Issue[];
  size?: SizeReport;
}

const KIND_TITLE: Record<Kind, MessageKey> = { feature: 'changes.kind.feature', business_object: 'changes.kind.business_object', workflow: 'changes.kind.workflow', stream: 'changes.kind.stream' };

const FOLD_AT = 400;
type EntryTab = 'specification' | 'properties';

function Value({ text, tone }: { text: string; tone?: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return <span className="text-meta">—</span>;
  const folded = text.length > FOLD_AT && !open;
  return (
    <span className={`whitespace-pre-wrap break-words ${tone ?? ''}`} data-testid="diff-value" data-folded={folded ? 'true' : 'false'}>
      {folded ? text.slice(0, FOLD_AT) : text}
      {text.length > FOLD_AT && (
        <>
          {folded && <span aria-hidden> …</span>}{' '}
          <button type="button" className="text-accent-fg underline text-xs" data-testid="diff-fold" onClick={() => setOpen(!open)}>
            {open ? t('changes.fold') : t('changes.unfold', { count: text.length - FOLD_AT })}
          </button>
        </>
      )}
    </span>
  );
}

function HighlightSide({ before, after, side }: { before: string; after: string; side: 'before' | 'after' }) {
  const ops = diffWords(before, after);
  return (
    <span className="whitespace-pre-wrap break-words">
      {ops
        .filter((op) => (side === 'before' ? op.kind !== 'insert' : op.kind !== 'delete'))
        .map((op, i) => (
          <span
            key={i}
            data-diff={op.kind}
            className={op.kind === 'insert' ? 'bg-success-muted text-success-fg' : op.kind === 'delete' ? 'bg-danger-soft text-danger-fg' : undefined}
          >
            {op.text}
          </span>
        ))}
    </span>
  );
}

function AfterValue({ before, after }: { before: string; after: string }) {
  const [open, setOpen] = useState(false);
  if (!after) return <span className="text-meta">—</span>;
  const folded = after.length > FOLD_AT && !open;
  const shown = folded ? after.slice(0, FOLD_AT) : after;
  return (
    <span className="whitespace-pre-wrap break-words text-success-fg" data-testid="diff-value" data-folded={folded ? 'true' : 'false'}>
      {folded ? shown : <HighlightSide before={before} after={after} side="after" />}
      {after.length > FOLD_AT && (
        <>
          {folded && <span aria-hidden> …</span>}{' '}
          <button type="button" className="text-accent-fg underline text-xs" data-testid="diff-fold" onClick={() => setOpen(!open)}>
            {open ? t('changes.fold') : t('changes.unfold', { count: after.length - FOLD_AT })}
          </button>
        </>
      )}
    </span>
  );
}

function SizeNotice({ size }: { size: SizeReport }) {
  if (size.verdict === 'go') return null;
  const noGo = size.verdict === 'no-go';
  return (
    <div
      role="status"
      data-testid="size-notice"
      data-verdict={size.verdict}
      className={`mt-3 rounded border px-4 py-3 text-sm ${noGo ? 'border-danger-border bg-danger-soft text-danger-fg' : 'border-warn-border-strong bg-warn-soft text-warn-fg'}`}
    >
      <p className="font-semibold">{noGo ? t('size.noGoTitle') : t('size.warnTitle')}</p>
      <p className="mt-1">{noGo ? t('size.noGoText') : t('size.warnText')}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {(size.invalid ?? []).map((i) => (
          <li key={`invalid|${i.path}`}>
            {invalidText(i)} {t('size.fixHint')}
          </li>
        ))}
        {size.incomplete && <li>{t('size.incomplete', { entry: size.incomplete.entry, field: size.incomplete.field })}</li>}
        {size.parts.map((p) => (
          <li key={`${p.part}|${p.what}`} data-testid="size-part">
            {t('size.part', {
              what: p.what,
              size: String(p.size),
              unit: t(p.unit === 'bytes' ? 'size.unit.bytes' : 'size.unit.criteria'),
              level: t(p.level === 'no-go' ? 'size.levelBlock' : 'size.levelWarn'),
              limit: p.limit,
              warn: String(p.warn),
              block: String(p.block),
            })}
            <span className="block opacity-90">{t(`size.advice.${p.part}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DiffList({ diff }: { diff: EntryDiff }) {
  const head = (prefix: string, cls: string, field: string, key?: string) => (
    <span className={cls}>
      <span className="font-medium">{prefix}</span> <code className="text-xs">{field}</code>
      {key && <b> {key}</b>}
    </span>
  );
  if (!diff.added.length && !diff.removed.length && !diff.changed.length && !diff.reordered.length) return <p className="text-sm text-meta">{t('changes.noDifference')}</p>;
  return (
    <ul className="space-y-2 text-sm" data-testid="diff-list">
      {diff.added.map((d) => {
        const shown = itemText(d);
        return (
          <li key={`+|${d.field}|${d.key}`} className="text-success-fg">
            {head('+', '', d.field, shown.key)} <Value text={shown.text} />
          </li>
        );
      })}
      {diff.removed.map((d) => {
        const shown = itemText(d);
        return (
          <li key={`-|${d.field}|${d.key}`} className="text-danger-fg">
            {head('−', '', d.field, shown.key)} <Value text={shown.text} />
          </li>
        );
      })}
      {diff.changed.map((d) => {
        const from = describe(d.from, d.key);
        const to = describe(d.to, d.key);
        return (
          <li key={`~|${d.field}|${d.key}`} className="text-fg" data-testid="change-before-after">
            {head('~', '', d.field, d.key)}
            <div className="mt-1 grid gap-2 md:grid-cols-2">
              <div className="rounded border border-danger-border bg-danger-soft p-2">
                <p className="text-xs font-semibold text-danger-fg">{t('changeReview.before')}</p>
                <Value text={from} tone="text-danger-fg" />
              </div>
              <div className="rounded border border-success-border bg-success-muted p-2">
                <p className="text-xs font-semibold text-success-fg">{t('changeReview.after')}</p>
                <AfterValue before={from} after={to} />
              </div>
            </div>
          </li>
        );
      })}
      {diff.reordered.map((d) => (
        <li key={`r|${d.field}`} className="text-fg">
          {head('↕', '', d.field)} <span className="text-fg-2">{t('changes.reordered')}:</span>
          <div className="ml-4 border-l-2 border-danger-border pl-2">
            <span className="mr-1 text-danger-fg">−</span>
            <Value text={describe(d.from)} tone="text-danger-fg" />
          </div>
          <div className="ml-4 border-l-2 border-border-strong pl-2">
            <span className="mr-1 text-success-fg">+</span>
            <Value text={describe(d.to)} tone="text-success-fg" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function listOf(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : [];
}

function deltaOf(entry: Entry, shown: Record<string, unknown> | undefined): string {
  const diff = entryDiff(entry.current, shown);
  const r = diff.added.filter((d) => d.field === 'requirements').length;
  const a = diff.added.filter((d) => d.field === 'acceptance').length;
  return t('changeReview.delta', { r, a });
}

export default function ChangePage() {
  const id = String(useParams().id ?? '');
  const [view, setView] = useState<ChangeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(0);
  const [entryTabs, setEntryTabs] = useState<Record<string, EntryTab>>({});
  const [addingQuestion, setAddingQuestion] = useState(false);
  const review = useReviewedEntries(id);

  const load = useCallback(() => {
    loadChange<ChangeView>(id)
      .then(setView)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [id]);
  useEffect(load, [load]);
  // a catalog write updates the change in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);

  const act = async (url: string, body: object) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const res = await r.json();
      if (!r.ok) setError(res.error ?? r.statusText);
      load();
    } finally {
      setBusy(false);
    }
  };

  const summary = useMemo(() => {
    if (!view) return null;
    const waiting = view.change.lifecycle === 'draft' || view.change.lifecycle === 'approved';
    let addedR = 0;
    let addedA = 0;
    let created = 0;
    let modified = 0;
    for (const e of view.change.entries) {
      if (!e.current) created++;
      else modified++;
      const shown = waiting ? entryWhenImplemented(e).data : e.data;
      const diff = entryDiff(e.current, shown);
      addedR += diff.added.filter((d) => d.field === 'requirements').length;
      addedA += diff.added.filter((d) => d.field === 'acceptance').length;
    }
    return {
      entries: view.change.entries.length,
      created,
      modified,
      addedRequirements: addedR,
      addedAcceptance: addedA,
      issues: view.issues.length,
      verdict: view.size?.verdict ?? 'go',
      reviewed: review.reviewed.length,
    };
  }, [view, review.reviewed.length]);

  if (!view)
    return (
      <div className="min-h-full bg-bg">
        <div className="max-w-4xl mx-auto px-8 py-8">{error ? <div className="text-danger-fg">{error}</div> : <p className="text-muted">{t('common.loading')}</p>}</div>
      </div>
    );

  const c = view.change;
  const button = 'px-4 py-2 rounded text-sm disabled:opacity-50';
  const waiting = c.lifecycle === 'draft' || c.lifecycle === 'approved';
  const keys = c.entries.map((e) => `${e.kind}|${e.id}`);
  const staleCount = c.entries.filter((e) => e.stale).length;
  const noVerify = c.entries.reduce((n, e) => {
    const shown = waiting ? entryWhenImplemented(e).data : e.data;
    const currentA = new Set(listOf(e.current?.acceptance).map((a) => String(a.id)));
    return n + listOf(asRecord(shown).acceptance).filter((a) => !currentA.has(String(a.id)) && !a.verify).length;
  }, 0);

  const unreviewedIndices = c.entries.map((_, i) => i).filter((i) => !review.reviewed.includes(keys[i]));
  const unreviewedExceptFocus = unreviewedIndices.filter((i) => i !== focus);
  const nextUnreviewedDisabled = unreviewedExceptFocus.length === 0;
  const nextUnreviewedHint =
    unreviewedIndices.length === 0 ? t('changeReview.allReviewed') : unreviewedIndices.length === 1 && unreviewedIndices[0] === focus ? t('changeReview.onlyFocusedUnreviewed') : '';

  const jumpToEntry = (index: number, tab?: EntryTab) => {
    setFocus(index);
    const key = keys[index];
    if (tab) setEntryTabs((prev) => ({ ...prev, [key]: tab }));
    queueMicrotask(() => document.getElementById(`change-entry-${index}`)?.scrollIntoView({ block: 'start' }));
  };

  const focusEntryByKey = (key: string) => {
    const index = keys.indexOf(key);
    if (index >= 0) jumpToEntry(index);
  };

  const nextUnreviewed = () => {
    const target = unreviewedExceptFocus[0];
    if (target !== undefined) jumpToEntry(target);
  };

  const openQuestionCount = (shown: Record<string, unknown> | undefined) => listOf(shown?.open_questions).length;

  const applyEntryPlan = async (entry: Entry, data: Record<string, unknown>) => {
    await act('/api/apply-plan', {
      change: id,
      changes: [{ kind: entry.kind, op: 'upsert', id: entry.id, component: entry.component ?? view?.component, data }],
    });
  };

  const addOpenQuestion = async (entry: Entry, shown: Record<string, unknown>, question: string, owner: string) => {
    const existing = listOf(shown.open_questions) as unknown as FeatureQuestion[];
    const nextQ: FeatureQuestion = { id: nextOpenQuestionId(existing), question, ...(owner ? { owner } : {}) };
    setAddingQuestion(true);
    try {
      await applyEntryPlan(entry, { ...shown, open_questions: [...existing, nextQ] });
    } finally {
      setAddingQuestion(false);
    }
  };

  const onQuestionControl = (_entry: Entry, index: number, _shown: Record<string, unknown> | undefined) => {
    jumpToEntry(index, 'specification');
    queueMicrotask(() => document.getElementById('change-open-questions')?.scrollIntoView({ block: 'start' }));
  };

  const renderEntry = (e: Entry, index: number, collapsed: boolean) => {
    const name = String(e.data?.name ?? e.current?.name ?? e.id);
    const becomesApproved = waiting && approvedByImplementing(e);
    const shown = waiting ? entryWhenImplemented(e).data : e.data;
    const state = e.op === 'delete' ? t('changes.stateRemoved') : !e.current ? t('changes.stateNew') : t('changes.stateChanged');
    const key = `${e.kind}|${e.id}`;
    const isNewFeature = e.kind === 'feature' && !e.current && e.op !== 'delete';
    const qCount = openQuestionCount(shown);
    const entryTab = entryTabs[key] ?? 'specification';
    return (
      <article
        key={key}
        id={`change-entry-${index}`}
        data-collapsed={collapsed ? 'true' : 'false'}
        className={`rounded-lg border border-border bg-surface p-4 ${collapsed ? 'opacity-90' : ''}`}
      >
        <h3 className="font-semibold text-fg">
          {t(KIND_TITLE[e.kind])}{' '}
          {e.current ? (
            <Link href={entryHref(e.kind, e.id, e.component ?? view.component)} className="text-accent-fg underline">
              {name}
            </Link>
          ) : (
            name
          )}{' '}
          <code className="text-xs text-meta">{e.id}</code> <span className="ml-1 text-sm font-normal text-fg-2">— {state}</span>
          {collapsed && <span className="ml-2 text-xs font-normal text-meta">{deltaOf(e, shown)}</span>}
        </h3>
        {collapsed && (
          <button type="button" className="mt-2 text-xs text-accent-fg underline" data-testid={`entry-show-${e.id}`} onClick={() => jumpToEntry(index)}>
            {t('changeReview.focus')}
          </button>
        )}
        {!collapsed && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="rounded border border-border-strong px-2 py-0.5 text-xs" data-testid={`entry-reviewed-${e.id}`} onClick={() => review.toggleReviewed(key)}>
              {review.reviewed.includes(key) ? t('changeReview.reviewed') : t('review.markReviewed')}
            </button>
            <button type="button" className="rounded border border-border-strong px-2 py-0.5 text-xs" data-testid={`entry-question-${e.id}`} onClick={() => onQuestionControl(e, index, shown)}>
              {t('changeReview.questionCount', { count: qCount })}
            </button>
            {index !== focus && (
              <button type="button" className="text-xs text-accent-fg underline" data-testid={`entry-show-${e.id}`} onClick={() => jumpToEntry(index)}>
                {t('changeReview.focus')}
              </button>
            )}
          </div>
        )}
        {e.stale && !collapsed && <p className="mt-2 rounded bg-warn-soft px-2 py-1 text-sm text-warn-fg">{t('changes.stale')}</p>}
        {!collapsed && (
          <div className="mt-2">
            {e.op === 'delete' ? null : c.lifecycle === 'implemented' ? (
              <p className="text-sm text-meta">{t('changes.implementedEntry')}</p>
            ) : (
              <>
                {becomesApproved && (
                  <p className="mb-2 text-sm text-fg" data-testid="lifecycle-after" data-lifecycle={String(shown?.lifecycle)}>
                    <span className="text-fg-2">{t('changes.lifecycleAfter')}</span> <b>{t(`changes.lifecycle.${String(shown?.lifecycle)}` as MessageKey)}</b>
                    <span className="block text-fg-2">{t('changes.lifecycleApproves')}</span>
                  </p>
                )}
                {isNewFeature && shown ? (
                  <NewFeatureSpec
                    data={asRecord(shown)}
                    tab={entryTab}
                    onTabChange={(tab) => setEntryTabs((prev) => ({ ...prev, [key]: tab }))}
                    addingQuestion={addingQuestion}
                    onAddQuestion={(question, owner) => addOpenQuestion(e, asRecord(shown), question, owner)}
                  />
                ) : (
                  <>
                    <DiffList diff={entryDiff(e.current, shown)} />
                    {e.kind === 'feature' && shown ? (
                      <div className="mt-4" data-testid="change-section-specification">
                        <ChangeOpenQuestionsSection
                          openQuestions={listOf(asRecord(shown).open_questions) as unknown as FeatureQuestion[]}
                          addingQuestion={addingQuestion}
                          onAddQuestion={(question, owner) => addOpenQuestion(e, asRecord(shown), question, owner)}
                        />
                      </div>
                    ) : null}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="min-h-full bg-bg">
      <div className="mx-auto max-w-7xl px-6 py-6">
        <div className="mb-4 flex items-center">
          <h1 className="text-3xl font-bold text-fg">
            {c.change}: {c.name}
          </h1>
          <FormHelpHint hintKey="changeDetail" />
        </div>
        <EntryDates entry={c} className="-mt-2 mb-2" />
        <p className="mt-1 text-sm text-fg-2">
          {t(`changes.lifecycle.${c.lifecycle}`)}
          {c.tickets?.length ? ` · ${c.tickets.join(', ')}` : ''}
        </p>
        {c.description && <p className="mt-3 text-fg-2">{c.description}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          {c.lifecycle === 'draft' && (
            <button disabled={busy} className={`${button} bg-accent text-on hover:bg-accent-hover`} onClick={() => act('/api/change-lifecycle', { id, lifecycle: 'approved' })}>
              {t('changes.approve')}
            </button>
          )}
          {c.lifecycle === 'approved' && (
            <>
              <button disabled={busy} className={`${button} bg-accent text-on hover:bg-accent-hover`} onClick={() => window.confirm(t('changes.implementConfirm', { count: c.entries.length })) && act('/api/implement-change', { id })}>
                {t('changes.implement')}
              </button>
              <button disabled={busy} className={`${button} border border-border-strong bg-surface text-fg`} onClick={() => act('/api/change-lifecycle', { id, lifecycle: 'draft' })}>
                {t('changes.backToDraft')}
              </button>
            </>
          )}
          {c.lifecycle === 'removed' && (
            <button disabled={busy} className={`${button} border border-border-strong bg-surface text-fg`} onClick={() => act('/api/change-lifecycle', { id, lifecycle: 'draft' })}>
              {t('changes.restore')}
            </button>
          )}
          {(c.lifecycle === 'draft' || c.lifecycle === 'approved') && (
            <button disabled={busy} className={`${button} border border-danger-border bg-surface text-danger-fg`} onClick={() => window.confirm(t('changes.dropConfirm')) && act('/api/change-lifecycle', { id, lifecycle: 'removed' })}>
              {t('changes.drop')}
            </button>
          )}
        </div>
        {view.size && (c.lifecycle === 'draft' || c.lifecycle === 'approved') && <SizeNotice size={view.size} />}
        {error && (
          <div className="mt-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg" role="alert">
            {error}
          </div>
        )}

        {view.issues.length > 0 && (
          <section className="mt-6 rounded-lg border border-border bg-surface p-4">
            <h2 className="mb-2 font-semibold">{t('changes.issues')}</h2>
            <ValidationIssues issues={view.issues} showEntry={false} />
          </section>
        )}

        {summary && (
          <div className="mt-6">
            <ChangeReviewLayout
              focusKey={keys[focus] ?? keys[0]}
              onFocus={focusEntryByKey}
              summary={summary}
              sidebar={c.entries.map((e, i) => {
                const shown = waiting ? entryWhenImplemented(e).data : e.data;
                return {
                  key: keys[i],
                  id: e.id,
                  name: String(e.data?.name ?? e.current?.name ?? e.id),
                  status: e.op === 'delete' ? t('changes.stateRemoved') : !e.current ? t('changes.stateNew') : t('changes.stateChanged'),
                  delta: deltaOf(e, shown),
                  reviewed: review.reviewed.includes(keys[i]),
                };
              })}
              checklist={
                <ul className="space-y-1 text-xs text-fg-2">
                  <li>
                    {t('changeReview.checklistIssues')}: {view.issues.length}
                  </li>
                  <li>
                    {t('changeReview.checklistStale')}: {staleCount}
                  </li>
                  <li>
                    {t('changeReview.checklistVerify')}: {noVerify}
                  </li>
                  <li>
                    {t('changeReview.checklistSize')}: {view.size?.verdict ?? 'go'}
                  </li>
                </ul>
              }
              focused={renderEntry(c.entries[focus] ?? c.entries[0], focus, false)}
              collapsed={c.entries.map((e, i) => (i === focus ? null : renderEntry(e, i, true)))}
              bar={
                <>
                  <span data-testid="change-review-bar-progress">{t('changeReview.progress', { done: review.reviewed.length, total: c.entries.length })}</span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={`${button} border border-border-strong bg-surface`} data-testid="change-next-unreviewed" disabled={nextUnreviewedDisabled} title={nextUnreviewedHint} onClick={nextUnreviewed}>
                      {nextUnreviewedHint || t('changeReview.nextUnreviewed')}
                    </button>
                    {(c.lifecycle === 'draft' || c.lifecycle === 'approved') && (
                      <button disabled={busy} className={`${button} border border-danger-border bg-surface text-danger-fg`} onClick={() => window.confirm(t('changes.dropConfirm')) && act('/api/change-lifecycle', { id, lifecycle: 'removed' })}>
                        {t('changes.drop')}
                      </button>
                    )}
                    {c.lifecycle === 'draft' && (
                      <button disabled={busy} className={`${button} bg-accent text-on hover:bg-accent-hover`} data-testid="change-approve" onClick={() => act('/api/change-lifecycle', { id, lifecycle: 'approved' })}>
                        {t('changeReview.approveChange')}
                      </button>
                    )}
                    {c.lifecycle === 'approved' && (
                      <button disabled={busy} className={`${button} bg-accent text-on hover:bg-accent-hover`} onClick={() => window.confirm(t('changes.implementConfirm', { count: c.entries.length })) && act('/api/implement-change', { id })}>
                        {t('changes.implement')}
                      </button>
                    )}
                  </div>
                </>
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
