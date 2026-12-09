import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProject, readProject, updateProject, type ProjectModel, type TrackerConfig } from '../src/project/model';
import { checkConnection, checkTickets, CACHE_TTL_MS } from '../src/tracker/check';
import { trackerProblem } from '../src/tracker/config';
import { cacheFile, tokenFile } from '../src/tracker/dataDir';
import { providerFor } from '../src/tracker/provider';
import { resolveToken, saveToken } from '../src/tracker/token';
import type { TrackerProvider } from '../src/tracker/types';
import type { Change, Feature } from '../src/types';
import type { CatalogModel } from '../src/validation/model';
import { closedPortUrl, startFakeVault, startFakeYoutrack } from './fakeYoutrack';

const SECRET = 'tok-very-secret-4711';
let dir: string;
let data: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-tracker-'));
  data = path.join(dir, 'appdata');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const project = (tracker?: Partial<TrackerConfig>): ProjectModel => ({ id: 'p1', slug: 'demo', name: 'Demo', catalogRoot: 'docs/product', root: dir, components: [], tracker: tracker ? { issueUrl: 'https://x/issue/{id}', kind: 'youtrack', url: 'https://x', ...tracker } : undefined });
const feature = (id: string, tickets: string[], lifecycle: Feature['lifecycle'] = 'implemented'): Feature => {
  const [bounded_context, entity, action] = id.split('.');
  return { id, name: id, bounded_context, entity, action, owner: 'team', lifecycle, tickets };
};
const catalog = (features: Feature[], changes: Change[] = []): CatalogModel => ({
  features: features.map((data) => ({ data, file: path.join(dir, 'docs/product/features', `${data.id}.yml`) })),
  workflows: [],
  objects: [],
  changes: changes.map((data) => ({ data, file: path.join(dir, 'docs/product/changes', `${data.change}.yml`) })),
});

/** A provider that answers from a table and counts its calls */
function fakeProvider(known: Record<string, boolean>, batchSize = 50) {
  const calls: string[][] = [];
  const tokens: string[] = [];
  const provider: TrackerProvider = {
    kind: 'fake',
    batchSize,
    isKey: (k) => /^[A-Z]+-\d+$/.test(k),
    async query(_c, token, keys) {
      calls.push(keys);
      tokens.push(token);
      return { found: new Map(keys.filter((k) => k in known).map((k) => [k, { resolved: known[k] }])) };
    },
    async ping() {},
  };
  return { provider, calls, tokens };
}
const env = (extra: Record<string, string> = {}) => ({ PC_TOKEN: SECRET, ...extra }) as NodeJS.ProcessEnv;
const run = (p: ProjectModel, m: CatalogModel, extra: Parameters<typeof checkTickets>[2] = {}) => checkTickets(p, m, { dataDir: data, env: env(), ...extra });

