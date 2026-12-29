import { useState } from 'react';
import type { EntityKind } from '@pc/core/catalog/kinds';
import type { Lifecycle } from '@pc/core/types';
import { t } from '@/i18n';

/**
 * Approve a draft entry (or set an approved one back to draft) from its page, without the form (PRODUCTCREATOR-61:
 * an approval is a decision of the product owner and needs a button, not a field). Other statuses show nothing.
 * `dirty`: the page has unsaved edits, which the reload after the change would drop — ask first.
 */
export default function ApproveButton({ kind, id, lifecycle, dirty, onDone, compact, app }: { kind: EntityKind; id: string; lifecycle?: Lifecycle; dirty?: boolean; onDone: (lifecycle: Lifecycle) => void; compact?: boolean; app?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = lifecycle ?? 'draft';
  if (current !== 'draft' && current !== 'approved') return null;
  const next: Lifecycle = current === 'draft' ? 'approved' : 'draft';
  const run = async () => {
    if (dirty && !window.confirm(t('approve.dirtyConfirm'))) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/entry-lifecycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, id, lifecycle: next, ...(app ? { app } : {}) }) });
      const body = (await r.json()) as { error?: string };
      if (!r.ok) setError(body.error ?? t('approve.failed'));
      else onDone(next);
    } catch {
      setError(t('approve.failed'));
    } finally {
      setBusy(false);
    }
  };
  const size = compact ? 'px-2 py-1 text-xs' : 'px-4 py-2';
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className={next === 'approved' ? `${size} rounded bg-accent text-on hover:bg-accent-hover disabled:opacity-50` : `${size} rounded border border-border-strong bg-surface text-fg hover:bg-surface-muted disabled:opacity-50`}
      >
        {next === 'approved' ? t('approve.approve') : t('approve.backToDraft')}
      </button>
      {error && (
        <span className="max-w-md text-xs text-danger-fg" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
