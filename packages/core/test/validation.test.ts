import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { BusinessObject, Feature, Workflow } from '../src/types';
import { referencedType, validateModel, type CatalogModel } from '../src/validation/model';
import { findDuplicates, impactOf, planIssues } from '../src/validation/plan';
import { matchPrismaToBusinessObjects } from '../src/sync/matcher';
import { asSaved } from '../src/catalog/save';
import type { SyncMapping } from '../src/sync/mappingStorage';
import { openProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import type { ValidationIssue } from '../src/validation/model';

const feature = (id: string, extra: Partial<Feature> = {}): Feature => {
  const [bounded_context, entity, action] = id.split('.');
  return { id, name: `${entity} ${action}`, bounded_context, entity, action, owner: 'team', lifecycle: 'implemented', ...extra };
};
const object = (id: string, fields: BusinessObject['fields'] = [{ name: 'id', type: 'string' }], name = id): BusinessObject => ({ id, name, owner: 'team', lifecycle: 'implemented', fields });
const workflow = (key: string, steps: string[], compensations?: Record<string, string>): Workflow => ({ workflow: key, name: key, lifecycle: 'implemented', steps, ...(compensations ? { compensations } : {}) });

function model(): CatalogModel {
  return {
    features: [
      { data: feature('orders.order.create', { objects: [{ id: 'order', access: 'write' }, { id: 'customer', access: 'read' }] }), component: 'svc', file: '/c/features/orders/order.create.yml' },
      { data: feature('orders.order.cancel', { calls: ['orders.order.create'] }), component: 'svc' },
      { data: feature('billing.invoice.create', { objects: [{ id: 'order', access: 'read' }] }), component: 'svc' },
    ],
    workflows: [{ data: workflow('orders.checkout', ['orders.order.create', 'billing.invoice.create'], { 'orders.order.create': 'orders.order.cancel' }), component: 'svc' }],
    objects: [
      { data: object('order', [{ name: 'id', type: 'string' }, { name: 'customer', type: 'Customer?' }, { name: 'lines', type: 'order_line[]' }]), component: 'svc' },
      { data: object('customer', [{ name: 'id', type: 'uuid' }], 'Customer'), component: 'svc' },
      { data: object('order.line', [{ name: 'amount', type: 'decimal(10,2)' }]), component: 'svc' },
    ],
  };
}

describe('feature spec fields (PRODUCTCREATOR-32)', () => {
  const spec: Partial<Feature> = {
    actors: ['project owner', 'AI agent'],
    requirements: [
      { id: 'R1', text: 'The agent can check a plan without writing', priority: 'must' },
      { id: 'R2', text: 'Errors name the field and how to fix it' },
    ],
    acceptance: [
      { id: 'A1', covers: ['R1'], given: 'a plan with an unknown object', when: 'validate_plan runs', then: 'ok is false and nothing is written', verify: 'pnpm --filter @pc/mcp test' },
      { id: 'A2', covers: ['R2'], text: 'Every issue has field and message' },
    ],
    constraints: [{ id: 'C1', kind: 'performance', text: 'A plan of 50 changes is checked in < 1 s' }],
    decisions: [{ id: 'D1', decision: 'Validation lives in core', reason: 'One check for UI, MCP and CLI', date: '2026-11-28' }],
    open_questions: [{ id: 'Q1', question: 'Relax the id pattern?', owner: 'atai' }],
  };

  it('a complete spec is valid', () => {
    const m = model();
    m.features[0] = { ...m.features[0], data: { ...m.features[0].data, ...spec } };
    expect(validateModel(m)).toEqual([]);
  });

  it('reports bad item ids, duplicates, unknown requirements and criteria without a result', () => {
    const m = model();
    const bad = {
      ...spec,
      requirements: [{ id: 'R1', text: 'a' }, { id: 'R1', text: 'b' }, { id: 'req-3', text: 'c' }],
      acceptance: [{ id: 'A1', covers: ['R9'], given: 'g', when: 'w' }],
    } as Partial<Feature>;
    m.features[0] = { ...m.features[0], data: { ...m.features[0].data, ...bad } };
    const codes = validateModel(m).map((i) => `${i.code}:${i.field ?? ''}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'duplicate_item_id:requirements[1].id',
        'schema:requirements.2.id',
        'unknown_requirement:acceptance[0].covers[0]',
        'schema:acceptance.0',
      ])
    );
  });
});

describe('streams (PRODUCTCREATOR-34)', () => {
  it('a stream is checked against its schema and its stage workflows must exist', () => {
    const m = model();
    m.streams = [
      { data: { stream: 'shop.sales', name: 'Sales', goal: 'Sell', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'checkout', entry_events: ['cart.ready'], exit_events: ['order.paid'], workflows: ['orders.checkout', 'orders.refund'] }] }, component: 'svc' },
      { data: Object.assign({ stream: 'Bad Id', name: 'Bad', goal: 'x', lifecycle: 'draft' as const }, { stages: [] }), component: 'svc' },
    ];
    const codes = validateModel(m).map((i) => `${i.code}:${i.kind}:${i.id}:${i.field ?? ''}`);
    expect(codes).toContain('unknown_workflow:stream:shop.sales:stages[0].workflows[1]');
    expect(codes).not.toContain('unknown_workflow:stream:shop.sales:stages[0].workflows[0]');
    expect(codes).toContain('id_pattern:stream:Bad Id:stream');
    expect(codes).toContain('schema:stream:Bad Id:stages');
  });
});

describe('business object kinds (PRODUCTCREATOR-39)', () => {
  const withKinds = (): CatalogModel => {
    const m = model();
    m.objects.push({ data: { ...object('order.note', [{ name: 'text', type: 'text' }], 'Note'), kind: 'value' }, component: 'svc' });
    m.objects.push({ data: { ...object('report', [{ name: 'total', type: 'decimal' }], 'Report'), kind: 'computed', computedBy: ['billing.invoice.create'] }, component: 'svc' });
    m.objects[0] = { ...m.objects[0], data: { ...m.objects[0].data, fields: [...m.objects[0].data.fields, { name: 'notes', type: 'order.note[]' }] } };
    return m;
  };

  it('value objects resolve as field types; computedBy must name features; kind is an enum', () => {
    expect(validateModel(withKinds())).toEqual([]);
    const m = withKinds();
    m.objects.push({ data: { ...object('stat', [{ name: 'n', type: 'int' }]), kind: 'computed', computedBy: ['nope.x.y'] }, component: 'svc' });
    // an invalid kind, as a hand-edited file could have it
    m.objects.push({ data: Object.assign(object('odd', [{ name: 'n', type: 'int' }]), { kind: 'view' }), component: 'svc' });
    const codes = validateModel(m).map((i) => `${i.code}:${i.id}:${i.field ?? ''}`);
    expect(codes).toEqual(expect.arrayContaining(['unknown_feature:stat:computedBy[0]', 'schema:odd:kind']));
  });

  it('impact links computed objects and the features that compute them', () => {
    const m = withKinds();
    expect(impactOf(m, 'business_object', 'report').features).toEqual([expect.objectContaining({ id: 'billing.invoice.create', via: 'computedBy' })]);
    expect(impactOf(m, 'feature', 'billing.invoice.create').objects).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'report', via: 'computedBy' })]));
    expect(impactOf(m, 'business_object', 'order.note').objects).toEqual([expect.objectContaining({ id: 'order', via: 'fields: notes' })]);
  });

  it('Prisma schema sync never matches or deletes value and computed objects', () => {
    const objects = withKinds().objects.map((e) => e.data);
    const mapping: SyncMapping = Object.fromEntries(objects.map((o) => [o.name, { businessObjectId: o.id, action: 'create' as const, lastSync: 1 }]));
    const result = matchPrismaToBusinessObjects([], objects, mapping, '/tmp');
    const deleted = result.filter((r) => r.action === 'delete').map((r) => r.businessObjectId);
    expect(deleted).toEqual(expect.arrayContaining(['order', 'customer']));
    expect(deleted).not.toContain('order.note');
    expect(deleted).not.toContain('report');
  });
});

describe('deprecated fields of business objects (PRODUCTCREATOR-46, catalog.object.edit)', () => {
  it('a field marked deprecated with the field that replaces it is valid and saved as it is', () => {
    const goal = object('project.goal', [{ name: 'name', type: 'string' }, { name: 'text', type: 'text?', deprecated: true, replaced_by: 'name' }]);
    const m = model();
    m.objects.push({ data: goal, component: 'svc' });
    expect(validateModel(m)).toEqual([]);
    expect(asSaved('business_object', null, goal, { dates: false }).fields[1]).toEqual({ name: 'text', type: 'text?', deprecated: true, replaced_by: 'name' });
  });

  it('the schema rejects an empty replaced_by and a deprecated that is not a boolean', () => {
    const m = model();
    m.objects.push({ data: object('bad', [{ name: 'a', type: 'string', replaced_by: '' }, { name: 'b', type: 'string', deprecated: 'yes' as unknown as boolean }]), component: 'svc' });
    expect(validateModel(m).filter((i) => i.code === 'schema').map((i) => i.field)).toEqual(['fields.0.replaced_by', 'fields.1.deprecated']);
  });
});

describe('validateModel (PRODUCTCREATOR-29)', () => {
  it('a consistent catalog has no issues', () => {
    expect(validateModel(model())).toEqual([]);
  });

  it('reports unknown references, types, ids and duplicates', () => {
    const m = model();
    m.features.push({ data: feature('orders.order.ship', { calls: ['orders.order.pack'], objects: [{ id: 'parcel', access: 'write' }] }), component: 'svc' });
    m.features.push({ data: { ...feature('Orders.order.bad'), bounded_context: 'orders' }, component: 'svc' });
    m.features.push({ data: feature('orders.order.create'), component: 'web' });
    m.workflows.push({ data: workflow('orders.return', ['orders.order.refund'], { 'orders.order.create': 'orders.order.undo' }), component: 'svc' });
    m.objects.push({ data: object('parcel2', [{ name: 'carrier', type: 'Carrier' }, { name: 'status', type: 'enum<new|sent>' }]), component: 'svc' });
    m.objects.push({ data: object('client', [{ name: 'id', type: 'string' }], 'Customer'), component: 'svc' });
    const codes = validateModel(m).map((i) => `${i.severity}:${i.code}:${i.id}:${i.field ?? ''}`);
    expect(codes).toEqual(
      expect.arrayContaining([
        'error:unknown_feature:orders.order.ship:calls[0]',
        'error:unknown_object:orders.order.ship:objects[0].id',
        'error:id_pattern:Orders.order.bad:id',
        'error:id_mismatch:Orders.order.bad:id',
        'error:duplicate_id:orders.order.create:',
        'error:unknown_feature:orders.return:steps[0]',
        'error:unknown_feature:orders.return:compensations.orders.order.create',
        'warning:compensation_not_in_steps:orders.return:compensations.orders.order.create',
        'error:unknown_type:parcel2:fields.carrier.type',
        'warning:duplicate_name:client:name',
        'warning:duplicate_name:customer:name',
      ])
    );
    expect(codes.some((c) => c.includes('fields.status'))).toBe(false);
  });

  it('applies the schemas (business object additionalProperties, workflow steps)', () => {
    const m = model();
    m.objects.push({ data: { ...object('x'), color: 'red' } as BusinessObject, component: 'svc' });
    m.workflows.push({ data: workflow('orders.empty', []), component: 'svc' });
    const issues = validateModel(m).filter((i) => i.code === 'schema');
    expect(issues.map((i) => i.id).sort()).toEqual(['orders.empty', 'x']);
  });

  it('reports clear schema errors for string items and missing fields in objects and open_questions (PRODUCTCREATOR-79)', () => {
    const m = model();
    m.features[0] = {
      ...m.features[0],
      data: {
        ...m.features[0].data,
        // strings instead of { id, access } / { id, question }
        objects: ['order'] as unknown as Feature['objects'],
        open_questions: ['What about refunds?'] as unknown as Feature['open_questions'],
      },
    };
    const stringItems = validateModel(m).filter((i) => i.code === 'schema' && i.id === 'orders.order.create');
    const stringText = stringItems.map((i) => `${i.field}: ${i.message}`);
    expect(stringText.some((t) => /^objects\.0: must be an object \{ id: <business object id>, access: read\|write \}, not string$/.test(t))).toBe(true);
    expect(stringText.some((t) => /^open_questions\.0: must be an object \{ id: Q1, question: "\.\.\." \}, not string$/.test(t))).toBe(true);
    // field is not duplicated in the message (lint prints `field: message`)
    for (const i of stringItems) expect(i.message.startsWith(`${i.field}:`)).toBe(false);

    const missing = model();
    missing.features[0] = {
      ...missing.features[0],
      data: {
        ...missing.features[0].data,
        objects: [{ id: 'order' }] as Feature['objects'],
        open_questions: [{ id: 'Q1' }] as Feature['open_questions'],
      },
    };
    const missingFields = validateModel(missing).filter((i) => i.code === 'schema' && i.id === 'orders.order.create');
    const missingText = missingFields.map((i) => `${i.field ?? ''}: ${i.message}`).join('\n');
    expect(missingText).toMatch(/access/);
    expect(missingText).toMatch(/question/);
    for (const i of missingFields) {
      if (i.field) expect(i.message.startsWith(`${i.field}:`)).toBe(false);
    }
  });

  it('treats scalars, parameters and optional/list suffixes as scalars', () => {
    for (const t of ['string', 'String?', 'varchar(255)', 'double precision', 'DateTime', 'Json', 'int[]', 'enum<a|b>']) expect(referencedType(t)).toBeNull();
    expect(referencedType('Budget[]')).toBe('Budget');
  });

  it('reports duplicate files of one id', () => {
    const m = model();
    m.duplicates = [{ kind: 'feature', id: 'orders.order.create', files: ['/c/functions/a.yml', '/c/features/a.yml'] }];
    expect(validateModel(m).filter((i) => i.code === 'duplicate_id')).toHaveLength(1);
  });

  it('a duplicate file set of one project is an error in that project, and a component names it', () => {
    const m = model();
    m.duplicates = [{ kind: 'feature', id: 'orders.order.create', files: ['/a/features/a.yml', '/a/features/b.yml'], project: 'alpha', component: 'svc-a' }];
    const duplicates = validateModel(m).filter((i) => i.code === 'duplicate_id');
    expect(duplicates).toEqual([expect.objectContaining({ severity: 'error', id: 'orders.order.create', component: 'svc-a' })]);
  });
});

// PRODUCTCREATOR-83 (catalog.project.isolate, validation.model.validate): the catalogs of projects are isolated.
// References resolve within the entry's own project; the same id in two projects warns in both.
describe('projects are isolated (PRODUCTCREATOR-83)', () => {
  /** Two projects that define the same entry ids (the `project` object collision of the workspace) */
  function two(): CatalogModel {
    return {
      features: [
        { data: feature('orders.order.create', { objects: [{ id: 'order', access: 'write' }] }), component: 'svc-a', project: 'alpha' },
        { data: feature('orders.order.create', { objects: [{ id: 'order', access: 'read' }] }), component: 'svc-b', project: 'beta' },
      ],
      workflows: [{ data: workflow('orders.checkout', ['orders.order.create']), component: 'svc-a', project: 'alpha' }],
      objects: [
        { data: object('order', [{ name: 'lines', type: 'order_line[]' }]), component: 'svc-a', project: 'alpha' },
        { data: object('order', [{ name: 'title', type: 'string' }]), component: 'svc-b', project: 'beta' },
        // order_line is defined by alpha only
        { data: object('order_line', [{ name: 'order', type: 'order' }]), component: 'svc-a', project: 'alpha' },
      ],
    };
  }

  it('A2: with the same object defined differently, each project resolves its references to its own object', () => {
    // alpha's order has fields (order_line[]), beta's has none: the type of alpha's field resolves in alpha
    expect(validateModel(two()).filter((i) => i.code === 'unknown_type')).toEqual([]);
    expect(validateModel(two()).filter((i) => i.code === 'unknown_object')).toEqual([]);
    expect(validateModel(two()).filter((i) => i.code === 'unknown_feature')).toEqual([]);
  });

  it('validation.model.validate A4: the same object id gives one warning per project, and no false unknown_object', () => {
    const duplicates = validateModel(two()).filter((i) => i.code === 'duplicate_id' && i.id === 'order');
    expect(duplicates).toEqual([
      expect.objectContaining({ severity: 'warning', kind: 'business_object', id: 'order', component: 'svc-a' }),
      expect.objectContaining({ severity: 'warning', kind: 'business_object', id: 'order', component: 'svc-b' }),
    ]);
    expect(duplicates[0].message).toContain('beta');
    expect(duplicates[1].message).toContain('alpha');
    // equal ids inside one project stay an error
    const m = two();
    m.objects.push({ data: object('order', [{ name: 'again', type: 'string' }]), component: 'svc-a2', project: 'alpha' });
    const within = validateModel(m).filter((i) => i.code === 'duplicate_id' && i.id === 'order' && i.severity === 'error');
    expect(within.length).toBe(1);
  });

  it('A2, validation.model.validate A1: a reference that only the other project defines is an unknown-reference error', () => {
    const m = two();
    // alpha calls a feature that only beta defines
    m.features.push({ data: feature('orders.order.link', { calls: ['beta.only.feature'] }), component: 'svc-a', project: 'alpha' });
    m.features.push({ data: feature('beta.only.feature'), component: 'svc-b', project: 'beta' });
    const unknown = validateModel(m).filter((i) => i.code === 'unknown_feature');
    expect(unknown).toEqual([expect.objectContaining({ severity: 'error', id: 'orders.order.link', field: 'calls[0]' })]);
    // alpha uses an object that only beta defines
    m.features[0].data.objects = [{ id: 'beta_only', access: 'write' }];
    m.objects.push({ data: object('beta_only'), component: 'svc-b', project: 'beta' });
    expect(validateModel(m).filter((i) => i.code === 'unknown_object')).toEqual([
      expect.objectContaining({ severity: 'error', id: 'orders.order.create', field: 'objects[0].id', component: 'svc-a' }),
    ]);
  });

  it('an entry without a project resolves in the project of its component (a planned entry)', () => {
    const m = two();
    m.context = {
      projects: [
        { id: 'alpha', components: [{ id: 'svc-a' }, { id: 'svc-a2' }] },
        { id: 'beta', components: [{ id: 'svc-b' }] },
      ] as unknown as ProjectModel[],
    };
    // a plan proposes a feature for a component of alpha: its references resolve within alpha
    m.features.push({ data: feature('orders.order.plan', { calls: ['orders.order.create'] }), component: 'svc-a' });
    expect(validateModel(m).filter((i) => i.code === 'unknown_feature')).toEqual([]);
    // the component of another project resolves there
    m.features.push({ data: feature('orders.order.plan2', { calls: ['orders.order.create'] }), component: 'svc-b' });
    expect(validateModel(m).filter((i) => i.code === 'unknown_feature')).toEqual([]);
    // without the context there is nothing to map the components with
    m.context = undefined;
    const without = validateModel(m).filter((i) => i.code === 'unknown_feature');
    expect(without.map((i) => i.id)).toEqual(['orders.order.plan', 'orders.order.plan2']);
  });
});

describe('plan checks', () => {
  it('returns only the errors a change adds', () => {
    const m = model();
    m.features.push({ data: feature('legacy.thing.do', { calls: ['gone.x.y'] }), component: 'svc' });
    const ok = planIssues(m, [{ kind: 'feature', data: { ...feature('legacy.thing.do', { calls: ['gone.x.y'] }), name: 'Renamed' }, component: 'svc' }]);
    expect(ok.ok).toBe(true);
    expect(ok.existing.map((i) => i.code)).toEqual(['unknown_feature']);

    const bad = planIssues(m, [{ kind: 'workflow', data: workflow('orders.refund', ['orders.order.refund']), component: 'svc' }]);
    expect(bad.ok).toBe(false);
    expect(bad.introduced[0]).toMatchObject({ code: 'unknown_feature', field: 'steps[0]' });

    const both = planIssues(m, [
      { kind: 'feature', data: feature('orders.order.refund'), component: 'svc' },
      { kind: 'workflow', data: workflow('orders.refund', ['orders.order.refund']), component: 'svc' },
    ]);
    expect(both.ok).toBe(true);
  });

  it('deleting a feature breaks the workflows and callers that use it', () => {
    const plan = planIssues(model(), [{ kind: 'feature', op: 'delete', id: 'orders.order.create' }]);
    expect(plan.ok).toBe(false);
    expect(plan.introduced.map((i) => `${i.kind}:${i.id}:${i.field}`).sort()).toEqual([
      'feature:orders.order.cancel:calls[0]',
      'workflow:orders.checkout:compensations.orders.order.create',
      'workflow:orders.checkout:steps[0]',
    ]);
  });

  it('impact of a business object: features, callers, workflows and referencing objects', () => {
    const impact = impactOf(model(), 'business_object', 'customer');
    expect(impact.exists).toBe(true);
    expect(impact.features.map((f) => `${f.id} (${f.via})`)).toEqual(['orders.order.create (objects: read)', 'orders.order.cancel (calls orders.order.create)']);
    expect(impact.workflows.map((w) => w.id)).toEqual(['orders.checkout']);
    expect(impact.objects.map((o) => `${o.id} (${o.via})`)).toEqual(['order (fields: customer)']);
  });

  it('impact of a feature: workflows, callers, calls and objects', () => {
    const impact = impactOf(model(), 'feature', 'orders.order.create');
    expect(impact.features.map((f) => f.id)).toEqual(['orders.order.cancel']);
    expect(impact.workflows[0].via).toContain('steps[0]');
    expect(impact.objects.map((o) => `${o.id}:${o.via}`)).toEqual(['order:objects: write', 'customer:objects: read']);
  });

  it('finds what a proposed name or id would duplicate', () => {
    const r = findDuplicates(model(), { kind: 'feature', name: 'Order Create', id: 'sales.order.create' });
    expect(r.matches.map((m) => `${m.id}:${m.via}`)).toEqual(['orders.order.create:same entity.action, same name']);
    expect(findDuplicates(model(), { kind: 'business_object', name: 'customer' }).matches.map((m) => m.id)).toEqual(['customer']);
    // across components
    const two = model();
    two.features.push({ data: feature('web.order.create'), component: 'web' });
    expect(findDuplicates(two, { kind: 'feature', name: 'order create' }).matches.map((m) => `${m.id}@${m.component}`)).toEqual(expect.arrayContaining(['orders.order.create@svc', 'web.order.create@web']));
  });
});

// catalog.change.plan R7 (PRODUCTCREATOR-86): planning into a change warns when the tickets of a touched
// feature lack the key of the change; a warning never fails the plan
describe('plan into a change warns about the ticket key (PRODUCTCREATOR-86)', () => {
  let root: string;
  let catalog: string;
  let project: ProjectModel;

  const card = (id: string, extra = '') => {
    const [ctx, entity, action] = id.split('.');
    return `id: ${id}\nname: ${id}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n${extra}`;
  };
  const write = (rel: string, content: string) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const post = async (url: string, body: unknown) => {
    const response = await dispatch(new Request(`http://pc.local${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  /** The stored feature as a plan proposes it */
  const proposal = async (id: string) => ({ kind: 'feature', data: { ...(await getStorage()).getFeatureById(id) } });
  const ticketWarnings = (body: Record<string, unknown>) => ((body.introduced ?? body.warnings ?? []) as ValidationIssue[]).filter((i) => i.code === 'change_ticket_key');

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-validation-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    write('package.json', JSON.stringify({ name: 'demo', private: true }));
    project = openProject(root).project;
    catalog = path.join(root, project.components[0].catalog);
    const features = path.relative(root, path.join(catalog, 'features/orders'));
    write(path.join(features, 'order.create.yml'), card('orders.order.create', 'tickets: [PRJ-47]\n'));
    write(path.join(features, 'order.notify.yml'), card('orders.order.notify'));
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  });

  afterEach(async () => {
    await resetStorage();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('A6: validate_plan with a change warns for a touched feature whose tickets lack the key, and the warning never fails the plan', async () => {
    const checked = await post('/api/validate-plan', { change: 'PRJ-50', changes: [await proposal('orders.order.notify')] });
    expect(checked.status).toBe(200);
    expect(checked.body.ok).toBe(true);
    expect(ticketWarnings(checked.body)).toEqual([expect.objectContaining({ severity: 'warning', kind: 'feature', id: 'orders.order.notify', field: 'tickets' })]);
    // a delete touches the feature too: the warning uses its stored tickets
    const removed = await post('/api/validate-plan', { change: 'PRJ-50', changes: [{ kind: 'feature', op: 'delete', id: 'orders.order.notify' }] });
    expect(removed.status).toBe(200);
    expect(ticketWarnings(removed.body)).toEqual([expect.objectContaining({ code: 'change_ticket_key', id: 'orders.order.notify' })]);
  });

  it('A6: apply_plan with a change returns the warning and still writes the change', async () => {
    const applied = await post('/api/apply-plan', { change: 'PRJ-51', changes: [await proposal('orders.order.notify')] });
    expect(applied.status).toBe(200);
    expect(applied.body.ok).toBe(true);
    expect(ticketWarnings(applied.body)).toEqual([expect.objectContaining({ code: 'change_ticket_key', id: 'orders.order.notify' })]);
    expect(fs.existsSync(path.join(catalog, 'changes/PRJ-51.yml'))).toBe(true);
  });

  it('A6: a feature that carries the key warns nothing', async () => {
    const checked = await post('/api/validate-plan', { change: 'PRJ-47', changes: [await proposal('orders.order.create')] });
    expect(checked.status).toBe(200);
    expect(ticketWarnings(checked.body)).toEqual([]);
    const applied = await post('/api/apply-plan', { change: 'PRJ-47', changes: [await proposal('orders.order.create')] });
    expect(applied.status).toBe(200);
    expect(ticketWarnings(applied.body)).toEqual([]);
  });

  it('A6: a change id that extends the key with a suffix warns nothing; a similar key that only shares a prefix still warns', async () => {
    const suffixed = await post('/api/validate-plan', { change: 'PRJ-47-detail', changes: [await proposal('orders.order.create')] });
    expect(ticketWarnings(suffixed.body)).toEqual([]);
    const longer = await post('/api/validate-plan', { change: 'PRJ-470', changes: [await proposal('orders.order.create')] });
    expect(ticketWarnings(longer.body)).toEqual([expect.objectContaining({ code: 'change_ticket_key', id: 'orders.order.create' })]);
  });

  it('a plan without a change warns nothing', async () => {
    const checked = await post('/api/validate-plan', { changes: [await proposal('orders.order.notify')] });
    expect(ticketWarnings(checked.body)).toEqual([]);
  });
});