describe('ticket check with a fake provider (tracker.ticket.check A1)', () => {
  it('an existing open key gives no issue, a missing one unknown_ticket, a resolved one of an implemented entry none', async () => {
    const { provider } = fakeProvider({ 'PC-1': false, 'PC-2': true });
    const m = catalog([feature('a.b.one', ['PC-1']), feature('a.b.two', ['PC-2']), feature('a.b.three', ['PC-3'])]);
    const issues = await run(project({ kind: 'fake', token_env: 'PC_TOKEN' }), m, { providers: { fake: provider } });
    expect(issues.map((i) => [i.code, i.id, i.field])).toEqual([['unknown_ticket', 'a.b.three', 'tickets[0]']]);
    expect(issues[0].severity).toBe('warning');
  });

  it('an unknown key of a change is unknown_ticket; a draft or agreed entry with all keys resolved is the info ticket_resolved', async () => {
    const { provider } = fakeProvider({ 'PC-1': true, 'PC-2': true, 'PC-3': false });
    const change: Change = { change: 'PC-9', name: 'c', lifecycle: 'draft', tickets: ['PC-9', 'PC-1'], entries: [] };
    const m = catalog([feature('a.b.draft', ['PC-1', 'PC-2'], 'draft'), feature('a.b.approved', ['PC-1'], 'approved'), feature('a.b.mixed', ['PC-1', 'PC-3'], 'draft')], [change]);
    const issues = await run(project({ kind: 'fake', token_env: 'PC_TOKEN' }), m, { providers: { fake: provider } });
    expect(issues.map((i) => [i.severity, i.code, i.kind, i.id]).sort()).toEqual([
      ['info', 'ticket_resolved', 'feature', 'a.b.approved'],
      ['info', 'ticket_resolved', 'feature', 'a.b.draft'],
      ['warning', 'unknown_ticket', 'change', 'PC-9'],
    ]);
  });

  it('with a batch size of 50, 120 keys take three calls', async () => {
    const { provider, calls } = fakeProvider({});
    const features = Array.from({ length: 120 }, (_, i) => feature(`a.b.f${i}`, [`PC-${i + 1}`]));
    await run(project({ kind: 'fake', token_env: 'PC_TOKEN' }), catalog(features), { providers: { fake: provider } });
    expect(calls.map((c) => c.length)).toEqual([50, 50, 20]);
  });

  it('keys the provider cannot look up and keys of another project are not asked', async () => {
    const { provider, calls } = fakeProvider({ 'PC-1': false });
    const m = catalog([feature('a.b.one', ['PC-1', '#12', 'OTHER-5'])]);
    const issues = await run(project({ kind: 'fake', project: 'PC', token_env: 'PC_TOKEN' }), m, { providers: { fake: provider } });
    expect(calls).toEqual([['PC-1']]);
    expect(issues).toEqual([]);
  });

  it('an unknown kind is an error that names the supported kinds, and a tracker setting with a token value is refused', () => {
    expect(() => providerFor('jira')).toThrow(/supported kinds: youtrack/);
    expect(trackerProblem({ kind: 'jira', url: 'https://x' })).toMatch(/supported kinds: youtrack/);
    const problem = trackerProblem({ kind: 'youtrack', url: 'https://x', token: SECRET });
    expect(problem).toMatch(/tracker\.token/);
    expect(problem).not.toContain(SECRET);
    expect(trackerProblem({ kind: 'youtrack', url: 'https://x', vault: { address: 'https://v', path: 'a/b', api_token: SECRET } })).toMatch(/api_token/);
    expect(trackerProblem({ kind: 'youtrack', url: 'https://x', token_env: 'YT_TOKEN', vault: { address: 'https://v', path: 'a/b', field: 'token' } })).toBeUndefined();
  });

  it('saving the project refuses both and writes the allowed settings', () => {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"demo"}');
    const { project: p } = openProject(dir);
    const issueUrl = 'https://x/issue/{id}';
    expect(() => updateProject(dir, { tracker: { issueUrl, kind: 'jira', url: 'https://x' } })).toThrow(/supported kinds: youtrack/);
    expect(() => updateProject(dir, { tracker: { issueUrl, kind: 'youtrack', url: 'https://x', token: SECRET } as unknown as TrackerConfig })).toThrow(/never stored/);
    expect(fs.readFileSync(path.join(dir, 'product-creator.yml'), 'utf8')).not.toContain(SECRET);
    updateProject(dir, { tracker: { issueUrl, kind: 'youtrack', url: 'https://x', project: 'PC', vault: { address: 'https://v', path: 'secret/data/yt' }, token_env: 'YT_TOKEN' } });
    expect(readProject(dir)?.tracker).toEqual({ issueUrl, kind: 'youtrack', url: 'https://x', project: 'PC', vault: { address: 'https://v', path: 'secret/data/yt' }, token_env: 'YT_TOKEN' });
    expect(p.id).toBeTruthy();
  });
});

describe('where the token comes from (tracker.ticket.check A2)', () => {
  it('uses the first available source in the order Vault, file, environment', async () => {
    const vault = await startFakeVault({ token: 'from-vault' }, 'vt');
    try {
      const tracker = project({ vault: { address: vault.url, path: 'secret/data/yt' }, token_env: 'PC_TOKEN' }).tracker as TrackerConfig;
      saveToken('p1', 'from-file', data);
      const e = { PC_TOKEN: 'from-env', VAULT_TOKEN: 'vt' } as NodeJS.ProcessEnv;
      expect(await resolveToken(tracker, 'p1', { dataDir: data, env: e })).toEqual({ token: 'from-vault', source: 'vault' });
      expect(vault.requests).toEqual(['/v1/secret/data/yt vt']);
      // Vault not available (no VAULT_TOKEN, or it is refused): the file
      expect(await resolveToken(tracker, 'p1', { dataDir: data, env: { PC_TOKEN: 'from-env' } as NodeJS.ProcessEnv })).toEqual({ token: 'from-file', source: 'file' });
      expect(await resolveToken(tracker, 'p1', { dataDir: data, env: { ...e, VAULT_TOKEN: 'wrong' } as NodeJS.ProcessEnv })).toEqual({ token: 'from-file', source: 'file' });
      // no file: the environment variable
      fs.rmSync(tokenFile('p1', data));
      expect(await resolveToken(tracker, 'p1', { dataDir: data, env: { PC_TOKEN: 'from-env' } as NodeJS.ProcessEnv })).toEqual({ token: 'from-env', source: 'env' });
      expect(await resolveToken(tracker, 'p1', { dataDir: data, env: {} as NodeJS.ProcessEnv })).toEqual({ reason: expect.stringContaining('no token') });
    } finally {
      await vault.close();
    }
  });

  it('keeps a typed token only in a file of mode 0600 in the app data folder', () => {
    saveToken('p1', `  ${SECRET}\n`, data);
    expect(fs.readFileSync(tokenFile('p1', data), 'utf8')).toBe(SECRET);
    if (process.platform !== 'win32') expect(fs.statSync(tokenFile('p1', data)).mode & 0o777).toBe(0o600);
    expect(() => saveToken('p1', '  ', data)).toThrow();
  });

  it('the token is in no cache file, issue or reason', async () => {
    const { provider, tokens } = fakeProvider({ 'PC-1': false });
    const m = catalog([feature('a.b.one', ['PC-1', 'PC-2'])]);
    const issues = await run(project({ kind: 'fake', token_env: 'PC_TOKEN' }), m, { providers: { fake: provider } });
    expect(tokens).toEqual([SECRET]);
    expect(issues).toHaveLength(1);
    expect(JSON.stringify(issues)).not.toContain(SECRET);
    expect(fs.readFileSync(cacheFile('p1', data), 'utf8')).not.toContain(SECRET);
    // every file of the app data folder but the token file, and the tracker down
    const down = await closedPortUrl();
    const failing = await run(project({ url: down, token_env: 'PC_TOKEN' }), m, { dataDir: path.join(dir, 'other'), timeoutMs: 500 });
    expect(JSON.stringify(failing)).not.toContain(SECRET);
    expect(fs.existsSync(path.join(dir, 'other'))).toBe(false);
  });
});

