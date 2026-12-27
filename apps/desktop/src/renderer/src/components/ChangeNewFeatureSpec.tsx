import { useEffect, useMemo, useState } from 'react';
import type { FeatureQuestion } from '@pc/core/types';
import { describe } from '@pc/core/change/diff';
import { t, type MessageKey } from '@/i18n';
import SpecText from '@/components/ui/SpecText';
import IdBadge from '@/components/ui/IdBadge';
import VerifyChip from '@/components/ui/VerifyChip';
import { LanguageTabs, useProjectLanguages } from '@/components/TranslationEditor';
import { useIssueUrl } from '@/components/FeatureSpecView';
import { GoalList } from '@/components/GoalPicker';
import featureSchema from '@pc/core/schema/feature.schema.json';
import { getAt, isRec, primaryTexts, type Rec } from '@pc/core/i18n/text';

const FOLD_AT = 400;

type Tab = 'specification' | 'properties';

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function listOf(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : [];
}

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function nextQuestionId(existing: FeatureQuestion[]): string {
  const prefix = 'Q';
  const n = Math.max(0, ...existing.map((q) => Number(String(q.id).slice(prefix.length)) || 0)) + 1;
  return `${prefix}${n}`;
}

function FoldedSpecText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const folded = text.length > FOLD_AT && !open;
  return (
    <div data-testid="change-folded-description" data-folded={folded ? 'true' : 'false'}>
      {folded ? <SpecText text={text.slice(0, FOLD_AT)} /> : <SpecText text={text} />}
      {text.length > FOLD_AT && (
        <button type="button" className="mt-1 text-xs text-accent-fg underline" data-testid="diff-fold" onClick={() => setOpen(!open)}>
          {open ? t('changes.fold') : t('changes.unfold', { count: text.length - FOLD_AT })}
        </button>
      )}
    </div>
  );
}

function PropertyRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[minmax(0,11rem)_1fr] text-sm">
      <dt className="text-meta">{label}</dt>
      <dd className="text-fg">{children}</dd>
    </div>
  );
}

function PropertyGroup({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <section data-testid={testId} className="space-y-2">
      <h4 className="text-sm font-semibold text-fg">{title}</h4>
      <dl className="space-y-2">{children}</dl>
    </section>
  );
}

function ChangeEntryTranslations({ data }: { data: Record<string, unknown> }) {
  const languages = useProjectLanguages(typeof data.component === 'string' ? data.component : undefined);
  const [language, setLanguage] = useState(languages[0] ?? 'en');
  useEffect(() => {
    if (!languages.includes(language)) setLanguage(languages[0] ?? 'en');
  }, [language, languages]);
  const i18n = asRecord(data.i18n);
  const block = isRec(i18n[language]) ? (i18n[language] as Rec) : undefined;
  if (!block || !Object.keys(block).filter((k) => k !== '_source').length) {
    return <p className="text-sm text-meta">—</p>;
  }
  const texts = primaryTexts(data, featureSchema as object);
  return (
    <div>
      <LanguageTabs languages={languages} value={language} onChange={setLanguage} />
      {typeof block.name === 'string' && block.name && (
        <PropertyRow label={t('common.name')}>
          <span>{block.name}</span>
        </PropertyRow>
      )}
      {typeof getAt(block, ['description']) === 'string' && (
        <div className="mt-2">
          <p className="text-xs font-semibold uppercase text-meta">{t('common.description')}</p>
          <SpecText text={String(getAt(block, ['description']))} />
        </div>
      )}
      {texts
        .filter(([path]) => path[0] === 'requirements' || path[0] === 'acceptance')
        .map(([path]) => {
          const val = getAt(block, path);
          if (typeof val !== 'string' || !val.trim()) return null;
          return (
            <div key={path.join('.')} className="mt-2 text-sm">
              <span className="font-mono text-xs text-meta">{path.join('.')}</span>
              <SpecText text={val} />
            </div>
          );
        })}
    </div>
  );
}

