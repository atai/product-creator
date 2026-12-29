/**
 * Writing plans (PRODUCTCREATOR-33) and changes (PRODUCTCREATOR-44) to the catalog.
 *
 * - writeEntries: the plan is checked as a whole and written all or nothing (the files of this write are put back if a write fails);
 * - planIntoChange (catalog.change.plan): the plan goes into a change file, the entries stay as they are;
 *   a touched feature whose tickets lack the key of the change warns, never fails (R7);
 * - implementChange (catalog.change.apply): an approved change is written into its entries, then marked implemented.
 */
import type { FunctionStorage as CatalogStorage } from '../storage';
import logger from '../logger';
import type { Change } from '../types';
import type { ProjectModel } from '../project/model';
import type { SizeReport } from '../spec/limits';
import { changeSize } from '../spec/work';
import { journaled, WriteJournal } from '../repository/journal';
import { idOf, type CatalogModel, type ValidationIssue } from '../validation/model';
import { planIssues, type PlanChange, type PlanResult } from '../validation/plan';
import type { Feature } from '../types';
import { changeIssues } from './check';
import { mergeIntoChange, planChangesOf, plannedModel } from './model';
import { approvedEntriesOf, changeWhenImplemented } from './resulting';

export interface WriteResult {
  status: number;
  body: Record<string, unknown>;
}

/** The change a plan is written into: `change: "PRODUCTCREATOR-47"` or `change: { id, name?, description?, tickets? }` */
export interface ChangeTarget {
  id: string;
  name?: string;
  description?: string;
  tickets?: string[];
  /** Translations of name and description: { ru: { name, description } } (PRODUCTCREATOR-37) */
  i18n?: Record<string, { name?: string; description?: string }>;
}

/** Does a ticket of a feature carry the id of the change? The change id may extend the ticket with a suffix (`PRJ-47-detail` carries `PRJ-47`; `PRJ-470` does not carry `PRJ-47`). */
export const ticketCarriesChange = (ticket: string, changeId: string): boolean => {
  if (ticket === changeId) return true;
  const next = changeId[ticket.length];
  return changeId.startsWith(ticket) && next !== undefined && !/[A-Za-z0-9]/.test(next);
};

/**
 * catalog.change.plan R7: planning into a change warns — never an error, it never fails the plan — when the
 * ticket key of the change is absent from the tickets of a touched feature, so the work stays traceable (G3).
 * A change id that extends a ticket with a suffix carries it; a plan without a change warns nothing.
 */
export function ticketKeyIssues(model: CatalogModel, target: ChangeTarget, changes: PlanChange[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const c of changes) {
    if (c.kind !== 'feature') continue;
    const id = c.op === 'delete' ? String(c.id ?? '') : idOf('feature', c.data);
    const tickets = c.op === 'delete'
      ? model.features.find((f) => idOf('feature', f.data) === id)?.data.tickets
      : (c.data as Partial<Feature> | undefined)?.tickets;
    const list = Array.isArray(tickets) ? tickets.filter((t): t is string => typeof t === 'string') : [];
    if (list.some((t) => ticketCarriesChange(t, target.id))) continue;
    issues.push({
      severity: 'warning',
      code: 'change_ticket_key',
      kind: 'feature',
      id,
      field: 'tickets',
      message: `Change "${target.id}" touches feature "${id}" whose tickets (${list.length ? list.join(', ') : 'none'}) do not carry the key of the change. Add "${target.id}" to the tickets of the feature so the work stays traceable.`,
    });
  }
  return issues;
}

export function parseChangeTarget(body: unknown): { target: ChangeTarget | null } | { error: string } {
  const raw = (body ?? {}) as { change?: unknown };
  if (raw.change === undefined || raw.change === null || raw.change === '') return { target: null };
  if (typeof raw.change === 'string') return { target: { id: raw.change } };
  if (typeof raw.change !== 'object') return { error: 'change must be an id or { id, name?, description?, tickets? }' };
  const c = raw.change as Record<string, unknown>;
  if (typeof c.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(c.id)) return { error: 'change.id must be like PRODUCTCREATOR-47 (letters, digits, _ . -)' };
  if (c.tickets !== undefined && !(Array.isArray(c.tickets) && c.tickets.every((t) => typeof t === 'string'))) return { error: 'change.tickets must be a list of issue keys' };
  const i18n = c.i18n;
  if (i18n !== undefined && (typeof i18n !== 'object' || i18n === null || Object.values(i18n).some((v) => typeof v !== 'object' || v === null))) return { error: 'change.i18n must be { <language>: { name?, description? } }' };
  return {
    target: {
      id: c.id,
      ...(typeof c.name === 'string' ? { name: c.name } : {}),
      ...(typeof c.description === 'string' ? { description: c.description } : {}),
      ...(Array.isArray(c.tickets) ? { tickets: c.tickets as string[] } : {}),
      ...(i18n ? { i18n: i18n as ChangeTarget['i18n'] } : {}),
    },
  };
}

