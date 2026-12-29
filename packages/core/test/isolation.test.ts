import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage, type FunctionStorage } from '../src/storage';
import { validateModel } from '../src/validation/model';
import { dispatch } from '../src/http/router';
import { resolveSaveTarget } from '../src/http/handlers';
import { buildMatrix } from '../src/catalog/matrix';
import { buildDiagram } from '../src/diagram/build';
import type { CatalogModel } from '../src/validation/model';
import type { Feature } from '../src/types';

/**
 * The catalogs of projects are isolated (PRODUCTCREATOR-83, catalog.project.isolate): every entry belongs to its
 * project, lookups by id find the project's own entry, and a workspace change keeps the namespaces correct.
 */

let root: string;
let first: ProjectModel;
let second: ProjectModel;

const write = (base: string, rel: string, content: string | object) => {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
};
const card = (id: string, name: string) => {
  const [ctx, entity, action] = id.split('.');
  return `id: ${id}\nname: ${name}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n`;
};
const objectCard = (id: string, name: string, field: string) =>
  `id: ${id}\nname: ${name}\nowner: team\nlifecycle: implemented\nfields:\n  - name: ${field}\n    type: string\n`;
const workflowCard = (id: string, name: string) => `workflow: ${id}\nname: ${name}\nlifecycle: draft\nsteps: []\n`;
const streamCard = (id: string, name: string) => `stream: ${id}\nname: ${name}\ngoal: ${name}\nlifecycle: draft\nstages: []\n`;

/** A project with one component (svc) and the same entry ids as the other project, but its own content */
async function makeProject(name: string): Promise<ProjectModel> {
  const base = path.join(root, name);
  write(base, 'package.json', { name, private: true });
  write(base, 'pnpm-workspace.yaml', 'packages:\n  - svc\n');
  write(base, 'svc/package.json', { name: 'svc' });
  const project = openProject(base).project;
  const catalog = path.join(base, project.components[0].catalog);
  write(catalog, 'features/orders/order.create.yml', card('orders.order.create', `${name} create`));
  write(catalog, 'features/orders/order.pay.yml', card('orders.order.pay', `${name} pay`));
  write(catalog, 'business-objects/order.yml', objectCard('order', `${name} order`, name));
  return project;
}

