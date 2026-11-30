import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { describe, entryDiff, type EntryDiff } from '@pc/core/change/diff';
import { t, type MessageKey } from '@/i18n';
import ValidationIssues, { entryHref, type Issue } from '@/components/ValidationIssues';
import FormHelpHint from '@/components/FormHelpHint';
import EntryDates from '@/components/EntryDates';

/**
 * A change of the catalog (PRODUCTCREATOR-44, catalog.change.review R2, R3): per entry the difference between
 * the current and the proposed version, the issues of the change; approve, back to draft, drop, implement.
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
}
interface ChangeView {
  change: { change: string; name: string; description?: string; lifecycle: Lifecycle; tickets?: string[]; entries: Entry[]; created?: string; updated?: string };
  component?: string;
  issues: Issue[];
}

const KIND_TITLE: Record<Kind, MessageKey> = { feature: 'changes.kind.feature', business_object: 'changes.kind.business_object', workflow: 'changes.kind.workflow', stream: 'changes.kind.stream' };

/** A value longer than this is folded; the fold says how much is hidden and opens in place (catalog.change.review R7) */
const FOLD_AT = 400;

/** The text of a value in full: new lines kept; a long one folded, never cut */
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
      {diff.added.map((d) => (
        <li key={`+|${d.field}|${d.key}`} className="text-success-fg">
          {head('+', '', d.field, d.key)} <Value text={describe(d.value, d.key)} />
        </li>
      ))}
      {diff.removed.map((d) => (
        <li key={`-|${d.field}|${d.key}`} className="text-danger-fg">
          {head('−', '', d.field, d.key)} <Value text={describe(d.value, d.key)} />
        </li>
      ))}
      {diff.changed.map((d) => (
        <li key={`~|${d.field}|${d.key}`} className="text-fg">
          {head('~', '', d.field, d.key)}:
          <div className="ml-4 border-l-2 border-danger-border pl-2">
            <span className="mr-1 text-danger-fg">−</span>
            <Value text={describe(d.from, d.key)} tone="text-danger-fg" />
          </div>
          <div className="ml-4 border-l-2 border-border-strong pl-2">
            <span className="mr-1 text-success-fg">+</span>
            <Value text={describe(d.to, d.key)} tone="text-success-fg" />
          </div>
        </li>
      ))}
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

export default function ChangePage() {
  const id = String(useParams().id ?? '');
  const [view, setView] = useState<ChangeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/change?id=${encodeURIComponent(id)}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? r.statusText);
        setView(body as ChangeView);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [id]);
  useEffect(load, [load]);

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

  if (!view)
    return (
      <div className="min-h-full bg-bg">
        <div className="max-w-4xl mx-auto px-8 py-8">{error ? <div className="text-danger-fg">{error}</div> : <p className="text-muted">{t('common.loading')}</p>}</div>
      </div>
    );
  const c = view.change;
  const button = 'px-4 py-2 rounded text-sm disabled:opacity-50';
  return (
    <div className="min-h-full bg-bg">
      {/* laid out like the other entry pages (workflow, stream): title with help, dates; the way back is the breadcrumbs */}
      <div className="max-w-4xl mx-auto px-8 py-8">
        <div className="mb-6 flex items-center">
          <h1 className="text-3xl font-bold text-fg">
            {c.change}: {c.name}
          </h1>
          <FormHelpHint hintKey="changeDetail" />
        </div>
        <EntryDates entry={c} className="-mt-4 mb-2" />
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
          {/* a dropped change can be taken back to work (as a draft: it needs approval again) */}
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
        {error && <div className="mt-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg" role="alert">{error}</div>}

        {view.issues.length > 0 && (
          <section className="mt-6 bg-surface rounded shadow p-4">
            <h2 className="font-semibold mb-2">{t('changes.issues')}</h2>
            <ValidationIssues issues={view.issues} showEntry={false} />
          </section>
        )}

        <section className="mt-6 space-y-4">
          {c.entries.map((e) => {
            const name = String(e.data?.name ?? e.current?.name ?? e.id);
            const state = e.op === 'delete' ? t('changes.stateRemoved') : !e.current ? t('changes.stateNew') : t('changes.stateChanged');
            return (
              <article key={`${e.kind}|${e.id}`} className="bg-surface rounded shadow p-4">
                <h3 className="font-semibold text-fg">
                  {t(KIND_TITLE[e.kind])}{' '}
                  {e.current ? (
                    <Link href={entryHref(e.kind, e.id)} className="text-accent-fg underline">
                      {name}
                    </Link>
                  ) : (
                    name
                  )}{' '}
                  <code className="text-xs text-meta">{e.id}</code> <span className="ml-1 text-sm font-normal text-fg-2">— {state}</span>
                </h3>
                {e.stale && <p className="mt-2 rounded bg-warn-soft px-2 py-1 text-sm text-warn-fg">{t('changes.stale')}</p>}
                <div className="mt-2">
                  {e.op === 'delete' ? null : c.lifecycle === 'implemented' ? (
                    <p className="text-sm text-meta">{t('changes.implementedEntry')}</p>
                  ) : (
                    <DiffList diff={entryDiff(e.current, e.data)} />
                  )}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
}