interface Step {
  change: PlanChange;
  id: string;
  root: string | null;
  previous: unknown;
  previousRoot: string | null;
}

/** Where every entry goes: the given component, or where it is now; a new entry needs a component */
function resolveSteps(storage: CatalogStorage, changes: PlanChange[]): { steps: Step[] } | { error: string } {
  const steps: Step[] = [];
  for (const [i, change] of changes.entries()) {
    const id = change.op === 'delete' ? String(change.id) : idOf(change.kind, change.data);
    // the lookup happens in the project of the target component, so the same id of another project never
    // answers for it (PRODUCTCREATOR-83, catalog.project.isolate R3)
    const app = change.component ? storage.getAppById(change.component) : null;
    if (change.component && !app?.directory) return { error: `changes[${i}]: component "${change.component}" not found` };
    const project = app?.directory ? storage.projectForFilePath(app.directory) : undefined;
    const previous = storage.getEntry(change.kind, id, project);
    const previousRoot = previous ? storage.getEntryRoot(change.kind, id, project) : null;
    if (change.op === 'delete') {
      if (!previous) return { error: `changes[${i}]: ${change.kind} "${id}" does not exist` };
      steps.push({ change, id, root: null, previous, previousRoot });
      continue;
    }
    const root = app?.directory ?? previousRoot;
    if (!root) return { error: `changes[${i}]: component is required for the new ${change.kind} "${id}"` };
    steps.push({ change: { ...change, component: change.component ?? storage.getAppIdForFilePath(root) }, id, root, previous, previousRoot });
  }
  return { steps };
}

const rejected = (plan: PlanResult): WriteResult => {
  const errors = plan.introduced.filter((i) => i.severity === 'error');
  return { status: 400, body: { error: `Plan rejected: ${errors.length} error(s), nothing was written`, issues: errors, warnings: plan.introduced.filter((i) => i.severity === 'warning') } };
};

/**
 * Checks the plan against `model` (default: the catalog as it is) and writes it; nothing is written when the
 * plan adds errors. When a write fails, the files of this write are put back byte for byte, dates included
 * (`afterwards` is the last write of it: when it throws, they are put back too). A file that someone changed since
 * it was written is left as it is and named in the answer, which then does not say "rolled back" (R6).
 */
export async function writeEntries(storage: CatalogStorage, changes: PlanChange[], model: CatalogModel = storage.modelSnapshot(), afterwards?: () => Promise<void>): Promise<WriteResult> {
  const resolved = resolveSteps(storage, changes);
  if ('error' in resolved) return { status: 400, body: { error: resolved.error } };
  const { steps } = resolved;
  const plan = planIssues(model, steps.map((s) => s.change));
  if (!plan.ok) return rejected(plan);

  // every file this write writes or removes is noted before it is touched (repository/journal.ts)
  const journal = new WriteJournal();
  try {
    await journaled(journal, async () => {
      for (const step of steps) {
        if (step.change.op === 'delete') {
          if (!storage.deleteEntry(step.change.kind, step.id)) throw new Error(`could not delete ${step.change.kind} "${step.id}"`);
        } else {
          const result = await storage.saveEntry(step.change.kind, step.change.data, step.root as string);
          if (!result.success) throw new Error(`could not write ${step.change.kind} "${step.id}": ${result.error ?? 'unknown error'}`);
        }
      }
      // a last step that belongs to the same all-or-nothing write (the change itself, when it is implemented)
      if (afterwards) await afterwards();
    });
  } catch (error) {
    // only the files of this write are put back; one that someone changed since is left and named
    const message = error instanceof Error ? error.message : String(error);
    const report = await storage.rollBack(journal);
    if (report.notPutBack.length) {
      logger.error('Writing a plan failed and not every file was put back', { message, notPutBack: report.notPutBack });
      const named = report.notPutBack.map((f) => `${f.file} (${f.reason})`).join('; ');
      return { status: 500, body: { error: `Plan not applied: ${message}. NOT everything was put back, these files of the write were left as they are: ${named}`, notPutBack: report.notPutBack, putBack: report.putBack } };
    }
    logger.error('Writing a plan failed, rolled back', { message });
    return { status: 500, body: { error: `Plan not applied (rolled back): ${message}` } };
  }
  return {
    status: 200,
    body: {
      ok: true,
      applied: steps.map((s) => ({ kind: s.change.kind, op: s.change.op ?? 'upsert', id: s.id, created: !s.previous && s.change.op !== 'delete' })),
      warnings: plan.introduced.filter((i) => i.severity === 'warning'),
      approval_gaps: plan.approval_gaps,
    },
  };
}

