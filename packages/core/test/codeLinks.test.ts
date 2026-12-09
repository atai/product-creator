import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openProject, toStorageEntities, updateProject, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import { validateModel, type CatalogModel, type ValidationIssue } from '../src/validation/model';
import { validateWithCode } from '../src/validation/withCode';
import { codeLinkStats, resetCodeLinkCache } from '../src/validation/codeLinks';
import type { BusinessObject, Feature } from '../src/types';

// PRODUCTCREATOR-66: validation.code_links.compare

let root: string;
let project: ProjectModel;

function write(rel: string, content: string) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const card = (id: string, extra = '') => {
  const [ctx, entity, action] = id.split('.');
  return `id: ${id}\nname: ${id}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: implemented\n${extra}`;
};
const writeFeature = (id: string, extra = '') => {
  const [ctx, entity, action] = id.split('.');
  write(path.join(project.components[0].catalog, `features/${ctx}/${entity}.${action}.yml`), card(id, extra));
};
const writeObject = (id: string, fields: string[], extra = '') =>
  write(path.join(project.components[0].catalog, `business-objects/${id}.yml`), `id: ${id}\nname: ${id}\nowner: team\nlifecycle: implemented\n${extra}fields:\n${fields.map((f) => `  - name: ${f}\n    type: string\n`).join('')}`);

async function load() {
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  return getStorage();
}
const found = async () => validateWithCode((await load()).modelSnapshot());
const codes = (issues: ValidationIssue[]) => issues.filter((i) => /^code_|^links_check/.test(i.code)).map((i) => `${i.code}:${i.id}${i.field ? ':' + i.field : ''}`).sort();
const get = async (url: string) => (await dispatch(new Request(`http://pc.local${url}`))).json() as Promise<{ issues: ValidationIssue[] }>;

const AUTO = 'links_check: auto\n';
const sym = (file: string, symbol: string) => `code_refs:\n  - component: ${project.components[0].slug}\n    file: ${file}\n    symbol: ${symbol}\n`;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-codelinks-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  resetCodeLinkCache();
  write('package.json', JSON.stringify({ name: 'demo', private: true }));
  write('tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', baseUrl: '.', paths: { '@/*': ['src/*'] } } }));
  project = openProject(root).project;
  write('src/orders.ts', [
    "import { price } from './pricing';",
    "import { notify } from './notify';",
    "import { helper } from './helper';",
    "import { dupe } from '@/a/dupe';",
    "import * as audit from './audit';",
    'export async function createOrder() {',
    '  price();',
    '  notify();',
    '  helper();',
    '  dupe();',
    "  await fetch('/api/invoices', { method: 'POST' });",
    '  audit.write();',
    '}',
    '',
  ].join('\n'));
  write('src/pricing.ts', 'export function price() { return 1; }\n');
  write('src/notify.ts', 'export const notify = () => 1;\n');
  write('src/helper.ts', "import { bill } from './billing';\nexport function helper() { return bill(); }\n");
  write('src/billing.ts', 'export function bill() { return 2; }\n');
  write('src/audit.ts', 'export function write() { return 3; }\n');
  write('src/invoicing.ts', 'export function createInvoice() { return 4; }\n');
  write('src/a/dupe.ts', 'export function dupe() { return 5; }\n');
  write('src/b/dupe.ts', 'export function dupe() { return 6; }\n');
  writeFeature('pricing.price.calc', 'source_file: src/pricing.ts\n');
  writeFeature('notify.mail.send', 'source_file: src/notify.ts\n');
  writeFeature('billing.bill.make', 'source_file: src/billing.ts\n');
  writeFeature('audit.log.write', 'source_file: src/audit.ts\n');
  writeFeature('invoicing.invoice.create', 'source_file: src/invoicing.ts\n');
  writeFeature('b.dupe.run', sym('src/b/dupe.ts', 'dupe'));
  writeFeature('orders.legacy.run', 'source_file: src/legacy.ts\n');
  writeFeature('orders.order.create', sym('src/orders.ts', 'createOrder') + 'calls:\n  - pricing.price.calc\n  - orders.legacy.run\n  - invoicing.invoice.create\n' + AUTO);
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('calls of the code (A1)', () => {
  it('finds a missing call with its file and line, an extra call, and follows a helper of no feature', async () => {
    const issues = await found();
    expect(codes(issues)).toEqual([
      'code_call_extra:orders.order.create:calls[1]',
      'code_call_extra:orders.order.create:calls[2]',
      'code_call_missing:orders.order.create:calls',
      'code_call_missing:orders.order.create:calls',
      'code_call_missing:orders.order.create:calls',
    ]);
    const missing = issues.filter((i) => i.code === 'code_call_missing');
    const ids = missing.map((i) => `${i.message.match(/calls (\S+) \(/)?.[1]} ${i.source?.file}:${i.source?.line}`).sort();
    // notify (line 8), billing through the helper of no feature (the call is in the helper), audit through a namespace import (line 12)
    expect(ids).toEqual(['audit.log.write src/orders.ts:12', 'billing.bill.make src/helper.ts:2', 'notify.mail.send src/orders.ts:8']);
    expect(missing[0].severity).toBe('info');
    expect(missing[0].intended).toBe('warning');
    expect(missing[0].message).toContain('src/orders.ts:');
  });

  it('does not mix two functions of the same name in different files, and does not follow a call through fetch', async () => {
    const issues = await found();
    const text = issues.map((i) => i.message).join('\n');
    expect(text).not.toContain('b.dupe.run');
    // invoicing.invoice.create is in calls but the code only fetches its route: extra
    expect(codes(issues)).toContain('code_call_extra:orders.order.create:calls[2]');
    expect(text).not.toContain('calls invoicing.invoice.create (');
  });

  it('a feature in agent (also without the field) gets no code_call_*', async () => {
    writeFeature('orders.order.create', sym('src/orders.ts', 'createOrder') + 'calls:\n  - orders.legacy.run\n' + 'links_check: agent\n');
    expect(codes(await found())).toEqual([]);
    writeFeature('orders.order.create', sym('src/orders.ts', 'createOrder') + 'calls:\n  - orders.legacy.run\n');
    expect(codes(await found())).toEqual([]);
  });

  it('the exported functions of a source_file that no other feature has are the code; with another feature in the file they are not', async () => {
    writeFeature('orders.order.create', 'source_file: src/orders.ts\ncalls:\n  - pricing.price.calc\n  - notify.mail.send\n  - billing.bill.make\n  - audit.log.write\n' + AUTO);
    expect(codes(await found())).toEqual([]);
    writeFeature('orders.order.cancel', 'source_file: src/orders.ts\n');
    expect(codes(await found())).toEqual(['links_check_unavailable:orders.order.create:links_check']);
  });
});

