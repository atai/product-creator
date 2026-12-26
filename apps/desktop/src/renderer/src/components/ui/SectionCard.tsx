import type { ReactNode } from 'react';

export const SECTION_CARD_CLASS = 'rounded-lg border border-border bg-surface p-4 shadow-sm';

/** Card that groups one section of a review page */
export default function SectionCard({
  title,
  count,
  id,
  children,
  actions,
}: {
  title: string;
  count?: number;
  id?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section id={id} className={SECTION_CARD_CLASS} data-testid="section-card">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">
          {title}
          {count !== undefined && <span className="ml-2 text-meta font-normal">{count}</span>}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
