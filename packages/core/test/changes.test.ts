import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as yaml from 'js-yaml';
import { openProject, saveComponent, toStorageEntities, updateProject, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, FunctionStorage, getStorage, resetStorage } from '../src/storage';
import type { FileSystemAdapter } from '../src/repository/FileSystemAdapter';
import { dispatch } from '../src/http/router';
import { validateModel, type ValidationIssue } from '../src/validation/model';
import { compareEn } from '../src/utils/sort';
import { currentModel, entryFingerprint, plannedModel } from '../src/change/model';
import { changeWhenImplemented } from '../src/change/resulting';
import { buildWorkPackage, changeSize } from '../src/spec/work';
import { generateSpec } from '../src/spec/index';
import { applyEntryDiff, entryDiff } from '../src/change/diff';
import { planIssues } from '../src/validation/plan';
import { fixtureModel, fixtureProject } from './fixtures/specFixture';

// PRODUCTCREATOR-44: catalog.change.plan, validation.change.check, catalog.change.apply

// A write that stops halfway (a crash, a full disk): the file gets its first half and the write throws. It is set
// for one file by a test; every other write goes to the real code (catalog.change.apply R6: a partly written file).
const partial = vi.hoisted(() => ({ file: null as string | null }));
vi.mock('../src/repository/atomic', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/repository/atomic')>();
  const nodeFs = await import('fs');
  return {
    ...actual,
    writeFileAtomic: (file: string, bytes: Buffer | string) => {
      if (partial.file !== file) return actual.writeFileAtomic(file, bytes);
      partial.file = null;
      const all = Buffer.from(bytes);
      nodeFs.writeFileSync(file,all.subarray(0, Math.floor(all.length / 2)));
      throw new Error('disk full halfway');
    },
  };
});

let root: string;
let project: ProjectModel;
let catalog: string;

function write(rel: string, content: string) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const card = (id: string, extra = '') => {
  const [ctx, entity, action] = id.split('.');
  return `id: ${id}\nname: ${id}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n${extra}`;
};
const featureFile = (id: string) => {
  const [ctx, entity, action] = id.split('.');
  return path.join(catalog, `features/${ctx}/${entity}.${action}.yml`);
};
const post = async (url: string, body: unknown) => {
  const response = await dispatch(new Request(`http://pc.local${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};
const get = async (url: string) => (await dispatch(new Request(`http://pc.local${url}`))).json() as Promise<Record<string, unknown>>;
const changeIssues = (issues: ValidationIssue[], id: string) => issues.filter((i) => i.kind === 'change' && i.id === id).map((i) => `${i.severity}:${i.code}`);

async function load() {
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  return getStorage();
}

/** The feature as a plan proposes it: the stored one with `extra` fields */
async function proposal(id: string, extra: Record<string, unknown>) {
  const storage = await getStorage();
  return { kind: 'feature', data: { ...storage.getFeatureById(id), ...extra } };
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-changes-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  write('package.json', JSON.stringify({ name: 'demo', private: true }));
  project = openProject(root).project;
  catalog = path.join(root, project.components[0].catalog);
  write(path.relative(root, featureFile('orders.order.create')), card('orders.order.create', 'emits:\n  - orders.order.created\n'));
  write(path.relative(root, featureFile('orders.order.notify')), card('orders.order.notify', 'consumes:\n  - orders.order.created\n'));
  await load();
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('plan a change (catalog.change.plan)', () => {
  it('A1, A2 (R1–R3): apply_plan with a change writes the change with the base; the feature file stays', async () => {
    const before = fs.readFileSync(featureFile('orders.order.create'), 'utf8');
    const storage = await getStorage();
    const base = entryFingerprint(storage.getFeatureById('orders.order.create'));
    const result = await post('/api/apply-plan', { change: { id: 'PRJ-47', name: 'Cancel orders', tickets: ['PRJ-47'], i18n: { ru: { name: 'Отмена заказов' } } }, changes: [await proposal('orders.order.create', { description: 'Creates and announces an order' })] });
    expect(result).toMatchObject({ status: 200, body: { ok: true, change: 'PRJ-47', created: true } });
    expect(fs.readFileSync(featureFile('orders.order.create'), 'utf8')).toBe(before);
    const saved = yaml.load(fs.readFileSync(path.join(catalog, 'changes/PRJ-47.yml'), 'utf8')) as Record<string, unknown>;
    expect(saved).toMatchObject({ change: 'PRJ-47', name: 'Cancel orders', lifecycle: 'draft', tickets: ['PRJ-47'], i18n: { ru: { name: 'Отмена заказов' } } });
    expect(saved.entries).toEqual([expect.objectContaining({ kind: 'feature', id: 'orders.order.create', op: 'upsert', base, data: expect.objectContaining({ description: 'Creates and announces an order' }) })]);
    // reading and saving back keeps every field
    const again = (await getStorage()).getChangeById('PRJ-47');
    expect(again).toMatchObject({ change: 'PRJ-47', tickets: ['PRJ-47'], entries: [expect.objectContaining({ base })] });
  });

  it('A3 (R4): the planned model has the proposed version and the new entry; the current model does not', async () => {
    const [ctx, entity, action] = ['orders', 'order', 'cancel'];
    await post('/api/apply-plan', {
      change: 'PRJ-47',
      changes: [await proposal('orders.order.create', { description: 'planned' }), { kind: 'feature', component: project.components[0].id, data: { id: 'orders.order.cancel', name: 'Cancel', bounded_context: ctx, entity, action, owner: 't', lifecycle: 'draft' } }],
    });
    const model = (await getStorage()).modelSnapshot();
    const planned = plannedModel(model);
    expect(planned.features.find((f) => f.data.id === 'orders.order.create')?.data.description).toBe('planned');
    expect(planned.features.some((f) => f.data.id === 'orders.order.cancel')).toBe(true);
    const current = currentModel(model);
    expect(current.features.find((f) => f.data.id === 'orders.order.create')?.data.description).not.toBe('planned');
    expect(current.features.some((f) => f.data.id === 'orders.order.cancel')).toBe(false);
  });

  it('A4 (R5): a translated text of a proposed entry is not stale after the plan', async () => {
    updateProject(root, { languages: ['en', 'ru'] });
    project = openProject(root).project;
    const storage = await load();
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, i18n: { ru: { name: 'Создание заказа' } } }, catalog);
    const plan = { change: 'PRJ-48', changes: [await proposal('orders.order.create', { description: 'planned' })] };
    const checked = await post('/api/validate-plan', plan);
    expect((checked.body.introduced as ValidationIssue[]).filter((i) => i.code === 'translation_stale')).toEqual([]);
    await post('/api/apply-plan', plan);
    expect(changeIssues(validateModel((await getStorage()).modelSnapshot()), 'PRJ-48').filter((c) => c.endsWith('translation_stale'))).toEqual([]);
  });
});

describe('check changes (validation.change.check)', () => {
  it('A1 (R1, R5): an issue the change brings is on the change: a warning for a draft, an error once approved', async () => {
    await post('/api/apply-plan', { change: 'PRJ-1', changes: [await proposal('orders.order.create', { calls: ['orders.order.missing'] })] }).then((r) => expect(r.status).toBe(400));
    // an error blocks writing; a draft change of a draft feature carries it as a warning
    await post('/api/apply-plan', { change: 'PRJ-1', changes: [await proposal('orders.order.notify', { lifecycle: 'draft', description: 'x' })] });
    const storage = await getStorage();
    const draft = storage.getChangeById('PRJ-1')!;
    draft.entries[0].data = { ...draft.entries[0].data, calls: ['orders.order.missing'] };
    await storage.saveChange(draft, catalog);
    expect(changeIssues(validateModel(storage.modelSnapshot()), 'PRJ-1')).toContain('warning:unknown_feature');
    expect((await post('/api/change-lifecycle', { id: 'PRJ-1', lifecycle: 'approved' })).status).toBe(200);
    const issue = validateModel((await getStorage()).modelSnapshot()).find((i) => i.kind === 'change' && i.code === 'unknown_feature');
    expect(issue).toMatchObject({ severity: 'error', id: 'PRJ-1', field: 'entries[0].calls[0]' });
  });

  it('catalog.change.plan A5 (R6): a plan that changes an approved change makes it a draft; the same plan keeps the approval', async () => {
    const plan = async (description: string) => (await post('/api/apply-plan', { change: 'PRJ-RE', changes: [await proposal('orders.order.create', { description })] })).body as { lifecycle: string; note?: string };
    await plan('planned');
    expect((await post('/api/change-lifecycle', { id: 'PRJ-RE', lifecycle: 'approved' })).status).toBe(200);
    expect(await plan('planned')).toMatchObject({ lifecycle: 'approved' });
    expect((await getStorage()).getChangeById('PRJ-RE')?.lifecycle).toBe('approved');
    const changed = await plan('planned differently');
    expect(changed).toMatchObject({ lifecycle: 'draft' });
    expect(changed.note).toMatch(/needs a new approval/);
    expect((await getStorage()).getChangeById('PRJ-RE')?.lifecycle).toBe('draft');
  });

  it('a dropped change goes back to work as a draft and can be planned into again', async () => {
    await post('/api/apply-plan', { change: 'PRJ-DROP', changes: [await proposal('orders.order.create', { description: 'planned' })] });
    expect((await post('/api/change-lifecycle', { id: 'PRJ-DROP', lifecycle: 'removed' })).status).toBe(200);
    expect((await post('/api/apply-plan', { change: 'PRJ-DROP', changes: [await proposal('orders.order.create', { description: 'again' })] })).status).toBe(400);
    expect((await post('/api/change-lifecycle', { id: 'PRJ-DROP', lifecycle: 'draft' })).status).toBe(200);
    expect((await post('/api/apply-plan', { change: 'PRJ-DROP', changes: [await proposal('orders.order.create', { description: 'again' })] })).status).toBe(200);
    expect((await getStorage()).getChangeById('PRJ-DROP')).toMatchObject({ lifecycle: 'draft', entries: [{ data: { description: 'again' } }] });
  });

  it('A2 (R2): editing the entry after the proposal makes the change stale', async () => {
    await post('/api/apply-plan', { change: 'PRJ-2', changes: [await proposal('orders.order.create', { description: 'planned' })] });
    expect(changeIssues(validateModel((await getStorage()).modelSnapshot()), 'PRJ-2')).toEqual([]);
    const storage = await getStorage();
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, name: 'Edited meanwhile' }, catalog);
    expect(changeIssues(validateModel((await getStorage()).modelSnapshot()), 'PRJ-2')).toContain('warning:change_stale');
  });

  it('A3 (R3, R4): two changes of one entry conflict; removing a missing entry is unknown', async () => {
    await post('/api/apply-plan', { change: 'PRJ-3', changes: [await proposal('orders.order.create', { description: 'a' })] });
    await post('/api/apply-plan', { change: 'PRJ-4', changes: [await proposal('orders.order.create', { description: 'b' })] });
    const storage = await getStorage();
    await storage.saveChange({ change: 'PRJ-5', name: 'Remove', lifecycle: 'draft', entries: [{ kind: 'feature', id: 'orders.order.gone', op: 'delete', base: 'x' }] }, catalog);
    const issues = validateModel((await getStorage()).modelSnapshot());
    expect(changeIssues(issues, 'PRJ-3')).toContain('warning:change_conflict');
    expect(changeIssues(issues, 'PRJ-4')).toContain('warning:change_conflict');
    expect(changeIssues(issues, 'PRJ-5')).toContain('warning:change_unknown_entry');
  });
});

