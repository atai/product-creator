/**
 * Checks of changes (PRODUCTCREATOR-44, validation.change.check). Run by validateModel when the model has
 * changes; they work on models without changes (current and planned), so they never recurse.
 *
 * - the schema of the change file;
 * - change_unknown_entry: an upsert with a base, or a delete, names an entry that does not exist;
 * - change_stale: the entry was edited (or created) after the change proposed it — base ≠ its fingerprint now;
 * - change_conflict: two live changes propose the same entry;
 * - what the change brings to the planned model: the model and design checks of the planned model that the
 *   change adds, reported on the change with the entry and field.
 * The change is checked as it will be after implementing (catalog.change.apply R5): an entry proposed as draft counts
 * as approved. A draft change gets at most warnings (like a draft entry); an implemented or removed one is not checked.
 */
import type { Change } from '../types';
import { validateChange } from '../validation/schemas';
import { planIssues } from '../validation/plan';
import type { CatalogModel, ModelEntry, ValidationIssue } from '../validation/model';
import { changeWhenImplemented } from './resulting';
import { currentEntry, currentModel, entryFingerprint, isLive, planChangesOf, plannedModel } from './model';

export const CHANGE_CODES = ['change_stale', 'change_conflict', 'change_unknown_entry'] as const;
export type ChangeCode = (typeof CHANGE_CODES)[number];

export function changeIssues(model: CatalogModel): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const changes = model.changes ?? [];
  const current = currentModel(model);

  for (const e of changes) {
    const c = e.data;
    const at = { kind: 'change' as const, id: c.change, ...(e.file ? { file: e.file } : {}), ...(e.component ? { component: e.component } : {}) };
    if (!validateChange(c)) {
      for (const err of validateChange.errors ?? []) issues.push({ severity: 'error', code: 'schema', ...at, field: err.instancePath.replace(/^\//, '').replace(/\//g, '.') || undefined, message: `Change: ${err.message ?? 'invalid'}` });
      continue;
    }
    if (!isLive(c)) continue;
    const cap = (severity: ValidationIssue['severity']): ValidationIssue['severity'] => (c.lifecycle === 'draft' && severity === 'error' ? 'warning' : severity);

    c.entries.forEach((entry, i) => {
      const now = currentEntry(current, entry.kind, entry.id);
      const field = `entries[${i}]`;
      if (!now && (entry.op === 'delete' || entry.base)) {
        issues.push({ severity: cap('error'), code: 'change_unknown_entry', ...at, field, message: `${entry.kind} "${entry.id}" does not exist (any more): the change ${entry.op === 'delete' ? 'removes' : 'changes'} an entry that is not there. Drop this entry from the change, or propose it as new.` });
      } else if (now && !entry.base) {
        issues.push({ severity: cap('error'), code: 'change_stale', ...at, field, message: `${entry.kind} "${entry.id}" was created after the change proposed it as new. Propose it again on top of the current entry.` });
      } else if (now && entry.base && entryFingerprint(now.data) !== entry.base) {
        issues.push({ severity: cap('error'), code: 'change_stale', ...at, field, message: `${entry.kind} "${entry.id}" was edited after the change proposed it. Propose it again on top of the current entry (the proposal would overwrite that edit).` });
      }
    });

    // what this change brings, with its entries as they get when it is implemented (validation.change.check R6): the
    // planned model with the other changes (approved ones as they will be written, drafts as proposed), then this one
    const base = plannedModel(model, { except: c.change, implemented: true });
    for (const issue of planIssues(base, planChangesOf(changeWhenImplemented(c))).introduced) {
      const index = c.entries.findIndex((x) => x.kind === issue.kind && x.id === issue.id);
      issues.push({
        ...issue,
        severity: cap(issue.severity),
        ...at,
        field: index >= 0 ? `entries[${index}]${issue.field ? `.${issue.field}` : ''}` : undefined,
        message: `${issue.kind} "${issue.id}": ${issue.message}`,
      });
    }
  }

  // two live changes of one entry
  const proposals = new Map<string, { change: ModelEntry<Change>; index: number }[]>();
  for (const e of changes.filter((x) => isLive(x.data))) {
    (e.data.entries ?? []).forEach((entry, index) => {
      const key = `${entry.kind}|${entry.id}`;
      proposals.set(key, [...(proposals.get(key) ?? []), { change: e, index }]);
    });
  }
  for (const [key, list] of proposals) {
    if (list.length < 2) continue;
    const [kind, id] = key.split('|');
    for (const { change, index } of list) {
      const others = list.filter((x) => x.change !== change).map((x) => x.change.data.change);
      issues.push({
        severity: change.data.lifecycle === 'draft' ? 'warning' : 'error',
        code: 'change_conflict',
        kind: 'change',
        id: change.data.change,
        field: `entries[${index}]`,
        message: `${kind} "${id}" is also proposed by ${others.join(', ')}. Merge the changes, or drop the entry from one of them.`,
        ...(change.file ? { file: change.file } : {}),
        ...(change.component ? { component: change.component } : {}),
      });
    }
  }
  return issues;
}
