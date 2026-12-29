/**
 * Token usage (PRODUCTCREATOR-64, PRODUCTCREATOR-76, catalog.usage.record): the tokens an agent reports for a run on a
 * change are kept in `<catalog root>/usage/<change id>.yml` next to `changes/`, and summed by feature, change, ticket,
 * role and model. The file is not part of the change: saving a record touches neither the change file nor its lifecycle,
 * and the records are not in the brief, the spec or the agent bundle.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { FunctionStorage as CatalogStorage } from '../storage';
import type { Change } from '../types';
import { writeFileAtomic } from '../repository/atomic';
import { isoNow } from '../repository/dates';
import { compareEn } from '../utils/sort';

export const USAGE_DIR = 'usage';
export const USAGE_ROLES = ['planner', 'implementer', 'reviewer', 'other'] as const;
export const USAGE_SOURCES = ['notification', 'transcript', 'hook', 'api', 'manual'] as const;
export const USAGE_PARTS = ['input', 'output', 'cache_read', 'cache_write'] as const;
/** Bytes of the run (PRODUCTCREATOR-64): sent_bytes is what was handed to the agent (the task and the files), received_bytes its report */
export const USAGE_BYTES = ['sent_bytes', 'received_bytes'] as const;
export type UsageRole = (typeof USAGE_ROLES)[number];
export type UsageSource = (typeof USAGE_SOURCES)[number];
type Part = (typeof USAGE_PARTS)[number];
type Bytes = (typeof USAGE_BYTES)[number];

/** One model of a run (or an attributable total without model breakdown): the stored record (the object token_usage) */
export interface UsageRecord {
  change: string;
  features: string[];
  role: UsageRole;
  agent: string;
  /** Model id; empty when only a total is attributable and the model breakdown is unknown */
  model: string;
  run: string;
  /** Tokens of this model or of the run when no model breakdown is known; omitted when the model is known but no count was reported */
  total?: number;
  input?: number;
  output?: number;
  cache_read?: number;
  cache_write?: number;
  sent_bytes?: number;
  received_bytes?: number;
  source: UsageSource;
  recorded: string;
}

export interface UsageFile {
  change: string;
  records: UsageRecord[];
}

/** A record that is refused: `field` names what is wrong */
export interface UsageError {
  field: string;
  message: string;
}

const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** The record as an agent sends it, checked against the change it names; `recorded` is set by the caller */
export function parseUsage(body: unknown, change: Change | null): { record: Omit<UsageRecord, 'recorded'> } | { error: UsageError } {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const fail = (field: string, message: string) => ({ error: { field, message } });
  if (!isText(raw.change)) return fail('change', 'change is required: the id of the change the run worked on');
  if (!change) return fail('change', `change "${raw.change}" does not exist`);
  let features: string[] = [];
  if (raw.features !== undefined) {
    if (!Array.isArray(raw.features) || raw.features.some((f) => !isText(f))) return fail('features', 'features must be a list of feature ids');
    features = [...new Set(raw.features as string[])];
    const own = new Set(change.entries.filter((e) => e.kind === 'feature').map((e) => e.id));
    const outside = features.filter((f) => !own.has(f));
    if (outside.length) return fail('features', `not features of change "${change.change}": ${outside.join(', ')}`);
  }
  if (typeof raw.role !== 'string' || !(USAGE_ROLES as readonly string[]).includes(raw.role)) return fail('role', `role must be one of ${USAGE_ROLES.join(', ')}`);
  if (!isText(raw.agent)) return fail('agent', 'agent is required: the client that ran the model');
  const modelGiven = raw.model !== undefined && raw.model !== null;
  const modelTrimmed = modelGiven && typeof raw.model === 'string' ? raw.model.trim() : '';
  const hasModel = modelTrimmed !== '';
  const hasTotal = raw.total !== undefined && raw.total !== null;
  if (modelGiven && typeof raw.model !== 'string') return fail('model', 'model must be a string when given');
  if (hasTotal && !isCount(raw.total)) return fail('total', 'total must be a whole number of tokens, 0 or more');
  if (!hasModel && !hasTotal) return fail('model', 'at least one of model (non-empty) or total is required');
  if (typeof raw.run !== 'string' || !RUN_ID.test(raw.run)) return fail('run', 'run must be 1 to 64 characters: A-Z, a-z, 0-9, _ and -');
  const parts: Partial<Record<Part, number>> = {};
  if (hasTotal) {
    for (const part of USAGE_PARTS) {
      const v = raw[part];
      if (v === undefined || v === null) continue;
      if (!isCount(v)) return fail(part, `${part} must be a whole number of tokens, 0 or more`);
      parts[part] = v;
    }
  } else {
    for (const part of USAGE_PARTS) {
      if (raw[part] !== undefined && raw[part] !== null) return fail(part, `${part} is only allowed when total is given`);
    }
  }
  const bytes: Partial<Record<Bytes, number>> = {};
  for (const field of USAGE_BYTES) {
    const v = raw[field];
    if (v === undefined || v === null) continue;
    if (!isCount(v)) return fail(field, `${field} must be a whole number of bytes, 0 or more`);
    bytes[field] = v;
  }
  const source = raw.source ?? 'api';
  if (typeof source !== 'string' || !(USAGE_SOURCES as readonly string[]).includes(source)) return fail('source', `source must be one of ${USAGE_SOURCES.join(', ')}`);
  const record: Omit<UsageRecord, 'recorded'> = {
    change: change.change,
    features,
    role: raw.role as UsageRole,
    agent: raw.agent.trim(),
    model: hasModel ? modelTrimmed : '',
    run: raw.run,
    ...parts,
    ...bytes,
    source: source as UsageSource,
  };
  if (hasTotal) record.total = raw.total as number;
  return { record };
}

