/**
 * Sizes and limits of work packages and of the files of the agent bundle (PRODUCTCREATOR-19-gate, spec.size.check).
 *
 * Pure (no Node modules): the app reads the limits and the report in the project form and on the change page.
 *
 * Every limit has `warn` and `block`. Up to warn is go; above warn is warn; above block is no-go; the worst part
 * decides. Sizes are UTF-8 bytes of compact JSON. Nothing is ever cut to fit: a part above its limit is named, with
 * what to split. An invalid limit in `product-creator.yml` is no-go and is named; the default is never used in its
 * place. Only people change the limits (the project form); MCP cannot.
 */
import { DIFF_SKIP } from '../change/diff';

export const LIMIT_NAMES = ['package', 'feature', 'business_object', 'workflow', 'stream', 'item', 'criteria', 'chunk', 'manifest'] as const;
export type LimitName = (typeof LIMIT_NAMES)[number];

export interface Limit {
  warn: number;
  block: number;
}

/** Defaults, warn / block. Wide on purpose: a gate an agent can open is not a gate, and only people change it */
export const DEFAULT_LIMITS: Readonly<Record<LimitName, Readonly<Limit>>> = {
  package: { warn: 30_000, block: 200_000 },
  feature: { warn: 8_000, block: 40_000 },
  business_object: { warn: 4_000, block: 20_000 },
  workflow: { warn: 4_000, block: 20_000 },
  stream: { warn: 8_000, block: 40_000 },
  item: { warn: 800, block: 4_000 },
  criteria: { warn: 30, block: 200 },
  chunk: { warn: 16_000, block: 64_000 },
  manifest: { warn: 64_000, block: 200_000 },
};

/** What a limit measures: bytes of compact JSON, or a count */
export const LIMIT_UNIT: Readonly<Record<LimitName, 'bytes' | 'criteria'>> = {
  package: 'bytes', feature: 'bytes', business_object: 'bytes', workflow: 'bytes', stream: 'bytes', item: 'bytes', criteria: 'criteria', chunk: 'bytes', manifest: 'bytes',
};

/** What is wrong with a value of `limits`: the interface says it in its own language */
export type InvalidCode = 'not_object' | 'unknown_limit' | 'unknown_value' | 'not_whole' | 'order';

/** The key of the interface text of a code (apps/desktop i18n: size.invalid.<code>) */
export const invalidKey = (code: InvalidCode) => `size.invalid.${code}` as const;

export interface InvalidLimit {
  code: InvalidCode;
  /** Where in `limits`: `package.warn`, `feature`, `pakage` or `limits` itself */
  path: string;
  /** The value as it is in the file */
  value: unknown;
  problem: string;
}

