import type { Components } from 'react-markdown';

/**
 * Shared Markdown table rendering (PRODUCTCREATOR-80): wrap every GFM table in a scroll
 * container and let long dotted/underscore identifiers wrap inside cells and inline code,
 * so Spec / SpecText / prose never spill past their card.
 */
export const markdownTableComponents: Pick<Components, 'table' | 'th' | 'td' | 'code'> = {
  table: ({ children }) => (
    <div className="pc-md-table my-3 max-w-full overflow-x-auto" data-testid="md-table">
      <table className="w-full min-w-0 border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-border bg-surface-muted px-2 py-1 text-left font-medium [overflow-wrap:anywhere]">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border border-border px-2 py-1 align-top [overflow-wrap:anywhere]">{children}</td>
  ),
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-sm [overflow-wrap:anywhere]">{children}</code>
    ),
};