describe('implement a change (catalog.change.apply)', () => {
  it('A1 (R1, R3): an approved change is written into the entries and kept as implemented', async () => {
    await post('/api/apply-plan', { change: 'PRJ-6', changes: [await proposal('orders.order.create', { description: 'shipped' }), { kind: 'feature', op: 'delete', id: 'orders.order.notify' }] });
    expect((await post('/api/change-lifecycle', { id: 'PRJ-6', lifecycle: 'approved' })).status).toBe(200);
    const result = await post('/api/implement-change', { id: 'PRJ-6' });
    expect(result).toMatchObject({ status: 200, body: { ok: true, lifecycle: 'implemented' } });
    expect(fs.readFileSync(featureFile('orders.order.create'), 'utf8')).toContain('description: shipped');
    expect(fs.existsSync(featureFile('orders.order.notify'))).toBe(false);
    const storage = await getStorage();
    expect(storage.getChangeById('PRJ-6')).toMatchObject({ lifecycle: 'implemented', entries: [expect.anything(), expect.anything()] });
    // an implemented change is not checked any more
    expect(changeIssues(validateModel(storage.modelSnapshot()), 'PRJ-6')).toEqual([]);
    expect((await post('/api/implement-change', { id: 'PRJ-6' })).status).toBe(400);
  });

  it('A2 (R2, R4): a draft and a stale change are refused; nothing is written', async () => {
    await post('/api/apply-plan', { change: 'PRJ-7', changes: [await proposal('orders.order.create', { description: 'planned' })] });
    expect(await post('/api/implement-change', { id: 'PRJ-7' })).toMatchObject({ status: 400, body: { error: expect.stringContaining('draft') } });
    await post('/api/change-lifecycle', { id: 'PRJ-7', lifecycle: 'approved' });
    const storage = await getStorage();
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, name: 'Edited meanwhile' }, catalog);
    const before = fs.readFileSync(featureFile('orders.order.create'), 'utf8');
    const refused = await post('/api/implement-change', { id: 'PRJ-7' });
    expect(refused).toMatchObject({ status: 400, body: { error: expect.stringContaining('orders.order.create') } });
    expect(fs.readFileSync(featureFile('orders.order.create'), 'utf8')).toBe(before);
    expect((await get('/api/change?id=PRJ-7')).change).toMatchObject({ lifecycle: 'approved', entries: [expect.objectContaining({ stale: true })] });
  });
});

describe('changes in the spec (spec.change.render)', () => {
  it('A1 (R1, R2): the human spec lists what a change adds per entry; the entry links to it', async () => {
    await post('/api/apply-plan', {
      change: { id: 'PRJ-9', name: 'Announce cancellations', tickets: ['PRJ-9'] },
      changes: [await proposal('orders.order.create', { emits: ['orders.order.created', 'orders.order.cancelled'], description: 'Creates an order' }), { kind: 'feature', op: 'delete', id: 'orders.order.notify' }],
    });
    const md = generateSpec(project, (await getStorage()).modelSnapshot(), { languages: ['en'] }).files['en/spec.md'];
    expect(md).toMatch(/## \d+\. Changes/);
    expect(md).toContain('### PRJ-9: Announce cancellations');
    expect(md).toContain('- Added: `emits` **orders.order.cancelled**');
    expect(md).toContain('- Added: `description` Creates an order');
    expect(md).toContain('(`orders.order.notify`) — removed');
    expect(md).toContain('*Pending change: [PRJ-9](#prj-9-announce-cancellations)*');
  });

  it('A2 (R3, R4): the agent chunk of a change is its work package (only what changes); an implemented change is not pending', async () => {
    await post('/api/apply-plan', { change: 'PRJ-10', changes: [await proposal('orders.order.create', { emits: ['orders.order.created', 'orders.order.paid'] })] });
    const files = generateSpec(project, (await getStorage()).modelSnapshot(), { languages: ['en'] }).files;
    const chunk = JSON.parse(files['agent/changes/PRJ-10.json']) as { change: { change: string }; entries: { id: string; fields: { added: { field: string; key: string }[] } }[]; checklist: unknown[] };
    expect(chunk.change.change).toBe('PRJ-10');
    expect(chunk.entries[0].fields.added).toEqual([expect.objectContaining({ field: 'emits', key: 'orders.order.paid' })]);
    expect(files['agent/changes/PRJ-10.json']).not.toContain('"proposed"'); // no full versions
    await post('/api/change-lifecycle', { id: 'PRJ-10', lifecycle: 'approved' });
    await post('/api/implement-change', { id: 'PRJ-10' });
    const after = generateSpec(project, (await getStorage()).modelSnapshot(), { languages: ['en'] }).files;
    expect(after['agent/changes/PRJ-10.json']).toBeUndefined();
    expect(after['en/spec.md']).not.toContain('Pending change');
  });

  it('diff: items by id, values, whole fields, with exact values and the new order of lists', () => {
    const d = entryDiff(
      { name: 'A', requirements: [{ id: 'R1', text: 'one' }, { id: 'R2', text: 'two' }], emits: ['x'], i18n: { ru: { name: 'А' } } },
      { name: 'B', requirements: [{ id: 'R1', text: 'one!' }, { id: 'R3', text: 'three', priority: 'must' }], emits: ['x', 'y'], i18n: { ru: { name: 'Б' } } }
    );
    expect(d.added).toEqual([{ field: 'requirements', key: 'R3', value: { id: 'R3', text: 'three', priority: 'must' } }, { field: 'emits', key: 'y', value: 'y' }]);
    expect(d.removed).toEqual([{ field: 'requirements', key: 'R2', value: { id: 'R2', text: 'two' } }]);
    expect(d.changed).toEqual([{ field: 'name', from: 'A', to: 'B' }, { field: 'requirements', key: 'R1', from: { id: 'R1', text: 'one' }, to: { id: 'R1', text: 'one!' } }]);
    expect(d.reordered).toEqual([]);
  });

  it('diff: nothing is cut, a nested property is a difference, a new order of any list is a difference (A4 of spec.change.render)', () => {
    const long = `${'long text. '.repeat(500)}\nand a new line`;
    const stage = { id: 'ST1', name: 'Ordered', entry_events: ['a'], exit_events: ['b'], performed_by: ['x'] };
    const d = entryDiff(
      { description: 'short', steps: ['a', 'b', 'c'], stages: [stage, { id: 'ST2', name: 'Two' }], tickets: ['T-1', 'T-2'] },
      { description: long, steps: ['c', 'a', 'b'], stages: [{ ...stage, performed_by: ['x', 'y'] }, { id: 'ST2', name: 'Two' }], tickets: ['T-2', 'T-1'] }
    );
    expect(d.changed.find((c) => c.field === 'description')).toEqual({ field: 'description', from: 'short', to: long });
    expect(d.changed.find((c) => c.field === 'stages')).toMatchObject({ key: 'ST1', to: { performed_by: ['x', 'y'] } });
    expect(d.reordered).toEqual([{ field: 'steps', from: ['a', 'b', 'c'], to: ['c', 'a', 'b'] }, { field: 'tickets', from: ['T-1', 'T-2'], to: ['T-2', 'T-1'] }]);
    // ordered lists of items too
    const items = entryDiff({ requirements: [{ id: 'R1', text: 'a' }, { id: 'R2', text: 'b' }] }, { requirements: [{ id: 'R2', text: 'b' }, { id: 'R1', text: 'a' }] });
    expect(items.reordered).toEqual([{ field: 'requirements', from: ['R1', 'R2'], to: ['R2', 'R1'] }]);
    expect([items.added, items.removed, items.changed]).toEqual([[], [], []]);
    // the difference rebuilds the proposed entry
    const was = { description: 'short', steps: ['a', 'b', 'c'], stages: [stage, { id: 'ST2', name: 'Two' }], tickets: ['T-1', 'T-2'] };
    expect(applyEntryDiff(was, d)).toEqual({ description: long, steps: ['c', 'a', 'b'], stages: [{ ...stage, performed_by: ['x', 'y'] }, { id: 'ST2', name: 'Two' }], tickets: ['T-2', 'T-1'] });
  });

  it('A4 (R5) of spec.change.render: in en and ru a 5000-character text, a nested stage and reordered steps are complete in the spec', () => {
    const m = fixtureModel();
    const stream = m.streams![0].data;
    const workflow = m.workflows[0].data;
    const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data;
    const long = `${'A long description of the change. '.repeat(150)}\nSecond line\nEnd marker`;
    expect(long.length).toBeGreaterThan(5000);
    const steps = [...workflow.steps].reverse();
    const stages = stream.stages.map((st, i) => (i === 0 ? { ...st, name: 'Ordered (nested)', exit_events: [...st.exit_events, 'order.paid'], performed_by: ['buyer', 'carrier'] } : st));
    m.changes = [
      ...(m.changes ?? []),
      {
        data: {
          change: 'SHOP-30',
          name: 'Complete',
          lifecycle: 'draft',
          entries: [
            { kind: 'feature', id: create.id, op: 'upsert', data: { ...create, description: long } },
            { kind: 'workflow', id: workflow.workflow, op: 'upsert', data: { ...workflow, steps } },
            { kind: 'stream', id: stream.stream, op: 'upsert', data: { ...stream, stages } },
          ],
        },
        component: 'c1',
      },
    ];
    const files = generateSpec(fixtureProject(root), m, { languages: ['en', 'ru'] }).files;
    for (const [file, reordered] of [['en/spec.md', 'Reordered'], ['ru/spec.md', 'Изменён порядок']]) {
      const md = files[file];
      const section = md.slice(md.indexOf('### SHOP-30'));
      expect(section, file).toContain(': `description` ');
      expect(section, file).toContain(long.replace(/\n/g, '\n  ')); // whole, new lines kept
      expect(section, file).toContain(`${reordered}: \`steps\`: ${workflow.steps.join(', ')} → ${steps.join(', ')}`);
      expect(section, file).toContain('Ordered (nested)');
      expect(section, file).toContain('exit_events: order.created, order.paid');
      expect(section, file).toContain('performed_by: buyer, carrier');
      expect(section, file).not.toContain('…');
    }
    // the chunk of the agent holds the exact values too
    const chunk = files['agent/changes/SHOP-30.json'];
    expect(chunk).toContain(JSON.stringify(long).slice(1, -1));
    expect(chunk).toContain('"reordered"');
  });
});

// PRODUCTCREATOR-59, catalog.entry.stamp
describe('creation and change dates (catalog.entry.stamp)', () => {
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('A1 (R1–R3): a new entry gets both dates; an unchanged save keeps them; a change moves updated only', async () => {
    const storage = await getStorage();
    at('2026-11-29T08:00:00.123Z');
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, description: 'first' }, catalog);
    let f = (await getStorage()).getFeatureById('orders.order.create')!;
    expect(f).toMatchObject({ created: '2026-11-29T08:00:00Z', updated: '2026-11-29T08:00:00Z' });
    at('2026-11-29T09:00:00Z');
    await storage.saveFeature(f, catalog);
    f = (await getStorage()).getFeatureById('orders.order.create')!;
    expect(f).toMatchObject({ created: '2026-11-29T08:00:00Z', updated: '2026-11-29T08:00:00Z' });
    at('2026-11-29T10:00:00Z');
    await storage.saveFeature({ ...f, description: 'second' }, catalog);
    f = (await getStorage()).getFeatureById('orders.order.create')!;
    expect(f).toMatchObject({ created: '2026-11-29T08:00:00Z', updated: '2026-11-29T10:00:00Z' });
    const yamlText = fs.readFileSync(featureFile('orders.order.create'), 'utf8');
    expect(yamlText).toContain('created: ');
    expect(yamlText).toMatch(/updated: '?2026-11-29T10:00:00Z'?/);
  });

  it('A2 (R4): dates sent by a plan are ignored', async () => {
    at('2026-11-29T11:00:00Z');
    await post('/api/apply-plan', { changes: [await proposal('orders.order.create', { description: 'planned', created: '2000-01-01T00:00:00Z', updated: '2000-01-01T00:00:00Z' })] });
    expect((await getStorage()).getFeatureById('orders.order.create')).toMatchObject({ created: '2026-11-29T11:00:00Z', updated: '2026-11-29T11:00:00Z' });
  });

  it('A3 (R5, R6): a proposal carries no dates; implementing stamps updated and keeps created; dates are not in the diff', async () => {
    at('2026-11-29T12:00:00Z');
    const storage = await getStorage();
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, description: 'v1' }, catalog);
    at('2026-11-29T13:00:00Z');
    await post('/api/apply-plan', { change: 'PRJ-59', changes: [await proposal('orders.order.create', { description: 'v2' })] });
    const proposed = (await getStorage()).getChangeById('PRJ-59')!.entries[0].data!;
    expect(proposed.created).toBeUndefined();
    expect(proposed.updated).toBeUndefined();
    expect(entryDiff((await getStorage()).getFeatureById('orders.order.create'), proposed).changed.map((d) => d.field)).toEqual(['description']);
    // a no-op save of the entry does not make the change stale
    await storage.saveFeature((await getStorage()).getFeatureById('orders.order.create')!, catalog);
    expect(changeIssues(validateModel((await getStorage()).modelSnapshot()), 'PRJ-59')).toEqual([]);
    expect((await getStorage()).getChangeById('PRJ-59')).toMatchObject({ created: '2026-11-29T13:00:00Z' });
    await post('/api/change-lifecycle', { id: 'PRJ-59', lifecycle: 'approved' });
    at('2026-11-29T14:00:00Z');
    expect((await post('/api/implement-change', { id: 'PRJ-59' })).status).toBe(200);
    expect((await getStorage()).getFeatureById('orders.order.create')).toMatchObject({ description: 'v2', created: '2026-11-29T12:00:00Z', updated: '2026-11-29T14:00:00Z' });
  });

  it('spec.document.render A4, spec.bundle.generate A4: the human spec shows the dates, the agent chunk carries them', async () => {
    at('2026-11-29T08:00:00Z');
    const storage = await getStorage();
    await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, description: 'first' }, catalog);
    at('2026-11-29T10:30:00Z');
    await storage.saveFeature({ ...(await getStorage()).getFeatureById('orders.order.create')!, description: 'second' }, catalog);
    const files = generateSpec(project, (await getStorage()).modelSnapshot(), { languages: ['en'] }).files;
    expect(files['en/spec.md']).toContain('added 2026-11-29 08:00 UTC · changed 2026-11-29 10:30 UTC');
    expect(JSON.parse(files['agent/features/orders.order.create.json']).feature).toMatchObject({ created: '2026-11-29T08:00:00Z', updated: '2026-11-29T10:30:00Z' });
  });
});