async function load(): Promise<FunctionStorage> {
  await resetStorage();
  configureStorage({
    manifest: { ...toStorageEntities([first, second]), source: PROJECT_FILE },
    watch: false,
  });
  return getStorage();
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-isolation-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  first = await makeProject('first');
  second = await makeProject('second');
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('lookups by id stay in the project (catalog.project.isolate A1)', () => {
  it('storage getters return the project’s own entry for each project', async () => {
    const storage = await load();
    expect(storage.getFeatureById('orders.order.create', first.id)?.name).toBe('first create');
    expect(storage.getFeatureById('orders.order.create', second.id)?.name).toBe('second create');
    expect(storage.getBusinessObjectById('order', first.id)?.name).toBe('first order');
    expect(storage.getBusinessObjectById('order', second.id)?.name).toBe('second order');
    expect(storage.getBusinessObjectById('order', first.id)?.fields[0].name).toBe('first');
    expect(storage.getBusinessObjectById('order', second.id)?.fields[0].name).toBe('second');
  });

  it('an id defined by several projects is not found without the project', async () => {
    const storage = await load();
    expect(storage.getFeatureById('orders.order.create')).toBeNull();
    expect(storage.getEntry('feature', 'orders.order.create')).toBeNull();
    // an id of one project only is found
    expect(storage.getFeatureById('orders.order.pay', first.id)).not.toBeNull();
  });

  it('the card route returns the entry of the component’s project', async () => {
    await load();
    const get = async (url: string) => {
      const res = await dispatch(new Request(`http://pc.local${url}`));
      return { status: res.status, body: (await res.json()) as { name?: string; error?: string } };
    };
    const componentOf = (p: ProjectModel) => p.components[0].id;
    const mine = await get(`/api/card?id=orders.order.create&app=${encodeURIComponent(componentOf(first))}`);
    expect(mine.status).toBe(200);
    expect(mine.body.name).toBe('first create');
    const other = await get(`/api/card?id=orders.order.create&app=${encodeURIComponent(componentOf(second))}`);
    expect(other.status).toBe(200);
    expect(other.body.name).toBe('second create');
    // without a project the id is ambiguous
    const ambiguous = await get('/api/card?id=orders.order.create');
    expect(ambiguous.status).toBe(404);
  });

  it('lists and scopes of a project show only its own entries', async () => {
    const storage = await load();
    const componentOf = (p: ProjectModel) => p.components[0].id;
    for (const [p, name] of [[first, 'first'], [second, 'second']] as const) {
      const features = storage.entriesOf('feature', componentOf(p));
      expect(features.map((f) => f.name).sort()).toEqual([`${name} create`, `${name} pay`]);
      const wholeProject = storage.entriesOf('feature', p.id);
      expect(wholeProject.map((f) => f.name).sort()).toEqual([`${name} create`, `${name} pay`]);
    }
    expect(storage.getAllFeatures()).toHaveLength(4);
  });

  it('validation resolves the references of each project within it (catalog.project.isolate A2, validation.model.validate A4)', async () => {
    const storage = await load();
    const issues = validateModel(storage.modelSnapshot());
    // the same object id in two projects: one warning per project, no false unknown_object in either
    const duplicates = issues.filter((i) => i.code === 'duplicate_id');
    expect(duplicates.length).toBeGreaterThanOrEqual(2);
    expect(duplicates.filter((i) => i.severity === 'warning' && i.kind === 'business_object')).toEqual([
      expect.objectContaining({ severity: 'warning', id: 'order', component: first.components[0].id }),
      expect.objectContaining({ severity: 'warning', id: 'order', component: second.components[0].id }),
    ]);
    expect(issues.filter((i) => i.code === 'unknown_object')).toEqual([]);
    // a reference that only the other project defines is an unknown-reference error (A2)
    const otherCatalog = path.join(root, 'second', second.components[0].catalog);
    write(otherCatalog, 'features/shop/order.link.yml', card('orders.order.link', 'link').replace('bounded_context: orders', 'bounded_context: shop') + 'calls:\n  - orders.order.create\n');
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([first, second]), source: PROJECT_FILE }, watch: false });
    const reloaded = await getStorage();
    // both projects define orders.order.create, so the call of the second project resolves to its own
    expect(validateModel(reloaded.modelSnapshot()).filter((i) => i.code === 'unknown_feature')).toEqual([]);
    // a feature of the first project that calls an entry that only the second project has: an error
    const firstCatalog = path.join(root, 'first', first.components[0].catalog);
    write(firstCatalog, 'features/shop/order.gone.yml', card('shop.order.gone', 'gone') + 'calls:\n  - second.only.feature\n');
    write(otherCatalog, 'features/second/only.feature.yml', card('second.only.feature', 'only second'));
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([first, second]), source: PROJECT_FILE }, watch: false });
    const again = await getStorage();
    const unknown = validateModel(again.modelSnapshot()).filter((i) => i.code === 'unknown_feature');
    expect(unknown).toEqual([expect.objectContaining({ severity: 'error', id: 'shop.order.gone', field: 'calls[0]' })]);
  });
});