describe('fields of the model (A2)', () => {
  const schema = [
    'model Order {',
    '  id      String @id',
    '  total   Int    @map("total_cents")',
    '  note    String?',
    '  ignored String // not a comment line',
    '  @@map("orders")',
    '}',
    'model Customer {',
    '  id    String @id',
    '  email String',
    '}',
    '',
  ].join('\n');

  it('a missing and an extra field are reported; @map and @@map names match; an object in agent gets no code_field_*', async () => {
    write('prisma/schema.prisma', schema);
    writeObject('order', ['id', 'total_cents', 'ghost', 'ignored'], AUTO + 'tables:\n  - name: orders\n');
    writeObject('customer', ['id', 'ghost'], AUTO + 'tables:\n  - name: Customer\n');
    writeObject('shipment', ['id', 'ghost'], 'links_check: agent\ntables:\n  - name: Customer\n');
    writeObject('invoice', ['id', 'ghost'], 'tables:\n  - name: Customer\n');
    const issues = await found();
    expect(codes(issues).filter((c) => c.startsWith('code_field'))).toEqual([
      'code_field_extra:customer:fields.ghost',
      'code_field_extra:order:fields.ghost',
      'code_field_missing:customer:fields',
      'code_field_missing:order:fields',
    ]);
    expect(issues.find((i) => i.code === 'code_field_missing' && i.id === 'order')?.message).toContain('"note"');
    expect(issues.find((i) => i.code === 'code_field_missing' && i.id === 'customer')?.message).toContain('"email"');
    // design checks are advisory by default: one level below the intended warning
    expect(issues.filter((i) => /code_field/.test(i.code)).every((i) => i.severity === 'info' && i.intended === 'warning')).toBe(true);
  });

  it('a model is found by its own name too, and a missing @map name counts as the model name', async () => {
    write('prisma/schema.prisma', schema);
    writeObject('order', ['id', 'total', 'note', 'ignored'], AUTO + 'tables:\n  - name: Order\n');
    expect(codes(await found()).filter((c) => c.startsWith('code_field'))).toEqual(['code_field_extra:order:fields.total'].slice(1));
  });
});