// regression: with "All apps" (no appId) an existing entry is saved where it is stored
describe('saving without a chosen app', () => {
  it('an existing workflow and feature are saved into their component; a new one asks for the app', async () => {
    write(path.relative(root, path.join(catalog, 'workflows/orders.flow.yml')), 'workflow: orders.flow\nname: Flow\nlifecycle: implemented\nsteps:\n  - orders.order.create\n');
    await load();
    const workflow = { workflow: 'orders.flow', name: 'Order flow', lifecycle: 'implemented', steps: ['orders.order.create', 'orders.order.notify'] };
    const saved = await post('/api/save-workflow', { workflow });
    expect(saved.body).toEqual({ success: true, id: 'orders.flow' });
    expect(fs.readFileSync(path.join(catalog, 'workflows/orders.flow.yml'), 'utf8')).toContain('name: Order flow');
    const feature = { ...(await getStorage()).getFeatureById('orders.order.create'), description: 'saved without an app' };
    expect(await post('/api/save', { data: feature })).toMatchObject({ status: 200 });
    expect(fs.readFileSync(featureFile('orders.order.create'), 'utf8')).toContain('saved without an app');
    const fresh = await post('/api/save-workflow', { workflow: { ...workflow, workflow: 'orders.other' } });
    expect(fresh).toMatchObject({ status: 400, body: { error: expect.stringContaining('Choose the app') } });
  });
});

// PRODUCTCREATOR-45 item 2: one pipeline for what a save writes
describe('the entry as it is written', () => {
  it('a UI-only field of the object list (childObjects) is never written', async () => {
    write(path.relative(root, path.join(catalog, 'business-objects/order.yml')), 'id: order\nname: Order\nowner: t\nlifecycle: implemented\nfields:\n  - name: id\n    type: string\n');
    const storage = await load();
    const order = storage.getBusinessObjectById('order')!;
    await storage.saveBusinessObject({ ...order, description: 'x', childObjects: [{ ...order, id: 'order.line' }] }, catalog);
    const text = fs.readFileSync(path.join(catalog, 'business-objects/order.yml'), 'utf8');
    expect(text).toContain('description: x');
    expect(text).not.toContain('childObjects');
  });
});

describe('sizes of a planned change (spec.size.check R5, A2, A3)', () => {
  const plan = async (id: string, extra: Record<string, unknown>) => [await proposal(id, extra)];
  const requirements = (n: number, text: string) => Array.from({ length: n }, (_, i) => ({ id: `R${i + 1}`, text: `${text} ${i}` }));

  it('validate_plan, apply_plan and the stored change give the same report, also for a small plan into a large change', async () => {
    // a large change first: about 40 KB of requirements, above warn of the package (30000)
    const large = await post('/api/apply-plan', { change: 'PRJ-60', changes: await plan('orders.order.create', { requirements: requirements(40, 'x'.repeat(900)) }) });
    expect(large.status).toBe(200);
    const stored = (await get('/api/change?id=PRJ-60')) as { size: { verdict: string; bytes: number; parts: unknown[] } };
    expect(stored.size.verdict).toBe('warn');
    // a small plan into it: the report is the one of the whole change
    const small = await plan('orders.order.notify', { description: 'Tells the buyer' });
    const checked = (await post('/api/validate-plan', { change: 'PRJ-60', changes: small })).body as { size: { verdict: string; bytes: number } };
    expect(checked.size.verdict).toBe('warn');
    expect(checked.size.bytes).toBeGreaterThan(30_000);
    const applied = await post('/api/apply-plan', { change: 'PRJ-60', changes: small });
    expect(applied.status).toBe(200);
    const written = (await get('/api/change?id=PRJ-60')) as { size: unknown };
    expect(applied.body.size).toEqual(checked.size);
    expect(written.size).toEqual(checked.size);
    // a plan with no change has no report
    expect((await post('/api/validate-plan', { changes: small })).body.size).toBeUndefined();
  });

  it('a no-go draft is written, and the report says what is over; the change page data and the hand-over agree', async () => {
    updateProject(root, { limits: { item: { warn: 100, block: 500 } } });
    const applied = await post('/api/apply-plan', { change: 'PRJ-61', changes: await plan('orders.order.create', { requirements: [{ id: 'R1', text: 'y'.repeat(900) }] }) });
    expect(applied.status).toBe(200);
    expect(applied.body.size).toMatchObject({ verdict: 'no-go', parts: [expect.objectContaining({ part: 'item', what: 'feature orders.order.create, requirements R1', level: 'no-go', block: 500 })] });
    expect(fs.existsSync(path.join(catalog, 'changes/PRJ-61.yml'))).toBe(true);
    const page = (await get('/api/change?id=PRJ-61')) as { size: unknown; change: { entries: unknown[] } };
    expect(page.size).toEqual(applied.body.size);
    expect(page.change.entries).toHaveLength(1); // reading the change is not a hand-over: the plan is there to fix
    const id = (await getStorage()).getAllProjects()[0].id;
    // the work cannot be handed over
    const work = await dispatch(new Request(`http://pc.local/api/work-package?project=${id}&change=PRJ-61`));
    expect(work.status).toBe(409);
    const body = (await work.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['code', 'error', 'size', 'target']);
    expect(JSON.stringify(body)).not.toContain('yyyyyyyy');
    // the limit is raised in the file: it works at once, without a restart
    updateProject(root, { limits: { item: { warn: 100, block: 5000 } } });
    const again = await dispatch(new Request(`http://pc.local/api/work-package?project=${id}&change=PRJ-61`));
    expect(again.status).toBe(200);
    expect(((await again.json()) as { entries: unknown[]; size: { verdict: string } }).size.verdict).toBe('warn');
  });

  it('a plan with a change that cannot be handed over for another reason: an invalid limit is no-go in every report', async () => {
    fs.appendFileSync(path.join(root, PROJECT_FILE), 'limits:\n  package:\n    warn: many\n');
    const checked = (await post('/api/validate-plan', { change: 'PRJ-62', changes: await plan('orders.order.create', { description: 'x' }) })).body as { size: { verdict: string; invalid: { path: string }[] } };
    expect(checked.size).toMatchObject({ verdict: 'no-go', invalid: [expect.objectContaining({ path: 'package.warn' })] });
  });
});

