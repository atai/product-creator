export const ID_BADGE_CLASS = 'pc-id-badge';

/** Compact badge of a stable item id (R1, A2) */
export default function IdBadge({ id }: { id: string }) {
  return (
    <span className={ID_BADGE_CLASS} data-testid="id-badge">
      {id}
    </span>
  );
}
