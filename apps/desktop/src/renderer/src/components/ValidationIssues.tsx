import Link from 'next/link';
import { assertNever } from '@pc/core/catalog/kinds';
import type { IssueKind } from '@pc/core/validation/model';
import { t } from '@/i18n';

/** One model problem as returned by /api/validation, /api/validate-plan and rejected saves (PRODUCTCREATOR-29) */
export interface Issue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  kind: IssueKind;
  id: string;
  field?: string;
  message: string;
  file?: string;
  component?: string;
  /** design check (PRODUCTCREATOR-34) and its severity in strict mode */
  check?: 'design';
  intended?: 'error' | 'warning' | 'info';
  /** a gap of a draft feature that it will have when agreed, and the level it will have then (PRODUCTCREATOR-53) */
  approval_gap?: 'error' | 'warning' | 'info';
}

const SEVERITY_CLASS: Record<Issue['severity'], string> = {
  error: 'bg-danger-soft text-danger-fg-strong',
  warning: 'bg-warn-muted text-warn-fg',
  info: 'bg-surface-muted text-meta',
};

/** Page of an entry; every issue kind is handled (a new kind of the registry fails to compile here) */
export function entryHref(kind: Issue['kind'], id: string, app?: string): string {
  const q = app ? `?app=${encodeURIComponent(app)}` : '';
  switch (kind) {
    case 'feature':
      return `/features/${encodeURIComponent(id)}${q}`;
    case 'workflow':
      return `/workflows/${encodeURIComponent(id)}${q}`;
    case 'stream':
      return `/streams/${encodeURIComponent(id)}${q}`;
    case 'business_object':
      return `/business-objects?id=${encodeURIComponent(id)}${app ? `&app=${encodeURIComponent(app)}` : ''}`;
    case 'change':
      return `/changes/${encodeURIComponent(id)}`;
    case 'component':
    case 'project':
      return `/workspace`;
    default:
      return assertNever(kind);
  }
}

export default function ValidationIssues({ issues, app, showEntry = true }: { issues: Issue[]; app?: string; showEntry?: boolean }) {
  if (!issues.length) return null;
  return (
    <ul className="space-y-1 text-sm" data-testid="validation-issues">
      {issues.map((i, n) => (
        <li key={`${i.code}-${i.id}-${i.field}-${n}`} className="flex gap-2 items-baseline">
          <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${SEVERITY_CLASS[i.severity]}`}>{t(`issues.severity.${i.severity}`)}</span>
          {i.check === 'design' && (
            <span className="px-1.5 py-0.5 rounded text-xs text-meta border border-border" title={`${t('issues.designTitle', { code: i.code })}${i.intended && i.intended !== i.severity ? `; ${t('issues.strictTitle', { level: t(`issues.severity.${i.intended}`) })}` : ''}`}>
              {t('issues.design')}
              {i.intended && i.intended !== i.severity ? ` · ${t('issues.strict', { level: t(`issues.severity.${i.intended}`) })}` : ''}
            </span>
          )}
          {i.approval_gap && (
            <span className="px-1.5 py-0.5 rounded text-xs border border-warn-border-strong text-warn-fg" data-testid="approval-gap-badge" title={t('issues.approvalGapTitle', { level: t(`issues.severity.${i.approval_gap}`) })}>
              {t('issues.approvalGap')} · {t(`issues.severity.${i.approval_gap}`)}
            </span>
          )}
          {showEntry && (
            <Link href={entryHref(i.kind, i.id, app)} className="font-mono text-xs text-accent hover:underline">
              {i.id}
            </Link>
          )}
          <span className="text-fg-2">
            {i.field && <span className="font-mono text-xs text-meta mr-1">{i.field}:</span>}
            {i.message}
          </span>
        </li>
      ))}
    </ul>
  );
}