describe('a changed file and a removed project keep the namespaces (catalog.project.isolate A4)', () => {
  /** The watcher calls these after a change outside the app; here they are called directly (watcher.test.ts covers the events) */
  const reload = (storage: FunctionStorage, file: string) => (storage as unknown as { reloadFile: (file: string) => Promise<void> }).reloadFile(file);
  const forget = (storage: FunctionStorage, file: string) => (storage as unknown as { removeFileFromStore: (file: string) => void }).removeFileFromStore(file);

  it('a catalog file changed outside the app lands in its project’s namespace', async () => {
    const storage = await load();
    const file = path.join(root, 'second', second.components[0].catalog, 'features/orders/order.create.yml');
    fs.writeFileSync(file, card('orders.order.create', 'second changed'));
    await reload(storage, file);
    expect(storage.getFeatureById('orders.order.create', second.id)?.name).toBe('second changed');
    expect(storage.getFeatureById('orders.order.create', first.id)?.name).toBe('first create');
  });

  it('a catalog file removed outside the app removes exactly that project’s entry', async () => {
    const storage = await load();
    const file = path.join(root, 'second', second.components[0].catalog, 'features/orders/order.create.yml');
    fs.rmSync(file);
    forget(storage, file);
    expect(storage.getFeatureById('orders.order.create', second.id)).toBeNull();
    expect(storage.getFeatureById('orders.order.create', first.id)?.name).toBe('first create');
  });

  it('a workspace change that removes a project removes exactly its entries', async () => {
    await load();
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([first]), source: PROJECT_FILE }, watch: false });
    const storage = await getStorage();
    expect(storage.getAllFeatures().map((f) => f.name).sort()).toEqual(['first create', 'first pay']);
    // with the second project gone the id is unambiguous again
    expect(storage.getFeatureById('orders.order.create')?.name).toBe('first create');
  });
});