function TicketLinks({ tickets }: { tickets: string[] }) {
  const issueUrl = useIssueUrl();
  if (!tickets.length) return null;
  return (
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
  );
}

export function ChangeOpenQuestionsSection({
  openQuestions,
  onAddQuestion,
  addingQuestion,
}: {
  openQuestions: FeatureQuestion[];
  onAddQuestion: (question: string, owner: string) => Promise<void>;
  addingQuestion: boolean;
}) {
  const [draftQ, setDraftQ] = useState('');
  const [draftOwner, setDraftOwner] = useState('');

  const submitQuestion = async () => {
    const question = draftQ.trim();
    if (!question || addingQuestion) return;
    await onAddQuestion(question, draftOwner.trim());
    setDraftQ('');
    setDraftOwner('');
  };

  return (
    <section id="change-open-questions" data-testid="change-section-open-questions">
      <h4 className="text-xs font-semibold uppercase text-meta">
        {t('spec.openQuestions')}
        {openQuestions.length > 0 ? ` (${openQuestions.length})` : ''}
      </h4>
      {openQuestions.length > 0 && (
        <ul className="mt-1 space-y-1 text-sm">
          {openQuestions.map((q) => (
            <li key={q.id}>
              <IdBadge id={q.id} /> <SpecText text={q.question} />
              {q.owner && <span className="text-meta"> — {q.owner}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 space-y-2 rounded border border-border p-3">
        <textarea
          className="w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm text-fg"
          rows={2}
          value={draftQ}
          onChange={(e) => setDraftQ(e.target.value)}
          placeholder={t('changeReview.questionPlaceholder')}
          data-testid="change-add-question-text"
        />
        <input
          className="w-full rounded border border-border-strong bg-surface px-3 py-2 text-sm text-fg"
          value={draftOwner}
          onChange={(e) => setDraftOwner(e.target.value)}
          placeholder={t('changeReview.ownerPlaceholder')}
        />
        <button
          type="button"
          disabled={addingQuestion || !draftQ.trim()}
          className="rounded bg-accent px-3 py-1.5 text-sm text-on disabled:opacity-50"
          data-testid="change-add-question-submit"
          onClick={() => void submitQuestion()}
        >
          {t('changeReview.addQuestion')}
        </button>
      </div>
    </section>
  );
}

function PropertiesTab({ data }: { data: Record<string, unknown> }) {
  const objects = listOf(data.objects);
  const codeRefs = listOf(data.code_refs);
  const screens = listOf(data.screens);
  const handled = new Set([
    'description',
    'requirements',
    'acceptance',
    'constraints',
    'decisions',
    'open_questions',
    'name',
    'id',
    'bounded_context',
    'entity',
    'action',
    'owner',
    'lifecycle',
    'actors',
    'goals',
    'tickets',
    'objects',
    'calls',
    'apis',
    'emits',
    'consumes',
    'tags',
    'source_file',
    'code_refs',
    'links_check',
    'screens',
    'i18n',
    'tags',
    'emits',
    'consumes',
    'apis',
    'created',
    'updated',
    'component',
  ]);
  const other = Object.entries(data).filter(([k, v]) => !handled.has(k) && v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length));

  const lifecycle = typeof data.lifecycle === 'string' ? data.lifecycle : '';
  return (
    <div className="space-y-4 text-sm" data-testid="change-section-properties">
      <PropertyGroup title={t('changeReview.classification')} testId="change-properties-classification">
        {typeof data.bounded_context === 'string' && (
          <PropertyRow label="bounded_context">
            <code>{data.bounded_context}</code>
          </PropertyRow>
        )}
        {typeof data.entity === 'string' && (
          <PropertyRow label="entity">
            <code>{data.entity}</code>
          </PropertyRow>
        )}
        {typeof data.action === 'string' && (
          <PropertyRow label="action">
            <code>{data.action}</code>
          </PropertyRow>
        )}
        {typeof data.owner === 'string' && data.owner && <PropertyRow label="owner">{data.owner}</PropertyRow>}
        {lifecycle && (
          <PropertyRow label="lifecycle">
            <span className="rounded bg-surface-muted px-2 py-0.5 text-xs">{t(`changes.lifecycle.${lifecycle}` as MessageKey)}</span>
          </PropertyRow>
        )}
      </PropertyGroup>
      <PropertyGroup title={t('changeReview.productLinks')} testId="change-properties-links">
        {stringList(data.actors).length > 0 && (
          <PropertyRow label={t('spec.actors')}>
            <span>{stringList(data.actors).join(', ')}</span>
          </PropertyRow>
        )}
        {stringList(data.goals).length > 0 && (
          <PropertyRow label={t('goals.serves')}>
            <GoalList ids={stringList(data.goals)} />
          </PropertyRow>
        )}
        {stringList(data.tickets).length > 0 && (
          <PropertyRow label={t('spec.tickets')}>
            <TicketLinks tickets={stringList(data.tickets)} />
          </PropertyRow>
        )}
        {objects.length > 0 && (
          <PropertyRow label="objects">
            <ul className="space-y-1">
              {objects.map((o) => (
                <li key={String(o.id)}>
                  <code>{String(o.id)}</code> <span className="text-meta">({String(o.access ?? 'read')})</span>
                </li>
              ))}
            </ul>
          </PropertyRow>
        )}
        {stringList(data.calls).length > 0 && (
          <PropertyRow label="calls">
            <span className="font-mono">{stringList(data.calls).join(', ')}</span>
          </PropertyRow>
        )}
        {listOf(data.apis).length > 0 && (
          <PropertyRow label="apis">
            <span className="font-mono">{listOf(data.apis).map((a) => `${a.method} ${a.path}`).join('; ')}</span>
          </PropertyRow>
        )}
        {stringList(data.emits).length > 0 && (
          <PropertyRow label="emits">
            <span className="font-mono">{stringList(data.emits).join(', ')}</span>
          </PropertyRow>
        )}
        {stringList(data.consumes).length > 0 && (
          <PropertyRow label="consumes">
            <span className="font-mono">{stringList(data.consumes).join(', ')}</span>
          </PropertyRow>
        )}
        {stringList(data.tags).length > 0 && (
          <PropertyRow label="tags">
            <span className="font-mono">{stringList(data.tags).join(', ')}</span>
          </PropertyRow>
        )}
      </PropertyGroup>
      <PropertyGroup title={t('changeReview.codeUi')} testId="change-properties-code">
        {typeof data.source_file === 'string' && data.source_file && (
          <PropertyRow label="source_file">
            <code>{data.source_file}</code>
          </PropertyRow>
        )}
        {codeRefs.length > 0 && (
          <PropertyRow label="code_refs">
            <ul className="space-y-1">
              {codeRefs.map((c) => (
                <li key={`${c.component}:${c.file}:${c.symbol ?? ''}`}>
                  <span>{String(c.component)}</span> · <code>{String(c.file)}</code>
                  {c.symbol ? (
                    <>
                      {' '}
                      <code>#{String(c.symbol)}</code>
                    </>
                  ) : null}
                  {c.role ? <span className="text-meta"> ({String(c.role)})</span> : null}
                </li>
              ))}
            </ul>
          </PropertyRow>
        )}
        {typeof data.links_check === 'string' && (
          <PropertyRow label="links_check">
            <code>{data.links_check}</code>
          </PropertyRow>
        )}
        {screens.length > 0 && (
          <PropertyRow label={t('spec.screens')}>
            <span className="font-mono">{screens.map((s) => String(s.id ?? s.path ?? s.title ?? '')).filter(Boolean).join(', ')}</span>
          </PropertyRow>
        )}
      </PropertyGroup>
      {asRecord(data.i18n) && Object.keys(asRecord(data.i18n)).length > 0 && (
        <section data-testid="change-properties-translations">
          <h4 className="text-sm font-semibold text-fg">{t('changeReview.translations')}</h4>
          <ChangeEntryTranslations data={data} />
        </section>
      )}
      {other.length > 0 && (
        <section>
          <dl className="space-y-2">
            {other.map(([k, v]) => (
              <PropertyRow key={k} label={k}>
                {typeof v === 'string' || typeof v === 'number' ? String(v) : describe(v)}
              </PropertyRow>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

export function NewFeatureSpec({
  data,
  tab,
  onTabChange,
  onAddQuestion,
  addingQuestion,
}: {
  data: Record<string, unknown>;
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  onAddQuestion: (question: string, owner: string) => Promise<void>;
  addingQuestion: boolean;
}) {
  const requirements = listOf(data.requirements);
  const acceptance = listOf(data.acceptance);
  const constraints = listOf(data.constraints);
  const decisions = listOf(data.decisions);
  const openQuestions = listOf(data.open_questions) as unknown as FeatureQuestion[];

  const tabs: { id: Tab; label: string }[] = useMemo(
    () => [
      { id: 'specification', label: t('changeReview.specification') },
      { id: 'properties', label: t('review.properties') },
    ],
    []
  );

  return (
    <div data-testid="change-new-feature">
      <div className="mb-3 flex flex-wrap gap-1" data-testid="change-entry-tabs" role="tablist">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`rounded px-3 py-1 text-sm ${tab === item.id ? 'bg-accent text-on' : 'text-fg-2 hover:bg-surface-muted'}`}
            onClick={() => onTabChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'specification' ? (
        <div className="space-y-3" data-testid="change-section-specification">
          {typeof data.description === 'string' && data.description && (
            <section data-testid="change-section-description">
              <h4 className="text-xs font-semibold uppercase text-meta">{t('common.description')}</h4>
              <FoldedSpecText text={data.description} />
            </section>
          )}
          {requirements.length > 0 && (
            <section data-testid="change-section-requirements">
              <h4 className="text-xs font-semibold uppercase text-meta">{t('spec.requirements')}</h4>
              <ul className="mt-1 space-y-1">
                {requirements.map((r) => (
                  <li key={String(r.id)} className="text-sm">
                    <IdBadge id={String(r.id)} /> <SpecText text={String(r.text ?? '')} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {acceptance.length > 0 && (
            <section data-testid="change-section-acceptance">
              <h4 className="text-xs font-semibold uppercase text-meta">{t('spec.acceptance')}</h4>
              <ul className="mt-1 space-y-2">
                {acceptance.map((a) => (
                  <li key={String(a.id)} className="text-sm">
                    <IdBadge id={String(a.id)} /> {typeof a.text === 'string' && <SpecText text={a.text} />}
                    {typeof a.verify === 'string' && a.verify && (
                      <div className="mt-1">
                        <VerifyChip command={a.verify} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {constraints.length > 0 && (
            <section data-testid="change-section-constraints">
              <h4 className="text-xs font-semibold uppercase text-meta">{t('spec.constraints')}</h4>
              <ul className="mt-1 space-y-1 text-sm">
                {constraints.map((c) => (
                  <li key={String(c.id)}>
                    <IdBadge id={String(c.id)} /> <SpecText text={String(c.text ?? '')} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {decisions.length > 0 && (
            <section data-testid="change-section-decisions">
              <h4 className="text-xs font-semibold uppercase text-meta">{t('spec.decisions')}</h4>
              <ul className="mt-1 space-y-1 text-sm">
                {decisions.map((d) => (
                  <li key={String(d.id)}>
                    <IdBadge id={String(d.id)} /> <SpecText text={String(d.decision ?? '')} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ChangeOpenQuestionsSection openQuestions={openQuestions} onAddQuestion={onAddQuestion} addingQuestion={addingQuestion} />
        </div>
      ) : (
        <PropertiesTab data={data} />
      )}
    </div>
  );
}

export function nextOpenQuestionId(existing: FeatureQuestion[]): string {
  return nextQuestionId(existing);
}