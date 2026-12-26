import type { ReactNode } from 'react';

export const ITEM_ROW_CLASS = 'flex gap-3 rounded-md border border-border bg-surface px-3 py-2';

/** One requirement or claim row: id, body, trailing actions */
export default function ItemRow({
  id,
  marked,
  children,
  trailing,
}: {
  id?: string;
  marked?: boolean;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <li id={id} className={`${ITEM_ROW_CLASS} ${marked ? 'bg-warn-soft' : ''}`} data-testid="item-row">
      <div className="min-w-0 flex-1">{children}</div>
      {trailing && <div className="flex shrink-0 items-start gap-2">{trailing}</div>}
    </li>
  );
}
