/**
 * One pipeline for "the entry as it will be written" (PRODUCTCREATOR-45, item 2): saves, plans (validate_plan,
 * apply_plan, the save guard) and the proposals of changes all call it, so a check sees exactly what a save writes.
 * 1. writable: no undefined values, no UI-only fields of the kind;
 * 2. translations stamped against the previous version (PRODUCTCREATOR-37);
 * 3. dates set by the storage (PRODUCTCREATOR-59) — only for a real save: a check or a proposal has no dates.
 */
import { stampTranslations } from '../i18n';
import { stampDates, withoutDates } from '../repository/dates';
import { catalogSchemas } from '../validation/schemas';
import { writable, type EntityKind } from './kinds';

export function asSaved<T>(kind: EntityKind, previous: unknown, data: T, options: { dates?: boolean; now?: Date } = {}): T {
  const clean = writable(kind, data);
  const stamped = stampTranslations((previous ?? null) as Record<string, unknown> | null, clean, catalogSchemas[kind]);
  return (options.dates === false ? withoutDates(stamped) : stampDates(previous as Record<string, unknown> | null, stamped, options.now)) as T;
}
