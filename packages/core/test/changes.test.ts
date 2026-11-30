import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import yaml from 'js-yaml';
import { openProject, toStorageEntities, updateProject, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import { validateModel, type ValidationIssue } from '../src/validation/model';
import { currentModel, entryFingerprint, plannedModel } from '../src/change/model';
import { generateSpec } from '../src/spec/index';
import { applyEntryDiff, entryDiff } from '../src/change/diff';
import { fixtureModel, fixtureProject } from './fixtures/specFixture';

// PRODUCTCREATOR-44: catalog.change.plan, validation.change.check, catalog.change.apply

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