/** The usage file of a change, in the catalog folder its change file is in */
export const usageFile = (root: string, change: string): string => path.join(root, USAGE_DIR, `${change}.yml`);

export function readUsage(root: string, change: string): UsageRecord[] {
  const file = usageFile(root, change);
  if (!fs.existsSync(file)) return [];
  const data = yaml.load(fs.readFileSync(file, 'utf-8')) as Partial<UsageFile> | null;
  return Array.isArray(data?.records) ? data.records : [];
}

const byTime = (a: UsageRecord, b: UsageRecord) =>
  compareEn(a.recorded, b.recorded) || compareEn(a.run, b.run) || compareEn(a.model, b.model);

export type SaveUsageResult = { status: 200; body: { ok: true; record: UsageRecord; file: string; records: number } } | { status: number; body: { error: string; field?: string } };

/** Saves a record: a record of the same change, run and model replaces the earlier one; the other files are not touched.
 * The lookup happens in the given project (PRODUCTCREATOR-83); without one, an id of one project only is found. */
export function saveUsage(storage: CatalogStorage, body: unknown, now: Date = new Date(), project?: string): SaveUsageResult {
  const id = typeof (body as { change?: unknown } | null)?.change === 'string' ? (body as { change: string }).change : '';
  const change = id ? storage.getChangeById(id, project) : null;
  const parsed = parseUsage(body, change);
  if ('error' in parsed) return { status: 400, body: { error: `${parsed.error.field}: ${parsed.error.message}`, field: parsed.error.field } };
  const root = storage.getChangeRoot(parsed.record.change, project);
  if (!root) return { status: 400, body: { error: `change: change "${parsed.record.change}" has no catalog folder`, field: 'change' } };
  const record: UsageRecord = { ...parsed.record, recorded: isoNow(now) };
  const records = [...readUsage(root, record.change).filter((r) => !(r.run === record.run && r.model === record.model)), record].sort(byTime);
  const file = usageFile(root, record.change);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, yaml.dump({ change: record.change, records } satisfies UsageFile, { lineWidth: -1, noRefs: true }));
  return { status: 200, body: { ok: true, record, file, records: records.length } };
}

/** Sum of tokens: `total` and the parts as reported; a part nobody reported is null, never 0; `total` is null when no record had a count */
export interface UsageSum {
  /** Unique run ids in the summed records (PRODUCTCREATOR-76) */
  runs: number;
  total: number | null;
  input: number | null;
  output: number | null;
  cache_read: number | null;
  cache_write: number | null;
  /** Bytes sent to the agents and received from them; null when no record carries them, never 0 */
  sent_bytes: number | null;
  received_bytes: number | null;
}

export function sumUsage(records: UsageRecord[]): UsageSum | null {
  if (!records.length) return null;
  const runs = new Set(records.map((r) => r.run));
  let total: number | null = null;
  const sum: UsageSum = { runs: runs.size, total: null, input: null, output: null, cache_read: null, cache_write: null, sent_bytes: null, received_bytes: null };
  for (const r of records) {
    if (r.total !== undefined) total = (total ?? 0) + r.total;
    for (const part of USAGE_PARTS) if (r[part] !== undefined) sum[part] = (sum[part] ?? 0) + (r[part] as number);
    for (const field of USAGE_BYTES) if (r[field] !== undefined) sum[field] = (sum[field] ?? 0) + (r[field] as number);
  }
  sum.total = total;
  return sum;
}

