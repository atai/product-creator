import type { TrackerConfig } from '../project/model';
import { TrackerError, type QueryOptions, type TicketAnswer, type TrackerProvider } from './types';

/**
 * YouTrack provider of the tracker check (PRODUCTCREATOR-40, tracker.youtrack.query): GET <url>/api/issues with the query of the keys
 * and the fields idReadable and resolved; the token is a Bearer token. The reasons never hold the token.
 */
export const YOUTRACK_BATCH = 50;
export const YOUTRACK_TIMEOUT_MS = 10_000;
const KEY = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

const base = (config: TrackerConfig) => (config.url ?? '').trim().replace(/\/+$/, '');

async function get(config: TrackerConfig, token: string, query: string, top: number, options: QueryOptions): Promise<unknown> {
  const doFetch = options.fetch ?? fetch;
  const url = `${base(config)}/api/issues?${new URLSearchParams({ query, fields: 'idReadable,resolved', $top: String(top) }).toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? YOUTRACK_TIMEOUT_MS);
  try {
    const res = await doFetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: controller.signal });
    if (res.status === 401 || res.status === 403) throw new TrackerError('token refused');
    if (!res.ok) throw new TrackerError(`tracker answered with status ${res.status}`);
    return await res.json();
  } catch (error) {
    if (error instanceof TrackerError) throw error;
    // a network error, a timeout or an answer that is not JSON; the message of the error is not passed on
    throw new TrackerError('tracker unreachable');
  } finally {
    clearTimeout(timer);
  }
}

export const youtrackProvider: TrackerProvider = {
  kind: 'youtrack',
  batchSize: YOUTRACK_BATCH,
  isKey: (key) => KEY.test(key),
  async query(config, token, keys, options = {}): Promise<TicketAnswer> {
    const body = await get(config, token, `issue ID: ${keys.join(', ')}`, keys.length, options);
    if (!Array.isArray(body)) throw new TrackerError('tracker unreachable');
    const found = new Map<string, { resolved: boolean }>();
    for (const item of body as { idReadable?: unknown; resolved?: unknown }[]) {
      if (typeof item?.idReadable !== 'string') continue;
      found.set(item.idReadable.toUpperCase(), { resolved: item.resolved !== null && item.resolved !== undefined });
    }
    return { found };
  },
  async ping(config, token, options = {}) {
    await get(config, token, '', 1, options);
  },
};