// catalog.project.isolate R4: the matrix and the diagram of the whole workspace keep the same-id entries of
// different projects apart and name the project of each row and node
describe('matrix and diagram of the workspace (catalog.project.isolate R4)', () => {
  it('the matrix keeps a row per project and names it; a scope keeps only its own project', () => {
    const feature = (id: string, name: string): Feature => {
      const [bounded_context, entity, action] = id.split('.');
      return { id, name, bounded_context, entity, action, owner: 'team', lifecycle: 'implemented' };
    };
    const rows = [
      { feature: feature('orders.order.create', 'first create'), project: 'p1' },
      { feature: feature('orders.order.create', 'second create'), project: 'p2' },
      { feature: feature('orders.order.pay', 'only first pays'), project: 'p1' },
    ];
    const projectMap = new Map(rows.map((r) => [r.feature, r.project] as const));
    const projectOf = (f: Feature) => {
      const id = projectMap.get(f);
      return id ? { id, name: id === 'p1' ? 'First' : 'Second' } : undefined;
    };
    const all = buildMatrix(rows.map((r) => r.feature), [], { projectOf });
    const cell = all.contexts.flatMap((c) => c.entities.flatMap((e) => e.actions.flatMap((a) => a.features)));
    const created = cell.filter((f) => f.id === 'orders.order.create');
    expect(created).toEqual([
      expect.objectContaining({ id: 'orders.order.create', project: 'p1', projectName: 'First' }),
      expect.objectContaining({ id: 'orders.order.create', project: 'p2', projectName: 'Second' }),
    ]);
    // an id that one project defines carries no project
    expect(cell.filter((f) => f.id === 'orders.order.pay')[0].project).toBeUndefined();

    // a scope keeps only its own project's rows, also for the shared id
    const scoped = buildMatrix(rows.map((r) => r.feature), [], { projectOf, only: new Set(['orders.order.create', 'orders.order.pay']), onlyProject: 'p2' });
    const scopedRows = scoped.contexts.flatMap((c) => c.entities.flatMap((e) => e.actions.flatMap((a) => a.features)));
    expect(scopedRows.map((f) => `${f.id}:${f.projectName ?? ''}`)).toEqual(['orders.order.create:Second']);
  });

  it('the diagram draws one node per project for a shared id, wires references within the project and names the project', () => {
    const feature = (id: string, project: string, extra: object = {}) => {
      const [bounded_context, entity, action] = id.split('.');
      return { data: { id, name: `${project} ${id}`, bounded_context, entity, action, owner: 'team', lifecycle: 'implemented' as const, ...extra }, project };
    };
    const context = {
      projects: [
        { id: 'p1', name: 'First', components: [{ id: 'c1', slug: 'svc', kind: 'service' as const }] },
        { id: 'p2', name: 'Second', components: [{ id: 'c2', slug: 'svc', kind: 'service' as const }] },
      ],
    } as unknown as CatalogModel['context'];
    const model: CatalogModel = {
      context,
      features: [
        { ...feature('orders.order.create', 'p1', { calls: ['orders.order.pay'], objects: [{ id: 'order', access: 'write' }] }), component: 'c1' },
        { ...feature('orders.order.create', 'p2', { calls: ['orders.order.pay'], objects: [{ id: 'order', access: 'read' }] }), component: 'c2' },
        { ...feature('orders.order.pay', 'p1'), component: 'c1' },
        { ...feature('orders.order.pay', 'p2'), component: 'c2' },
      ],
      workflows: [],
      objects: [
        { data: { id: 'order', name: 'first order', owner: 'team', lifecycle: 'implemented' as const, fields: [{ name: 'id', type: 'string' }] }, project: 'p1', component: 'c1' },
        { data: { id: 'order', name: 'second order', owner: 'team', lifecycle: 'implemented' as const, fields: [{ name: 'id', type: 'string' }] }, project: 'p2', component: 'c2' },
      ],
      streams: [],
    };
    const calls = buildDiagram(model, 'calls');
    expect(calls.nodes.map((n) => `${n.id}=${n.label}`)).toEqual(expect.arrayContaining([
      'feature:p1|orders.order.create=p1 orders.order.create · First',
      'feature:p2|orders.order.create=p2 orders.order.create · Second',
    ]));
    expect(calls.nodes.filter((n) => n.id === 'feature:p1|orders.order.create')[0].project).toBe('p1');
    // a call resolves within the project: each create reaches its own project's pay, never the other's
    expect(calls.edges).toEqual(expect.arrayContaining([
      { source: 'feature:p1|orders.order.create', target: 'feature:p1|orders.order.pay', kind: 'calls', label: '' },
      { source: 'feature:p2|orders.order.create', target: 'feature:p2|orders.order.pay', kind: 'calls', label: '' },
    ]));
    expect(calls.edges.filter((e) => e.source === 'feature:p1|orders.order.create' && e.target === 'feature:p2|orders.order.pay')).toEqual([]);
    // data mode: each project's feature uses its own object
    const data = buildDiagram(model, 'data');
    expect(data.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['object:p1|order', 'object:p2|order']));
    expect(data.edges).toEqual(expect.arrayContaining([{ source: 'feature:p1|orders.order.create', target: 'object:p1|order', kind: 'write', label: '' }]));
    // a project scope keeps the plain node ids (one project = no shared ids in the shown scope)
    const scopedDiagram = buildDiagram(model, 'calls', { components: ['c2'] });
    expect(scopedDiagram.nodes.map((n) => n.id).sort()).toEqual(['feature:orders.order.create', 'feature:orders.order.pay']);
    expect(scopedDiagram.nodes.every((n) => n.project === undefined)).toBe(true);
  });
});