export interface UsageRoleBreakdown {
  role: string;
  usage: UsageSum;
  models: { model: string; usage: UsageSum }[];
}

export interface UsageTotals {
  /** Every change; `usage` is null for one without records (shown as no data, never 0) */
  changes: { change: string; name: string; lifecycle: string; tickets: string[]; usage: UsageSum | null; roles: UsageRoleBreakdown[] }[];
  /** A change with several tickets counts for each of them */
  tickets: { ticket: string; usage: UsageSum }[];
  roles: { role: string; usage: UsageSum }[];
  models: { model: string; usage: UsageSum }[];
  /** exact: records naming only this feature, or none in a change whose only feature entry it is; shared: the other records of a change with this feature (several features named, or none in a change with several) */
  features: { feature: string; exact: UsageSum | null; shared: UsageSum | null }[];
}

function groupBy<T extends string>(records: UsageRecord[], key: (r: UsageRecord) => T[]): { key: T; usage: UsageSum }[] {
  const groups = new Map<T, UsageRecord[]>();
  for (const r of records) for (const k of key(r)) groups.set(k, [...(groups.get(k) ?? []), r]);
  return [...groups.entries()]
    .map(([k, rs]) => ({ key: k, usage: sumUsage(rs) as UsageSum }))
    .sort((a, b) => (b.usage.total ?? 0) - (a.usage.total ?? 0) || compareEn(a.key, b.key));
}

function roleBreakdown(records: UsageRecord[]): UsageRoleBreakdown[] {
  const byRole = new Map<string, UsageRecord[]>();
  for (const r of records) byRole.set(r.role, [...(byRole.get(r.role) ?? []), r]);
  return [...byRole.entries()]
    .map(([role, rs]) => ({
      role,
      usage: sumUsage(rs) as UsageSum,
      models: groupBy(rs, (r) => [r.model]).map(({ key, usage }) => ({ model: key, usage })),
    }))
    .sort((a, b) => (b.usage.total ?? 0) - (a.usage.total ?? 0) || compareEn(a.role, b.role));
}

/** The totals of the records of `changes` (all, or the one named) of one project (PRODUCTCREATOR-83) */
export function usageTotals(storage: CatalogStorage, only?: string, project?: string): UsageTotals {
  const changes = storage.getAllChanges(project).filter((c) => !only || c.change === only).sort((a, b) => compareEn(a.change, b.change));
  const all: UsageRecord[] = [];
  const rows: UsageTotals['changes'] = [];
  const featuresOf = new Map<string, Set<string>>();
  for (const c of changes) {
    const root = storage.getChangeRoot(c.change, project);
    const records = root ? readUsage(root, c.change) : [];
    all.push(...records);
    featuresOf.set(c.change, new Set(c.entries.filter((e) => e.kind === 'feature').map((e) => e.id)));
    rows.push({ change: c.change, name: c.name, lifecycle: c.lifecycle, tickets: c.tickets ?? [], usage: sumUsage(records), roles: roleBreakdown(records) });
  }
  const ticketsOf = new Map(changes.map((c) => [c.change, c.tickets ?? []]));
  const exact = new Map<string, UsageRecord[]>();
  const shared = new Map<string, UsageRecord[]>();
  for (const r of all) {
    const own = [...(featuresOf.get(r.change) ?? [])];
    // a record naming no feature of a change with one feature entry is exact for that feature
    const names = r.features.length === 0 && own.length === 1 ? own : r.features;
    const into = names.length === 1 ? exact : shared;
    const named = names.length === 1 ? names : own;
    for (const f of named) into.set(f, [...(into.get(f) ?? []), r]);
  }
  const featureIds = [...new Set([...exact.keys(), ...shared.keys()])];
  const features = featureIds
    .map((feature) => ({ feature, exact: sumUsage(exact.get(feature) ?? []), shared: sumUsage(shared.get(feature) ?? []) }))
    .sort((a, b) => (b.exact?.total ?? 0) + (b.shared?.total ?? 0) - ((a.exact?.total ?? 0) + (a.shared?.total ?? 0)) || compareEn(a.feature, b.feature));
  return {
    changes: rows,
    tickets: groupBy(all, (r) => ticketsOf.get(r.change) ?? []).map(({ key, usage }) => ({ ticket: key, usage })),
    roles: groupBy(all, (r) => [r.role]).map(({ key, usage }) => ({ role: key, usage })),
    models: groupBy(all, (r) => [r.model]).map(({ key, usage }) => ({ model: key, usage })),
    features,
  };
}