describe('cache and failures (tracker.ticket.check A3)', () => {
  it('a second check within an hour asks the tracker nothing, an hour later it asks again', async () => {
    const { provider, calls } = fakeProvider({ 'PC-1': false });
    const m = catalog([feature('a.b.one', ['PC-1', 'PC-2'])]);
    const p = project({ kind: 'fake', token_env: 'PC_TOKEN' });
    let now = 1_000_000;
    const first = await run(p, m, { providers: { fake: provider }, now: () => now });
    now += CACHE_TTL_MS - 1;
    const second = await run(p, m, { providers: { fake: provider }, now: () => now, env: {} as NodeJS.ProcessEnv });
    expect(calls).toHaveLength(1);
    expect(second).toEqual(first);
    now += 2;
    await run(p, m, { providers: { fake: provider }, now: () => now });
    expect(calls).toHaveLength(2);
    await run(p, m, { providers: { fake: provider }, now: () => now, refresh: true });
    expect(calls).toHaveLength(3);
  });

  it('with the server down, without a token and with a refused token the only issue is tracker_unavailable with the reason', async () => {
    const m = catalog([feature('a.b.one', ['PC-1'])]);
    const only = (issues: { code: string; severity: string; message: string }[]) => {
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ code: 'tracker_unavailable', severity: 'info' });
      expect(issues[0].message).not.toContain(SECRET);
      return issues[0].message;
    };
    expect(only(await run(project({ url: await closedPortUrl(), token_env: 'PC_TOKEN' }), m, { timeoutMs: 500 }))).toContain('tracker unreachable');
    expect(only(await run(project({ token_env: 'PC_TOKEN' }), m, { env: {} as NodeJS.ProcessEnv }))).toContain('no token');
    const fake = await startFakeYoutrack({ 'PC-1': false }, 'right-token');
    try {
      expect(only(await run(project({ url: fake.url, token_env: 'PC_TOKEN' }), m))).toContain('token refused');
      // failures are not kept: with the right token the next check asks again
      const ok = await run(project({ url: fake.url, token_env: 'PC_TOKEN' }), m, { env: { PC_TOKEN: 'right-token' } as NodeJS.ProcessEnv });
      expect(ok).toEqual([]);
      expect(fake.requests.at(-1)).toMatchObject({ authorization: 'Bearer right-token', keys: ['PC-1'] });
    } finally {
      await fake.close();
    }
    expect(only(await run(project({ kind: 'jira' }), m))).toContain('supported kinds');
    expect(only(await run(project(), m))).toContain('no tracker');
  });

  it('Check connection says success with the source, and the reason when it fails', async () => {
    const fake = await startFakeYoutrack({}, SECRET);
    try {
      const ok = await checkConnection(project({ url: fake.url, token_env: 'PC_TOKEN' }), { dataDir: data, env: env() });
      expect(ok).toMatchObject({ ok: true, source: 'env' });
      expect(JSON.stringify(ok)).not.toContain(SECRET);
    } finally {
      await fake.close();
    }
    const down = await checkConnection(project({ url: await closedPortUrl(), token_env: 'PC_TOKEN' }), { dataDir: data, env: env(), timeoutMs: 500 });
    expect(down).toEqual({ ok: false, message: 'tracker unreachable', source: 'env' });
  });
});