export interface ResolvedLimits {
  /** The value in use for every limit; the default where nothing is set. Not to be used while `invalid` is not empty */
  limits: Record<LimitName, Limit>;
  /** Paths of the values set in the file and valid: `package.warn` */
  overridden: string[];
  invalid: InvalidLimit[];
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLimitValue = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** Reads the `limits` of product-creator.yml (anything the file holds): partial overrides, every invalid value named */
export function resolveLimits(raw: unknown): ResolvedLimits {
  const limits = Object.fromEntries(LIMIT_NAMES.map((n) => [n, { ...DEFAULT_LIMITS[n] }])) as Record<LimitName, Limit>;
  const overridden: string[] = [];
  const invalid: InvalidLimit[] = [];
  if (raw === undefined) return { limits, overridden, invalid };
  if (!isPlainObject(raw)) {
    invalid.push({ code: 'not_object', path: 'limits', value: raw, problem: 'limits must be a list of limits by name, each with warn and block' });
    return { limits, overridden, invalid };
  }
  for (const [name, value] of Object.entries(raw)) {
    if (!(LIMIT_NAMES as readonly string[]).includes(name)) {
      invalid.push({ code: 'unknown_limit', path: name, value, problem: `${name} is not a limit; the limits are ${LIMIT_NAMES.join(', ')}` });
      continue;
    }
    const known = name as LimitName;
    if (!isPlainObject(value)) {
      invalid.push({ code: 'not_object', path: name, value, problem: `${name} must have warn and block, not a single value` });
      continue;
    }
    const parsed: Partial<Limit> = {};
    let bad = false;
    for (const [part, v] of Object.entries(value)) {
      if (part !== 'warn' && part !== 'block') {
        invalid.push({ code: 'unknown_value', path: `${name}.${part}`, value: v, problem: `${part} is not a value of a limit; use warn and block` });
        bad = true;
      } else if (!isLimitValue(v)) {
        invalid.push({ code: 'not_whole', path: `${name}.${part}`, value: v, problem: 'must be a positive whole number' });
        bad = true;
      } else {
        parsed[part] = v;
      }
    }
    const warn = parsed.warn ?? DEFAULT_LIMITS[known].warn;
    const block = parsed.block ?? DEFAULT_LIMITS[known].block;
    if (!bad && warn > block) {
      invalid.push({ code: 'order', path: name, value, problem: `warn ${warn} is above block ${block}` });
      continue;
    }
    // what is valid is in use even when the other part is not (the report is no-go while anything is invalid)
    if (parsed.warn !== undefined) {
      limits[known].warn = parsed.warn;
      overridden.push(`${name}.warn`);
    }
    if (parsed.block !== undefined) {
      limits[known].block = parsed.block;
      overridden.push(`${name}.block`);
    }
  }
  return { limits, overridden, invalid };
}

/** The limits as get_project and the form show them: the value in use, or null where the value is invalid */
export function limitsView(resolved: ResolvedLimits): { inUse: Record<LimitName, { warn: number | null; block: number | null }>; overridden: string[]; invalid: InvalidLimit[] } {
  const bad = new Set(resolved.invalid.map((i) => i.path));
  const inUse = Object.fromEntries(
    LIMIT_NAMES.map((n) => {
      const whole = bad.has(n) || bad.has('limits');
      return [n, { warn: whole || bad.has(`${n}.warn`) ? null : resolved.limits[n].warn, block: whole || bad.has(`${n}.block`) ? null : resolved.limits[n].block }];
    })
  ) as Record<LimitName, { warn: number | null; block: number | null }>;
  return { inUse, overridden: resolved.overridden, invalid: resolved.invalid };
}

/** The error text of a limits value that cannot be saved, or undefined */
export function limitsProblem(raw: unknown): string | undefined {
  const { invalid } = resolveLimits(raw);
  return invalid.length ? `limits: ${invalid.map((i) => `${i.path}: ${i.problem}`).join('; ')}` : undefined;
}

// ---------------------------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------------------------

const encoder = new TextEncoder();
/** UTF-8 bytes of the compact JSON of a value */
export const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;

export type Verdict = 'go' | 'warn' | 'no-go';
export type PartKind = 'package' | 'entry' | 'item' | 'criteria';

/** A part over a limit */
export interface SizePart {
  part: PartKind;
  /** The limit that applies */
  limit: LimitName;
  /** What it is: `package`, `feature spec.size.check`, `feature spec.size.check, requirements R3`, `criteria` */
  what: string;
  size: number;
  unit: 'bytes' | 'criteria';
  warn: number;
  block: number;
  level: 'warn' | 'no-go';
  /** What to split */
  advice: string;
}

export interface SizeReport {
  verdict: Verdict;
  /** Size of the package: compact JSON, without this report */
  bytes: number;
  /** Number of criteria to verify */
  criteria: number;
  /** Every part over a limit, in the order package, entries, items, criteria */
  parts: SizePart[];
  /** The package could not be built whole: always no-go */
  incomplete?: { entry: string; field: string; detail: string };
  /** Values of `limits` that are not valid: always no-go, and nothing is measured against them */
  invalid?: InvalidLimit[];
  /**
   * A feature that a live change (draft or approved) proposes is no-go while that change is: the package of the
   * feature would hand over the planned text of the blocked change. The reports of those changes, no-go ones only.
   */
  blockedBy?: { change: string; size: SizeReport }[];
}

/** An entry as planned: the whole proposed version (nothing for a removal) */
export interface PlannedEntry {
  kind: string;
  id: string;
  data: Record<string, unknown> | null;
}

export interface MeasureInput {
  /** Size of the package text without the report */
  bytes: number;
  entries: PlannedEntry[];
  /** Criteria to verify (the checklist of the package) */
  criteria: number;
  incomplete?: SizeReport['incomplete'];
}

const ENTRY_LIMIT: Record<string, LimitName | undefined> = { feature: 'feature', business_object: 'business_object', workflow: 'workflow', stream: 'stream' };

const ADVICE: Record<PartKind, (p: { what: string; limit: LimitName }) => string> = {
  package: () => 'Split the change into smaller changes, each with fewer entries',
  entry: ({ what }) => `Split ${what} into smaller entries, or move parts of it into entries of their own`,
  item: ({ what }) => `Shorten ${what}, or split it into several items`,
  criteria: () => 'Split the change: fewer acceptance criteria to verify in one change',
};

/** The items with an id or a name inside an entry (requirements, criteria, decisions, stages, fields, …), at any depth */
function itemsOf(value: unknown, where: string, out: { what: string; value: unknown }[], root = false): void {
  if (Array.isArray(value)) {
    value.forEach((v) => itemsOf(v, where, out));
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  const rec = value as Record<string, unknown>;
  const key = typeof rec.id === 'string' ? rec.id : typeof rec.name === 'string' ? rec.name : undefined;
  if (!root && key !== undefined) out.push({ what: `${where} ${key}`, value });
  const here = !root && key !== undefined ? `${where} ${key}` : where;
  for (const [field, v] of Object.entries(rec)) {
    if (root && DIFF_SKIP.has(field)) continue;
    itemsOf(v, `${here}, ${field}`, out);
  }
}

/** The size of a planned entry, whole, without translations and storage dates */
export const entryBytes = (data: Record<string, unknown>): number => jsonBytes(Object.fromEntries(Object.entries(data).filter(([k]) => !DIFF_SKIP.has(k))));

const levelOf = (size: number, limit: Limit): 'warn' | 'no-go' | undefined => (size > limit.block ? 'no-go' : size > limit.warn ? 'warn' : undefined);

/** The report of a package: the verdict and every part over a limit */
export function sizeReport(resolved: ResolvedLimits, input: MeasureInput): SizeReport {
  const report: SizeReport = { verdict: 'go', bytes: input.bytes, criteria: input.criteria, parts: [] };
  if (resolved.invalid.length) {
    report.invalid = resolved.invalid;
    report.verdict = 'no-go';
  }
  if (input.incomplete) {
    report.incomplete = input.incomplete;
    report.verdict = 'no-go';
  }
  // nothing is measured against a value that is not valid, and nothing without a package
  if (resolved.invalid.length || input.incomplete) return report;
  const add = (part: PartKind, limit: LimitName, what: string, size: number) => {
    const level = levelOf(size, resolved.limits[limit]);
    if (!level) return;
    report.parts.push({ part, limit, what, size, unit: LIMIT_UNIT[limit], ...resolved.limits[limit], level, advice: ADVICE[part]({ what, limit }) });
  };
  add('package', 'package', 'package', input.bytes);
  for (const e of input.entries) {
    if (!e.data) continue;
    const limit = ENTRY_LIMIT[e.kind];
    const label = `${e.kind} ${e.id}`;
    if (limit) add('entry', limit, label, entryBytes(e.data));
    const items: { what: string; value: unknown }[] = [];
    itemsOf(e.data, label, items, true);
    for (const item of items) add('item', 'item', item.what, jsonBytes(item.value));
  }
  add('criteria', 'criteria', 'criteria', input.criteria);
  report.verdict = report.parts.some((p) => p.level === 'no-go') ? 'no-go' : report.parts.length ? 'warn' : 'go';
  return report;
}

/** The size of a bundle file against a limit: the level, or undefined when it is within warn */
export function fileLevel(bytes: number, limit: Limit): 'warn' | 'no-go' | undefined {
  return levelOf(bytes, limit);
}

/** One line of text for people and agents: what is over, its size, the limit, what to split */
export function describeReport(report: SizeReport): string {
  const lines: string[] = [];
  for (const b of report.blockedBy ?? []) lines.push(`proposed by change ${b.change}, whose work cannot be handed over:\n${describeReport(b.size).replace(/^/gm, '  ')}`);
  for (const i of report.invalid ?? []) lines.push(`limits.${i.path} is not valid (${JSON.stringify(i.value)}): ${i.problem}`);
  if (report.incomplete) lines.push(`the package is incomplete: ${report.incomplete.entry}, field ${report.incomplete.field}: ${report.incomplete.detail}`);
  for (const p of report.parts) lines.push(`${p.what}: ${p.size} ${p.unit === 'bytes' ? 'bytes' : 'criteria'} is above ${p.level === 'no-go' ? `block ${p.block}` : `warn ${p.warn}`} (${p.limit}). ${p.advice}`);
  return lines.join('\n');
}
