import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_FILE, type ProjectModel, type TrackerConfig } from '../project/model';
import { ENTRY_KINDS } from '../catalog/kinds';
import { entriesOf, idOf, type CatalogModel, type IssueKind, type ModelEntry, type ValidationIssue } from '../validation/model';
import { writeFileAtomic } from '../repository/atomic';
import { compareEn } from '../utils/sort';
import { canCheck } from './config';
export { isTrackerCode, TRACKER_CODES, type TrackerCode } from './config';
import { appDataDir, cacheFile } from './dataDir';
import { providerFor, TrackerError, type TrackerProvider } from './provider';
import { isToken, resolveToken } from './token';

/**
 * Ticket keys of the catalog are checked in the issue tracker of the project (PRODUCTCREATOR-40, tracker.ticket.check), on demand only:
 * POST /api/tracker/check, `lint --tracker`, the Problems page, the MCP tool check_tickets.
 *
 *   unknown_ticket       warning  a key of an entry or a change that the tracker does not have
 *   ticket_resolved      info     an approved (agreed) or draft entry whose keys are all resolved
 *   tracker_unavailable  info     the tracker cannot be reached, has no token or refuses it: this is the only issue then
 *
 * The answers of the tracker are kept for an hour in the app data folder (keys and their state only, never a token).
 */
export const CACHE_TTL_MS = 60 * 60 * 1000;

export interface CheckOptions {
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  now?: () => number;
  /** Providers by kind (tests give a fake one) */
  providers?: Record<string, TrackerProvider>;
  timeoutMs?: number;
  /** Ask the tracker again, whatever the kept answers say */
  refresh?: boolean;
}

type State = 'open' | 'resolved' | 'missing';
interface CacheFile {
  version: 1;
  /** Kind, server and project the answers are from: other settings, other answers */
  scope: string;
  keys: Record<string, { state: State; at: number }>;
}

const scopeOf = (t: TrackerConfig) => `${t.kind}|${(t.url ?? '').replace(/\/+$/, '')}`;

function readCache(file: string, scope: string): CacheFile {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8')) as CacheFile;
    if (c.version === 1 && c.scope === scope && typeof c.keys === 'object' && c.keys) return c;
  } catch {
    /* none or unreadable: asked again */
  }
  return { version: 1, scope, keys: {} };
}

interface Owner {
  kind: IssueKind;
  id: string;
  tickets: string[];
  lifecycle?: string;
  entry: ModelEntry<unknown>;
  isChange: boolean;
}

/** The entries and changes of the project that name tickets */
function owners(project: ProjectModel, model: CatalogModel): Owner[] {
  const inside = (e: ModelEntry<unknown>) => Boolean(e.file) && path.resolve(e.file as string).startsWith(project.root + path.sep);
  const out: Owner[] = [];
  const add = (kind: IssueKind, entry: ModelEntry<unknown>, id: string, isChange: boolean) => {
    const data = entry.data as { tickets?: unknown; lifecycle?: unknown };
    const tickets = Array.isArray(data.tickets) ? data.tickets.filter((t): t is string => typeof t === 'string' && t.trim() !== '').map((t) => t.trim()) : [];
    if (tickets.length && inside(entry)) out.push({ kind, id, tickets, lifecycle: typeof data.lifecycle === 'string' ? data.lifecycle : undefined, entry, isChange });
  };
  for (const kind of ENTRY_KINDS) for (const e of entriesOf(model, kind)) add(kind, e, idOf(kind, e.data), false);
  for (const c of model.changes ?? []) add('change', c, c.data.change, true);
  return out;
}

const unavailable = (project: ProjectModel, reason: string): ValidationIssue => ({
  severity: 'info',
  code: 'tracker_unavailable',
  kind: 'project',
  id: project.slug,
  message: `The tickets were not checked: ${reason}`,
  file: path.join(project.root, PROJECT_FILE),
});

/**
 * The tracker issues of a project. The keys the provider cannot look up (a GitHub `#12`) and, with `tracker.project`, the keys of other
 * projects are not checked. Failing for any reason gives the one issue tracker_unavailable and no ticket issue.
 */