/** The change a plan writes into: the stored one with the plan merged, or a new draft */
function proposedChange(storage: CatalogStorage, model: CatalogModel, target: ChangeTarget, changes: PlanChange[]): { change: Change; previous: Change | null } | { error: string } {
  const previous = storage.getChangeById(target.id);
  if (previous && previous.lifecycle !== 'draft' && previous.lifecycle !== 'approved') return { error: `change "${target.id}" is ${previous.lifecycle}; plan into a new change` };
  const start: Change = previous ?? { change: target.id, name: target.name ?? target.id, lifecycle: 'draft', entries: [] };
  const merged = mergeIntoChange(model, start, changes);
  return {
    change: {
      ...merged,
      ...(target.name ? { name: target.name } : {}),
      ...(target.description ? { description: target.description } : {}),
      ...(target.tickets ? { tickets: [...new Set([...(merged.tickets ?? []), ...target.tickets])] } : {}),
      ...(target.i18n ? { i18n: { ...(merged.i18n ?? {}), ...Object.fromEntries(Object.entries(target.i18n).map(([lang, texts]) => [lang, { ...(merged.i18n?.[lang] ?? {}), ...texts }])) } } : {}),
    },
    previous,
  };
}

/**
 * The report of the sizes of the whole change as it will be stored (spec.size.check R5): the stored change with the
 * plan merged, not the plan alone, so a small plan into a large change shows the size of the change. validate_plan,
 * apply_plan and the stored change give the same report.
 */
export function proposedSize(storage: CatalogStorage, project: ProjectModel, model: CatalogModel, proposed: Change): SizeReport {
  const stored = storage.prepareChange(proposed).change;
  const next: CatalogModel = { ...model, changes: [...(model.changes ?? []).filter((c) => c.data.change !== stored.change), { data: stored }] };
  return changeSize(project, next, stored.change);
}

/** What a plan written into the change would add to the planned model, and the sizes of the change (validate_plan with a change) */
export function checkPlanIntoChange(storage: CatalogStorage, project: ProjectModel, changes: PlanChange[], target: ChangeTarget): (PlanResult & { size: SizeReport }) | { error: string } {
  const model = storage.modelSnapshot();
  const proposed = proposedChange(storage, model, target, changes);
  if ('error' in proposed) return proposed;
  const plan = planIssues(plannedModel(model, { except: target.id }), planChangesOf(proposed.change));
  // catalog.change.plan R7: the ticket key warnings are added to the report; a warning never makes ok false
  return { ...plan, introduced: [...plan.introduced, ...ticketKeyIssues(model, target, changes)], size: proposedSize(storage, project, model, proposed.change) };
}

/**
 * catalog.change.plan R2: the plan is written into the change (created as a draft if missing); the entries are
 * not touched. Rejected when the planned model would get errors.
 */