describe('links_check_unavailable (A3)', () => {
  /** A model with two components: svc has a Prisma schema, web has none */
  function twoComponents(features: Feature[], objects: BusinessObject[], checks?: ProjectModel['checks']): CatalogModel {
    write('svc/prisma/schema.prisma', 'model Item {\n  id String @id\n}\n');
    write('svc/src/code.ts', 'export function run() {}\n');
    write('svc/src/code.js', 'export function run() {}\n');
    write('web/src/page.ts', 'export function page() {}\n');
    const p: ProjectModel = {
      id: 'p',
      slug: 'p',
      name: 'P',
      catalogRoot: 'docs/product',
      root,
      components: [
        { id: 'svc', kind: 'service', slug: 'svc', name: 'Svc', path: 'svc', catalog: 'docs/product/svc' },
        { id: 'web', kind: 'service', slug: 'web', name: 'Web', path: 'web', catalog: 'docs/product/web' },
      ],
      ...(checks ? { checks } : {}),
    };
    return {
      features: features.map((data) => ({ data, component: data.owner === 'web' ? 'web' : 'svc', file: `/c/${data.id}.yml` })),
      workflows: [],
      objects: objects.map((data) => ({ data, component: data.owner === 'web' ? 'web' : 'svc', file: `/c/${data.id}.yml` })),
      context: { projects: [p] },
    };
  }
  const f = (id: string, extra: Partial<Feature> = {}): Feature => {
    const [bounded_context, entity, action] = id.split('.');
    return { id, name: id, bounded_context, entity, action, owner: 'team', lifecycle: 'implemented', links_check: 'auto', ...extra };
  };
  const o = (id: string, extra: Partial<BusinessObject> = {}): BusinessObject => ({ id, name: id, owner: 'team', lifecycle: 'implemented', fields: [{ name: 'id', type: 'string' }], links_check: 'auto', ...extra });
  const reasons = (m: CatalogModel) => validateModel(m).filter((i) => i.code === 'links_check_unavailable').map((i) => `${i.id}: ${i.message}`);

  it('reports each reason with its reason', () => {
    const m = twoComponents(
      [
        f('a.none.run'),
        f('a.js.run', { source_file: 'src/code.js' }),
        f('a.ok.run', { source_file: 'src/code.ts' }),
        f('a.agent.run', { links_check: 'agent' }),
      ],
      [
        o('value_obj', { kind: 'value', tables: [{ name: 'Item' }] }),
        o('computed_obj', { kind: 'computed', tables: [{ name: 'Item' }] }),
        o('no_table'),
        o('web_obj', { owner: 'web', tables: [{ name: 'Item' }] }),
        o('lost', { tables: [{ name: 'Nothing' }] }),
        o('fine', { tables: [{ name: 'Item' }] }),
        o('agent_obj', { links_check: 'agent', kind: 'value' }),
      ]
    );
    const found = reasons(m);
    expect(found.map((r) => r.split(':')[0])).toEqual(['a.none.run', 'a.js.run', 'value_obj', 'computed_obj', 'no_table', 'web_obj', 'lost']);
    expect(found[0]).toContain('no symbols');
    expect(found[1]).toContain('src/code.js is not a TypeScript file');
    expect(found[2]).toContain('kind value');
    expect(found[3]).toContain('kind computed');
    expect(found[4]).toContain('no table');
    expect(found[5]).toContain('no Prisma schema');
    expect(found[6]).toContain('no model');
    // advisory by default: a warning; strict: the intended error
    expect(validateModel(m).find((i) => i.code === 'links_check_unavailable')?.severity).toBe('warning');
    expect(validateModel(twoComponents([f('a.none.run')], [], { mode: 'strict' })).find((i) => i.code === 'links_check_unavailable')).toMatchObject({ severity: 'error', intended: 'error' });
  });

  it('a symbol that the file does not export is links_check_unavailable', async () => {
    writeFeature('orders.order.create', sym('src/orders.ts', 'hidden') + AUTO);
    expect(codes(await found())).toEqual(['links_check_unavailable:orders.order.create:code_refs']);
  });

  it('the save guard rejects a feature without symbols in auto (strict checks), and keeps saving others', async () => {
    updateProject(root, { checks: { mode: 'strict' } });
    project = openProject(root).project;
    await load();
    const body = (extra: Record<string, unknown>) => ({ id: 'orders.order.refund', name: 'Refund', bounded_context: 'orders', entity: 'order', action: 'refund', owner: 'team', lifecycle: 'implemented', description: 'Refunds an order', requirements: [{ id: 'R1', text: 'It refunds', priority: 'must' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'Refunded', verify: 'pnpm test' }], source_file: 'src/pricing.ts', appId: project.components[0].id, ...extra });
    const post = async (data: Record<string, unknown>) => {
      const response = await dispatch(new Request('http://pc.local/api/save', { method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' } }));
      return { status: response.status, body: (await response.json()) as { error?: string } };
    };
    // src/pricing.ts is the source_file of pricing.price.calc: the new feature has no symbols
    const rejected = await post(body({ links_check: 'auto' }));
    expect(rejected.status).toBe(400);
    expect(rejected.body.error).toContain('no symbols');
    const agent = await post(body({ links_check: 'agent' }));
    expect(agent.body.error ?? '').toBe('');
    expect(agent.status).toBe(201);
    // with a source_file of its own the feature has symbols
    write('src/refund.ts', 'export function refund() {}\n');
    expect((await post(body({ links_check: 'auto', source_file: 'src/refund.ts' }))).status).toBe(200);
    // saves do not parse code
    expect(codeLinkStats.parsed).toBe(0);
  });
});

describe('where the comparison runs (A4)', () => {
  it('GET /api/validation returns the code_call_*; validateModel alone does not; saves do not run it', async () => {
    const storage = await load();
    expect(codes(validateModel(storage.modelSnapshot()))).toEqual([]);
    const response = await get('/api/validation');
    expect(codes(response.issues)).toContain('code_call_missing:orders.order.create:calls');
    expect(codes(response.issues)).toContain('code_call_extra:orders.order.create:calls[1]');
  });

  it('a second run without changes of the code parses no file; a changed file is parsed again', async () => {
    await load();
    await get('/api/validation');
    expect(codeLinkStats.parsed).toBeGreaterThan(0);
    const first = codeLinkStats.parsed;
    await get('/api/validation');
    expect(codeLinkStats.parsed).toBe(first);
    // touching a file without changing its content does not parse it again
    const file = path.join(root, 'src/pricing.ts');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8'));
    await get('/api/validation');
    expect(codeLinkStats.parsed).toBe(first);
    fs.writeFileSync(file, 'export function price() { return 2; }\n');
    await get('/api/validation');
    expect(codeLinkStats.parsed).toBe(first + 1);
  });
});

describe('factory handlers (A7)', () => {
  it('finds the calls of a constant initializer: the factory and the functions passed to it; a constant without a call finds nothing', async () => {
    write('src/factory.ts', 'export function factory(fn: (x: number) => number) { return notify2(fn); }\nimport { notify2 } from "./notify2";\n');
    write('src/notify2.ts', 'export function notify2(fn: unknown) { return fn; }\n');
    write('src/route.ts', ["import { factory } from './factory';", "import { price } from './pricing';", 'const label = 1;', 'export const POST = factory((x) => price() + x);', 'export const PLAIN = { label };', ''].join('\n'));
    writeFeature('notify.queue.push', 'source_file: src/notify2.ts\n');
    writeFeature('orders.route.post', sym('src/route.ts', 'POST') + 'calls:\n  - pricing.price.calc\n  - notify.queue.push\n' + AUTO);
    writeFeature('orders.route.plain', sym('src/route.ts', 'PLAIN') + 'calls:\n  - pricing.price.calc\n' + AUTO);
    const issues = codes(await found()).filter((c) => /orders\.route\./.test(c));
    expect(issues).toEqual(['code_call_extra:orders.route.plain:calls[0]']);
  });
});

describe('HTTP calls (A8)', () => {
  const route = (dir: string, body: string) => write(`src/http/routes/${dir}/route.ts`, body);
  it('follows fetch, templates, api(), conditionals and local helpers to the route; a route of no feature to its handler', async () => {
    route('orders', 'export async function POST() { return 1; }\nexport async function GET() { return 2; }\n');
    route('orders/[id]', 'export async function GET() { return 3; }\n');
    route('plain', "import { price } from '../../../pricing';\nexport async function GET() { return price(); }\n");
    write('src/ordering.ts', 'export function place() { return 1; }\n');
    writeFeature('ordering.order.place', 'source_file: src/http/routes/orders/route.ts\n');
    writeFeature('ordering.order.show', 'source_file: src/http/routes/orders/[id]/route.ts\n');
    const caller = (name: string, body: string) => {
      write(`src/call-${name}.ts`, `declare function api(h: string, m: string, u: string): void;\ndeclare const cond: boolean;\ndeclare const id: string;\nfunction act(u: string, b?: unknown) { return u; }\nexport function ${name}() {\n${body}\n}\n`);
      writeFeature(`callers.${name}.run`, sym(`src/call-${name}.ts`, name) + AUTO);
    };
    caller('fetchPost', "  fetch('/api/orders', { method: 'POST' });");
    caller('fetchGet', "  fetch('/api/orders');");
    caller('tpl', '  fetch(`/api/orders/${id}`);');
    caller('viaApi', "  api('host', 'GET', '/api/orders?x=1');");
    caller('branches', "  fetch(cond ? `/api/orders/${id}` : '/api/orders');");
    caller('helper', "  act('/api/orders', {});");
    caller('plain', "  fetch('/api/plain');");
    caller('query', '  declare const q: string;\n  fetch(`/api/orders${q}`);');
    caller('branchesQuery', '  declare const x: string;\n  fetch(cond ? `/api/orders?x=${x}` : \'/api/orders\');');
    write('src/urlhelper.ts', 'declare const q: string;\nexport function url() { return `/api/orders${q}`; }\n');
    write('src/call-viaHelper.ts', "import { url } from './urlhelper';\nexport function viaHelper() { fetch(url()); }\n");
    writeFeature('callers.viaHelper.run', sym('src/call-viaHelper.ts', 'viaHelper') + AUTO);
    caller('localHelper', "  const query = (t: string) => `/api/orders${t}`;\n  fetch(query('?a=1'));");
    caller('nomethod', "  fetch('/api/orders/${id}'.replace('${id}', 'a'), { method: 'DELETE' });\n  fetch('/api/orders', { method: 'DELETE' });\n  fetch('/api/nothing');");
    const messages = (await found()).filter((i) => i.code === 'code_call_missing');
    const of = (name: string) => messages.filter((i) => i.id === `callers.${name}.run`).map((i) => i.message.match(/calls (\S+) \(/)?.[1]).sort();
    expect(of('fetchPost')).toEqual(['ordering.order.place']);
    expect(of('fetchGet')).toEqual(['ordering.order.place']);
    expect(of('tpl')).toEqual(['ordering.order.show']);
    expect(of('viaApi')).toEqual(['ordering.order.place']);
    expect(of('branches')).toEqual(['ordering.order.place', 'ordering.order.show']);
    expect(of('helper')).toEqual(['ordering.order.place']);
    expect(of('plain')).toEqual(['pricing.price.calc']);
    expect(of('query')).toEqual(['ordering.order.place']);
    expect(of('branchesQuery')).toEqual(['ordering.order.place']);
    expect(of('viaHelper')).toEqual(['ordering.order.place']);
    expect(of('localHelper')).toEqual(['ordering.order.place']);
    expect(of('nomethod')).toEqual([]);
  });
});

describe('code_owner_outside_component (A10)', () => {
  const model = (mode: 'agent' | 'auto', refs: Feature['code_refs']): CatalogModel => {
    const p: ProjectModel = {
      id: 'p',
      slug: 'p',
      name: 'P',
      catalogRoot: 'docs/product',
      root,
      components: [
        { id: 'a-id', kind: 'service', slug: 'a', name: 'A', path: 'a', catalog: 'docs/product/a' },
        { id: 'b-id', kind: 'service', slug: 'b', name: 'B', path: 'b', catalog: 'docs/product/b' },
      ],
    };
    const data: Feature = { id: 'x.y.z', name: 'x', bounded_context: 'x', entity: 'y', action: 'z', owner: 'team', lifecycle: 'implemented', links_check: mode, code_refs: refs };
    return { features: [{ data, component: 'a-id', file: '/c/x.yml' }], workflows: [], objects: [], context: { projects: [p] } };
  };
  const found = (m: CatalogModel) => validateModel(m).filter((i) => i.code === 'code_owner_outside_component');

  it.each(['agent', 'auto'] as const)('a symbol in another component is reported in %s', (mode) => {
    const issues = found(model(mode, [{ component: 'b', file: 'src/x.ts', symbol: 'run' }]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ id: 'x.y.z', field: 'code_refs[0]', intended: 'warning' });
    expect(issues[0].message).toContain('"a"');
    expect(issues[0].message).toContain('"b"');
  });

  it('the same entry without the symbol, and a symbol in its own component, are not reported', () => {
    expect(found(model('agent', [{ component: 'b', file: 'src/x.ts', role: 'UI' }]))).toEqual([]);
    expect(found(model('agent', [{ component: 'a', file: 'src/x.ts', symbol: 'run' }]))).toEqual([]);
    // the component may be named by its id
    expect(found(model('agent', [{ component: 'a-id', file: 'src/x.ts', symbol: 'run' }]))).toEqual([]);
  });

  it('feature.schema.json states the rule in the description of code_refs', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '../schema/feature.schema.json'), 'utf-8'));
    expect(schema.properties.code_refs.description).toContain('code_owner_outside_component');
  });
});
