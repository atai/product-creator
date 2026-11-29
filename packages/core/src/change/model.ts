/**
 * Changes of the catalog (PRODUCTCREATOR-44, catalog.change.plan): a change holds proposed versions of entries
 * (changes/<id>.yml) without touching them, so an implemented feature stays implemented while its change is
 * drafted and approved. The current model is the entries; the planned model is the entries with the draft and
 * approved changes applied, in the order of their ids.
 */
import { createHash } from 'crypto';
import type { Change, ChangeEntry, ChangeEntryKind } from '../types';
import { idOf, type CatalogModel, type ModelEntry } from '../validation/model';
import { applyPlan, type PlanChange } from '../validation/plan';
import { withoutDates } from '../repository/dates';

/** A change is live (checked, applied to the planned model) while it is a draft or approved */
export const isLive = (c: Change) => c.lifecycle === 'draft' || c.lifecycle === 'approved';

/** JSON with sorted keys: the same entry always gives the same text */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

/**
 * Fingerprint of an entry as it is stored; `base` of a change entry is the fingerprint when it was proposed.
 * Dates are left out: they follow the content and must not make a change stale (PRODUCTCREATOR-59).
 */
export function entryFingerprint(data: unknown): string {
  return createHash('sha256').update(canonical(withoutDates(data))).digest('hex').slice(0, 12);
}

const list = (model: CatalogModel, kind: ChangeEntryKind): ModelEntry<unknown>[] =>
  (kind === 'feature' ? model.features : kind === 'workflow' ? model.workflows : kind === 'stream' ? (model.streams ?? []) : model.objects) as ModelEntry<unknown>[];

/** The current entry of the model, or undefined */
export function currentEntry(model: CatalogModel, kind: ChangeEntryKind, id: string): ModelEntry<unknown> | undefined {
  return list(model, kind).find((e) => idOf(kind, e.data) === id);
}

/** The entries of a change as plan changes */
export function planChangesOf(change: Change): PlanChange[] {
  return change.entries.map((e) =>
    e.op === 'delete' ? { kind: e.kind, op: 'delete' as const, id: e.id } : { kind: e.kind, op: 'upsert' as const, data: e.data, ...(e.component ? { component: e.component } : {}) }
  );
}

/** The model without changes: what the entries are now */
export function currentModel(model: CatalogModel): CatalogModel {
  const { changes: _changes, ...rest } = model;
  return rest;
}

/**
 * The planned model: the current model with the live changes applied (ordered by id), optionally leaving one
 * change out (to check a plan that writes into it). The result carries no changes.
 */
export function plannedModel(model: CatalogModel, options: { except?: string; only?: string[] } = {}): CatalogModel {
  let next = currentModel(model);
  const changes = (model.changes ?? [])
    .filter((c) => isLive(c.data) && c.data.change !== options.except && (!options.only || options.only.includes(c.data.change)))
    .sort((a, b) => a.data.change.localeCompare(b.data.change));
  for (const c of changes) next = currentModel(applyPlan(next, planChangesOf(c.data)));
  return next;
}

/**
 * Writes plan changes into a change: an entry proposed again replaces the earlier proposal of the same entry;
 * the base is the fingerprint of the current entry (kept from the earlier proposal, so a later edit of the entry
 * is still detected). `model` is the current model.
 */
export function mergeIntoChange(model: CatalogModel, change: Change, plan: PlanChange[]): Change {
  const entries = [...change.entries];
  for (const p of plan) {
    const id = p.op === 'delete' ? String(p.id ?? '') : idOf(p.kind, p.data);
    const kind = p.kind as ChangeEntryKind;
    const index = entries.findIndex((e) => e.kind === kind && e.id === id);
    const current = currentEntry(currentModel(model), kind, id);
    const base = index >= 0 ? entries[index].base : current ? entryFingerprint(current.data) : undefined;
    const entry: ChangeEntry = {
      kind,
      id,
      op: p.op === 'delete' ? 'delete' : 'upsert',
      ...(p.component ? { component: p.component } : index >= 0 && entries[index].component ? { component: entries[index].component } : {}),
      ...(base ? { base } : {}),
      ...(p.op === 'delete' ? {} : { data: p.data as Record<string, unknown> }),
    };
    if (index >= 0) entries[index] = entry;
    else entries.push(entry);
  }
  return { ...change, entries };
}
