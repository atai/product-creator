/**
 * The entries of a change as they are after it is implemented (catalog.change.apply R5). Pure and free of Node
 * modules: the core (writing, checks) and the renderer (the page of a change) use this one rule.
 *
 * An entry proposed as draft is written as approved: the owner approved it with the change. Every other lifecycle
 * (also none) is written as proposed; implementing never sets implemented. The stored proposal is not changed.
 */
import type { Change, ChangeEntry } from '../types';

/** The lifecycle an entry gets when its change is implemented: draft becomes approved, anything else stays */
export const lifecycleWhenImplemented = (proposed: unknown): unknown => (proposed === 'draft' ? 'approved' : proposed);

/** Is this entry set to approved by implementing: an upsert proposed as draft */
export function approvedByImplementing(entry: ChangeEntry): boolean {
  return entry.op !== 'delete' && entry.data?.lifecycle === 'draft';
}

/** The entry as it is written */
export function entryWhenImplemented(entry: ChangeEntry): ChangeEntry {
  return approvedByImplementing(entry) && entry.data ? { ...entry, data: { ...entry.data, lifecycle: lifecycleWhenImplemented(entry.data.lifecycle) } } : entry;
}

/** The change with its entries as they are written (lifecycle of the change itself unchanged) */
export const changeWhenImplemented = (change: Change): Change => ({ ...change, entries: change.entries.map(entryWhenImplemented) });

/** The entries that implementing sets to approved, in the order of the change */
export const approvedEntriesOf = (change: Change): { kind: ChangeEntry['kind']; id: string }[] => change.entries.filter(approvedByImplementing).map((e) => ({ kind: e.kind, id: e.id }));