/** Scoped entry actions when the same ids exist in two projects (PRODUCTCREATOR-93 A5, A6) */
describe('scoped entry actions for shared ids (catalog.project.isolate A5, A6)', () => {
  const writeSharedDrafts = () => {
    for (const [proj, name] of [
      [first, 'first'],
      [second, 'second'],
    ] as const) {
      const catalog = path.join(root, name, proj.components[0].catalog);
      write(catalog, 'features/orders/order.create.yml', card('orders.order.create', `${name} create`).replace('lifecycle: implemented', 'lifecycle: draft'));
      write(catalog, 'business-objects/order.yml', objectCard('order', `${name} order`, name).replace('lifecycle: implemented', 'lifecycle: draft'));
      write(catalog, 'workflows/shared.flow.yml', workflowCard('shared.flow', `${name} flow`));
      write(catalog, 'streams/shared.stream.yml', streamCard('shared.stream', `${name} stream`));
    }
  };

  const post = async (url: string, body: unknown) => {
    const res = await dispatch(new Request(`http://pc.local${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: res.status, body: (await res.json()) as { ok?: boolean; error?: string; lifecycle?: string } };
  };
  const get = async (url: string) => {
    const res = await dispatch(new Request(`http://pc.local${url}`));
    return { status: res.status, body: (await res.json()) as Record<string, unknown> & { name?: string; error?: string } };
  };

  it('POST /api/entry-lifecycle scopes approve; GET workflow and stream use ?app=; resolveSaveTarget accepts project id', async () => {
    writeSharedDrafts();
    const storage = await load();
    const componentOf = (p: ProjectModel) => p.components[0].id;

    expect((await post('/api/entry-lifecycle', { kind: 'feature', id: 'orders.order.create', lifecycle: 'approved' })).status).toBe(404);

    const byComponent = await post('/api/entry-lifecycle', { kind: 'feature', id: 'orders.order.create', lifecycle: 'approved', app: componentOf(first) });
    expect(byComponent.status).toBe(200);
    expect(storage.getFeatureById('orders.order.create', first.id)?.lifecycle).toBe('approved');
    expect(storage.getFeatureById('orders.order.create', second.id)?.lifecycle).toBe('draft');

    const byProject = await post('/api/entry-lifecycle', { kind: 'business_object', id: 'order', lifecycle: 'approved', app: second.id });
    expect(byProject.status).toBe(200);
    expect(storage.getBusinessObjectById('order', second.id)?.lifecycle).toBe('approved');
    expect(storage.getBusinessObjectById('order', first.id)?.lifecycle).toBe('draft');

    const target = resolveSaveTarget(storage, 'workflow', 'shared.flow', first.id);
    expect(target).toMatchObject({ appId: componentOf(first) });

    await post('/api/entry-lifecycle', { kind: 'workflow', id: 'shared.flow', lifecycle: 'approved', app: first.id });
    expect(storage.getWorkflowById('shared.flow', first.id)?.lifecycle).toBe('approved');
    expect(storage.getWorkflowById('shared.flow', second.id)?.lifecycle).toBe('draft');

    const wf = await get(`/api/workflow?id=shared.flow&app=${encodeURIComponent(second.id)}`);
    expect(wf.status).toBe(200);
    expect(wf.body.name).toBe('second flow');
    const st = await get(`/api/stream?id=shared.stream&app=${encodeURIComponent(componentOf(second))}`);
    expect(st.status).toBe(200);
    expect(st.body.name).toBe('second stream');
  });

  it('list routes return project and component on each row for shared ids', async () => {
    writeSharedDrafts();
    await load();

    const lists = [
      ['/api/features', 'orders.order.create'],
      ['/api/business-objects', 'order'],
      ['/api/workflows', 'shared.flow'],
      ['/api/streams', 'shared.stream'],
    ] as const;

    for (const [route, id] of lists) {
      const res = await get(route);
      expect(res.status).toBe(200);
      const rows = res.body as unknown as { id?: string; workflow?: string; stream?: string; project?: string; component?: string }[];
      expect(Array.isArray(rows)).toBe(true);
      const key = (r: (typeof rows)[number]) => r.id ?? r.workflow ?? r.stream;
      const shared = rows.filter((r) => key(r) === id);
      expect(shared).toHaveLength(2);
      expect(shared.map((r) => r.project).sort()).toEqual([first.id, second.id].sort());
      expect(shared.every((r) => r.component)).toBe(true);
    }
  });
});
