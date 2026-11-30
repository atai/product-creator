import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { legacyCatalogs, migrateFeatureFolders, migrateProject } from '../src/catalog/migrate';
import { dispatch } from '../src/http/router';
import { validateModel } from '../src/validation/model';

let root: string;
let project: ProjectModel;
let catalog: string;

function write(rel: string, content: string | object) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}
const card = (id: string, name = id) => {
  const [ctx, entity, action] = id.split('.');
  return `id: ${id}\nname: ${name}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n`;
};

async function load() {
  await resetStorage();
  // the file watcher has its own tests (watcher.test.ts, run after the others)
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  return getStorage();
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-features-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  write('package.json', { name: 'demo', private: true });
  project = openProject(root).project;
  catalog = path.join(root, project.components[0].catalog);
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('features folder (PRODUCTCREATOR-28)', () => {
  it('reads the old functions/ folder and features/ together', async () => {
    write(path.join(project.components[0].catalog, 'functions/orders/order.create.yml'), card('orders.order.create'));
    write(path.join(project.components[0].catalog, 'features/orders/order.cancel.yml'), card('orders.order.cancel'));
    const storage = await load();
    expect(storage.getAllFeatures().map((f) => f.id).sort()).toEqual(['orders.order.cancel', 'orders.order.create']);
    expect(storage.getFeaturesOfApp(project.components[0].id)).toHaveLength(2);
    expect(storage.getRootForFilePath(storage.getFilePathById('orders.order.create')!)).toBe(catalog);
  });

  it('saving a card from functions/ moves it to features/', async () => {
    write(path.join(project.components[0].catalog, 'functions/orders/order.create.yml'), card('orders.order.create'));
    const storage = await load();
    const feature = storage.getFeatureById('orders.order.create')!;
    const result = await storage.saveFeature({ ...feature, name: 'Create order' }, catalog);
    expect(result.success).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'features/orders/order.create.yml'))).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'functions/orders/order.create.yml'))).toBe(false);
  });

  it('migrates functions/ to features/ without overwriting', () => {
    write(path.join(project.components[0].catalog, 'functions/orders/order.create.yml'), card('orders.order.create'));
    write(path.join(project.components[0].catalog, 'functions/orders/order.pay.yml'), card('orders.order.pay'));
    write(path.join(project.components[0].catalog, 'features/orders/order.pay.yml'), card('orders.order.pay'));
    write(path.join(project.components[0].catalog, 'functions/orders/order.ship.yml'), card('orders.order.ship', 'Old'));
    write(path.join(project.components[0].catalog, 'features/orders/order.ship.yml'), card('orders.order.ship', 'New'));
    expect(legacyCatalogs(project)).toEqual([{ catalog, files: 3 }]);

    const dry = migrateFeatureFolders(catalog, { dryRun: true });
    expect(dry.moved).toEqual([path.join('features', 'orders', 'order.create.yml')]);
    expect(fs.existsSync(path.join(catalog, 'functions/orders/order.create.yml'))).toBe(true);

    const [result] = migrateProject(project);
    expect(result.moved).toEqual([path.join('features', 'orders', 'order.create.yml')]);
    expect(result.identical).toEqual([path.join('features', 'orders', 'order.pay.yml')]);
    expect(result.conflicts).toEqual([path.join('functions', 'orders', 'order.ship.yml')]);
    expect(fs.readFileSync(path.join(catalog, 'features/orders/order.ship.yml'), 'utf8')).toContain('name: New');
    expect(legacyCatalogs(project)).toEqual([{ catalog, files: 1 }]);

    fs.unlinkSync(path.join(catalog, 'functions/orders/order.ship.yml'));
    expect(migrateProject(project)[0].moved).toEqual([]);
    expect(fs.existsSync(path.join(catalog, 'functions'))).toBe(false);
  });

});