describe('an added or removed value of a plain list is shown once (catalog.change.review R7)', () => {
  it('the key is shown only where it says something the text does not', async () => {
    const { itemText } = await import('../src/change/diff');
    const d = entryDiff({ tickets: ['A-1'], requirements: [{ id: 'R1', text: 'one' }] }, { tickets: ['A-1', 'PRODUCTCREATOR-19'], requirements: [{ id: 'R1', text: 'one' }, { id: 'R2', text: 'two', priority: 'must' }] });
    expect(d.added.map((x) => [x.field, x.key])).toEqual([['tickets', 'PRODUCTCREATOR-19'], ['requirements', 'R2']]);
    expect(itemText(d.added[0])).toEqual({ text: 'PRODUCTCREATOR-19' });
    expect(itemText(d.added[1])).toEqual({ key: 'R2', text: 'two\npriority: must' });
    const r = entryDiff({ emits: ['a.b', 'c.d'], fields: [{ name: 'total', type: 'int' }] }, { emits: ['a.b'], fields: [] });
    expect(r.removed.map((x) => itemText(x))).toEqual([{ text: 'c.d' }, { key: 'total', text: 'type: int' }]);
    // a key that differs from the value stays; nothing is lost
    expect(itemText({ key: 'K', value: 'text' })).toEqual({ key: 'K', text: 'text' });
    expect(itemText({ value: 'whole' })).toEqual({ text: 'whole' });
    expect(itemText({ key: '7', value: 7 })).toEqual({ text: '7' });
  });
});

