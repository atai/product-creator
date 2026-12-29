import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as yaml from 'js-yaml';
import { openProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import { generateSpec } from '../src/spec/index';

// PRODUCTCREATOR-64: catalog.usage.record

let root: string;
let project: ProjectModel;
let catalog: string;

function write(rel: string, content: string) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const card = (id: string) => {
  const [ctx, entity, action] = id.split('.');
  return `id: ${id}\nname: ${id}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n`;
};
const post = async (url: string, body: unknown) => {
  const response = await dispatch(new Request(`http://pc.local${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};
const get = async (url: string) => (await dispatch(new Request(`http://pc.local${url}`))).json() as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
const usageFile = (change: string) => path.join(catalog, 'usage', `${change}.yml`);
const saved = (change: string) => (yaml.load(fs.readFileSync(usageFile(change), 'utf8')) as { records: Record<string, unknown>[] }).records;

async function plan(change: string, tickets: string[], features: string[]) {
  const storage = await getStorage();
  const result = await post('/api/apply-plan', {
    change: { id: change, name: change, tickets },
    changes: features.map((id) => ({ kind: 'feature', data: { ...storage.getFeatureById(id), description: `planned in ${change}` } })),
  });
  expect(result.status).toBe(200);
}

const run = (extra: Record<string, unknown> = {}) => ({ change: 'PRJ-1', role: 'implementer', agent: 'claude-code', model: 'sonnet', run: 'r1', total: 100, ...extra });

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-usage-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  write('package.json', JSON.stringify({ name: 'demo', private: true }));
  project = openProject(root).project;
  catalog = path.join(root, project.components[0].catalog);
  for (const id of ['orders.order.create', 'orders.order.notify']) write(path.relative(root, path.join(catalog, `features/orders/${id.split('.').slice(1).join('.')}.yml`)), card(id));
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  await plan('PRJ-1', ['PRJ-1'], ['orders.order.create', 'orders.order.notify']);
  await plan('PRJ-2', ['PRJ-1', 'PRJ-2'], ['orders.order.notify']);
  await plan('PRJ-3', ['PRJ-3'], ['orders.order.create']);
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('record usage (catalog.usage.record A1)', () => {
  it('saves valid records into the usage file of the change in order; a second record of the same run and model replaces the first', async () => {
    const first = await post('/api/usage', run({ features: ['orders.order.create'], input: 60, output: 40, source: 'notification' }));
    expect(first).toMatchObject({ status: 200, body: { ok: true, records: 1 } });
    await post('/api/usage', run({ run: 'a0', total: 7 }));
    expect(fs.existsSync(path.join(catalog, 'usage/PRJ-1.yml'))).toBe(true);
    expect(saved('PRJ-1').map((r) => r.run).sort()).toEqual(['a0', 'r1']);
    const again = await post('/api/usage', run({ features: ['orders.order.create'], total: 120, input: 70, output: 50, source: 'notification' }));
    expect(again.body.records).toBe(2);
    const records = saved('PRJ-1');
    expect(records).toHaveLength(2);
    expect(records.find((r) => r.run === 'r1')).toMatchObject({ change: 'PRJ-1', features: ['orders.order.create'], role: 'implementer', agent: 'claude-code', model: 'sonnet', total: 120, input: 70, output: 50, source: 'notification' });
    expect(records.find((r) => r.run === 'r1')?.recorded).toMatch(/^\d{4}-\d\d-\d\dT/);
    // records in order of the time they were recorded
    const times = records.map((r) => String(r.recorded));
    expect([...times].sort()).toEqual(times);
  });

  const bad: [string, Record<string, unknown>, string][] = [
    ['an unknown change', run({ change: 'NOPE-1' }), 'change'],
    ['no change', { ...run(), change: undefined }, 'change'],
    ['a feature outside the change', run({ features: ['orders.order.cancel'] }), 'features'],
    ['features that are no list', run({ features: 'orders.order.create' }), 'features'],
    ['an unknown role', run({ role: 'boss' }), 'role'],
    ['no agent', run({ agent: '' }), 'agent'],
    ['neither model nor total', { ...run(), model: undefined, total: undefined }, 'model'],
    ['input without total', run({ total: undefined, model: 'sonnet', input: 1 }), 'input'],
    ['a run id with a space', run({ run: 'a b' }), 'run'],
    ['a run id over 64 characters', run({ run: 'x'.repeat(65) }), 'run'],
    ['a negative total', run({ total: -1 }), 'total'],
    ['a fractional total', run({ total: 1.5 }), 'total'],
    ['a total that is no number', run({ total: '10' }), 'total'],
    ['a negative input', run({ input: -5 }), 'input'],
    ['a fractional output', run({ output: 0.5 }), 'output'],
    ['a bad cache_read', run({ cache_read: 'x' }), 'cache_read'],
    ['a bad cache_write', run({ cache_write: -1 }), 'cache_write'],
    ['a negative sent_bytes', run({ sent_bytes: -1 }), 'sent_bytes'],
    ['a fractional received_bytes', run({ received_bytes: 2.5 }), 'received_bytes'],
    ['an unknown source', run({ source: 'guess' }), 'source'],
  ];
  it.each(bad)('refuses %s and names the field', async (_name, body, field) => {
    const result = await post('/api/usage', body);
    expect(result.status).toBe(400);
    expect(result.body.field).toBe(field);
    expect(String(result.body.error).startsWith(`${field}:`)).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'usage'))).toBe(false);
  });

  it('leaves the change file, its lifecycle and staleness, the brief and the spec byte-identical', async () => {
    const changeFile = path.join(catalog, 'changes/PRJ-1.yml');
    await post('/api/change-lifecycle', { id: 'PRJ-1', lifecycle: 'approved' });
    const beforeChange = await get('/api/change?id=PRJ-1');
    const beforeSpec = JSON.stringify(await get('/api/spec?project=' + encodeURIComponent(project.id) + '&entry=manifest.json'));
    const beforeWork = JSON.stringify(await get('/api/work-package?project=' + encodeURIComponent(project.id) + '&change=PRJ-1'));
    const before = fs.readFileSync(changeFile);
    await post('/api/usage', run({ features: ['orders.order.create'] }));
    await post('/api/usage', run({ run: 'r2', total: 5 }));
    expect(fs.readFileSync(changeFile).equals(before)).toBe(true);
    expect(fs.readdirSync(path.join(catalog, 'changes')).sort()).toEqual(['PRJ-1.yml', 'PRJ-2.yml', 'PRJ-3.yml']);
    const afterChange = await get('/api/change?id=PRJ-1');
    expect(afterChange).toEqual(beforeChange);
    expect(afterChange.change.lifecycle).toBe('approved');
    expect(JSON.stringify(await get('/api/spec?project=' + encodeURIComponent(project.id) + '&entry=manifest.json'))).toBe(beforeSpec);
    expect(JSON.stringify(await get('/api/work-package?project=' + encodeURIComponent(project.id) + '&change=PRJ-1'))).toBe(beforeWork);
    // the records are in no generated file
    const files = generateSpec(project, (await getStorage()).modelSnapshot());
    expect(JSON.stringify(files)).not.toContain('claude-code');
  });
});

describe('sum usage (catalog.usage.record A2)', () => {
  it('totals by change, ticket, role, model and the exact and shared totals by feature; a change without records is without data', async () => {
    // PRJ-1 (features create, notify): one run naming create, one naming both
    await post('/api/usage', run({ run: 'a', features: ['orders.order.create'], total: 100, input: 60, output: 40, role: 'implementer', model: 'sonnet' }));
    await post('/api/usage', run({ run: 'b', features: ['orders.order.create', 'orders.order.notify'], total: 50, input: 30, role: 'reviewer', model: 'opus' }));
    // PRJ-2 (feature notify, tickets PRJ-1 and PRJ-2): a run naming none
    await post('/api/usage', run({ change: 'PRJ-2', run: 'c', total: 30, cache_read: 10, role: 'planner', model: 'opus' }));
    const totals = await get('/api/usage');
    expect(totals.changes).toEqual([
      expect.objectContaining({ change: 'PRJ-1', usage: { runs: 2, total: 150, input: 90, output: 40, cache_read: null, cache_write: null, sent_bytes: null, received_bytes: null } }),
      expect.objectContaining({ change: 'PRJ-2', usage: { runs: 1, total: 30, input: null, output: null, cache_read: 10, cache_write: null, sent_bytes: null, received_bytes: null } }),
      expect.objectContaining({ change: 'PRJ-3', usage: null }),
    ]);
    expect(totals.tickets).toEqual([
      { ticket: 'PRJ-1', usage: expect.objectContaining({ runs: 3, total: 180 }) },
      { ticket: 'PRJ-2', usage: expect.objectContaining({ runs: 1, total: 30 }) },
    ]);
    expect(totals.roles.map((r: { role: string; usage: { total: number } }) => [r.role, r.usage.total])).toEqual([['implementer', 100], ['reviewer', 50], ['planner', 30]]);
    expect(totals.models.map((m: { model: string; usage: { total: number } }) => [m.model, m.usage.total])).toEqual([['sonnet', 100], ['opus', 80]]);
    const prj1 = totals.changes.find((c: { change: string }) => c.change === 'PRJ-1');
    expect(prj1?.roles.map((r: { role: string; models: { model: string }[] }) => [r.role, r.models.map((m) => m.model)])).toEqual([
      ['implementer', ['sonnet']],
      ['reviewer', ['opus']],
    ]);
    // create: exact 100 (run a); shared 50 (run b names two features). notify: exact 30 (run c names none, PRJ-2 has only notify); shared 50 (run b)
    const feature = (id: string) => totals.features.find((f: { feature: string }) => f.feature === id);
    expect(feature('orders.order.create')).toEqual({ feature: 'orders.order.create', exact: expect.objectContaining({ total: 100, input: 60, output: 40 }), shared: expect.objectContaining({ total: 50 }) });
    expect(feature('orders.order.notify')).toEqual({ feature: 'orders.order.notify', exact: expect.objectContaining({ total: 30, runs: 1 }), shared: expect.objectContaining({ total: 50, runs: 1 }) });
    // run a of PRJ-1 names only create: not shared with notify
    expect((await get('/api/usage?change=PRJ-3')).changes).toEqual([expect.objectContaining({ change: 'PRJ-3', usage: null })]);
    expect((await dispatch(new Request('http://pc.local/api/usage?change=NOPE'))).status).toBe(404);
  });

  it('a record naming no feature of a change with one feature entry is exact for that feature', async () => {
    // PRJ-3 has one feature entry (create)
    await post('/api/usage', run({ change: 'PRJ-3', run: 'n', total: 40 }));
    await post('/api/usage', run({ change: 'PRJ-3', run: 'm', total: 10, features: ['orders.order.create'] }));
    const totals = await get('/api/usage');
    const create = totals.features.find((f: { feature: string }) => f.feature === 'orders.order.create');
    expect(create).toEqual({ feature: 'orders.order.create', exact: expect.objectContaining({ total: 50, runs: 2 }), shared: null });
  });

  it('without any record every change is without data and nothing is summed', async () => {
    const totals = await get('/api/usage');
    expect(totals.changes.map((c: { usage: unknown }) => c.usage)).toEqual([null, null, null]);
    expect([totals.tickets, totals.roles, totals.models, totals.features]).toEqual([[], [], [], []]);
  });
});

describe('multi-model usage (catalog.usage.record A5)', () => {
  it('keeps two models under the same run id; retries replace per model; unknown total; total without model', async () => {
    await post('/api/usage', run({ run: 'multi', model: 'opus', total: 40, role: 'planner' }));
    await post('/api/usage', run({ run: 'multi', model: 'sonnet', total: 60, role: 'planner' }));
    expect(saved('PRJ-1')).toHaveLength(2);
    await post('/api/usage', run({ run: 'multi', model: 'opus', total: 45, role: 'planner' }));
    expect(saved('PRJ-1').filter((r) => r.run === 'multi')).toEqual([
      expect.objectContaining({ model: 'opus', total: 45 }),
      expect.objectContaining({ model: 'sonnet', total: 60 }),
    ]);
    await post('/api/usage', run({ run: 'unk', model: 'haiku', role: 'implementer', total: undefined }));
    expect(saved('PRJ-1').find((r) => r.run === 'unk')).toMatchObject({ model: 'haiku' });
    expect(saved('PRJ-1').find((r) => r.run === 'unk')).not.toHaveProperty('total');
    await post('/api/usage', { change: 'PRJ-1', role: 'other', agent: 'claude-code', run: 'plain', total: 99 });
    expect(saved('PRJ-1').find((r) => r.run === 'plain')).toMatchObject({ model: '', total: 99 });
    const totals = await get('/api/usage');
    const prj1 = totals.changes.find((c: { change: string }) => c.change === 'PRJ-1');
    expect(prj1?.usage).toMatchObject({ runs: 3, total: 45 + 60 + 99 });
    const planner = prj1?.roles.find((r: { role: string }) => r.role === 'planner');
    expect(planner?.usage.total).toBe(105);
    expect(planner?.models.map((m: { model: string; usage: { total: number | null } }) => [m.model, m.usage.total])).toEqual([
      ['sonnet', 60],
      ['opus', 45],
    ]);
    const implementer = prj1?.roles.find((r: { role: string }) => r.role === 'implementer');
    expect(implementer?.models[0]?.usage.total).toBeNull();
    expect(totals.models.find((m: { model: string }) => m.model === 'haiku')?.usage.total).toBeNull();
    expect(totals.models.find((m: { model: string }) => m.model === '')?.usage.total).toBe(99);
  });

  it('a planning run of two models and an implementation run of one model: change role and model breakdown', async () => {
    await post('/api/usage', run({ run: 'plan', model: 'opus', total: 30, role: 'planner' }));
    await post('/api/usage', run({ run: 'plan', model: 'sonnet', total: 20, role: 'planner' }));
    await post('/api/usage', run({ run: 'impl', model: 'sonnet', total: 100, role: 'implementer' }));
    const totals = await get('/api/usage');
    const prj1 = totals.changes.find((c: { change: string }) => c.change === 'PRJ-1');
    expect(prj1?.usage?.total).toBe(150);
    expect(prj1?.roles.map((r: { role: string; usage: { total: number } }) => [r.role, r.usage.total])).toEqual([
      ['implementer', 100],
      ['planner', 50],
    ]);
    expect(totals.roles.map((r: { role: string; usage: { total: number } }) => [r.role, r.usage.total])).toEqual([
      ['implementer', 100],
      ['planner', 50],
    ]);
    expect(totals.models.map((m: { model: string; usage: { total: number } }) => [m.model, m.usage.total])).toEqual([
      ['sonnet', 120],
      ['opus', 30],
    ]);
  });
});

describe('bytes of a run (catalog.usage.record A4)', () => {
  it('saves sent_bytes and received_bytes and sums them in every grouping; a total without them has none, never 0', async () => {
    await post('/api/usage', run({ run: 'a', features: ['orders.order.create'], total: 100, role: 'implementer', model: 'sonnet', sent_bytes: 1000, received_bytes: 200 }));
    await post('/api/usage', run({ run: 'b', features: ['orders.order.create'], total: 50, role: 'reviewer', model: 'opus', sent_bytes: 500 }));
    await post('/api/usage', run({ run: 'c', total: 10, role: 'implementer', model: 'sonnet' }));
    await post('/api/usage', run({ change: 'PRJ-3', run: 'd', total: 5, role: 'planner', model: 'haiku' }));
    expect(saved('PRJ-1').find((r) => r.run === 'a')).toEqual(expect.objectContaining({ sent_bytes: 1000, received_bytes: 200 }));
    expect(saved('PRJ-1').find((r) => r.run === 'c')).not.toHaveProperty('sent_bytes');
    const totals = await get('/api/usage');
    const bytes = (u: Record<string, unknown> | null) => u && [u.sent_bytes, u.received_bytes];
    expect(bytes(totals.changes[0].usage)).toEqual([1500, 200]);
    expect(bytes(totals.changes[2].usage)).toEqual([null, null]);
    expect(bytes(totals.tickets.find((t: { ticket: string }) => t.ticket === 'PRJ-1').usage)).toEqual([1500, 200]);
    expect(totals.roles.map((r: { role: string; usage: Record<string, unknown> }) => [r.role, ...bytes(r.usage)!])).toEqual([['implementer', 1000, 200], ['reviewer', 500, null], ['planner', null, null]]);
    expect(totals.models.map((m: { model: string; usage: Record<string, unknown> }) => [m.model, ...bytes(m.usage)!])).toEqual([['sonnet', 1000, 200], ['opus', 500, null], ['haiku', null, null]]);
    const create = totals.features.find((f: { feature: string }) => f.feature === 'orders.order.create');
    expect(bytes(create.exact)).toEqual([1500, 200]);
  });
});
