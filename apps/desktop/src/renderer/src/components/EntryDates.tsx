import type { Dated } from '@pc/core/types';
import { t, uiLanguage } from '@/i18n';

/**
 * Creation and change dates of an entry (PRODUCTCREATOR-59, catalog.entry_date.show): read only, in the local
 * time of the user; an entry saved before the dates existed shows a dash.
 */
export function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(uiLanguage(), { dateStyle: 'medium', timeStyle: 'short' });
}

/** Newest change first; entries without a date last; stable otherwise */
export function byUpdated<T extends Dated>(items: T[]): T[] {
  return [...items].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
}

export default function EntryDates({ entry, className = '' }: { entry: Dated | null | undefined; className?: string }) {
  return (
    <p className={`text-sm text-meta ${className}`} data-testid="entry-dates">
      {t('dates.added')}: <time dateTime={entry?.created}>{formatDate(entry?.created)}</time> · {t('dates.changed')}: <time dateTime={entry?.updated}>{formatDate(entry?.updated)}</time>
    </p>
  );
}

/** Header of the Changed column of a list: a click sorts newest first, a second click back to the list order */
export function ChangedHeader({ sorted, onToggle }: { sorted: boolean; onToggle: () => void }) {
  return (
    <th className="px-6 py-3 text-left text-xs font-medium text-meta uppercase tracking-wider" aria-sort={sorted ? 'descending' : 'none'}>
      <button type="button" onClick={onToggle} className="uppercase tracking-wider hover:text-fg" title={t('dates.sortTitle')}>
        {t('dates.changed')} {sorted ? '↓' : '↕'}
      </button>
    </th>
  );
}