// PRODUCTCREATOR-19: catalog.change.apply R5, validation.change.check R6, catalog.change.review R8
describe('entries of an approved change become approved', () => {
  const component = () => project.components[0].id;
  const newFeature = (id: string, extra: Record<string, unknown> = {}) => {
    const [bounded_context, entity, action] = id.split('.');
    return {
      kind: 'feature',
      component: component(),
      data: { id, name: id, bounded_context, entity, action, owner: 't', lifecycle: 'draft', description: 'd', requirements: [{ id: 'R1', text: 'does it', priority: 'must' }], ...extra },
    };
  };
  const lifecycleOf = (id: string) => (yaml.load(fs.readFileSync(featureFile(id), 'utf8')) as { lifecycle: string }).lifecycle;
  const strict = async () => {
    updateProject(root, { checks: { mode: 'strict' } });
    project = openProject(root).project;
    await load();
  };
  const issuesOf = async (id: string) => changeIssues(validateModel((await getStorage()).modelSnapshot()), id);
  const approve = (id: string) => post('/api/change-lifecycle', { id, lifecycle: 'approved' });

  async function existing(id: string, lifecycle: string) {
    write(path.relative(root, featureFile(id)), card(id).replace('lifecycle: implemented', `lifecycle: ${lifecycle}`));
    await load();
  }
  // every file and folder of every component catalog as it is on the disk, byte for byte (nothing is left out of the
  // comparison: a rolled back write must not leave a new `updated`, a temporary file or an empty folder)
  const diskOf = () => {
    const files: Record<string, string> = {};
    const dirs: string[] = [];
    const walk = (dir: string) => {
      dirs.push(path.relative(root, dir));
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files[path.relative(root, full)] = fs.readFileSync(full).toString('utf8');
      }
    };
    for (const c of project.components) if (fs.existsSync(path.join(root, c.catalog))) walk(path.join(root, c.catalog));
    return { files: Object.fromEntries(Object.entries(files).sort((x, y) => compareEn(x[0], y[0]))), dirs: dirs.sort(compareEn) };
  };
  // the entries of a storage with their dates and the files they are read from, by id (the store lists rows in the
  // order they were put in, which is not content)
  const entriesOf = (storage: FunctionStorage) => {
    const by = <T,>(items: T[], key: (item: T) => string) => [...items].sort((a, b) => compareEn(key(a), key(b)));
    const model = storage.modelSnapshot();
    const where = (list: { data: object; file?: string }[], key: (data: never) => string) => by(list.map((e) => [key(e.data as never), e.file ? path.relative(root, e.file) : null] as [string, string | null]), (x) => x[0]);
    return JSON.parse(
      JSON.stringify({
        features: by(storage.getAllFeatures(), (f) => f.id),
        objects: by(storage.getAllBusinessObjects(), (o) => o.id),
        workflows: by(storage.getAllWorkflows(), (w) => w.workflow),
        streams: by(storage.getAllStreams(), (s) => s.stream),
        changes: by(storage.getAllChanges(), (c) => c.change),
        edges: by(storage.getEdges() as { source: string; event: string; target: string }[], (e) => `${e.source}|${e.event}|${e.target}`),
        files: [where(model.features, (d: { id: string }) => d.id), where(model.objects, (d: { id: string }) => d.id), where(model.workflows, (d: { workflow: string }) => d.workflow), where(model.streams ?? [], (d: { stream: string }) => d.stream), where(model.changes ?? [], (d: { change: string }) => d.change)],
      }),
    );
  };
  const treeOf = async () => ({ ...diskOf(), entries: entriesOf(await getStorage()) });
  // the store is what a new start would read from the files now, whatever they hold (edited, removed, broken)
  const storeIsOnDisk = async () => {
    const fresh = new FunctionStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
    await fresh.initialize();
    expect(entriesOf(await getStorage())).toEqual(entriesOf(fresh));
  };

  it('catalog.change.apply A3 (R5): only the entries proposed as draft become approved; the answer lists them; the change keeps what was written', async () => {
    await existing('orders.order.pay', 'approved');
    await existing('orders.order.ship', 'deprecated');
    await existing('orders.order.old', 'implemented');
    const plan = [
      newFeature('orders.order.cancel'),
      { kind: 'business_object', component: component(), data: { id: 'cancel_reason', name: 'Cancel reason', owner: 't', lifecycle: 'draft', fields: [{ name: 'text', type: 'string' }] } },
      { kind: 'workflow', component: component(), data: { workflow: 'orders.cancelflow', name: 'Cancel flow', lifecycle: 'draft', steps: ['orders.order.create'] } },
      { kind: 'stream', component: component(), data: { stream: 'orders.cancel', name: 'Cancel', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'Cancel', entry_events: ['orders.order.created'], exit_events: ['orders.order.created'], features: ['orders.order.create'] }] } },
      await proposal('orders.order.create', { lifecycle: 'draft', description: 'was implemented' }),
      await proposal('orders.order.pay', { lifecycle: 'approved', description: 'pay' }),
      await proposal('orders.order.notify', { lifecycle: 'implemented', description: 'notify' }),
      await proposal('orders.order.ship', { lifecycle: 'deprecated', description: 'ship' }),
      { kind: 'feature', op: 'delete', id: 'orders.order.old' },
    ];
    const planned = await post('/api/apply-plan', { change: 'PRJ-19', changes: plan });
    expect(planned.status, JSON.stringify(planned.body)).toBe(200);
    expect((await approve('PRJ-19')).status).toBe(200);
    // approving does not touch the stored proposals
    const proposed = (await getStorage()).getChangeById('PRJ-19')!;
    expect(proposed.entries.filter((e) => e.data?.lifecycle === 'draft').map((e) => e.id).sort()).toEqual(['cancel_reason', 'orders.cancel', 'orders.cancelflow', 'orders.order.cancel', 'orders.order.create']);

    const result = await post('/api/implement-change', { id: 'PRJ-19' });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.approved).toEqual([
      { kind: 'feature', id: 'orders.order.cancel' },
      { kind: 'business_object', id: 'cancel_reason' },
      { kind: 'workflow', id: 'orders.cancelflow' },
      { kind: 'stream', id: 'orders.cancel' },
      { kind: 'feature', id: 'orders.order.create' },
    ]);
    const storage = await getStorage();
    expect(storage.getFeatureById('orders.order.cancel')?.lifecycle).toBe('approved');
    expect(storage.getBusinessObjectById('cancel_reason')?.lifecycle).toBe('approved');
    expect(storage.getWorkflowById('orders.cancelflow')?.lifecycle).toBe('approved');
    expect(storage.getStreamById('orders.cancel')?.lifecycle).toBe('approved');
    expect(lifecycleOf('orders.order.create')).toBe('approved');
    expect(lifecycleOf('orders.order.pay')).toBe('approved');
    expect(lifecycleOf('orders.order.notify')).toBe('implemented');
    expect(lifecycleOf('orders.order.ship')).toBe('deprecated');
    expect(fs.existsSync(featureFile('orders.order.old'))).toBe(false);
    // the change keeps the written versions, and is implemented
    const kept = storage.getChangeById('PRJ-19')!;
    expect(kept.lifecycle).toBe('implemented');
    expect(Object.fromEntries(kept.entries.filter((e) => e.op !== 'delete').map((e) => [e.id, e.data?.lifecycle]))).toEqual({
      'orders.order.cancel': 'approved',
      cancel_reason: 'approved',
      'orders.cancelflow': 'approved',
      'orders.cancel': 'approved',
      'orders.order.create': 'approved',
      'orders.order.pay': 'approved',
      'orders.order.notify': 'implemented',
      'orders.order.ship': 'deprecated',
    });
    // A1 (R1): apart from the lifecycle the entries are as proposed
    expect(storage.getFeatureById('orders.order.create')).toMatchObject({ description: 'was implemented' });
  });

  it('catalog.change.apply A3 (R5): a failed write is rolled back, entries and change as before; a change that cannot be saved too', async () => {
    const plan = [newFeature('orders.order.cancel'), await proposal('orders.order.create', { lifecycle: 'draft', description: 'again' })];
    await post('/api/apply-plan', { change: 'PRJ-FAIL', changes: plan });
    await approve('PRJ-FAIL');
    const before = await treeOf();
    const storage = await getStorage();
    // the second entry cannot be written
    const real = storage.saveEntry.bind(storage);
    let calls = 0;
    const spy = vi.spyOn(storage, 'saveEntry').mockImplementation(async (...args) => (++calls === 2 ? { success: false, error: 'disk full' } : real(...args)));
    const failed = await post('/api/implement-change', { id: 'PRJ-FAIL' });
    expect(failed.status).toBe(500);
    spy.mockRestore();
    expect(await treeOf()).toEqual(before);
    // the change cannot be marked implemented: the entries written before are taken back
    const saveChange = vi.spyOn(storage, 'saveChange').mockResolvedValue({ success: false, error: 'locked', lifecycle: 'implemented', approvalReset: false } as Awaited<ReturnType<typeof storage.saveChange>>);
    const failedChange = await post('/api/implement-change', { id: 'PRJ-FAIL' });
    expect(failedChange.status).toBe(500);
    expect(String(failedChange.body.error)).toContain('rolled back');
    saveChange.mockRestore();
    expect(await treeOf()).toEqual(before);
    expect((await getStorage()).getChangeById('PRJ-FAIL')).toMatchObject({ lifecycle: 'approved' });
    // a real partial write: the change file is written (implemented), then the save reports an error
    const realSave = storage.saveChange.bind(storage);
    let first = true;
    const partial = vi.spyOn(storage, 'saveChange').mockImplementation(async (data, target) => {
      const saved = await realSave(data, target);
      if (first) {
        first = false;
        return { ...saved, success: false, error: 'late failure' };
      }
      return saved;
    });
    const half = await post('/api/implement-change', { id: 'PRJ-FAIL' });
    partial.mockRestore();
    expect(half.status).toBe(500);
    expect(await treeOf()).toEqual(before);
    expect((await getStorage()).getChangeById('PRJ-FAIL')).toMatchObject({ lifecycle: 'approved', entries: [{ data: { lifecycle: 'draft' } }, { data: { lifecycle: 'draft' } }] });
    // and it still works afterwards
    expect((await post('/api/implement-change', { id: 'PRJ-FAIL' })).status).toBe(200);
  });

  // catalog.change.apply R6, A4: a failed write puts back the files of this write, and only those; the same for a
  // direct apply_plan. Failures are made below the save code (the file adapter), so that the real save runs.
  describe.each(['implement_change', 'apply_plan'] as const)('a failed %s (catalog.change.apply R6, A4)', (mode) => {
    type Paths = ReturnType<typeof pathsOf>;
    const adapterOf = (storage: FunctionStorage) => (storage as unknown as { fileSystem: FileSystemAdapter }).fileSystem;
    // a hand-written file: its own key order and a comment, no dates
    const HAND = 'lifecycle: implemented\n# written by hand: keep this comment and this key order\nowner: team\nname: orders.order.create\nid: orders.order.create\nbounded_context: orders\nentity: order\naction: create\n';
    let other: string;
    const rel = (file: string) => path.relative(root, file);
    const pathsOf = () => {
      const dirOther = path.join(root, project.components.find((c) => c.id === other)!.catalog);
      return {
        create: featureFile('orders.order.create'), // changed
        cancel: featureFile('orders.order.cancel'), // new
        cart: featureFile('shop.cart.add'), // new, in a folder this write creates
        move: featureFile('orders.order.move'), // moved: the old file
        movedTo: path.join(dirOther, 'features/orders/order.move.yml'), // moved: the new file
        old: featureFile('orders.order.old'), // removed
        fresh: path.join(dirOther, 'features/orders/order.fresh.yml'), // new, in the other component
        audit: featureFile('orders.order.audit'), // not in the write
        refund: featureFile('orders.order.refund'), // not in the write
        change: Object.keys(diskOf().files).map((f) => path.join(root, f)).find((f) => f.includes('PRJ-ROLL')) ?? '', // implement_change only
      };
    };
    // the failing step is the last one: the change file, or (apply_plan) the last entry
    const lastOf = (p: Paths) => (mode === 'implement_change' ? p.change : p.fresh);

    async function scenario() {
      const component = saveComponent(root, { name: 'Other', slug: 'other', path: 'other', kind: 'service', openapi: [], openapiGenerate: undefined, emits: [] } as Parameters<typeof saveComponent>[1]);
      project = openProject(root).project;
      other = project.components.find((c) => c.id === component.id)!.id;
      write(path.relative(root, featureFile('orders.order.create')), HAND);
      for (const id of ['orders.order.old', 'orders.order.move', 'orders.order.audit', 'orders.order.refund']) write(path.relative(root, featureFile(id)), card(id));
      await load();
      const storage = await getStorage();
      // one entry saved once in the normal form (it has dates), the others hand-written (they have none)
      await storage.saveFeature({ ...storage.getFeatureById('orders.order.notify')!, description: 'normal form' }, catalog);
      const plan = [
        await proposal('orders.order.create', { lifecycle: 'draft', description: 'changed' }),
        newFeature('orders.order.cancel'),
        newFeature('shop.cart.add'),
        { ...(await proposal('orders.order.move', { description: 'moved' })), component: other },
        { kind: 'feature', op: 'delete', id: 'orders.order.old' },
        { ...newFeature('orders.order.fresh'), component: other },
      ];
      if (mode === 'implement_change') {
        expect((await post('/api/apply-plan', { change: 'PRJ-ROLL', changes: plan })).status).toBe(200);
        await approve('PRJ-ROLL');
      }
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(Date.now() + 2 * 3600 * 1000)); // a new stamp would differ
      const run = () => (mode === 'implement_change' ? post('/api/implement-change', { id: 'PRJ-ROLL' }) : post('/api/apply-plan', { changes: plan }));
      return { storage, adapter: adapterOf(storage), p: pathsOf(), run };
    }
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
      partial.file = null;
    });

    /** A save of `file` that fails before it is written, after it was written, or when it is read back */
    const failSave = (adapter: FileSystemAdapter, file: string, flavor: 'before' | 'after' | 'load', whenFailing?: () => void) => {
      if (flavor === 'load') {
        const realLoad = adapter.loadYamlFile.bind(adapter);
        let armed = true;
        vi.spyOn(adapter, 'loadYamlFile').mockImplementation(((f: string) => {
          if (armed && f === file) {
            armed = false;
            whenFailing?.();
            throw new Error('cannot read it back');
          }
          return realLoad(f);
        }) as typeof adapter.loadYamlFile);
        return;
      }
      const real = adapter.saveYamlFile.bind(adapter);
      vi.spyOn(adapter, 'saveYamlFile').mockImplementation(((f: string, data: unknown) => {
        if (f !== file) return real(f, data);
        if (flavor === 'after') real(f, data);
        whenFailing?.();
        return false;
      }) as typeof adapter.saveYamlFile);
    };
    /** The removal of `file` does not happen, or happens and then reports an error (returned or thrown) */
    const failDelete = (adapter: FileSystemAdapter, file: string, flavor: 'before' | 'after' | 'throws-after') => {
      const real = adapter.deleteFile.bind(adapter);
      vi.spyOn(adapter, 'deleteFile').mockImplementation((f: string) => {
        if (f !== file) return real(f);
        if (flavor === 'before') return false;
        real(f);
        if (flavor === 'throws-after') throw new Error('boom');
        return false;
      });
    };
    /** The last step fails; `person` acts at that moment, when every file of this write has been written */
    const failLast = (adapter: FileSystemAdapter, p: Paths, person: () => void) =>
      failSave(adapter, lastOf(p), 'before', () => {
        expect([p.cancel, p.cart, p.movedTo, ...(mode === 'implement_change' ? [p.fresh] : [])].every((f) => fs.existsSync(f)) && !fs.existsSync(p.old) && !fs.existsSync(p.move)).toBe(true);
        person();
      });
    const edit = (file: string) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^name: .*$/m, 'name: EDITED BY A PERSON'));
    const without = (files: Record<string, string>, ...drop: string[]) => Object.fromEntries(Object.entries(files).filter(([f]) => !drop.includes(f)));

    type Case = [string, (adapter: FileSystemAdapter, p: Paths) => void, boolean];
    const cases: Case[] = [
      ['a changed entry: its file is not written', (a, p) => failSave(a, p.create, 'before'), true],
      ['a changed entry: its file is written, then the save reports an error', (a, p) => failSave(a, p.create, 'after'), true],
      ['a changed entry: its file is written, then reading it back fails', (a, p) => failSave(a, p.create, 'load'), true],
      ['a new entry: its file is not written', (a, p) => failSave(a, p.cancel, 'before'), true],
      ['a new entry: its file is written, then the save reports an error', (a, p) => failSave(a, p.cancel, 'after'), true],
      ['a new entry: its file is written, then reading it back fails', (a, p) => failSave(a, p.cancel, 'load'), true],
      ['a new entry in a folder this write creates: written, then the save fails', (a, p) => failSave(a, p.cart, 'after'), true],
      ['a moved entry: the old file is removed, the new one is not written', (a, p) => failSave(a, p.movedTo, 'before'), true],
      ['a moved entry: the new file is written, then the save reports an error', (a, p) => failSave(a, p.movedTo, 'after'), true],
      ['a moved entry: the new file is written, then reading it back fails', (a, p) => failSave(a, p.movedTo, 'load'), true],
      ['a moved entry: the old file is removed, then the removal throws', (a, p) => failDelete(a, p.move, 'throws-after'), true],
      ['a removed entry: the removal does not happen', (a, p) => failDelete(a, p.old, 'before'), true],
      ['a removed entry: the file is removed, then the removal reports an error', (a, p) => failDelete(a, p.old, 'after'), true],
      ['the last entry is written, then the save reports an error', (a, p) => failSave(a, p.fresh, 'after'), true],
      ['the change is not saved', (a, p) => failSave(a, p.change, 'before'), false],
      ['the change file is written, then the save reports an error', (a, p) => failSave(a, p.change, 'after'), false],
      ['the change file is written, then reading it back fails', (a, p) => failSave(a, p.change, 'load'), false],
    ];
    it.each(cases.filter(([, , both]) => both || mode === 'implement_change'))('%s: every file with its dates, the folders and the store are as before', async (_name, fail) => {
      const { storage, adapter, p, run } = await scenario();
      const before = await treeOf();
      fail(adapter, p);
      const failed = await run();
      expect(failed.status, JSON.stringify(failed.body)).toBe(500);
      expect(String(failed.body.error)).toContain('rolled back');
      expect(failed.body.notPutBack).toBeUndefined();
      expect(await treeOf()).toEqual(before);
      await storeIsOnDisk();
      if (mode === 'implement_change') expect(storage.getChangeById('PRJ-ROLL')).toMatchObject({ lifecycle: 'approved' });
      expect(fs.existsSync(p.old)).toBe(true);
      expect(fs.existsSync(p.movedTo)).toBe(false);
      expect(fs.existsSync(path.dirname(p.cart))).toBe(false);
    });

    it('the same write succeeds: dates are new, created is kept, the moved entry is in the other component, no temporary file is left', async () => {
      const { storage, p, run } = await scenario();
      const result = await run();
      expect(result.status, JSON.stringify(result.body)).toBe(200);
      expect(storage.getFeatureById('orders.order.create')).toMatchObject({ description: 'changed', updated: expect.any(String) });
      expect(fs.existsSync(p.old)).toBe(false);
      expect(fs.existsSync(p.move)).toBe(false);
      expect(fs.existsSync(p.movedTo)).toBe(true);
      expect(Object.keys(diskOf().files).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    });

    it('people edit, add and remove other files meanwhile: all of it is kept, everything else is as before', async () => {
      const { storage, adapter, p, run } = await scenario();
      const before = await treeOf();
      const added = featureFile('orders.order.extra');
      const inNewFolder = path.join(catalog, 'features/people/theirs.yml');
      failLast(adapter, p, () => {
        edit(p.audit);
        fs.writeFileSync(added, card('orders.order.extra'));
        fs.mkdirSync(path.dirname(inNewFolder), { recursive: true });
        fs.writeFileSync(inNewFolder, card('people.team.theirs'));
        fs.rmSync(p.refund);
      });
      const failed = await run();
      expect(failed.status, JSON.stringify(failed.body)).toBe(500);
      expect(String(failed.body.error)).toContain('rolled back');
      const after = diskOf();
      expect(after.files).toEqual({
        ...without(before.files, rel(p.audit), rel(p.refund)),
        [rel(p.audit)]: fs.readFileSync(p.audit, 'utf8'),
        [rel(added)]: card('orders.order.extra'),
        [rel(inNewFolder)]: card('people.team.theirs'),
      });
      expect(after.files[rel(p.audit)]).toContain('EDITED BY A PERSON');
      expect(after.dirs).toEqual([...before.dirs, rel(path.dirname(inNewFolder))].sort(compareEn));
      // the rollback reads again only the files of this write: the store follows the other files through the
      // watcher (tested below), so it is as it was before the write
      expect((await treeOf()).entries).toEqual(before.entries);
      expect(storage.getFeatureById('orders.order.refund')).not.toBeNull();
    });

    it('a file of this write that a person edited since keeps the edit and is named; every other file is put back', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      failLast(adapter, p, () => edit(p.create));
      const failed = await run();
      expect(failed.status).toBe(500);
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect(String(failed.body.error)).toContain(p.create);
      expect(failed.body.notPutBack).toEqual([{ file: p.create, reason: expect.stringContaining('changed by someone else') }]);
      const after = diskOf();
      expect(after.files[rel(p.create)]).toContain('EDITED BY A PERSON');
      expect(without(after.files, rel(p.create))).toEqual(without(before.files, rel(p.create)));
      expect(after.dirs).toEqual(before.dirs);
      expect((await getStorage()).getFeatureById('orders.order.create')?.name).toBe('EDITED BY A PERSON');
      await storeIsOnDisk();
    });

    it('a new file of this write that a person edited since is not deleted and is named; the other new files are removed', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      failLast(adapter, p, () => edit(p.cancel));
      const failed = await run();
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect((failed.body.notPutBack as { file: string }[]).map((f) => f.file)).toEqual([p.cancel]);
      const after = diskOf();
      expect(after.files[rel(p.cancel)]).toContain('EDITED BY A PERSON');
      expect(without(after.files, rel(p.cancel))).toEqual(before.files);
      expect(after.dirs).toEqual(before.dirs);
      expect((await getStorage()).getFeatureById('orders.order.cancel')?.name).toBe('EDITED BY A PERSON');
      await storeIsOnDisk();
    });

    it('a person removes a file of this write that changed an entry: it stays removed, is named, and the store does not hold it', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      failLast(adapter, p, () => fs.rmSync(p.create));
      const failed = await run();
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect(failed.body.notPutBack).toEqual([{ file: p.create, reason: expect.stringContaining('removed') }]);
      expect(diskOf().files).toEqual(without(before.files, rel(p.create)));
      expect((await getStorage()).getFeatureById('orders.order.create')).toBeNull();
      await storeIsOnDisk();
    });

    it('a person removes a new file of this write: nothing is left to put back, so nothing is named', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      failLast(adapter, p, () => fs.rmSync(p.cancel));
      const failed = await run();
      expect(String(failed.body.error)).toContain('rolled back');
      expect(await treeOf()).toEqual(before);
      await storeIsOnDisk();
    });

    it.each([
      ['removed', 'old', 'orders.order.old'],
      ['moved', 'move', 'orders.order.move'],
    ] as const)('a person creates a file where a %s entry used to be: it is neither overwritten nor deleted, and it is named', async (_what, key, id) => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      failLast(adapter, p, () => fs.writeFileSync(p[key], card(id, 'description: written by a person\n')));
      const failed = await run();
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect(failed.body.notPutBack).toEqual([{ file: p[key], reason: expect.stringContaining('created there') }]);
      const after = diskOf();
      expect(after.files[rel(p[key])]).toContain('written by a person');
      expect(without(after.files, rel(p[key]))).toEqual(without(before.files, rel(p[key])));
      expect((await getStorage()).getFeatureById(id)?.description).toBe('written by a person');
      await storeIsOnDisk();
    });

    it('a folder this write created is removed when empty and kept when a person put a file in it', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      const theirs = path.join(path.dirname(p.cart), 'theirs.yml');
      failLast(adapter, p, () => fs.writeFileSync(theirs, card('shop.cart.theirs')));
      const failed = await run();
      expect(String(failed.body.error)).toContain('rolled back');
      const after = diskOf();
      expect(after.files).toEqual({ ...before.files, [rel(theirs)]: card('shop.cart.theirs') });
      expect(after.dirs).toEqual([...before.dirs, rel(path.dirname(p.cart))].sort(compareEn));
      expect((await treeOf()).entries).toEqual(before.entries);
    });

    it.each([
      ['a changed entry', 'create'],
      ['a new entry', 'cancel'],
    ] as const)('%s is only partly written: it is not taken for a person\'s file, is left, and is named; the others are put back', async (_what, key) => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      partial.file = p[key];
      failSave(adapter, p.fresh, 'before');
      const failed = await run();
      expect(failed.status).toBe(500);
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect(failed.body.notPutBack).toEqual([{ file: p[key], reason: expect.stringContaining('only partly written') }]);
      const after = diskOf();
      expect(after.files[rel(p[key])]).not.toBe(before.files[rel(p[key])]);
      expect(without(after.files, rel(p[key]))).toEqual(without(before.files, rel(p[key])));
      await storeIsOnDisk();
    });

    it('a file of this write that a person broke is left and named, and the store does not hold it', async () => {
      const { adapter, p, run } = await scenario();
      failLast(adapter, p, () => fs.writeFileSync(p.cancel, 'id: [this is: not yaml\n'));
      const failed = await run();
      expect((failed.body.notPutBack as { file: string }[]).map((f) => f.file)).toEqual([p.cancel]);
      expect((await getStorage()).getFeatureById('orders.order.cancel')).toBeNull();
      await storeIsOnDisk();
    });

    it('a save by a person in the app while the write runs is not part of the write: it is not undone', async () => {
      const { storage, adapter, p, run } = await scenario();
      // the person's call starts outside the write and continues when the last step fails
      let open!: () => void;
      const gate = new Promise<void>((resolve) => (open = resolve));
      const person = (async () => {
        await gate;
        await storage.saveFeature({ ...storage.getFeatureById('orders.order.audit')!, description: 'saved by a person' }, catalog);
      })();
      failLast(adapter, p, open);
      const failed = await run();
      await person;
      expect(String(failed.body.error)).toContain('rolled back');
      expect(fs.readFileSync(p.audit, 'utf8')).toContain('saved by a person');
      expect(storage.getFeatureById('orders.order.audit')?.description).toBe('saved by a person');
      await storeIsOnDisk();
    });

    it('late, repeated and misordered watcher events for the files of the write and for the edits of people leave the store equal to a fresh load of the files', async () => {
      const { storage, p, run } = await scenario();
      // the storage's own watcher handlers, taken from a watcher that is then closed: no real event can arrive,
      // every event below is sent by the test, so the result does not depend on the timing of the file system
      (storage as unknown as { setupWatcher: () => void }).setupWatcher();
      const watcher = (storage as unknown as { watcher: { listeners: (e: string) => ((f: string) => unknown)[]; close: () => Promise<void> } }).watcher;
      const handlers = { add: watcher.listeners('add')[0], change: watcher.listeners('change')[0], unlink: watcher.listeners('unlink')[0] };
      await watcher.close();
      const send = async (event: 'add' | 'change' | 'unlink', file: string) => {
        await handlers[event](file);
      };
      const before = await treeOf();
      const added = featureFile('orders.order.extra');
      failLast(adapterOf(storage), p, () => {
        edit(p.audit);
        fs.writeFileSync(added, card('orders.order.extra'));
        fs.rmSync(p.refund);
      });
      const failed = await run();
      expect(String(failed.body.error)).toContain('rolled back');
      // right after the rollback, with no event yet: the entries of the write are as before (the others are not seen yet)
      expect((await treeOf()).entries).toEqual(before.entries);
      // the write's files that exist again: a late delete, then the add that follows, then repeats
      for (const file of [p.create, p.move, p.old]) for (const event of ['unlink', 'add', 'change', 'add', 'change'] as const) await send(event, file);
      // the write's files that are gone: late adds and changes of what was there for a moment, deletes last
      for (const file of [p.cancel, p.cart, p.movedTo, p.fresh]) for (const event of ['add', 'change', 'unlink', 'add', 'unlink', 'unlink'] as const) await send(event, file);
      // the temporary file of a save is no entry
      const tmp = `${p.create}.ab12cd34.tmp`;
      fs.writeFileSync(tmp, fs.readFileSync(p.create)); // while it is there, events come for it, and for its removal
      for (const event of ['add', 'change'] as const) await send(event, tmp);
      fs.rmSync(tmp);
      await send('unlink', tmp);
      // the edits of people, repeated
      for (const event of ['change', 'change'] as const) await send(event, p.audit);
      for (const event of ['add', 'add', 'change'] as const) await send(event, added);
      for (const event of ['unlink', 'unlink'] as const) await send(event, p.refund);
      await storeIsOnDisk();
      expect(storage.getFeatureById('orders.order.audit')?.name).toBe('EDITED BY A PERSON');
      expect(storage.getFeatureById('orders.order.extra')).not.toBeNull();
      expect(storage.getFeatureById('orders.order.refund')).toBeNull();
      expect(storage.getFeatureById('orders.order.cancel')).toBeNull();
      expect(storage.getFeatureById('orders.order.create')?.description).not.toBe('changed');
    });

    describe('what the rollback does with a file that needs nothing, or must be left alone (R6)', () => {
      const asRoot = process.getuid?.() === 0; // permissions do not apply to root
      /** A small write: a new entry in the other component, and the changed entry `create`, in this order or the other */
      async function small(order: 'create-first' | 'create-last') {
        const component = saveComponent(root, { name: 'Other', slug: 'other', path: 'other', kind: 'service', openapi: [], openapiGenerate: undefined, emits: [] } as Parameters<typeof saveComponent>[1]);
        project = openProject(root).project;
        other = project.components.find((c) => c.id === component.id)!.id;
        await load();
        const storage = await getStorage();
        const fresh = { ...newFeature('orders.order.fresh'), component: other };
        const create = await proposal('orders.order.create', { description: 'changed' });
        const plan = order === 'create-first' ? [create, fresh] : [fresh, create];
        if (mode === 'implement_change') {
          expect((await post('/api/apply-plan', { change: 'PRJ-SMALL', changes: plan })).status).toBe(200);
          await approve('PRJ-SMALL');
        }
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(Date.now() + 2 * 3600 * 1000));
        const run = () => (mode === 'implement_change' ? post('/api/implement-change', { id: 'PRJ-SMALL' }) : post('/api/apply-plan', { changes: plan }));
        return { storage, adapter: adapterOf(storage), p: pathsOf(), run };
      }
      /** Runs the real save of `file`, after `beforeIt` */
      const realSaveAfter = (adapter: FileSystemAdapter, file: string, beforeIt: () => void) => {
        const real = adapter.saveYamlFile.bind(adapter);
        vi.spyOn(adapter, 'saveYamlFile').mockImplementation(((f: string, data: unknown) => {
          if (f === file) beforeIt();
          return real(f, data);
        }) as typeof adapter.saveYamlFile);
      };

      it.skipIf(asRoot)('the folder of the last file becomes read-only just before its save: that save fails, the file still has its old bytes and is not named', async () => {
        const { adapter, p, run } = await small('create-last');
        const before = await treeOf();
        realSaveAfter(adapter, p.create, () => fs.chmodSync(path.dirname(p.create), 0o555));
        const failed = await run().finally(() => fs.chmodSync(path.dirname(p.create), 0o755));
        expect(failed.status, JSON.stringify(failed.body)).toBe(500);
        expect(String(failed.body.error)).toContain('rolled back');
        expect(failed.body.notPutBack).toBeUndefined();
        expect(await treeOf()).toEqual(before);
        await storeIsOnDisk();
      });

      it('a person removed the folder of a file of this write: the folder is not made again, the file stays removed and is named', async () => {
        const { storage, adapter, p, run } = await small('create-first');
        const folder = path.dirname(p.create);
        failSave(adapter, p.fresh, 'before', () => fs.rmSync(folder, { recursive: true, force: true }));
        const failed = await run();
        expect(String(failed.body.error)).not.toContain('rolled back');
        expect(failed.body.notPutBack).toEqual([{ file: p.create, reason: expect.stringContaining('removed') }]);
        expect(fs.existsSync(folder)).toBe(false);
        expect(storage.getFeatureById('orders.order.create')).toBeNull();
      });

      it.skipIf(asRoot)('a file of this write that a person made read-only is neither replaced nor deleted, and is named; the others are put back', async () => {
        const { adapter, p, run } = await small('create-first');
        const before = await treeOf();
        failSave(adapter, p.fresh, 'before', () => fs.chmodSync(p.create, 0o444));
        const failed = await run();
        expect(String(failed.body.error)).not.toContain('rolled back');
        expect(failed.body.notPutBack).toEqual([{ file: p.create, reason: expect.stringContaining('read-only') }]);
        const after = diskOf();
        expect(after.files[rel(p.create)]).toContain('changed');
        expect(fs.statSync(p.create).mode & 0o777).toBe(0o444);
        expect(without(after.files, rel(p.create))).toEqual(without(before.files, rel(p.create)));
        await storeIsOnDisk();
      });
    });

    it('a restore that fails is said so: every file not put back is named with the reason, the others are put back, the store matches', async () => {
      const { adapter, p, run } = await scenario();
      const before = await treeOf();
      // a folder in the place of a file: it can be neither read nor replaced
      failLast(adapter, p, () => {
        for (const file of [p.cancel, p.create]) {
          fs.rmSync(file);
          fs.mkdirSync(file);
        }
      });
      const failed = await run();
      expect(failed.status).toBe(500);
      expect(String(failed.body.error)).not.toContain('rolled back');
      expect(String(failed.body.error)).toContain('NOT everything was put back');
      const named = failed.body.notPutBack as { file: string; reason: string }[];
      expect(named.map((f) => f.file)).toEqual([p.cancel, p.create].sort(compareEn));
      for (const f of named) {
        expect(f.reason).toContain('could not be put back');
        expect(String(failed.body.error)).toContain(f.file);
      }
      expect(without(diskOf().files, rel(p.cancel), rel(p.create))).toEqual(without(before.files, rel(p.cancel), rel(p.create)));
      expect((await getStorage()).getFeatureById('orders.order.cancel')).toBeNull();
      await storeIsOnDisk();
    });
  });

  it('catalog.change.apply R5: a change with no entry proposed as draft has an empty list; implemented never comes from draft', async () => {
    await post('/api/apply-plan', { change: 'PRJ-NONE', changes: [await proposal('orders.order.create', { description: 'only text' })] });
    await approve('PRJ-NONE');
    expect(await post('/api/implement-change', { id: 'PRJ-NONE' })).toMatchObject({ status: 200, body: { approved: [] } });
    expect(lifecycleOf('orders.order.create')).toBe('implemented');
  });

  it('catalog.change.apply R5: approving, back to draft and the same plan again keep the proposal and the approval (catalog.change.plan A5)', async () => {
    const plan = async () => (await post('/api/apply-plan', { change: 'PRJ-RE19', changes: [newFeature('orders.order.cancel')] })).body as { lifecycle: string };
    await plan();
    await approve('PRJ-RE19');
    expect((await getStorage()).getChangeById('PRJ-RE19')?.entries[0].data?.lifecycle).toBe('draft');
    await post('/api/change-lifecycle', { id: 'PRJ-RE19', lifecycle: 'draft' });
    expect(await plan()).toMatchObject({ lifecycle: 'draft' });
    await approve('PRJ-RE19');
    // the same plan again: still approved, the stored proposal is still draft
    expect(await plan()).toMatchObject({ lifecycle: 'approved' });
    expect((await getStorage()).getChangeById('PRJ-RE19')).toMatchObject({ lifecycle: 'approved', entries: [{ data: { lifecycle: 'draft' } }] });
  });

  it('catalog.change.apply R5: an entry without lifecycle is not a draft: it is refused by the schema, nothing is invented', async () => {
    const { lifecycle: _lifecycle, ...data } = newFeature('orders.order.cancel').data;
    const result = await post('/api/apply-plan', { change: 'PRJ-NOLC', changes: [{ kind: 'feature', component: component(), data }] });
    expect(result.status).toBe(400);
    expect(JSON.stringify(result.body)).toContain('lifecycle');
    expect((await getStorage()).getChangeById('PRJ-NOLC')).toBeNull();
  });

  it('catalog.entry.stamp A3 (R5, R6): an entry that becomes approved gets a new updated and keeps created; a new one gets both; an earlier implemented change is not rewritten', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
      const storage = await getStorage();
      await storage.saveFeature({ ...storage.getFeatureById('orders.order.create')!, description: 'v1' }, catalog);
      vi.setSystemTime(new Date('2026-11-29T13:00:00Z'));
      await post('/api/apply-plan', { change: 'PRJ-EARLY', changes: [newFeature('orders.order.early')] });
      await approve('PRJ-EARLY');
      expect((await post('/api/implement-change', { id: 'PRJ-EARLY' })).status).toBe(200);
      const early = fs.readFileSync(path.join(catalog, 'changes/PRJ-EARLY.yml'), 'utf8');
      vi.setSystemTime(new Date('2026-11-29T14:00:00Z'));
      const plan = [newFeature('orders.order.cancel'), await proposal('orders.order.create', { lifecycle: 'draft', description: 'v2' })];
      await post('/api/apply-plan', { change: 'PRJ-STAMP', changes: plan });
      // a proposal has no dates and its fingerprint ignores them: approving changes neither
      const stored = (await getStorage()).getChangeById('PRJ-STAMP')!;
      expect(stored.entries.every((e) => e.data?.created === undefined && e.data?.updated === undefined)).toBe(true);
      await approve('PRJ-STAMP');
      expect(await issuesOf('PRJ-STAMP')).not.toContain('warning:change_stale');
      vi.setSystemTime(new Date('2026-11-29T15:00:00Z'));
      expect((await post('/api/implement-change', { id: 'PRJ-STAMP' })).status).toBe(200);
      const after = await getStorage();
      expect(after.getFeatureById('orders.order.create')).toMatchObject({ lifecycle: 'approved', description: 'v2', created: '2026-11-29T12:00:00Z', updated: '2026-11-29T15:00:00Z' });
      expect(after.getFeatureById('orders.order.cancel')).toMatchObject({ lifecycle: 'approved', created: '2026-11-29T15:00:00Z', updated: '2026-11-29T15:00:00Z' });
      expect(fs.readFileSync(path.join(catalog, 'changes/PRJ-EARLY.yml'), 'utf8')).toBe(early);
    } finally {
      vi.useRealTimers();
    }
  });

  it('catalog.change.review R8: the work package and the size report of an approved change keep the planned lifecycle', async () => {
    await post('/api/apply-plan', { change: 'PRJ-WP', changes: [newFeature('orders.order.cancel')] });
    await approve('PRJ-WP');
    const model = (await getStorage()).modelSnapshot();
    const pkg = buildWorkPackage(project, model, { change: 'PRJ-WP' });
    expect(pkg.entries[0]).toMatchObject({ id: 'orders.order.cancel', lifecycle: 'draft' });
    // the same size as for the stored proposals
    expect(changeSize(project, model, 'PRJ-WP').verdict).toBe('go');
  });

  it('validation.change.check A4 (R6): a gap of a new draft feature shows on its change before the approval, in advisory and strict mode', async () => {
    const gap = (list: string[]) => list.filter((c) => c.endsWith('requirement_not_covered'));
    const plan = [newFeature('orders.order.cancel')];
    for (const mode of ['advisory', 'strict']) {
      if (mode === 'strict') await strict();
      const id = `PRJ-A4-${mode}`;
      // another feature per mode: one entry in two live changes is a conflict
      expect((await post('/api/apply-plan', { change: id, changes: [newFeature(`orders.order.${mode}`)] })).status).toBe(200);
      // a draft change: a warning, in strict mode too
      expect(gap(await issuesOf(id))).toEqual(['warning:requirement_not_covered']);
      await approve(id);
      expect(gap(await issuesOf(id))).toEqual([mode === 'strict' ? 'error:requirement_not_covered' : 'warning:requirement_not_covered']);
    }
    // strict: the approved change is refused, nothing is written
    const before = await treeOf();
    const refused = await post('/api/implement-change', { id: 'PRJ-A4-strict' });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('requirement_not_covered');
    expect(await treeOf()).toEqual(before);
    expect((await getStorage()).getChangeById('PRJ-A4-strict')).toMatchObject({ lifecycle: 'approved' });
    // apply_plan still writes the incomplete feature into a draft change, and a plan that adds it later too
    expect((await post('/api/apply-plan', { change: 'PRJ-A4-draft', changes: plan.map((p) => ({ ...p, data: { ...p.data, id: 'orders.order.refund', action: 'refund' } })) })).status).toBe(200);
    expect(gap(await issuesOf('PRJ-A4-draft'))).toEqual(['warning:requirement_not_covered']);
    // validate_plan with a change sees the planned lifecycle (a draft): no error
    const checked = await post('/api/validate-plan', { change: 'PRJ-A4-draft', changes: plan.map((p) => ({ ...p, data: { ...p.data, id: 'orders.order.refund', action: 'refund' } })) });
    expect(checked.body.ok).toBe(true);
  });

  it('validation.change.check A5 (R6): a call of a feature of the same change or of another approved change is no uses_draft; of a draft change it is', async () => {
    const calls = (id: string, target: string) => newFeature(id, { calls: [target], acceptance: [{ id: 'A1', covers: ['R1'], text: 't', verify: 'x' }] });
    const covered = (id: string) => newFeature(id, { acceptance: [{ id: 'A1', covers: ['R1'], text: 't', verify: 'x' }] });
    const uses = (list: string[]) => list.filter((c) => c.endsWith('uses_draft'));
    // the same change
    await post('/api/apply-plan', { change: 'PRJ-S', changes: [calls('orders.order.cancel', 'orders.order.refund'), covered('orders.order.refund')] });
    // another approved change, and a draft change
    await post('/api/apply-plan', { change: 'PRJ-OA', changes: [covered('orders.order.pay')] });
    await post('/api/apply-plan', { change: 'PRJ-OD', changes: [covered('orders.order.ship')] });
    await post('/api/apply-plan', { change: 'PRJ-C1', changes: [calls('orders.order.call1', 'orders.order.pay')] });
    await post('/api/apply-plan', { change: 'PRJ-C2', changes: [calls('orders.order.call2', 'orders.order.ship')] });
    for (const id of ['PRJ-S', 'PRJ-OA', 'PRJ-C1', 'PRJ-C2']) await approve(id);
    expect(uses(await issuesOf('PRJ-S'))).toEqual([]);
    expect(uses(await issuesOf('PRJ-C1'))).toEqual([]);
    expect(uses(await issuesOf('PRJ-C2'))).toEqual([expect.stringMatching(/uses_draft$/)]);
    // the checks of a plan stay as they are: the entries of a draft change are drafts there
    expect((await getStorage()).getChangeById('PRJ-S')?.entries.map((e) => e.data?.lifecycle)).toEqual(['draft', 'draft']);
    // the planned model of work packages, sizes and documents has the planned values; only the check asks for the resulting ones
    const model = (await getStorage()).modelSnapshot();
    const life = (m: ReturnType<typeof plannedModel>, id: string) => m.features.find((f) => f.data.id === id)?.data.lifecycle;
    expect([life(plannedModel(model), 'orders.order.cancel'), life(plannedModel(model), 'orders.order.ship')]).toEqual(['draft', 'draft']);
    expect([life(plannedModel(model, { implemented: true }), 'orders.order.cancel'), life(plannedModel(model, { implemented: true }), 'orders.order.ship')]).toEqual(['approved', 'draft']);
    // the one rule of the core and of the page
    expect(changeWhenImplemented((await getStorage()).getChangeById('PRJ-S')!).entries.map((e) => e.data?.lifecycle)).toEqual(['approved', 'approved']);
  });
});

