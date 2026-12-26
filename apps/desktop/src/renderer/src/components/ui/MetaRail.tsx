import type { ReactNode } from 'react';

export const META_RAIL_CLASS = 'rounded-lg border border-border bg-surface p-4 text-sm';

/** Right-hand metadata rail of a review page */
export default function MetaRail({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className={META_RAIL_CLASS} data-testid="meta-rail">
      {title && <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-meta">{title}</h2>}
      {children}
    </aside>
  );
}