export async function planIntoChange(storage: CatalogStorage, project: ProjectModel, changes: PlanChange[], target: ChangeTarget): Promise<WriteResult> {
  const resolved = resolveSteps(storage, changes);
  if ('error' in resolved) return { status: 400, body: { error: resolved.error } };
  const model = storage.modelSnapshot();
  const proposed = proposedChange(storage, model, target, resolved.steps.map((s) => s.change));
  if ('error' in proposed) return { status: 400, body: { error: proposed.error } };
  const plan = planIssues(plannedModel(model, { except: target.id }), planChangesOf(proposed.change));
  if (!plan.ok) return rejected(plan);
  // catalog.change.plan R7: a touched feature whose tickets lack the key of the change warns (never fails)
  const warnings = [...plan.introduced.filter((i) => i.severity === 'warning'), ...ticketKeyIssues(model, target, resolved.steps.map((s) => s.change))];
  const root = storage.getChangeRoot(target.id) ?? resolved.steps.find((s) => s.root)?.root ?? resolved.steps[0]?.previousRoot;
  if (!root) return { status: 400, body: { error: 'no component to store the change in' } };
  const saved = await storage.saveChange(proposed.change, root);
  if (!saved.success) return { status: 500, body: { error: `could not write change "${target.id}": ${saved.error ?? 'unknown error'}` } };
  return {
    status: 200,
    body: {
      ok: true,
      change: target.id,
      created: !proposed.previous,
      lifecycle: saved.lifecycle,
      // mcp.change.manage R6: the agent is told that the owner has to approve again
      ...(saved.approvalReset ? { note: `The entries of approved change "${target.id}" changed: it is a draft again and needs a new approval of the product owner` } : {}),
      proposed: resolved.steps.map((s) => ({ kind: s.change.kind, op: s.change.op ?? 'upsert', id: s.id })),
      warnings,
      approval_gaps: plan.approval_gaps,
      // a draft that is no-go is written all the same: the report says what to split (spec.size.check R5)
      size: proposedSize(storage, project, model, proposed.change),
    },
  };
}

/**
 * catalog.change.apply: an approved change is written into its entries in one step (R1); a stale or
 * conflicting one is refused (R2), a draft too (R4); then it is implemented and kept as the record (R3). Entries
 * proposed as draft are written as approved (R5); a refusal or a failed write leaves the entries and the change as they were.
 */
export async function implementChange(storage: CatalogStorage, id: string, project?: string): Promise<WriteResult> {
  const change = storage.getChangeById(id, project);
  if (!change) return { status: 404, body: { error: `change "${id}" does not exist` } };
  if (change.lifecycle !== 'approved') return { status: 400, body: { error: `change "${id}" is ${change.lifecycle}: only an approved change can be implemented` } };
  const model = storage.modelSnapshot();
  const blocking: ValidationIssue[] = changeIssues(model).filter((i) => i.id === id && (i.code === 'change_stale' || i.code === 'change_conflict' || i.code === 'change_unknown_entry'));
  if (blocking.length) return { status: 400, body: { error: `change "${id}" cannot be implemented: ${blocking.map((i) => i.message).join(' ')}`, issues: blocking } };
  // the gate is the catalog without this change: once written, its proposals are the entries themselves
  const others = { ...model, changes: (model.changes ?? []).filter((c) => c.data.change !== id) };
  // catalog.change.apply R5: an entry proposed as draft is written as approved; the change keeps what was written
  const written = changeWhenImplemented(change);
  const root = storage.getChangeRoot(id, project);
  const result = await writeEntries(storage, planChangesOf(written), others, async () => {
    const saved = root ? await storage.saveChange({ ...written, lifecycle: 'implemented' }, root) : { success: false, error: 'change file not found' };
    if (!saved.success) throw new Error(`change "${id}" could not be marked implemented: ${saved.error ?? 'unknown error'}`);
  });
  if (result.status !== 200) return result;
  return { status: 200, body: { ...result.body, change: id, lifecycle: 'implemented', approved: approvedEntriesOf(change) } };
}

/** Lifecycle of a change (approve, drop); implementing goes through implementChange */
export async function setChangeLifecycle(storage: CatalogStorage, id: string, lifecycle: 'draft' | 'approved' | 'removed', project?: string): Promise<WriteResult> {
  const change = storage.getChangeById(id, project);
  if (!change) return { status: 404, body: { error: `change "${id}" does not exist` } };
  if (change.lifecycle === 'implemented') return { status: 400, body: { error: `change "${id}" is implemented` } };
  const root = storage.getChangeRoot(id, project);
  if (!root) return { status: 404, body: { error: `change "${id}" has no file` } };
  const saved = await storage.saveChange({ ...change, lifecycle }, root);
  return saved.success ? { status: 200, body: { ok: true, change: id, lifecycle } } : { status: 500, body: { error: saved.error ?? 'could not save' } };
}

