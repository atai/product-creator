import type { Components } from 'react-markdown';
import { breakable } from './breakable';

/**
 * Tables of rendered Markdown (PRODUCTCREATOR-80), for every Markdown renderer of the app: long ids wrap between their parts, and a
 * table that is still too wide scrolls inside its own box, so it never goes past the card it is in.
 */
export const markdownTableComponents: Pick<Components, 'table' | 'th' | 'td'> = {
  table: ({ children }) => (
    <div className="pc-md-table my-3" data-testid="md-table">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-border bg-surface-muted px-2 py-1 text-left font-medium">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{breakable(children)}</td>,
};

/** Text of a `code` element: a block (it has line breaks) stays as it is, an inline id may wrap between its parts */
export const codeText: NonNullable<Extract<Components['code'], (...args: never[]) => unknown>> = ({ className, children }) => (
  <code className={className}>{typeof children === 'string' && children.includes('\n') ? children : breakable(children)}</code>
);