describe('feature spec fields in storage (PRODUCTCREATOR-32)', () => {
  const spec = 'actors: [AI agent]\nrequirements:\n  - id: R1\n    text: Check a plan\nacceptance:\n  - id: A1\n    covers: [R1, R9]\n    then: ok is false\nopen_questions:\n  - id: Q1\n    question: Relax ids?\ndecisions:\n  - id: D1\n    decision: Core validates\n    date: 2026-11-28\n';

  it('reads spec fields, validates them and keeps them when the card is saved back', async () => {
    write(path.join(project.components[0].catalog, 'features/orders/order.create.yml'), card('orders.order.create') + spec);
    const storage = await load();
    const feature = storage.getFeatureById('orders.order.create')!;
    expect(feature.requirements).toEqual([{ id: 'R1', text: 'Check a plan' }]);
    expect(feature.open_questions?.[0].question).toBe('Relax ids?');
    const issues = validateModel(storage.modelSnapshot());
    expect(issues.filter((i) => i.severity === 'error').map((i) => i.code)).toEqual(['unknown_requirement']);
    // design checks run on a storage snapshot and stay advisory (PRODUCTCREATOR-34): never errors
    expect(issues.filter((i) => i.check === 'design').every((i) => i.severity !== 'error')).toBe(true);
    expect(issues.map((i) => i.code)).toContain('missing_source_file');

    await storage.saveFeature({ ...feature, name: 'Create order', goals: ['G1'] }, catalog);
    const saved = fs.readFileSync(path.join(catalog, 'features/orders/order.create.yml'), 'utf8');
    expect(saved).toContain('requirements:');
    expect(saved).toContain('covers:');
    // the card keeps id, name … on top after a save (PRODUCTCREATOR-36)
    expect(saved.split('\n')[0]).toBe('id: orders.order.create');
    expect(storage.getFeatureById('orders.order.create')?.actors).toEqual(['AI agent']);
    // the goals the feature serves are kept (PRODUCTCREATOR-46)
    expect(storage.getFeatureById('orders.order.create')?.goals).toEqual(['G1']);
    // a YAML date stays a YYYY-MM-DD string through read and save (no Date / ISO timestamp)
    expect(storage.getFeatureById('orders.order.create')?.decisions?.[0].date).toBe('2026-11-28');
    expect(saved).not.toContain('T00:00:00');
  });
});

describe('validation and graph API (PRODUCTCREATOR-34, -35)', () => {
  const get = async (url: string) => (await dispatch(new Request(`http://pc.local${url}`))).json();
  it('/api/validation lists every issue with its entry, field and level, design checks marked', async () => {
    write(path.join(project.components[0].catalog, 'features/orders/order.create.yml'), card('orders.order.create') + 'calls:\n  - orders.order.cancel\n');
    write(path.join(project.components[0].catalog, 'features/orders/order.cancel.yml'), card('orders.order.cancel'));
    write(path.join(project.components[0].catalog, 'workflows/orders.checkout.yml'), 'workflow: orders.checkout\nlifecycle: implemented\nsteps:\n  - orders.order.create\n  - orders.order.cancel\n');
    await load();
    const body = (await get('/api/validation')) as { errors: number; warnings: number; infos: number; issues: { id: string; field?: string; code: string; check?: string; severity: string; intended?: string }[] };
    expect(body).toMatchObject({ errors: 0 });
    expect(body.warnings + body.infos).toBe(body.issues.length);
    expect(body.issues).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'orders.order.create', field: 'source_file', code: 'missing_source_file', check: 'design', severity: 'warning', intended: 'error' })]));

    const graph = (await get('/api/graph')) as { edges: { source: string; target: string; kind: string; label: string }[] };
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { source: 'orders.order.create', target: 'orders.order.cancel', kind: 'calls', label: '' },
        { source: 'orders.order.create', target: 'orders.order.cancel', kind: 'workflow', label: 'orders.checkout' },
      ])
    );

    // catalog.diagram.build (PRODUCTCREATOR-51): the same links through the diagram API, mode by mode
    const diagram = (await get('/api/diagram?mode=calls')) as { mode: string; edges: { source: string; target: string; kind: string }[] };
    expect(diagram.mode).toBe('calls');
    expect(diagram.edges.map((e) => `${e.source}>${e.kind}>${e.target}`)).toEqual(
      expect.arrayContaining(['feature:orders.order.create>calls>feature:orders.order.cancel', 'feature:orders.order.create>step>feature:orders.order.cancel'])
    );
    expect((await dispatch(new Request('http://pc.local/api/diagram?mode=nope'))).status).toBe(400);
  });
});