export async function checkTickets(project: ProjectModel, model: CatalogModel, options: CheckOptions = {}): Promise<ValidationIssue[]> {
  const tracker = project.tracker;
  if (!canCheck(tracker)) return [unavailable(project, 'no tracker is set for the project (tracker.kind and tracker.url in product-creator.yml, or Settings → Tracker)')];
  let provider: TrackerProvider;
  try {
    provider = providerFor(tracker.kind, options.providers);
  } catch (error) {
    return [unavailable(project, error instanceof Error ? error.message : String(error))];
  }
  const now = options.now ?? Date.now;
  const prefix = tracker.project ? `${tracker.project.toUpperCase()}-` : '';
  const checked = (key: string) => provider.isKey(key) && (!prefix || key.toUpperCase().startsWith(prefix));
  const all = owners(project, model);
  const keys = [...new Set(all.flatMap((o) => o.tickets.filter(checked).map((k) => k.toUpperCase())))].sort(compareEn);
  const file = cacheFile(project.id, options.dataDir ?? appDataDir(options.env));
  const cache = readCache(file, scopeOf(tracker));
  const fresh = (key: string) => !options.refresh && cache.keys[key] !== undefined && now() - cache.keys[key].at < CACHE_TTL_MS;
  const ask = keys.filter((k) => !fresh(k));
  if (ask.length) {
    const found = await tokenAndAsk(project, tracker, provider, ask, options);
    if (!Array.isArray(found)) {
      for (const [key, state] of found) cache.keys[key] = { state, at: now() };
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        writeFileAtomic(file, `${JSON.stringify(cache)}\n`);
      } catch {
        /* the answers are only not kept */
      }
    } else return found;
  }
  const state = (key: string): State | undefined => cache.keys[key.toUpperCase()]?.state;
  const issues: ValidationIssue[] = [];
  for (const o of all) {
    const base = { kind: o.kind, id: o.id, file: o.entry.file, component: o.entry.component };
    o.tickets.forEach((t, i) => {
      if (checked(t) && state(t) === 'missing') {
        issues.push({ severity: 'warning', code: 'unknown_ticket', ...base, field: `tickets[${i}]`, message: `The ticket ${t} is not in the tracker (${tracker.kind}, ${tracker.url})` });
      }
    });
    if (!o.isChange && (o.lifecycle === 'approved' || o.lifecycle === 'draft') && o.tickets.every((t) => checked(t) && state(t) === 'resolved')) {
      issues.push({ severity: 'info', code: 'ticket_resolved', ...base, field: 'tickets', message: `All tickets of this ${o.lifecycle} ${o.kind.replace('_', ' ')} are resolved in the tracker (${o.tickets.join(', ')}): is it implemented?` });
    }
  }
  return issues;
}

/** The state of each key from the tracker, or the one issue tracker_unavailable */
async function tokenAndAsk(project: ProjectModel, tracker: TrackerConfig, provider: TrackerProvider, keys: string[], options: CheckOptions): Promise<Map<string, State> | ValidationIssue[]> {
  const token = await resolveToken(tracker, project.id, { dataDir: options.dataDir, env: options.env, fetch: options.fetch, timeoutMs: options.timeoutMs });
  if (!isToken(token)) return [unavailable(project, token.reason)];
  const states = new Map<string, State>();
  try {
    for (let i = 0; i < keys.length; i += provider.batchSize) {
      const batch = keys.slice(i, i + provider.batchSize);
      const answer = await provider.query(tracker, token.token, batch, { fetch: options.fetch, timeoutMs: options.timeoutMs });
      const found = new Map([...answer.found].map(([k, v]) => [k.toUpperCase(), v]));
      for (const key of batch) states.set(key, found.has(key) ? ((found.get(key) as { resolved: boolean }).resolved ? 'resolved' : 'open') : 'missing');
    }
  } catch (error) {
    return [unavailable(project, error instanceof TrackerError ? error.reason : 'tracker unreachable')];
  }
  return states;
}

/** Connection of Settings → Tracker: is the server there, does it take the token, and where the token comes from */
export async function checkConnection(project: ProjectModel, options: CheckOptions = {}): Promise<{ ok: boolean; message: string; source?: string }> {
  const tracker = project.tracker;
  if (!canCheck(tracker)) return { ok: false, message: 'no tracker is set (kind and server)' };
  let provider: TrackerProvider;
  try {
    provider = providerFor(tracker.kind, options.providers);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  const token = await resolveToken(tracker, project.id, { dataDir: options.dataDir, env: options.env, fetch: options.fetch, timeoutMs: options.timeoutMs });
  if (!isToken(token)) return { ok: false, message: token.reason };
  try {
    await provider.ping(tracker, token.token, { fetch: options.fetch, timeoutMs: options.timeoutMs });
    return { ok: true, message: `${tracker.kind} at ${tracker.url} answers and takes the token`, source: token.source };
  } catch (error) {
    return { ok: false, message: error instanceof TrackerError ? error.reason : 'tracker unreachable', source: token.source };
  }
}