describe('validation.plan.check A2: approval gaps of a plan (PRODUCTCREATOR-53)', () => {
  const base = { owner: 't', bounded_context: 'a', entity: 'b', action: 'c', name: 'N' };
  const modelOf = (): ReturnType<typeof fixtureModel> => ({ features: [], workflows: [], objects: [], context: { projects: [fixtureProject('/repo')] } });
  it('lists the gaps of a draft feature apart from introduced, ok stays true; a complete plan has none', () => {
    const m = modelOf();
    const component = 'c1';
    const draft = { ...base, id: 'a.b.c', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'x' }], open_questions: [{ id: 'Q1', question: '?' }] };
    const plan = planIssues(m, [{ kind: 'feature', data: draft, component }]);
    expect(plan.ok).toBe(true);
    expect(plan.approval_gaps.map((g) => g.code).sort()).toEqual(['missing_description', 'open_questions_left', 'requirement_not_covered']);
    expect(plan.approval_gaps.every((g) => g.entry === 'a.b.c' && g.message && ['error', 'warning', 'info'].includes(g.level))).toBe(true);
    expect([...plan.introduced, ...plan.existing].some((i) => i.approval_gap)).toBe(false);
    const complete = { ...base, id: 'a.b.d', lifecycle: 'draft', description: 'd', requirements: [{ id: 'R1', text: 'x' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'ok', verify: 'pnpm test' }] };
    expect(planIssues(m, [{ kind: 'feature', data: complete, component }]).approval_gaps).toEqual([]);
  });
});

