import type { TrackerConfig } from '../project/model';
import { compareEn } from '../utils/sort';

/**
 * The tracker of a project (PRODUCTCREATOR-40, tracker.ticket.check): what product-creator.yml may hold under `tracker`.
 * The settings say where the server is and where the token comes from; they never hold a token.
 */

/** Trackers there is a provider for */
export const TRACKER_KINDS = ['youtrack'] as const;
export type TrackerKind = (typeof TRACKER_KINDS)[number];

export const isTrackerKind = (kind: unknown): kind is TrackerKind => typeof kind === 'string' && (TRACKER_KINDS as readonly string[]).includes(kind);

/** The issue codes of the check */
export const TRACKER_CODES = ['unknown_ticket', 'ticket_resolved', 'tracker_unavailable'] as const;
export type TrackerCode = (typeof TRACKER_CODES)[number];
export const isTrackerCode = (code: string): code is TrackerCode => (TRACKER_CODES as readonly string[]).includes(code);

/** Names of keys that would hold a secret: refused wherever they stand in the settings */
const SECRET_KEY = /(^|_)(token|secret|password|passwd|apikey|api_key|credential|credentials)$/i;
/** Keys the section knows */
const KNOWN = new Set(['kind', 'url', 'issueUrl', 'project', 'vault', 'token_env']);
const VAULT_KNOWN = new Set(['address', 'path', 'field']);

const supported = () => [...TRACKER_KINDS].sort(compareEn).join(', ');
export const unsupportedKind = (kind: string): string => `tracker.kind "${kind}" is not supported; supported kinds: ${supported()}`;

function secretKeys(value: unknown, at: string): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [...(SECRET_KEY.test(k) && k !== 'token_env' ? [`${at}.${k}`] : []), ...secretKeys(v, `${at}.${k}`)]);
}

/**
 * What is wrong with the tracker settings as someone sends them (the form, MCP, a patch), or undefined. Checked before the
 * settings are normalised, so that a token value is refused and not silently dropped. The value of a key is never in the message.
 */
export function trackerProblem(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) return 'tracker must be an object';
  const r = raw as Record<string, unknown>;
  const secrets = secretKeys(r, 'tracker');
  if (secrets.length) return `${secrets.join(', ')}: a token is never stored in product-creator.yml; give vault, token_env or type it in Settings → Tracker (it is kept in the app data folder)`;
  const unknown = Object.keys(r).filter((k) => !KNOWN.has(k));
  if (unknown.length) return `tracker: unknown setting ${unknown.map((k) => `"${k}"`).join(', ')}`;
  if (r.kind !== undefined && r.kind !== '' && !isTrackerKind(r.kind)) return unsupportedKind(String(r.kind));
  if (typeof r.vault === 'object' && r.vault !== null) {
    const bad = Object.keys(r.vault).filter((k) => !VAULT_KNOWN.has(k));
    if (bad.length) return `tracker.vault: unknown setting ${bad.map((k) => `"${k}"`).join(', ')}`;
  }
  if (r.kind && !(typeof r.url === 'string' && /^https?:\/\//.test(r.url.trim()))) return 'tracker.url must be the http(s) address of the tracker server when tracker.kind is set';
  if (typeof r.token_env === 'string' && r.token_env.trim() && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(r.token_env.trim())) return 'tracker.token_env must be the name of an environment variable, not a token';
  return undefined;
}

/** The settings the check can use: kind and server are set */
export const canCheck = (tracker: TrackerConfig | undefined): tracker is TrackerConfig & { kind: string; url: string } => Boolean(tracker?.kind && tracker.url);
