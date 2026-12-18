import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_FILE, openProject, readProject, toStorageEntities, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import { catalogFolderOf, criterionFingerprint, criterionState, type AcceptanceFile, type AcceptanceResult } from '../src/acceptance/store';

/** Acceptance results of criteria (PRODUCTCREATOR-55, catalog.acceptance.record) */
describe('acceptance results (catalog.acceptance.record A1, A2)', () => {
  let root: string;
  let project: ProjectModel;
  let component: string;
  const FEATURE = { id: 'shop.order.pay', name: 'Pay', bounded_context: 'shop', entity: 'order', action: 'pay', owner: 'team-a', lifecycle: 'draft', description: 'Pay an order' };
  const criteria = (text: string) => [
    { id: 'A1', text, verify: 'pnpm test pay' },
    { id: 'A2', text: 'Second criterion' },
  ];

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-acceptance-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.mkdirSync(path.join(root, 'svc'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', version: '1.4.0', private: true }));
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n');
    fs.writeFileSync(path.join(root, 'svc/package.json'), JSON.stringify({ name: 'svc' }));
    fs.writeFileSync(path.join(root, 'report.txt'), 'log');
    openProject(root);
    project = readProject(root) as ProjectModel;
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
    await getStorage();
    component = project.components[0].id;
  });
  afterAll(async () => {
    await resetStorage();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const plan = async (text: string) => {
    const res = await dispatch(new Request('http://pc.local/api/apply-plan', { method: 'POST', body: JSON.stringify({ changes: [{ kind: 'feature', op: 'upsert', data: { ...FEATURE, acceptance: criteria(text) }, component }] }) }));
    expect(res.status).toBe(200);
  };
  const record = async (body: Record<string, unknown>) => {
    const res = await dispatch(new Request('http://pc.local/api/acceptance', { method: 'POST', body: JSON.stringify({ project: project.id, feature: FEATURE.id, ...body }) }));
    return { status: res.status, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const read = async (query = '') => {
    const res = await dispatch(new Request(`http://pc.local/api/acceptance?project=${project.id}${query}`));
    return { status: res.status, body: (await res.json()) as { version: string | null; features: { feature: string; accepted: number; total: number; criteria: { id: string; state: string; latest?: AcceptanceResult; history: AcceptanceResult[] }[] }[] } };
  };
  const featureFile = async () => {
    const entry = (await getStorage()).modelSnapshot().features.find((e) => e.data.id === FEATURE.id);
    return entry?.file as string;
  };
  const resultsFile = async () => path.join(catalogFolderOf(await featureFile()), 'acceptance', `${FEATURE.id}.yml`);
  const valid = { criterion: 'A1', way: 'manual', outcome: 'pass', version: '1.4.0' };

  it('A1: results of each way are saved in order; refused ones name their field; the feature file stays byte-identical', async () => {
    await plan('First text');
    const file = await featureFile();
    const before = fs.readFileSync(file);
    const stat = fs.statSync(file).mtimeMs;

    const ways = [
      { ...valid, way: 'run', evidence: 'https://ci.example/run/1' },
      { ...valid, way: 'manual', outcome: 'fail', note: 'broke', evidence: 'report.txt' },
      { ...valid, way: 'external', criterion: 'A2', recorded_by: 'qa-team' },
    ];
    for (const w of ways) {
      const res = await record(w);
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    }
    const stored = yaml.load(fs.readFileSync(await resultsFile(), 'utf-8')) as AcceptanceFile;
    expect(stored.feature).toBe(FEATURE.id);
    expect(stored.results.map((r) => `${r.criterion}:${r.way}:${r.outcome}`)).toEqual(['A1:run:pass', 'A1:manual:fail', 'A2:external:pass']);
    expect(stored.results[2].recorded_by).toBe('qa-team');
    expect(stored.results[0]).toMatchObject({ version: '1.4.0', evidence: 'https://ci.example/run/1' });
    expect(stored.results[0].date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(stored.results[1].note).toBe('broke');

    const refused: [Record<string, unknown>, string][] = [
      [{ feature: 'no.such.feature' }, 'feature'],
      [{ criterion: 'A9' }, 'criterion'],
      [{ criterion: undefined }, 'criterion'],
      [{ way: 'telepathy' }, 'way'],
      [{ outcome: 'maybe' }, 'outcome'],
      [{ version: '  ' }, 'version'],
      [{ version: undefined }, 'version'],
      [{ evidence: 'no-such-file.txt' }, 'evidence'],
      [{ evidence: '../outside.txt' }, 'evidence'],
      [{ evidence: 'ftp://host/file' }, 'evidence'],
    ];
    for (const [change, field] of refused) {
      const res = await record({ ...valid, ...change });
      expect(res.status, field).toBeGreaterThanOrEqual(400);
      expect(res.body.field).toBe(field);
      expect(res.body.error).toContain(`${field}:`);
    }
    // nothing of the refused results was saved, the feature file is what it was
    expect((yaml.load(fs.readFileSync(await resultsFile(), 'utf-8')) as AcceptanceFile).results).toHaveLength(3);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    expect(fs.statSync(file).mtimeMs).toBe(stat);
  });

  it('A2: not accepted, accepted, failed, outdated after a change of the text, accepted again; the API returns states, latest result and history', async () => {
    await plan('Second text');
    const asked = async () => (await read(`&feature=${FEATURE.id}`)).body.features[0];
    const state = async (id: string) => (await asked()).criteria.find((c) => c.id === id)?.state;

    // stored results of the test above exist for A1 (fail, text "First text") and A2: the text changed since, A1 is outdated
    expect(await state('A1')).toBe('outdated');
    expect(await state('A2')).toBe('accepted');
    fs.rmSync(await resultsFile());
    expect(await state('A1')).toBe('not_accepted');
    expect((await asked()).accepted).toBe(0);

    await record({ ...valid, evidence: 'report.txt' });
    expect(await state('A1')).toBe('accepted');
    await record({ ...valid, outcome: 'fail' });
    expect(await state('A1')).toBe('failed');
    await plan('Third text');
    expect(await state('A1')).toBe('outdated');
    await record(valid);
    expect(await state('A1')).toBe('accepted');

    const view = await asked();
    const a1 = view.criteria.find((c) => c.id === 'A1');
    expect(a1?.history.map((r) => r.outcome)).toEqual(['pass', 'fail', 'pass']);
    expect(a1?.latest).toEqual(a1?.history[2]);
    expect(a1?.latest?.fingerprint).toBe(criterionFingerprint({ id: 'A1', text: 'Third text', verify: 'pnpm test pay' }));
    expect(view).toMatchObject({ total: 2, accepted: 1 });
    expect((await state('A2'))).toBe('not_accepted');
    // all features of the project, and the version of the project
    const all = await read();
    expect(all.body.version).toBe('1.4.0');
    expect(all.body.features.map((f) => f.feature)).toContain(FEATURE.id);
    expect((await read('&feature=no.such.feature')).status).toBe(404);
  });

  it('the state function: no result, pass, fail, changed criterion', () => {
    const a = { id: 'A1', text: 'x' };
    const r = (outcome: 'pass' | 'fail', f = criterionFingerprint(a)) => ({ criterion: 'A1', way: 'manual', outcome, version: '1', recorded_by: 'u', date: '2026-01-01T00:00:00Z', fingerprint: f }) as AcceptanceResult;
    expect(criterionState(undefined, a)).toBe('not_accepted');
    expect(criterionState(r('pass'), a)).toBe('accepted');
    expect(criterionState(r('fail'), a)).toBe('failed');
    expect(criterionState(r('pass'), { ...a, text: 'y' })).toBe('outdated');
    expect(criterionState(r('pass'), { ...a, verify: 'cmd' })).toBe('outdated');
  });
});