describe('validation.plan.check A3: consumers left behind by a delete (PRODUCTCREATOR-54)', () => {
  const base = { owner: 't', bounded_context: 'a', entity: 'b', name: 'N', lifecycle: 'draft' };
  const entry = (id: string, extra: Record<string, unknown>) => ({ data: { ...base, id, action: id.split('.')[2], ...extra }, component: 'c1' });
  const build = (emitters: string[]) => {
    const project = { ...fixtureProject('/repo'), systems: [{ id: 'tracker', name: 'Tracker', consumes: ['a.lost'] }] };
    const stream = { stream: 'a.flow', name: 'F', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'S', entry_events: ['a.lost'], exit_events: [] }] };
    return {
      features: [...emitters.map((id) => entry(id, { emits: ['a.lost'] })), entry('a.b.listen', { consumes: ['a.lost'] })],
      workflows: [],
      objects: [],
      streams: [{ data: stream, component: 'c1' }],
      context: { projects: [project] },
    } as unknown as ReturnType<typeof fixtureModel>;
  };
  const lost = (m: ReturnType<typeof fixtureModel>, id: string) =>
    planIssues(m, [{ kind: 'feature', op: 'delete', id }] as never).introduced.filter((i) => i.code === 'event_not_emitted' || i.code === 'stream_event_unknown').map((i) => `${i.code}:${i.id}:${i.field}`).sort();
  it('lists the feature, the system and the stage; a delete of one of two emitters introduces none', () => {
    expect(lost(build(['a.b.emit']), 'a.b.emit')).toEqual(['event_not_emitted:a.b.listen:consumes[0]', 'event_not_emitted:shop:systems[0].consumes[0]', 'stream_event_unknown:a.flow:stages[0].entry_events'].map((x) => x).sort().map((x) => x));
    expect(lost(build(['a.b.emit', 'a.b.emit2']), 'a.b.emit')).toEqual([]);
  });
});