describe('apply plan (PRODUCTCREATOR-33)', () => {
  const post = (url: string, body: unknown) =>
    dispatch(new Request(`http://pc.local${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  const feature = (id: string, extra: object = {}) => {
    const [bounded_context, entity, action] = id.split('.');
    return { id, name: id, bounded_context, entity, action, owner: 'team', lifecycle: 'draft', ...extra };
  };

  it('writes entries that reference each other in one call, in any order', async () => {
    await load();
    const appId = project.components[0].id;
    const res = await post('/api/apply-plan', {
      changes: [
        { kind: 'workflow', data: { lifecycle: 'draft', workflow: 'orders.checkout', steps: ['orders.order.create', 'orders.order.pay'] }, component: appId },
        { kind: 'feature', data: feature('orders.order.pay', { calls: ['orders.order.create'], objects: [{ id: 'order', access: 'write' }] }), component: appId },
        { kind: 'feature', data: feature('orders.order.create'), component: appId },
        { kind: 'business_object', data: { id: 'order', name: 'Order', owner: 'team', lifecycle: 'draft', fields: [{ name: 'lines', type: 'order_line[]' }] }, component: appId },
        { kind: 'business_object', data: { id: 'order_line', name: 'Order line', owner: 'team', lifecycle: 'draft', fields: [{ name: 'order', type: 'order' }] }, component: appId },
      ],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; applied: { id: string; created: boolean }[] };
    expect(body.applied.every((a) => a.created)).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'features/orders/order.pay.yml'))).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'workflows/orders.checkout.yml'))).toBe(true);

    // existing entries keep their component; delete removes the file
    const update = await post('/api/apply-plan', { changes: [{ kind: 'feature', data: feature('orders.order.create', { name: 'Create order' }) }] });
    expect(update.status).toBe(200);
    // an upsert into another component moves the file
    const other = path.join(root, 'docs/product/other');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, 'library.pc.yml'), `id: 5e0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b\nslug: other\nname: Other\npath: other\n`);
    project = openProject(root).project;
    await load();
    const otherId = project.components.find((c) => c.slug === 'other')!.id;
    const moved = await post('/api/apply-plan', { changes: [{ kind: 'feature', data: feature('orders.order.create', { name: 'Create order' }), component: otherId }] });
    expect(moved.status).toBe(200);
    expect(fs.existsSync(path.join(other, 'features/orders/order.create.yml'))).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'features/orders/order.create.yml'))).toBe(false);
    const del = await post('/api/apply-plan', { changes: [{ kind: 'workflow', op: 'delete', id: 'orders.checkout' }] });
    expect(del.status).toBe(200);
    expect(fs.existsSync(path.join(catalog, 'workflows/orders.checkout.yml'))).toBe(false);
  });

  it('writes nothing when the plan adds an error, and needs a component for new entries', async () => {
    await load();
    const appId = project.components[0].id;
    const bad = await post('/api/apply-plan', {
      changes: [
        { kind: 'feature', data: feature('orders.order.create'), component: appId },
        { kind: 'feature', data: feature('orders.order.pay', { calls: ['orders.order.refund'] }), component: appId },
      ],
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { issues: { code: string }[] }).issues.map((i) => i.code)).toEqual(['unknown_feature']);
    expect(fs.existsSync(path.join(catalog, 'features'))).toBe(false);

    const noComponent = await post('/api/apply-plan', { changes: [{ kind: 'feature', data: feature('orders.order.create') }] });
    expect(noComponent.status).toBe(400);
    expect(await noComponent.text()).toContain('component is required');
  });
});


describe('save guard (PRODUCTCREATOR-29)', () => {
  const post = (url: string, body: unknown) =>
    dispatch(new Request(`http://pc.local${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

  it('approves a draft entry from its page and sets it back to draft; other statuses are refused (/api/entry-lifecycle)', async () => {
    await load();
    const appId = project.components[0].id;
    const draft = { id: 'orders.order.note', name: 'Note an order', bounded_context: 'orders', entity: 'order', action: 'note', owner: 'team', lifecycle: 'draft' };
    expect((await post('/api/save-feature', { data: draft, appId })).status).toBe(201);
    const approve = await post('/api/entry-lifecycle', { kind: 'feature', id: draft.id, lifecycle: 'approved' });
    expect(approve.status).toBe(200);
    const storage = await getStorage();
    expect(storage.getFeatureById(draft.id)?.lifecycle).toBe('approved');
    expect(storage.getEntryRoot('feature', draft.id)).toBe(path.join(root, project.components[0].catalog)); // stays where it is
    expect((await post('/api/entry-lifecycle', { kind: 'feature', id: draft.id, lifecycle: 'approved' })).status).toBe(400); // already approved
    expect((await post('/api/entry-lifecycle', { kind: 'feature', id: draft.id, lifecycle: 'draft' })).status).toBe(200);
    expect((await post('/api/entry-lifecycle', { kind: 'feature', id: draft.id, lifecycle: 'implemented' })).status).toBe(400);
    expect((await post('/api/entry-lifecycle', { kind: 'feature', id: 'no.such.thing', lifecycle: 'approved' })).status).toBe(404);
  });

  it('rejects writes that add errors, accepts consistent ones, keeps existing problems editable', async () => {
    const cat = project.components[0].catalog;
    write(path.join(cat, 'features/legacy/thing.do.yml'), card('legacy.thing.do') + 'calls:\n  - gone.x.y\n');
    await load();
    const appId = project.components[0].id;

    const wf = await post('/api/save-workflow', { workflow: { lifecycle: 'draft', workflow: 'orders.checkout', steps: ['orders.order.create'] }, appId });
    expect(wf.status).toBe(400);
    const body = (await wf.json()) as { issues: { code: string }[] };
    expect(body.issues[0].code).toBe('unknown_feature');

    const feature = { id: 'orders.order.create', name: 'Create order', bounded_context: 'orders', entity: 'order', action: 'create', owner: 'team', lifecycle: 'implemented', objects: [{ id: 'order', access: 'write' }] };
    const missingObject = await post('/api/save-feature', { data: feature, appId });
    expect(missingObject.status).toBe(400);
    expect(await missingObject.text()).toContain('unknown_object');

    const bo = await post('/api/save-business-object', { businessObject: { id: 'order', name: 'Order', owner: 'team', lifecycle: 'implemented', fields: [{ name: 'id', type: 'string' }] }, appId });
    expect(bo.status).toBe(201);
    expect((await post('/api/save-feature', { data: feature, appId })).status).toBe(201);
    expect((await post('/api/save-workflow', { workflow: { lifecycle: 'draft', workflow: 'orders.checkout', steps: ['orders.order.create'] }, appId })).status).toBe(201);

    const plan = await post('/api/validate-plan', { changes: [{ kind: 'function', op: 'delete', id: 'orders.order.create' }] });
    const planBody = (await plan.json()) as { ok: boolean; introduced: { id: string }[] };
    expect(planBody.ok).toBe(false);
    expect(planBody.introduced.map((i) => i.id)).toContain('orders.checkout');

    // an entry with an old problem can still be saved (the problem is not new)
    const legacy = { ...feature, id: 'legacy.thing.do', bounded_context: 'legacy', entity: 'thing', action: 'do', objects: undefined, calls: ['gone.x.y'], name: 'Renamed' };
    expect((await post('/api/save-feature', { data: legacy, appId })).status).toBe(200);

    const impact = await dispatch(new Request('http://pc.local/api/impact?kind=business_object&id=order'));
    const impactBody = (await impact.json()) as { features: { id: string }[]; workflows: { id: string }[] };
    expect(impactBody.features.map((f) => f.id)).toEqual(['orders.order.create']);
    expect(impactBody.workflows.map((w) => w.id)).toEqual(['orders.checkout']);

    const validation = (await (await dispatch(new Request(`http://pc.local/api/validation?app=${appId}`))).json()) as { errors: number };
    expect(validation.errors).toBe(1);

    // lists of one component; a component the store does not know has no entries, not the whole catalog (PRODUCTCREATOR-45)
    const list = async (route: string, app: string) => (await (await dispatch(new Request(`http://pc.local/api/${route}?app=${app}`))).json()) as unknown[];
    for (const route of ['index', 'business-objects', 'workflows', 'streams']) {
      expect(await list(route, '00000000-0000-4000-8000-000000000000')).toEqual([]);
    }
    expect((await list('index', appId)).length).toBeGreaterThan(0);
    expect((await list('workflows', appId)).length).toBe(1);
  });
});

