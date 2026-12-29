import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openProject, readProject, toStorageEntities, updateProject, PROJECT_FILE, type ProjectModel } from '@pc/core/project/model';
import { setTrackerDataDir } from '@pc/core/tracker/dataDir';
import { configureStorage, resetStorage } from '@pc/core/storage';
import { OpenApiGenerationManager } from '@pc/core/interfaces/generator';
import { ActionLog } from '../src/audit';
import type { McpHost } from '../src/host';
import { McpHttpServer, RELAY_HEADERS } from '../src/server';
import { checkBrief } from './briefCheck';

const TOKEN = 'pc_test_token';
const RELAY_KEY = 'internal-relay-key';

let root: string;
let project: ProjectModel;
/** A second open project that defines the same entry ids (PRODUCTCREATOR-83, catalog.project.isolate) */
let second: ProjectModel;
let server: McpHttpServer;
let audit: ActionLog;
let scope: 'read' | 'write' = 'write';
/** Projects the fake host has opened on an agent's request (PRODUCTCREATOR-70) */
const opened: ProjectModel[] = [];
let ownerAgrees = true;
const asked: string[] = [];
const askedTimeouts: number[] = [];

function write(rel: string, content: string | object) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  write('package.json', { name: 'demo', private: true });
  write('pnpm-workspace.yaml', 'packages:\n  - svc\n  - packages/*\n');
  write('svc/package.json', { name: 'svc' });
  write('packages/lib/package.json', { name: 'lib' });
  project = openProject(root).project;
  // a second project that defines the same feature id as the first one (PRODUCTCREATOR-83)
  const secondRoot = path.join(root, 'second');
  write('second/package.json', { name: 'second', private: true });
  write('second/pnpm-workspace.yaml', 'packages:\n  - svc\n');
  write('second/svc/package.json', { name: 'svc' });
  second = openProject(secondRoot).project;
  const secondCatalog = path.join(secondRoot, second.components[0].catalog);
  write(
    path.relative(root, path.join(secondCatalog, 'features/billing/invoice.create.yml')),
    'id: billing.invoice.create\nname: Second invoice\nbounded_context: billing\nentity: invoice\naction: create\nowner: team-b\nlifecycle: draft\nsource_file: svc/src/invoice.ts\n'
  );
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project, second]), source: PROJECT_FILE } });
  const generation = new OpenApiGenerationManager();
  const host: McpHost = {
    // like the desktop host: a fresh read of the YAML model
    projects: () => [readProject(root) ?? project, second, ...opened],
    workspace: {
      open: async (folder, seconds) => {
        asked.push(`open ${folder}`);
        askedTimeouts.push(seconds);
        if (!ownerAgrees) return { outcome: 'declined', root: folder };
        opened.push(openProject(folder).project);
        return { outcome: 'opened', root: folder };
      },
      close: async (p, seconds) => {
        asked.push(`close ${p.root}`);
        askedTimeouts.push(seconds);
        if (!ownerAgrees) return { outcome: 'declined', root: p.root };
        opened.splice(0, opened.length, ...opened.filter((o) => o.id !== p.id));
        return { outcome: 'closed', root: p.root };
      },
    },
    api: async (req) => {
      const { dispatch } = await import('@pc/core/http/router');
      const res = await dispatch(new Request(new URL(req.url, 'http://pc.local'), { method: req.method, body: req.body, headers: { 'content-type': 'application/json' } }));
      return { status: res.status, body: await res.text() };
    },
    generation,
  };
  audit = new ActionLog();
  server = new McpHttpServer({ host, token: TOKEN, scope: 'write', port: 0, audit, relayKey: RELAY_KEY });
  await server.start();
});

afterAll(async () => {
  await server.stop();
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

async function connect(headers: Record<string, string>) {
  const client = new Client({ name: 'test', version: '1' });
  const transport = new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers } });
  await client.connect(transport);
  return { client, transport };
}
const bearer = (token = TOKEN) => ({ authorization: `Bearer ${token}` });
const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text);
const json = (r: unknown) => JSON.parse(text(r));

function rawRequest(headers: Record<string, string>, method = 'POST', body = '{}'): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, path: '/mcp', method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }));
    });
    req.on('error', reject);
    req.end(method === 'GET' ? undefined : body);
  });
}

const FN = { id: 'billing.invoice.create', name: 'Create invoice', bounded_context: 'billing', entity: 'invoice', action: 'create', owner: 'team-a', lifecycle: 'draft', source_file: 'svc/src/invoice.ts' };

describe('authentication and transport', () => {
  it('rejects requests without or with a wrong token', async () => {
    expect((await rawRequest({})).status).toBe(401);
    expect((await rawRequest(bearer('nope'))).status).toBe(401);
    expect(audit.recent().some((e) => e.action === 'auth' && e.outcome === 'denied')).toBe(true);
  });

  it('rejects a foreign Host header (DNS rebinding)', async () => {
    expect((await rawRequest({ ...bearer(), host: 'evil.example:80' })).status).toBe(403);
  });

  it('tools/list and tools/call work without initialize or Mcp-Session-Id (stateless)', async () => {
    const parseBody = (body: string) => (body.startsWith('event:') ? JSON.parse(body.split('\n').find((l) => l.startsWith('data:'))!.slice(5)) : JSON.parse(body));
    const list = await rawRequest(bearer(), 'POST', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    expect(list.status).toBe(200);
    expect(parseBody(list.body).result.tools.map((t: { name: string }) => t.name)).toContain('list_projects');

    const call = JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'list_projects', arguments: {} } });
    const withoutSid = await rawRequest(bearer(), 'POST', call);
    expect(withoutSid.status).toBe(200);
    expect(parseBody(withoutSid.body).result.content[0].text).toContain('"components"');

    const withSid = await rawRequest({ ...bearer(), 'mcp-session-id': 'unknown-session' }, 'POST', call.replace('"id": 10', '"id": 11'));
    expect(withSid.status).toBe(200);
    expect(parseBody(withSid.body).result.content[0].text).toBe(parseBody(withoutSid.body).result.content[0].text);

    const initBody = JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    expect((await rawRequest(bearer(), 'POST', initBody)).status).toBe(200);
    expect((await rawRequest(bearer(), 'POST', initBody.replace('"id": 3', '"id": 4'))).status).toBe(200);
  });

  it('rejects GET and DELETE with 405', async () => {
    const get405 = await new Promise<{ status: number; allow?: string }>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: server.port, path: '/mcp', method: 'GET', headers: { ...bearer(), accept: 'application/json' } }, (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, allow: res.headers.allow as string | undefined });
      });
      req.on('error', reject);
      req.end();
    });
    expect(get405.status).toBe(405);
    expect(get405.allow).toBe('POST');
    const del = await rawRequest(bearer(), 'DELETE');
    expect(del.status).toBe(405);
    expect(JSON.parse(del.body).error).toBe('method_not_allowed');
  });

  it('answers only on /mcp', async () => {
    const res = await new Promise<number>((resolve) => http.get({ host: '127.0.0.1', port: server.port, path: '/' }, (r) => { r.resume(); resolve(r.statusCode ?? 0); }));
    expect(res).toBe(404);
  });
});

describe('tools (read-write token)', () => {
  it('lists the tools including write tools', async () => {
    const { client } = await connect(bearer());
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['list_projects', 'list_components', 'list_catalog', 'get_catalog_entry', 'get_schema', 'get_object', 'find_duplicates', 'impact_of_change', 'validate_plan', 'validate_catalog', 'sync_code_preview', 'get_project', 'get_spec', 'get_work_package', 'update_project', 'create_component', 'update_component', 'delete_component', 'capture_screens', 'apply_plan', 'create_catalog_entry', 'update_catalog_entry', 'sync_code_apply', 'generate_openapi']));
    await client.close();
  });

  it('serves the skill as a prompt and a resource; the instructions point to it (PRODUCTCREATOR-61, mcp.skill.serve A3)', async () => {
    const { client } = await connect(bearer());
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain('product-creator');
    const prompt = await client.getPrompt({ name: 'product-creator' });
    expect((prompt.messages[0].content as { text: string }).text).toContain('# Product Creator: how to work');
    const resource = await client.readResource({ uri: 'product-creator://skill' });
    expect(resource.contents[0]).toMatchObject({ mimeType: 'text/markdown' });
    expect((resource.contents[0] as { text: string }).text).toContain('get_work_package');
    expect(client.getInstructions()).toContain('product-creator://skill');
    // PRODUCTCREATOR-19-skill: the rules of the planner come through the prompt, the resource and the instructions
    const skill = (resource.contents[0] as { text: string }).text;
    expect((prompt.messages[0].content as { text: string }).text).toBe(skill);
    for (const rule of [/Read the size report/, /Try the plan before the approval/, /After two rejected reports of one implementer/, /Compare each new requirement with the requirements of the other features/, /Visual work \(documents, screens\): look at the result yourself/]) expect(skill).toMatch(rule);
    expect(client.getInstructions()).toContain('never hand it over another way');
    await client.close();
  });

  it('reads projects and components', async () => {
    const { client } = await connect(bearer());
    const projects = json(await client.callTool({ name: 'list_projects', arguments: {} }));
    expect(projects[0]).toMatchObject({ id: project.id, components: 2 });
    const components = json(await client.callTool({ name: 'list_components', arguments: { project: project.slug, kind: 'library' } }));
    expect(components.map((c: { slug: string }) => c.slug)).toEqual(['packages-lib']);
    const unknown = await client.callTool({ name: 'list_components', arguments: { project: '/etc' } });
    expect(unknown.isError).toBe(true);
    await client.close();
  });

  it('creates, lists, reads and updates a feature with a source_file link', async () => {
    const { client } = await connect(bearer());
    const created = await client.callTool({ name: 'create_catalog_entry', arguments: { project: project.slug, component: 'svc', kind: 'feature', data: FN } });
    expect(created.isError).toBeFalsy();
    expect(fs.existsSync(path.join(root, project.components.find((c) => c.slug === 'svc')!.catalog, 'features', 'billing', 'invoice.create.yml'))).toBe(true);

    const dup = await client.callTool({ name: 'create_catalog_entry', arguments: { project: project.slug, component: 'svc', kind: 'feature', data: FN } });
    expect(dup.isError).toBe(true);
    expect(text(dup)).toContain('already exists');

    const list = json(await client.callTool({ name: 'list_catalog', arguments: { project: project.slug, kind: 'feature', query: 'invoice' } }));
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ id: FN.id, component: 'svc', source_file: FN.source_file });

    const updated = await client.callTool({ name: 'update_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id, patch: { lifecycle: 'implemented', description: 'Creates an invoice' } } });
    expect(updated.isError).toBeFalsy();
    // 'function' is the old name of the kind, still accepted (PRODUCTCREATOR-28)
    const got = json(await client.callTool({ name: 'get_catalog_entry', arguments: { project: project.slug, kind: 'function', id: FN.id } }));
    expect(got.entry).toMatchObject({ lifecycle: 'implemented', description: 'Creates an invoice', source_file: FN.source_file });

    const renamed = await client.callTool({ name: 'update_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id, patch: { id: 'x.y.z' } } });
    expect(renamed.isError).toBe(true);
    const invalid = await client.callTool({ name: 'update_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id, patch: { lifecycle: 'bogus' } } });
    expect(invalid.isError).toBe(true);

    // the patch is merged at the top level; null removes a field
    expect((await client.callTool({ name: 'update_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id, patch: { description: null } } })).isError).toBeFalsy();
    const cleared = json(await client.callTool({ name: 'get_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id } }));
    expect(cleared.entry.description ?? '').toBe('');
    expect(cleared.entry.lifecycle).toBe('implemented');

    // lists are compact and paged
    for (const n of [1, 2, 3]) {
      const { source_file: _noCode, ...rest } = FN;
      const extra = { ...rest, id: `billing.invoice.v${n}`, action: `v${n}`, name: `Invoice v${n}` };
      expect((await client.callTool({ name: 'create_catalog_entry', arguments: { project: project.slug, component: 'svc', kind: 'feature', data: extra } })).isError).toBeFalsy();
    }
    const page = json(await client.callTool({ name: 'list_catalog', arguments: { project: project.slug, kind: 'feature', limit: 2, offset: 1 } }));
    expect(page).toMatchObject({ total: 4, offset: 1 });
    expect(page.items).toHaveLength(2);
    expect(page.items[0].requirements).toBeUndefined();
    await client.close();
  });

  it('listens on 127.0.0.1 only', async () => {
    expect(server.url.startsWith('http://127.0.0.1:')).toBe(true);
    const external = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal);
    if (!external) return; // no other interface on this machine
    const reached = await new Promise<boolean>((resolve) => {
      const req = http.get({ host: external.address, port: server.port, path: '/mcp', timeout: 2000 }, (r) => {
        r.resume();
        resolve(true);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
    expect(reached).toBe(false);
  });

  it('checks plans against the model and rejects writes that break it (PRODUCTCREATOR-29)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const invoice = { id: 'invoice', name: 'Invoice', owner: 'team-a', lifecycle: 'draft', fields: [{ name: 'id', type: 'string' }, { name: 'total', type: 'decimal' }] };

    const plan = json(await call('validate_plan', { changes: [{ kind: 'workflow', data: { lifecycle: 'draft', workflow: 'billing.close', steps: ['billing.invoice.create', 'billing.invoice.send'] }, component: 'svc' }] }));
    expect(plan.ok).toBe(false);
    expect(plan.introduced).toEqual([expect.objectContaining({ code: 'unknown_feature', field: 'steps[1]', component: 'svc' })]);

    const rejected = await call('create_catalog_entry', { component: 'svc', kind: 'workflow', data: { lifecycle: 'draft', workflow: 'billing.close', steps: ['billing.invoice.send'] } });
    expect(rejected.isError).toBe(true);
    expect(text(rejected)).toContain('unknown_feature');

    const badLink = await call('update_catalog_entry', { kind: 'feature', id: FN.id, patch: { objects: [{ id: 'invoice', access: 'write' }] } });
    expect(badLink.isError).toBe(true);
    expect(text(badLink)).toContain('unknown_object');

    expect((await call('create_catalog_entry', { component: 'svc', kind: 'business_object', data: invoice })).isError).toBeFalsy();
    expect((await call('update_catalog_entry', { kind: 'feature', id: FN.id, patch: { objects: [{ id: 'invoice', access: 'write' }] } })).isError).toBeFalsy();
    expect((await call('create_catalog_entry', { component: 'svc', kind: 'workflow', data: { lifecycle: 'draft', workflow: 'billing.close', steps: [FN.id] } })).isError).toBeFalsy();

    const schema = json(await call('get_schema', { kind: 'feature' }));
    expect(Object.keys(schema.schema.properties)).toEqual(expect.arrayContaining(['requirements', 'acceptance', 'decisions', 'open_questions']));
    const object = json(await call('get_object', { id: 'invoice' }));
    expect(object.object.fields.map((f: { name: string }) => f.name)).toEqual(['id', 'total']);
    expect(object.usedBy).toEqual([expect.objectContaining({ id: FN.id, via: 'objects: write', component: 'svc' })]);

    const impact = json(await call('impact_of_change', { kind: 'business_object', id: 'invoice' }));
    expect(impact.features.map((f: { id: string }) => f.id)).toEqual([FN.id]);
    expect(impact.workflows.map((w: { id: string }) => w.id)).toEqual(['billing.close']);

    const dups = json(await call('find_duplicates', { kind: 'feature', name: 'create invoice', id: 'sales.invoice.create' }));
    expect(dups.matches).toEqual([expect.objectContaining({ id: FN.id, via: 'same entity.action, same name' })]);

    const deletion = json(await call('validate_plan', { changes: [{ kind: 'function', op: 'delete', id: FN.id }] }));
    expect(deletion.ok).toBe(false);
    expect(deletion.introduced.map((i: { id: string }) => i.id)).toContain('billing.close');

    const catalog = json(await call('validate_catalog', {}));
    expect(catalog.errors).toBe(0);
    await client.close();
  });

  it('serves the generated spec: manifest, chunks, human view (PRODUCTCREATOR-35)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'docs.spec.read', name: 'Read the spec', bounded_context: 'docs', entity: 'spec', action: 'read', owner: 'team-a', lifecycle: 'approved', requirements: [{ id: 'R1', text: 'An agent reads one chunk' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'get_spec returns the chunk', verify: 'pnpm test' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const manifest = json(await call('get_spec', {}));
    expect(manifest.format).toBe('product-creator.spec/1');
    const entry = manifest.entries.find((e: { id: string }) => e.id === 'docs.spec.read');
    const chunk = json(await call('get_spec', { entry: entry.file }));
    expect(chunk.feature.acceptance[0].verify).toBe('pnpm test');
    expect(chunk.feature.owner).toBeUndefined(); // human-only field
    const human = json(await call('get_spec', { human: true }));
    expect(human.markdown).toContain('Read the spec');
    expect(human.markdown).not.toContain('pnpm test'); // agent-only field
    expect((await call('get_spec', { entry: 'features/nope.json' })).isError).toBe(true);
    await client.close();
  });

  it('scopes: saved by update_project, kept by other edits, and served by get_spec for a saved scope and a filter (PRODUCTCREATOR-38)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const lib = { id: 'libs.part.use', name: 'Use a part', bounded_context: 'libs', entity: 'part', action: 'use', owner: 'team-a', lifecycle: 'approved', tickets: ['SC-1'] };
    const planned = await call('apply_plan', { changes: [{ kind: 'feature', data: lib, component: 'packages-lib' }] });
    expect(text(planned)).toContain('libs.part.use');
    expect(planned.isError).toBeFalsy();
    const saved = await call('update_project', { spec: { scopes: [{ id: 'lib-part', name: 'Library part', components: ['packages-lib'] }, { id: 'release-1', name: 'Release 1', tickets: ['SC-1'] }] } });
    expect(saved.isError).toBeFalsy();
    // other edits keep the scopes, also an edit of the other spec settings
    expect((await call('update_project', { vision: 'Parts' })).isError).toBeFalsy();
    expect((await call('update_project', { spec: { language: 'en' } })).isError).toBeFalsy();
    expect(readProject(root)?.spec?.scopes?.map((x) => x.id)).toEqual(['lib-part', 'release-1']);
    // duplicate ids are refused
    const dup = await call('update_project', { spec: { scopes: [{ id: 'a', name: 'A', components: ['packages-lib'] }, { id: 'a', name: 'B', components: ['packages-lib'] }] } });
    expect(dup.isError).toBe(true);
    expect(readProject(root)?.spec?.scopes?.length).toBe(2);
    // the manifest, a chunk and the human view of a saved scope and of a filter
    const manifest = json(await call('get_spec', { scope: 'lib-part' }));
    expect(manifest.scope).toMatchObject({ id: 'lib-part', part: true });
    expect(manifest.entries.map((e: { id: string }) => e.id)).toEqual(expect.arrayContaining(['libs.part.use']));
    expect(manifest.entries.some((e: { id: string }) => e.id === 'docs.spec.read')).toBe(false);
    expect(json(await call('get_spec', { scope: 'lib-part', entry: 'features/libs.part.use.json' })).feature.id).toBe('libs.part.use');
    const outside = await call('get_spec', { scope: 'lib-part', entry: 'features/docs.spec.read.json' });
    expect(outside.isError).toBe(true);
    expect(text(outside)).toContain('Library part');
    const human = json(await call('get_spec', { tickets: ['SC-1'], human: true }));
    expect(human.markdown).toContain('Use a part');
    expect(human.markdown).toContain('part of the product');
    expect(json(await call('get_spec', { components: ['packages-lib'], entry: 'features/libs.part.use.json' })).feature.id).toBe('libs.part.use');
    expect((await call('get_spec', { scope: 'lib-part', components: ['packages-lib'] })).isError).toBe(true);
    expect((await call('get_spec', { scope: 'ghost' })).isError).toBe(true);
    expect((await call('get_spec', { tickets: ['NOPE-9'] })).isError).toBe(true);
    await client.close();
  });

  it('captures screenshots with the project command and serves them in the spec (PRODUCTCREATOR-36)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    write('capture.js', "const fs=require('fs'),p=require('path');const q=JSON.parse(fs.readFileSync(process.env.PC_SCREENS_REQUEST,'utf8'));for(const s of q.screens){const f=p.join(q.output,s.file);fs.mkdirSync(p.dirname(f),{recursive:true});fs.writeFileSync(f,'png')}fs.writeFileSync(p.join(q.output,'screens.json'),JSON.stringify({screens:q.screens.map(s=>({feature:s.feature,id:s.id,file:s.file,ok:true}))}))");
    expect((await call('update_project', { screenshots: { capture: { command: 'node capture.js' } } })).isError).toBeFalsy();
    const f = { id: 'ui.cart.view', name: 'View the cart', bounded_context: 'ui', entity: 'cart', action: 'view', owner: 'team-a', lifecycle: 'implemented', screens: [{ id: 'S1', title: 'Cart', path: '/cart' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const captured = json(await call('capture_screens', {}));
    expect(captured.report).toMatchObject({ state: 'ok', requested: 1, captured: 1 });
    const chunk = json(await call('get_spec', { entry: 'features/ui.cart.view.json' }));
    expect(chunk.screenshots).toEqual([expect.objectContaining({ id: 'S1', exists: true, file: 'screens/ui.cart.view/S1.png' })]);
    await client.close();
  }, 30000);

  it('value and computed business objects (PRODUCTCREATOR-39)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const bo = (id: string, extra: object) => ({ id, name: id, owner: 'team-a', lifecycle: 'draft', fields: [{ name: 'id', type: 'string' }], ...extra });
    const applied = await call('apply_plan', {
      changes: [
        { kind: 'business_object', data: bo('basket', { fields: [{ name: 'items', type: 'basket.item[]' }] }), component: 'svc' },
        { kind: 'business_object', data: bo('basket.item', { kind: 'value' }), component: 'svc' },
        { kind: 'business_object', data: bo('basket_total', { kind: 'computed', computedBy: ['basket.total.compute'] }), component: 'svc' },
      ],
    });
    expect(applied.isError).toBe(true);
    expect(text(applied)).toContain('Computed by unknown feature');
    const ok = await call('apply_plan', {
      changes: [
        { kind: 'business_object', data: bo('basket', { fields: [{ name: 'items', type: 'basket.item[]' }] }), component: 'svc' },
        { kind: 'business_object', data: bo('basket.item', { kind: 'value' }), component: 'svc' },
      ],
    });
    expect(ok.isError).toBeFalsy();
    expect(json(await call('get_object', { id: 'basket.item' })).object.kind).toBe('value');
    await client.close();
  });

  it('design checks are advisory: reported, never blocking (PRODUCTCREATOR-34)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'ops.job.run', name: 'Run a job', bounded_context: 'ops', entity: 'job', action: 'run', owner: 'team-a', lifecycle: 'implemented', description: 'Runs it' };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const all = json(await call('validate_catalog', { severity: 'info' }));
    const mine = all.issues.filter((i: { id: string }) => i.id === 'ops.job.run');
    expect(mine).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'missing_requirements', check: 'design', severity: 'warning', intended: 'error' })]));
    expect(all.errors).toBe(0);
    await client.close();
  });

  it('project languages, translations and the spec per language (PRODUCTCREATOR-37)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    expect((await call('update_project', { languages: ['en', 'ru'], vision: 'Checked plans', i18n: { ru: { vision: 'Проверяемые планы' } } })).isError).toBeFalsy();
    const ctx = json(await call('get_project', {}));
    expect(ctx.languages).toEqual(['en', 'ru']);
    expect(ctx.i18n.ru.vision).toBe('Проверяемые планы');
    expect((await call('update_project', { languages: ['en', 'English'] })).isError).toBe(true);

    const f = { id: 'shop.order.place', name: 'Place an order', bounded_context: 'shop', entity: 'order', action: 'place', owner: 'team-a', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'The buyer sees the total' }, { id: 'R2', text: 'Taxes are shown' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const translated = await call('update_catalog_entry', { kind: 'feature', id: f.id, patch: { i18n: { ru: { name: 'Оформить заказ', requirements: { R1: { text: 'Покупатель видит сумму' } } } } } });
    expect(translated.isError).toBeFalsy();
    const card = json(await call('get_catalog_entry', { kind: 'feature', id: f.id }));
    expect(card.entry.i18n.ru._source.name).toMatch(/^[0-9a-f]{8}$/);

    const ru = json(await call('get_spec', { human: true, language: 'ru' }));
    expect(ru.language).toBe('ru');
    expect(ru.languages).toEqual(['en', 'ru']);
    expect(ru.markdown).toContain('Оформить заказ');
    expect(ru.markdown).toContain('Покупатель видит сумму');
    expect(ru.markdown).toContain('Проверяемые планы');
    expect(ru.untranslated).toBeGreaterThan(0); // R2 stays in English, marked
    const en = json(await call('get_spec', { human: true }));
    expect(en.language).toBe('en');
    expect(en.markdown).toContain('Place an order');
    await client.close();
  });

  it('streams and external systems through plans, the schema and the spec (PRODUCTCREATOR-43)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    expect((await call('update_project', { actors: [{ id: 'developer', name: 'Developer' }], systems: [{ id: 'glitchtip', name: 'GlitchTip', emits: ['glitchtip.issue.created'], consumes: ['app.error.reported'] }] })).isError).toBeFalsy();
    expect(json(await call('get_project', {})).systems).toEqual([expect.objectContaining({ id: 'glitchtip', emits: ['glitchtip.issue.created'] })]);
    expect(json(await client.callTool({ name: 'get_schema', arguments: { kind: 'stream' } })).schema.properties.stages).toBeDefined();

    const f = { id: 'app.error.report', name: 'Report errors', bounded_context: 'app', entity: 'error', action: 'report', owner: 'team-a', lifecycle: 'draft', emits: ['app.error.reported'] };
    const stream = {
      stream: 'app.error_lifecycle', name: 'From an error to the fix', goal: 'Errors are fixed', lifecycle: 'draft',
      stages: [
        { id: 'ST1', name: 'Caught', entry_events: ['app.error.reported'], exit_events: ['app.error.reported'], features: ['app.error.report'] },
        { id: 'ST2', name: 'Grouped', entry_events: ['app.error.reported'], exit_events: ['glitchtip.issue.created'], performed_by: ['glitchtip'] },
      ],
    };
    const alone = await call('apply_plan', { changes: [{ kind: 'stream', data: stream, component: 'svc' }] });
    expect(alone.isError).toBe(true);
    expect(text(alone)).toContain('"code":"unknown_feature","kind":"stream"');
    // a rejection names the component by its slug, like every other answer (PRODUCTCREATOR-45, item 5)
    expect(text(alone)).toContain('"component":"svc"');
    expect(text(alone)).not.toMatch(/"component":"[0-9a-f]{8}-/);
    expect((await call('apply_plan', { changes: [{ kind: 'stream', data: stream, component: 'svc' }, { kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const listed = json(await call('list_catalog', { kind: 'stream' }));
    expect(listed.items).toEqual([expect.objectContaining({ stream: 'app.error_lifecycle', lifecycle: 'draft', stages: 2 })]);

    const manifest = json(await call('get_spec', {}));
    const entry = manifest.entries.find((e: { kind: string }) => e.kind === 'stream');
    expect(entry).toMatchObject({ id: 'app.error_lifecycle', file: 'streams/app.error_lifecycle.json' });
    const chunk = json(await call('get_spec', { entry: entry.file }));
    expect(chunk.stream.stages[1].performed_by[0]).toMatchObject({ kind: 'system', id: 'glitchtip' });
    expect(json(await call('get_spec', { human: true })).markdown).toContain('From an error to the fix');

    // a running service emits runtime events by itself; a bad event name is rejected
    const updated = json(await call('update_component', { component: 'svc', emits: ['app.error.raised'] }));
    expect(updated.emits).toEqual(['app.error.raised']);
    expect(json(await call('list_components', {})).find((c: { slug: string }) => c.slug === 'svc').emits).toEqual(['app.error.raised']);
    expect((await call('update_component', { component: 'svc', emits: ['Error Raised'] })).isError).toBe(true);
    await client.close();
  });

  it('merge patches of entries and the project, and components (PRODUCTCREATOR-45)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });

    // mcp.catalog.write A5: the ru text of one requirement changes, the other translations stay
    const f = { id: 'shop.cart.clear', name: 'Clear the cart', bounded_context: 'shop', entity: 'cart', action: 'clear', owner: 'team-a', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'Items are removed' }, { id: 'R2', text: 'The total is zero' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const ru = { name: 'Очистить корзину', requirements: { R1: { text: 'Товары удаляются' }, R2: { text: 'Сумма равна нулю' } } };
    expect((await call('update_catalog_entry', { kind: 'feature', id: f.id, patch: { i18n: { ru } } })).isError).toBeFalsy();
    expect((await call('update_catalog_entry', { kind: 'feature', id: f.id, patch: { i18n: { ru: { requirements: { R1: { text: 'Все товары удаляются' } } } } } })).isError).toBeFalsy();
    const card = json(await call('get_catalog_entry', { kind: 'feature', id: f.id })).entry;
    expect(card.i18n.ru).toMatchObject({ name: 'Очистить корзину', requirements: { R1: { text: 'Все товары удаляются' }, R2: { text: 'Сумма равна нулю' } } });

    // project.context.edit A6: a ru translation of one system and an upsert of one actor keep the rest
    expect((await call('update_project', { actors: [{ id: 'buyer', name: 'Buyer' }, { id: 'seller', name: 'Seller' }], systems: [{ id: 'stripe', name: 'Stripe' }, { id: 'mailer', name: 'Mailer' }], i18n: { ru: { actors: { buyer: { name: 'Покупатель' } }, systems: { stripe: { name: 'Страйп' } } } } })).isError).toBeFalsy();
    expect((await call('update_project', { upsert: { actors: [{ id: 'seller', description: 'Sells goods' }, { id: 'courier', name: 'Courier' }] }, i18n: { ru: { systems: { mailer: { name: 'Почта' } } } } })).isError).toBeFalsy();
    let ctx = json(await call('get_project', {}));
    expect(ctx.actors).toEqual([{ id: 'buyer', name: 'Buyer' }, { id: 'seller', name: 'Seller', description: 'Sells goods' }, { id: 'courier', name: 'Courier' }]);
    expect(ctx.i18n.ru).toMatchObject({ actors: { buyer: { name: 'Покупатель' } }, systems: { stripe: { name: 'Страйп' }, mailer: { name: 'Почта' } } });
    expect((await call('update_project', { remove: { systems: ['stripe'] } })).isError).toBeFalsy();
    ctx = json(await call('get_project', {}));
    expect(ctx.systems.map((s: { id: string }) => s.id)).toEqual(['mailer']);
    expect(ctx.i18n.ru.systems.stripe).toBeUndefined();
    expect((await call('update_project', { remove: { actors: ['nobody'] } })).isError).toBe(true);

    // project.component.edit A3: a library is created, gets paths and a dependent service, and is deleted
    const created = json(await call('create_component', { kind: 'library', name: 'Tools', path: 'packages/tools', description: 'Shared tools' }));
    expect(created).toMatchObject({ kind: 'library', slug: 'tools', path: 'packages/tools', description: 'Shared tools' });
    const changed = json(await call('update_component', { component: 'tools', name: 'Shared tools', codeBasePath: 'packages/tools/src', openapiGenerate: { command: 'node gen.js' }, description: null }));
    expect(changed).toMatchObject({ id: created.id, name: 'Shared tools', codeBasePath: 'packages/tools/src', openapiGenerate: true });
    expect(changed.description).toBeUndefined();
    expect(json(await call('update_component', { component: 'svc', dependsOn: ['tools'] })).dependsOn).toEqual([created.id]);
    expect((await call('create_component', { kind: 'library', name: 'Tools', path: 'packages/tools2' })).isError).toBe(true); // slug taken
    expect(json(await call('delete_component', { component: 'tools' }))).toEqual({ deleted: 'tools' });
    const components = json(await call('list_components', {}));
    expect(components.some((c: { slug: string }) => c.slug === 'tools')).toBe(false);
    expect(components.find((c: { slug: string }) => c.slug === 'svc').dependsOn).toBeUndefined();
    // a component with entries is not deleted
    const refused = await call('delete_component', { component: 'svc' });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toMatch(/still has \d+ feature/);
    await client.close();
  });

  it('plans into a change, reads it and implements it (PRODUCTCREATOR-44, mcp.change.manage)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'orders.order.ship', name: 'Ship', bounded_context: 'orders', entity: 'order', action: 'ship', owner: 'team-a', lifecycle: 'approved', description: 'Ships an order' };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();

    // R1: the plan goes into the change, the feature stays
    const planned = json(await call('apply_plan', { change: { id: 'PRJ-44', name: 'Track shipping', tickets: ['PRJ-44'] }, changes: [{ kind: 'feature', data: { ...f, description: 'Ships and tracks an order' } }] }));
    expect(planned).toMatchObject({ change: 'PRJ-44', created: true, proposed: [{ kind: 'feature', id: 'orders.order.ship', op: 'upsert' }] });
    expect(json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.ship' }))).toMatchObject({ entry: { description: 'Ships an order' }, pendingChanges: ['PRJ-44'] });
    expect(json(await call('list_catalog', { kind: 'feature', query: 'orders.order.ship' })).items[0].pendingChanges).toEqual(['PRJ-44']);

    // R2: list and read with both versions
    expect(json(await call('list_changes', {}))).toEqual([expect.objectContaining({ change: 'PRJ-44', lifecycle: 'draft', tickets: ['PRJ-44'], component: 'svc' })]);
    const read = json(await call('get_change', { id: 'PRJ-44' }));
    expect(read.change.entries[0]).toMatchObject({ current: { description: 'Ships an order' }, data: { description: 'Ships and tracks an order' }, stale: false });

    // R3: a draft is refused; approved, it is written into the feature
    const refused = await call('implement_change', { id: 'PRJ-44' });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain('only an approved change');
    expect(json(await call('set_change_lifecycle', { id: 'PRJ-44', lifecycle: 'approved' }))).toMatchObject({ lifecycle: 'approved' });
    // R6: a plan that changes the approved change makes it a draft and says so; approved again, it is implemented
    const replanned = json(await call('apply_plan', { change: 'PRJ-44', changes: [{ kind: 'feature', data: { ...f, description: 'Ships and tracks an order' } }, { kind: 'feature', data: { ...f, id: 'orders.order.track', action: 'track', name: 'Track', lifecycle: 'draft' }, component: 'svc' }] }));
    expect(replanned).toMatchObject({ lifecycle: 'draft', note: expect.stringContaining('needs a new approval') });
    expect(json(await call('set_change_lifecycle', { id: 'PRJ-44', lifecycle: 'approved' }))).toMatchObject({ lifecycle: 'approved' });
    // PRODUCTCREATOR-19: the draft entry is written as approved and listed; the existing one stays as proposed
    expect(json(await call('implement_change', { id: 'PRJ-44' }))).toMatchObject({ lifecycle: 'implemented', approved: [{ kind: 'feature', id: 'orders.order.track' }] });
    expect(json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.track' }))).toMatchObject({ entry: { lifecycle: 'approved' } });
    expect(json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.ship' }))).toMatchObject({ entry: { lifecycle: f.lifecycle } });
    const tool = (await client.listTools()).tools.find((t) => t.name === 'implement_change');
    expect(tool?.description).toMatch(/proposed as draft is written as approved/);
    expect(tool?.description).toMatch(/never sets implemented/);
    expect(json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.ship' }))).toMatchObject({ entry: { description: 'Ships and tracks an order' } });
    expect(json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.ship' })).pendingChanges).toBeUndefined();
    await client.close();
  });

  it('reads and updates the product context (PRODUCTCREATOR-33)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const updated = await call('update_project', { vision: 'Plans that can be checked', actors: [{ id: 'ai_agent', name: 'AI agent' }], tracker: { issueUrl: 'https://example.youtrack.cloud/issue/{id}' } });
    expect(updated.isError).toBeFalsy();
    const ctx = json(await call('get_project', {}));
    expect(ctx).toMatchObject({ vision: 'Plans that can be checked', actors: [{ id: 'ai_agent', name: 'AI agent' }], tracker: { issueUrl: 'https://example.youtrack.cloud/issue/{id}' } });
    // goals have a name and a description (PRODUCTCREATOR-46)
    expect((await call('update_project', { goals: [{ id: 'G1', name: 'Checked plans', description: 'Errors are visible when written' }] })).isError).toBeFalsy();
    expect(json(await call('get_project', {})).goals).toEqual([{ id: 'G1', name: 'Checked plans', description: 'Errors are visible when written' }]);
    // the check mode the skill tells the agent to read (PRODUCTCREATOR-61)
    expect(json(await call('get_project', {})).checks).toEqual({ mode: 'advisory' });
    const bad = await call('update_project', { goals: [{ id: 'first', name: 'x' }] });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toContain('G1, G2');
    await client.close();
  });

  it('applies a plan of entries that reference each other in one call (PRODUCTCREATOR-33)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = (id: string, extra: object = {}) => {
      const [bounded_context, entity, action] = id.split('.');
      return { id, name: id, bounded_context, entity, action, owner: 'team-a', lifecycle: 'draft', ...extra };
    };
    const changes = [
      { kind: 'workflow', data: { lifecycle: 'draft', workflow: 'shop.checkout', steps: ['shop.cart.pay'] }, component: 'svc' },
      { kind: 'feature', data: f('shop.cart.pay', { calls: ['shop.cart.fill'], objects: [{ id: 'cart', access: 'write' }] }), component: 'svc' },
      { kind: 'feature', data: f('shop.cart.fill'), component: 'svc' },
      { kind: 'business_object', data: { id: 'cart', name: 'Cart', owner: 'team-a', lifecycle: 'draft', fields: [{ name: 'id', type: 'string' }] }, component: 'svc' },
    ];
    const broken = await call('apply_plan', { changes: [...changes.slice(0, 2)] });
    expect(broken.isError).toBe(true);
    expect(text(broken)).toContain('nothing was written');
    expect(json(await call('validate_plan', { changes })).ok).toBe(true);
    const applied = json(await call('apply_plan', { changes }));
    expect(applied.applied.map((a: { id: string }) => a.id)).toEqual(['shop.checkout', 'shop.cart.pay', 'shop.cart.fill', 'cart']);
    expect(json(await call('get_catalog_entry', { kind: 'workflow', id: 'shop.checkout' })).component).toBe('svc');
    await client.close();
  });

  it('code sync links code functions to features and creates features only for named candidates (PRODUCTCREATOR-30)', async () => {
    write('svc/src/orders.ts', 'export function createOrder(id: string) { return confirmOrder(id); }\nexport function confirmOrder(id: string) { return id; }\n');
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const order = { id: 'orders.order.create', name: 'Create order', bounded_context: 'orders', entity: 'order', action: 'create', owner: 'team-a', lifecycle: 'draft' };
    expect((await call('create_catalog_entry', { component: 'svc', kind: 'feature', data: order })).isError).toBeFalsy();
    const before = json(await call('list_catalog', { kind: 'feature' })).total;

    const preview = json(await call('sync_code_preview', { component: 'svc' }));
    const byName = Object.fromEntries(preview.items.map((i: { name: string }) => [i.name, i]));
    expect(byName.createOrder).toMatchObject({ status: 'proposed', action: 'link', id: 'orders.order.create' });
    expect(byName.confirmOrder).toMatchObject({ status: 'candidate', action: 'skip' });
    expect(json(await call('list_catalog', { kind: 'feature' })).total).toBe(before);

    const applied = json(await call('sync_code_apply', { component: 'svc' }));
    expect(applied.applied).toEqual({ link: 1 });
    expect(json(await call('list_catalog', { kind: 'feature' })).total).toBe(before);
    const linked = json(await call('get_catalog_entry', { kind: 'feature', id: 'orders.order.create' }));
    expect(linked.entry.source_file).toContain('orders.ts');
    expect(linked.entry.lifecycle).toBe('draft');

    const bad = await call('sync_code_apply', { component: 'svc', create: ['nope.ts:x'] });
    expect(bad.isError).toBe(true);
    const created = json(await call('sync_code_apply', { component: 'svc', create: [byName.confirmOrder.key] }));
    expect(created.applied).toEqual({ create: 1 });
    const confirm = json(await call('list_catalog', { kind: 'feature', query: 'confirmOrder' }));
    expect(confirm.total).toBe(1);
    expect(confirm.items[0].id).toMatch(/^[a-z0-9_]+\.[a-z0-9_]+\.confirm_order$/);

    const again = json(await call('sync_code_preview', { component: 'svc' }));
    // billing.invoice.create points to svc/src/invoice.ts, which does not exist: stale, kept unless allow_unlink
    expect(again.items.filter((i: { status: string }) => i.status !== 'linked').map((i: { name: string; status: string }) => `${i.status}:${i.name}`)).toEqual(['stale:Create invoice']);
    expect(json(await call('sync_code_apply', { component: 'svc' })).skippedDeletes).toBe(1);
    expect(json(await call('sync_code_apply', { component: 'svc', allow_unlink: true })).applied).toEqual({ unlink: 1 });
    const unlinked = json(await call('get_catalog_entry', { kind: 'feature', id: FN.id }));
    expect(unlinked.entry.source_file).toBeUndefined();
    expect(unlinked.entry.lifecycle).not.toBe('removed');
    await client.close();
  });

  it('records tool calls in the action log without secrets', async () => {
    const entries = audit.recent(100);
    const create = entries.find((e) => e.action === 'create_catalog_entry' && e.outcome === 'ok');
    expect(create).toMatchObject({ principal: 'local', scope: 'write', write: true });
    expect(JSON.stringify(entries)).not.toContain(TOKEN);
  });
  it('get_work_package returns the work of a change; an unknown one is an error (spec.work_package.build A5)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'stock.item.count', name: 'Count items', bounded_context: 'stock', entity: 'item', action: 'count', owner: 'team-a', lifecycle: 'approved', description: 'Counts', requirements: [{ id: 'R1', text: 'Counts items' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'A count', verify: 'pnpm test count' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const next = { ...f, requirements: [...f.requirements, { id: 'R2', text: 'Counts by place' }], acceptance: [...f.acceptance, { id: 'A2', covers: ['R2'], text: 'A count per place', verify: 'pnpm test places' }] };
    expect((await call('apply_plan', { change: 'STK-2', changes: [{ kind: 'feature', data: next }] })).isError).toBeFalsy();
    const pkg = json(await call('get_work_package', { change: 'STK-2' }));
    expect(pkg.entries[0].requirements.added).toEqual([{ id: 'R2', text: 'Counts by place' }]);
    expect(pkg.checklist).toEqual([{ entry: 'stock.item.count', id: 'A2', text: 'A count per place', verify: 'pnpm test places' }]);
    expect((await call('get_work_package', { change: 'NOPE-9' })).isError).toBe(true);
    expect((await call('get_work_package', {})).isError).toBe(true);
    // A8 (PRODUCTCREATOR-19): compact text, no readSeparately, bytes is the UTF-8 size of exactly that text
    const raw = text(await call('get_work_package', { change: 'STK-2' }));
    expect(raw).toBe(JSON.stringify(JSON.parse(raw)));
    expect(raw).not.toContain('\n');
    expect(raw).not.toContain('readSeparately');
    expect(Buffer.byteLength(raw)).toBe(pkg.bytes);
    // the same text as the API returns
    const { dispatch } = await import('@pc/core/http/router');
    const viaApi = await (await dispatch(new Request(`http://pc.local/api/work-package?project=${encodeURIComponent(project.id)}&change=STK-2`))).text();
    expect(viaApi).toBe(raw);
    // and the prompt implement embeds the same text
    const brief = (await client.getPrompt({ name: 'implement', arguments: { change: 'STK-2', project: project.slug } })).messages[0].content as { text: string };
    expect(brief.text).toContain(`\`\`\`json\n${raw}\n\`\`\``);
    await client.close();
  });

  it('prompts/get implement with a change returns the brief: role, work package, report form; an unknown change is an error (PRODUCTCREATOR-63, mcp.skill.serve A7)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'stock.item.move', name: 'Move items', bounded_context: 'stock', entity: 'item', action: 'move', owner: 'team-a', lifecycle: 'approved', description: 'Moves', requirements: [{ id: 'R1', text: 'Moves items' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'Moved', verify: 'pnpm test move' }] };
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const next = { ...f, decisions: [{ id: 'D1', decision: 'Moves are atomic', reason: 'No half-moved stock' }], acceptance: [...f.acceptance, { id: 'A2', covers: ['R1'], text: 'Atomic', verify: 'pnpm test atomic' }] };
    const plan = { change: { id: 'STK-3', name: 'Atomic moves', description: 'Stock never moves halfway', tickets: ['STK-3'] }, changes: [{ kind: 'feature', data: next }] };
    expect((await call('apply_plan', plan)).isError).toBeFalsy();

    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain('implement');
    const prompt = await client.getPrompt({ name: 'implement', arguments: { change: 'STK-3', project: project.slug } });
    expect(prompt.messages).toHaveLength(1);
    const brief = (prompt.messages[0].content as { text: string }).text;
    expect(brief).toContain('## The implementer'); // the role
    expect(brief).toMatch(/Never change the plan or the catalog/);
    expect(brief).toContain('## The report form');
    for (const part of ['Checklist', 'Project checks', 'Not verified', 'Gaps of the plan', 'Files changed']) expect(brief).toContain(`**${part}**`);
    expect(brief).not.toContain('**Broken checks**');
    expect(brief).not.toContain('**Looked at**');
    // PRODUCTCREATOR-19-skill (R11, R15, R16): the proof at both ends, the rules of the implementer, the report starts with the code and the counts
    const proof = checkBrief(brief);
    expect(proof).toMatchObject({ ok: true, differs: [] });
    expect(proof.first).toMatch(/^Brief proof: size=\d+ entries=1 criteria=1 code=[0-9a-f]{16}$/);
    expect(brief.trimEnd().split('\n').at(-1)).toBe(`End of the brief: code=${proof.first.replace(/.*code=/, '')}`);
    expect(Buffer.byteLength(brief)).toBe(Number(/size=(\d+)/.exec(proof.first)?.[1])); // the size counts the line break at the end
    expect(checkBrief(brief.slice(0, brief.length - 50)).ok).toBe(false); // the end of the brief lost
    expect(checkBrief(brief.slice(0, 200) + brief.slice(600)).ok).toBe(false); // a part of the middle lost
    expect(brief).toMatch(/Check that you have all of the brief, before any code/);
    expect(brief).not.toMatch(/Break each new check|look at the result yourself/);
    expect(brief).toMatch(/Give every program you start a time limit/);
    expect(brief).toMatch(/starts with one line, made from your own check of the brief/);
    expect(brief).toContain('Stock never moves halfway'); // the description of the change
    // the work package of the change, as get_work_package returns it
    const pkg = json(await call('get_work_package', { change: 'STK-3' }));
    const embedded = JSON.parse(/```json\n([\s\S]+?)\n```/.exec(brief)?.[1] ?? '{}');
    expect(embedded).toEqual(pkg);
    expect(embedded.entries[0].decisions.added).toEqual([{ id: 'D1', decision: 'Moves are atomic', reason: 'No half-moved stock' }]);
    expect(brief).toContain('`pnpm test atomic`');
    // two projects are open, so the prompt names them and asks for the project (with one open project it is the default)
    await expect(client.getPrompt({ name: 'implement', arguments: { change: 'STK-3' } })).rejects.toThrow(/Pass project: open projects are demo, second/);
    await expect(client.getPrompt({ name: 'implement', arguments: { change: 'NOPE-9', project: project.slug } })).rejects.toThrow(/not found/);
    await expect(client.getPrompt({ name: 'implement', arguments: {} })).rejects.toThrow(/change or feature/);
    expect(audit.recent().some((e) => e.action === 'prompt:implement' && e.outcome === 'error')).toBe(true);
    await client.close();
  });

  it('check_links: the message of a feature and of an object; unknown id and kind are errors; auto and agent (PRODUCTCREATOR-66, mcp.links.review A1, A2)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    write('svc/src/review.ts', 'export function reviewOrder(id: string) { return id; }\n');
    write('svc/src/shared.ts', 'export function shared() { return 1; }\n');
    const base = { bounded_context: 'rev', owner: 'team-a', lifecycle: 'draft' };
    const target = { ...base, id: 'rev.target.run', name: 'Run target', entity: 'target', action: 'run' };
    const own = { ...base, id: 'rev.own.run', name: 'Run own', entity: 'own', action: 'run', source_file: 'src/review.ts', calls: ['rev.target.run'], objects: [{ id: 'rev-box', access: 'write' }], code_refs: [{ component: 'svc', file: 'src/review.ts', symbol: 'reviewOrder', role: 'API' }] };
    const none = { ...base, id: 'rev.none.run', name: 'Run none', entity: 'none', action: 'run' };
    const autoOnes = { ...base, id: 'rev.auto.run', name: 'Run auto', entity: 'auto', action: 'run', source_file: 'src/review.ts', links_check: 'auto' };
    const box = { id: 'rev-box', name: 'Review box', owner: 'team-a', lifecycle: 'draft', fields: [{ name: 'code', type: 'string' }], tables: [{ name: 'boxes' }], computedBy: ['rev.own.run'] };
    const planned = await call('apply_plan', { changes: [target, own, none].map((data) => ({ kind: 'feature', data, component: 'svc' })).concat([{ kind: 'business_object', data: box, component: 'svc' }] as never) });
    expect(planned.isError, text(planned)).toBeFalsy();
    const msg = async (args: Record<string, string>) => ((await client.getPrompt({ name: 'check_links', arguments: { project: project.slug, ...args } })).messages);
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain('check_links');

    // A1: one message with every link value, the code paths, the questions and the answer form
    const feature = await msg({ id: 'rev.own.run' });
    expect(feature).toHaveLength(1);
    const f = (feature[0].content as { text: string }).text;
    for (const part of ['rev.target.run', 'rev-box (write)', 'src/review.ts', 'reviewOrder', 'svc/src/review.ts', '## The questions', '## The answer form', 'confirmed | missing | extra | unknown', 'calls rev.target.run:']) expect(f, part).toContain(part);
    const object = (await msg({ id: 'rev-box', kind: 'business_object' }))[0].content as { text: string };
    for (const part of ['code: string', 'boxes', 'rev.own.run', 'fields code:', 'tables boxes:', 'computedBy rev.own.run:', '## The answer form']) expect(object.text, part).toContain(part);
    await expect(client.getPrompt({ name: 'check_links', arguments: { id: 'nope.none.none' } })).rejects.toThrow(/not found/);
    await expect(client.getPrompt({ name: 'check_links', arguments: { id: 'rev.own.run', kind: 'workflow' } })).rejects.toThrow(/Unknown kind/);
    expect(audit.recent().some((e) => e.action === 'prompt:check_links' && e.outcome === 'error')).toBe(true);

    // A2: auto, agent with a source_file of its own, agent without symbols
    const created = await call('apply_plan', { changes: [{ kind: 'feature', data: autoOnes, component: 'svc' }] });
    expect(created.isError, text(created)).toBeFalsy();
    const auto = (await msg({ id: 'rev.auto.run' }))[0].content as { text: string };
    expect(auto.text).toMatch(/calls are compared with the code by the application/);
    expect(auto.text).toMatch(/calls: not asked/);
    expect(auto.text).not.toMatch(/calls rev\.|calls \(missing\)/);
    expect(auto.text).not.toContain('auto can be set');
    const withSource = (await msg({ id: 'rev.own.run' }))[0].content as { text: string };
    expect(withSource.text).toContain('auto can be set');
    const without = (await msg({ id: 'rev.none.run' }))[0].content as { text: string };
    expect(without.text).not.toContain('auto can be set');
    expect(without.text).toContain('auto cannot work');
    await client.close();
  });

});

describe('size limits and the gate (PRODUCTCREATOR-19-gate, spec.size.check)', () => {
  const file = () => path.join(root, PROJECT_FILE);
  /** A person edits the limits in the file; the original text is put back */
  const withLimits = async (text: string, run: () => Promise<void>) => {
    const original = fs.readFileSync(file(), 'utf8');
    fs.writeFileSync(file(), `${original.trimEnd()}\n${text}`);
    try {
      await run();
    } finally {
      fs.writeFileSync(file(), original);
    }
  };
  const SECRET = 'GATE-PLAN-CONTENT-7431';
  const feature = (extra: Record<string, unknown> = {}) => ({ id: 'gate.size.check', name: 'Gate feature', bounded_context: 'gate', entity: 'size', action: 'check', owner: 'team-a', lifecycle: 'approved', description: 'Gate', requirements: [{ id: 'R1', text: 'Counts items' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'Counts', verify: 'pnpm test gate' }], ...extra });

  it('get_project shows the limits in use and which are overridden; update_project refuses limits and keeps them, valid or not', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    expect(json(await call('get_project', {})).limits).toMatchObject({ overridden: [], invalid: [], inUse: { package: { warn: 30_000, block: 200_000 }, item: { warn: 800, block: 4_000 } } });
    await withLimits('limits:\n  package:\n    warn: 40000\n  item:\n    block: 5000\n', async () => {
      expect(json(await call('get_project', {})).limits).toMatchObject({ overridden: ['package.warn', 'item.block'], invalid: [], inUse: { package: { warn: 40_000, block: 200_000 }, item: { warn: 800, block: 5_000 }, feature: { warn: 8_000, block: 40_000 } } });
      const before = fs.readFileSync(file(), 'utf8');
      const refused = await call('update_project', { limits: { package: { warn: 1 } } });
      expect(refused.isError).toBe(true);
      expect(text(refused)).toContain('cannot be changed through MCP');
      expect((await call('update_project', { limits: null })).isError).toBe(true);
      expect(fs.readFileSync(file(), 'utf8')).toBe(before);
      // other edits keep them
      expect((await call('update_project', { vision: 'Gate vision' })).isError).toBeFalsy();
      expect(readProject(root)).toMatchObject({ limits: { package: { warn: 40_000 }, item: { block: 5_000 } }, vision: 'Gate vision' });
    });
    await withLimits('limits:\n  package:\n    warn: many\n  pakage:\n    warn: 1\n', async () => {
      const shown = json(await call('get_project', {})).limits;
      expect(shown.invalid.map((i: { path: string }) => i.path)).toEqual(['package.warn', 'pakage']);
      expect(shown.inUse.package.warn).toBeNull(); // the default is not used in its place
      expect((await call('update_project', { description: 'Still opens' })).isError).toBeFalsy();
      expect(readProject(root)).toMatchObject({ limits: { package: { warn: 'many' }, pakage: { warn: 1 } } });
    });
    await client.close();
  });

  it('with no-go no way hands over the work of a change or a feature; raised in the file, each works at once', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const { dispatch } = await import('@pc/core/http/router');
    const f = feature();
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    const next = feature({ requirements: [...f.requirements, { id: 'R2', text: SECRET }], tickets: ['GATE-1'] });
    expect((await call('apply_plan', { change: { id: 'GATE-1', name: 'Gate change', tickets: ['GATE-1'] }, changes: [{ kind: 'feature', data: next }] })).isError).toBeFalsy();
    const q = `project=${encodeURIComponent(project.id)}`;
    /** every way the app hands over the work: the answer, as text, or the error */
    const paths: Record<string, () => Promise<{ text: string; error: boolean }>> = {
      'get_work_package change': async () => { const r = await call('get_work_package', { change: 'GATE-1' }); return { text: text(r), error: Boolean(r.isError) }; },
      'get_work_package feature': async () => { const r = await call('get_work_package', { feature: 'gate.size.check' }); return { text: text(r), error: Boolean(r.isError) }; },
      'prompt implement change': async () => { try { return { text: JSON.stringify(await client.getPrompt({ name: 'implement', arguments: { change: 'GATE-1', project: project.slug } })), error: false }; } catch (e) { return { text: String(e), error: true }; } },
      'prompt implement feature': async () => { try { return { text: JSON.stringify(await client.getPrompt({ name: 'implement', arguments: { feature: 'gate.size.check', project: project.slug } })), error: false }; } catch (e) { return { text: String(e), error: true }; } },
      'GET /api/work-package change': async () => { const r = await dispatch(new Request(`http://pc.local/api/work-package?${q}&change=GATE-1`)); return { text: await r.text(), error: r.status >= 400 }; },
      'GET /api/work-package feature': async () => { const r = await dispatch(new Request(`http://pc.local/api/work-package?${q}&feature=gate.size.check`)); return { text: await r.text(), error: r.status >= 400 }; },
      'get_spec chunk of the change': async () => { const r = await call('get_spec', { entry: 'changes/GATE-1.json' }); return { text: text(r), error: Boolean(r.isError) }; },
      'get_spec chunk of the change in a scope by ticket': async () => { const r = await call('get_spec', { entry: 'changes/GATE-1.json', tickets: ['GATE-1'] }); return { text: text(r), error: Boolean(r.isError) }; },
      'GET /api/spec chunk of the change': async () => { const r = await dispatch(new Request(`http://pc.local/api/spec?${q}&entry=changes/GATE-1.json`)); return { text: await r.text(), error: r.status >= 400 }; },
    };
    const limits = (n: number) => `limits:\n  package:\n    warn: 100\n    block: ${n}\n  feature:\n    warn: 100\n    block: ${n}\n`;
    // go: every way gives the work
    for (const [name, get] of Object.entries(paths)) {
      const r = await get();
      expect(r.text, `${name} at go`).toContain(SECRET);
    }
    await withLimits(limits(300), async () => {
      for (const [name, get] of Object.entries(paths)) {
        const r = await get();
        expect(r.text, `${name} at no-go: no plan content`).not.toContain(SECRET);
        expect(r.text, `${name} at no-go: no entries`).not.toContain('Counts items');
        expect(r.text, `${name} at no-go: the report`).toContain('no-go');
        if (!name.includes('chunk')) expect(r.error, `${name} at no-go is an error`).toBe(true);
      }
      // the manifest says which change cannot be handed over
      const manifest = json(await call('get_spec', {}));
      expect(manifest.entries.find((e: { id: string }) => e.id === 'GATE-1')).toMatchObject({ overBudget: true, noGo: true });
      // reading a change is not a hand-over: the plan can be seen and fixed
      const read = json(await call('get_change', { id: 'GATE-1' }));
      expect(JSON.stringify(read)).toContain(SECRET);
      expect(JSON.stringify(json(await call('get_catalog_entry', { kind: 'feature', id: 'gate.size.check' })))).toContain('Counts items');
    });
    // the limit is raised in the file: no restart
    await withLimits(limits(300_000), async () => {
      for (const [name, get] of Object.entries(paths)) expect((await get()).text, `${name} after the limit is raised`).toContain(SECRET);
    });
    // and the part made smaller instead
    await withLimits('limits:\n  item:\n    warn: 10\n    block: 20\n', async () => {
      expect((await paths['get_work_package change']()).error).toBe(true);
    });
    expect((await paths['get_work_package change']()).text).toContain(SECRET);
    await client.close();
  });

  it('a feature that a no-go change proposes is no-go on every path with a feature target; works again when the change is dropped (spec.size.check A2)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const { dispatch } = await import('@pc/core/http/router');
    const HUGE = 'z'.repeat(5000);
    const mk = (id: string, extra: Record<string, unknown> = {}) => { const [c, e, a] = id.split('.'); return feature({ id, name: id, bounded_context: c, entity: e, action: a, ...extra }); };
    for (const id of ['gate.ft.one', 'gate.ft.two', 'gate.ft.free']) expect((await call('apply_plan', { changes: [{ kind: 'feature', data: mk(id), component: 'svc' }] })).isError).toBeFalsy();
    // the change proposes gate.ft.one (small) and gate.ft.two (an item above block): the no-go is caused by another entry
    const plan = [{ kind: 'feature', data: mk('gate.ft.one', { description: 'GATE-FT-PLANNED' }) }, { kind: 'feature', data: mk('gate.ft.two', { requirements: [{ id: 'R1', text: HUGE }] }) }];
    expect((await call('apply_plan', { change: { id: 'GATE-FT', name: 'Feature gate' }, changes: plan })).isError).toBeFalsy();
    const q = `project=${encodeURIComponent(project.id)}`;
    const paths: Record<string, (id: string) => Promise<{ text: string; error: boolean }>> = {
      'get_work_package feature': async (id) => { const r = await call('get_work_package', { feature: id }); return { text: text(r), error: Boolean(r.isError) }; },
      'prompt implement feature': async (id) => { try { return { text: JSON.stringify(await client.getPrompt({ name: 'implement', arguments: { feature: id, project: project.slug } })), error: false }; } catch (e) { return { text: String(e), error: true }; } },
      'GET /api/work-package feature': async (id) => { const r = await dispatch(new Request(`http://pc.local/api/work-package?${q}&feature=${id}`)); return { text: await r.text(), error: r.status >= 400 }; },
    };
    for (const [name, get] of Object.entries(paths)) {
      for (const id of ['gate.ft.one', 'gate.ft.two']) {
        const r = await get(id);
        expect(r.error, `${name} ${id} at no-go is an error`).toBe(true);
        expect(r.text, `${name} ${id}: no plan content`).not.toContain('GATE-FT-PLANNED');
        expect(r.text, `${name} ${id}: no plan content`).not.toContain(HUGE);
        expect(r.text, `${name} ${id}: names the change that blocks it`).toContain('GATE-FT');
      }
      const free = await get('gate.ft.free');
      expect(free.error, `${name}: a feature outside the change is handed over`).toBe(false);
    }
    // dropped: each works again at once
    expect(json(await call('set_change_lifecycle', { id: 'GATE-FT', lifecycle: 'removed' }))).toMatchObject({ lifecycle: 'removed' });
    for (const [name, get] of Object.entries(paths)) expect((await get('gate.ft.one')).error, `${name} after the change is dropped`).toBe(false);
    await client.close();
  });

  it('validate_plan, apply_plan and the stored change give the same report; a no-go draft is written (spec.size.check A3)', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = feature({ id: 'gate.size.base', action: 'base', name: 'Base' });
    expect((await call('apply_plan', { changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    await withLimits('limits:\n  item:\n    warn: 100\n    block: 400\n', async () => {
      const big = feature({ id: 'gate.size.base', action: 'base', name: 'Base', requirements: [{ id: 'R1', text: 'y'.repeat(700) }] });
      const checked = json(await call('validate_plan', { change: 'GATE-2', changes: [{ kind: 'feature', data: big }] }));
      expect(checked.size).toMatchObject({ verdict: 'no-go', parts: [expect.objectContaining({ part: 'item', level: 'no-go', block: 400 })] });
      const applied = json(await call('apply_plan', { change: 'GATE-2', changes: [{ kind: 'feature', data: big }] }));
      expect(applied.change).toBe('GATE-2'); // a no-go draft is written
      expect(applied.size).toEqual(checked.size);
      const { dispatch } = await import('@pc/core/http/router');
      const page = (await (await dispatch(new Request('http://pc.local/api/change?id=GATE-2'))).json()) as { size: unknown };
      expect(page.size).toEqual(checked.size);
      // a small plan into it: the report is the one of the whole change, not of the small plan
      const small = feature({ id: 'gate.size.other', action: 'other', name: 'Other' });
      const smallChecked = json(await call('validate_plan', { change: 'GATE-2', changes: [{ kind: 'feature', data: small, component: 'svc' }] }));
      expect(smallChecked.size.verdict).toBe('no-go');
      expect(smallChecked.size.parts.map((p: { what: string }) => p.what)).toEqual(['feature gate.size.base, requirements R1']);
      const smallApplied = json(await call('apply_plan', { change: 'GATE-2', changes: [{ kind: 'feature', data: small, component: 'svc' }] }));
      expect(smallApplied.size).toEqual(smallChecked.size);
      // without a change there is no report
      expect(json(await call('validate_plan', { changes: [{ kind: 'feature', data: small, component: 'svc' }] })).size).toBeUndefined();
      // the plan stays readable
      expect(JSON.stringify(json(await call('get_change', { id: 'GATE-2' })))).toContain('y'.repeat(700));
    });
    await client.close();
  });
});

describe('open_project and close_project (PRODUCTCREATOR-70, project.workspace.open A4)', () => {
  it('pass the request to the host and return its outcome; list_projects follows an agreed open and close', async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-other-'));
    fs.writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'other', private: true }));
    const { client } = await connect(bearer());
    const roots = async () => json(await client.callTool({ name: 'list_projects', arguments: {} })).map((p: { root: string }) => p.root);
    try {
      ownerAgrees = false;
      expect(json(await client.callTool({ name: 'open_project', arguments: { folder: other } })).outcome).toBe('declined');
      expect(await roots()).not.toContain(other);
      ownerAgrees = true;
      expect(json(await client.callTool({ name: 'open_project', arguments: { folder: other } })).outcome).toBe('opened');
      expect(await roots()).toContain(other);
      ownerAgrees = false;
      expect(json(await client.callTool({ name: 'close_project', arguments: { project: other } })).outcome).toBe('declined');
      expect(await roots()).toContain(other);
      ownerAgrees = true;
      expect(json(await client.callTool({ name: 'close_project', arguments: { project: other } })).outcome).toBe('closed');
      expect(await roots()).not.toContain(other);
      expect(asked).toEqual([`open ${other}`, `open ${other}`, `close ${other}`, `close ${other}`]);
      const relative = await client.callTool({ name: 'open_project', arguments: { folder: 'relative/dir' } });
      expect(relative.isError).toBe(true);
    } finally {
      ownerAgrees = true;
      await client.close();
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('pass timeout_seconds to the host (30 by default); values outside 10 to 600 are refused without a call (A5)', async () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-timeout-'));
    fs.writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'other2', private: true }));
    const { client } = await connect(bearer());
    try {
      askedTimeouts.length = 0;
      const before = asked.length;
      await client.callTool({ name: 'open_project', arguments: { folder: other } });
      await client.callTool({ name: 'close_project', arguments: { project: other, timeout_seconds: 90 } });
      await client.callTool({ name: 'open_project', arguments: { folder: other, timeout_seconds: 10 } });
      await client.callTool({ name: 'close_project', arguments: { project: other, timeout_seconds: 600 } });
      expect(askedTimeouts).toEqual([30, 90, 10, 600]);
      const calls = asked.length;
      expect(calls - before).toBe(4);
      for (const seconds of [5, 601]) {
        expect((await client.callTool({ name: 'open_project', arguments: { folder: other, timeout_seconds: seconds } })).isError).toBe(true);
        expect((await client.callTool({ name: 'close_project', arguments: { project: other, timeout_seconds: seconds } })).isError).toBe(true);
      }
      expect(asked.length).toBe(calls);
    } finally {
      await client.close();
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('are refused with the read scope', async () => {
    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-2', [RELAY_HEADERS.scope]: 'READ' };
    const { client } = await connect(relay);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('open_project');
    expect(names).not.toContain('close_project');
    const before = asked.length;
    const denied = await client.callTool({ name: 'open_project', arguments: { folder: os.tmpdir() } });
    expect(denied.isError).toBe(true);
    expect(asked.length).toBe(before);
    await client.close();
  });
});

describe('token usage (PRODUCTCREATOR-64, catalog.usage.record A3)', () => {
  it('record_usage saves through POST /api/usage and get_usage returns its totals', async () => {
    const { client } = await connect(bearer());
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: { project: project.slug, ...args } });
    const f = { id: 'usage.probe.run', name: 'Probe', bounded_context: 'usage', entity: 'probe', action: 'run', owner: 'team-a', lifecycle: 'approved', description: 'Probe' };
    expect((await call('apply_plan', { change: { id: 'USG-1', name: 'Usage probe', tickets: ['USG-1'] }, changes: [{ kind: 'feature', data: f, component: 'svc' }] })).isError).toBeFalsy();
    expect((await call('apply_plan', { change: { id: 'USG-2', name: 'Unused probe' }, changes: [{ kind: 'feature', data: { ...f, id: 'usage.probe.idle', action: 'idle' }, component: 'svc' }] })).isError).toBeFalsy();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['record_usage', 'get_usage']));

    const record = { change: 'USG-1', features: ['usage.probe.run'], role: 'implementer', agent: 'claude-code', model: 'sonnet', run: 'run-1', total: 900, input: 100, output: 200, source: 'notification' };
    expect(json(await call('record_usage', record))).toMatchObject({ ok: true, records: 1, record: { change: 'USG-1', run: 'run-1', total: 900 } });
    // the file is in the catalog of the component next to the change, and it is the API that wrote it
    expect(fs.readdirSync(root, { recursive: true }).map(String).filter((p) => p.endsWith('/usage/USG-1.yml') && !p.includes('node_modules'))).toHaveLength(1);
    expect(json(await call('record_usage', { ...record, total: 1000 }))).toMatchObject({ records: 1 });
    const refused = await call('record_usage', { ...record, run: 'run-2', features: ['no.such.feature'] });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain('features:');

    const totals = json(await call('get_usage', {}));
    expect(totals.changes).toEqual(expect.arrayContaining([expect.objectContaining({ change: 'USG-1', usage: expect.objectContaining({ runs: 1, total: 1000, input: 100, output: 200, cache_read: null }) }), expect.objectContaining({ change: 'USG-2', usage: null })]));
    expect(totals.features).toEqual([{ feature: 'usage.probe.run', exact: expect.objectContaining({ total: 1000 }), shared: null }]);
    expect(totals.tickets).toEqual([{ ticket: 'USG-1', usage: expect.objectContaining({ total: 1000 }) }]);
    expect(json(await call('get_usage', { change: 'USG-2' })).changes).toEqual([expect.objectContaining({ change: 'USG-2', usage: null })]);
    expect(audit.recent(50).some((e) => e.action === 'record_usage' && e.write && e.outcome === 'ok')).toBe(true);
    await client.close();
  });

  it('record_usage is refused with the read scope; get_usage still works', async () => {
    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-usage', [RELAY_HEADERS.scope]: 'READ' };
    const { client } = await connect(relay);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('record_usage');
    expect(names).toContain('get_usage');
    const denied = await client.callTool({ name: 'record_usage', arguments: { project: project.slug, change: 'USG-1', role: 'other', agent: 'x', model: 'm', run: 'r', total: 1 } });
    expect(denied.isError).toBe(true);
    expect(json(await client.callTool({ name: 'get_usage', arguments: { project: project.slug } })).changes.find((c: { change: string }) => c.change === 'USG-1').usage.runs).toBe(1);
    await client.close();
  });
});

describe('feature matrix (PRODUCTCREATOR-65, catalog.matrix.build A2)', () => {
  it('get_feature_matrix returns what GET /api/matrix returns, for all contexts and for one, also with the read scope', async () => {
    const { dispatch } = await import('@pc/core/http/router');
    const viaApi = async (q = '') => (await (await dispatch(new Request(`http://pc.local/api/matrix${q}`))).json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const { client } = await connect(bearer());
    const f = { id: 'matrix.probe.run', name: 'Matrix probe', bounded_context: 'matrix', entity: 'probe', action: 'run', owner: 'team-a', lifecycle: 'approved', description: 'Probe' };
    expect((await client.callTool({ name: 'apply_plan', arguments: { project: project.slug, change: { id: 'MTX-1', name: 'Matrix probe' }, changes: [{ kind: 'feature', data: f, component: 'svc' }] } })).isError).toBeFalsy();
    expect((await client.listTools()).tools.map((t) => t.name)).toContain('get_feature_matrix');

    const all = json(await client.callTool({ name: 'get_feature_matrix', arguments: { project: project.slug } }));
    expect(all).toEqual(await viaApi());
    const planned = all.contexts.find((c: { context: string }) => c.context === 'matrix');
    expect(planned.entities[0].actions[0].features).toEqual([expect.objectContaining({ id: 'matrix.probe.run', planned: 'new', change: 'MTX-1' })]);
    const one = json(await client.callTool({ name: 'get_feature_matrix', arguments: { project: project.slug, context: 'matrix' } }));
    expect(one).toEqual(await viaApi('?context=matrix'));
    expect(one.contexts).toHaveLength(1);
    expect((await client.callTool({ name: 'get_feature_matrix', arguments: { project: project.slug, context: 'no-such' } })).isError).toBe(true);
    await client.close();

    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-matrix', [RELAY_HEADERS.scope]: 'READ' };
    const read = await connect(relay);
    expect((await read.client.listTools()).tools.map((t) => t.name)).toContain('get_feature_matrix');
    expect(json(await read.client.callTool({ name: 'get_feature_matrix', arguments: { project: project.slug } }))).toEqual(await viaApi());
    await read.client.close();
  });
});

describe('list_translations (PRODUCTCREATOR-57, mcp.catalog.read A4)', () => {
  it('returns the rows and totals of GET /api/translations, also with the read scope; the primary language is refused', async () => {
    const { dispatch } = await import('@pc/core/http/router');
    const { client } = await connect(bearer());
    expect((await client.callTool({ name: 'update_project', arguments: { project: project.slug, languages: ['en', 'ru'] } })).isError).toBeFalsy();
    const f = { id: 'tr.text.list', name: 'List texts', bounded_context: 'tr', entity: 'text', action: 'list', owner: 'team-a', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'Texts are listed' }] };
    expect((await client.callTool({ name: 'apply_plan', arguments: { project: project.slug, changes: [{ kind: 'feature', data: f, component: 'svc' }] } })).isError).toBeFalsy();
    const viaApi = async (q: string) => (await (await dispatch(new Request(`http://pc.local/api/translations?project=${project.id}&${q}`))).json()) as { missing: number; rows: { id: string; path: string }[] };
    const expected = await viaApi('language=ru&state=missing');
    expect(expected.missing).toBeGreaterThan(0);
    expect(expected.rows).toContainEqual(expect.objectContaining({ kind: 'feature', id: f.id, path: 'i18n.ru.requirements.R1.text', text: 'Texts are listed', state: 'missing' }));
    expect(json(await client.callTool({ name: 'list_translations', arguments: { project: project.slug, language: 'ru', state: 'missing' } }))).toEqual(expected);
    expect(json(await client.callTool({ name: 'list_translations', arguments: { project: project.slug, language: 'ru', limit: 1, offset: 1 } }))).toEqual(await viaApi('language=ru&limit=1&offset=1'));
    const refused = await client.callTool({ name: 'list_translations', arguments: { project: project.slug, language: 'en' } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain('ru');
    await client.close();

    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-translations', [RELAY_HEADERS.scope]: 'READ' };
    const read = await connect(relay);
    expect((await read.client.listTools()).tools.map((t) => t.name)).toContain('list_translations');
    expect(json(await read.client.callTool({ name: 'list_translations', arguments: { project: project.slug, language: 'ru', state: 'missing' } }))).toEqual(expected);
    await read.client.close();
  });
});

describe('acceptance results (PRODUCTCREATOR-55, mcp.catalog.write A6, mcp.catalog.read A5)', () => {
  it('record_acceptance saves through POST /api/acceptance and returns the state; get_acceptance returns GET /api/acceptance, also with the read scope', async () => {
    const { dispatch } = await import('@pc/core/http/router');
    const viaApi = async (q = '') => (await (await dispatch(new Request(`http://pc.local/api/acceptance?project=${project.id}${q}`))).json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const { client } = await connect(bearer());
    const f = { id: 'acc.probe.run', name: 'Accept probe', bounded_context: 'acc', entity: 'probe', action: 'run', owner: 'team-a', lifecycle: 'approved', description: 'Probe', requirements: [{ id: 'R1', text: 'Runs' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'It runs', verify: 'true' }, { id: 'A2', covers: ['R1'], text: 'It stops' }] };
    expect((await client.callTool({ name: 'apply_plan', arguments: { project: project.slug, changes: [{ kind: 'feature', data: f, component: 'svc' }] } })).isError).toBeFalsy();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['record_acceptance', 'get_acceptance']));

    const before = json(await client.callTool({ name: 'get_acceptance', arguments: { project: project.slug, feature: f.id } }));
    expect(before).toEqual(await viaApi(`&feature=${f.id}`));
    expect(before.features[0].criteria.map((c: { state: string }) => c.state)).toEqual(['not_accepted', 'not_accepted']);

    const saved = json(await client.callTool({ name: 'record_acceptance', arguments: { project: project.slug, feature: f.id, criterion: 'A1', way: 'run', outcome: 'pass', version: '0.1.0', evidence: 'https://ci.example/1', note: 'green' } }));
    expect(saved).toMatchObject({ ok: true, feature: f.id, accepted: 1, total: 2, result: { criterion: 'A1', way: 'run', outcome: 'pass', recorded_by: 'agent' } });
    expect(saved.criteria.map((c: { state: string }) => c.state)).toEqual(['accepted', 'not_accepted']);
    expect(fs.readdirSync(root, { recursive: true }).map(String).filter((p) => p.endsWith(`/acceptance/${f.id}.yml`) && !p.includes('node_modules'))).toHaveLength(1);
    const refused = await client.callTool({ name: 'record_acceptance', arguments: { project: project.slug, feature: f.id, criterion: 'A2', way: 'run', outcome: 'pass', version: ' ' } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain('version:');
    const after = json(await client.callTool({ name: 'get_acceptance', arguments: { project: project.slug } }));
    expect(after).toEqual(await viaApi());
    expect(after.features.find((x: { feature: string }) => x.feature === f.id).criteria[0].latest).toMatchObject({ outcome: 'pass', evidence: 'https://ci.example/1' });
    expect(audit.recent(50).some((e) => e.action === 'record_acceptance' && e.write && e.outcome === 'ok')).toBe(true);
    await client.close();

    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-acceptance', [RELAY_HEADERS.scope]: 'READ' };
    const read = await connect(relay);
    const readNames = (await read.client.listTools()).tools.map((t) => t.name);
    expect(readNames).toContain('get_acceptance');
    expect(readNames).not.toContain('record_acceptance');
    expect(json(await read.client.callTool({ name: 'get_acceptance', arguments: { project: project.slug } }))).toEqual(after);
    const denied = await read.client.callTool({ name: 'record_acceptance', arguments: { project: project.slug, feature: f.id, criterion: 'A2', way: 'manual', outcome: 'pass', version: '1' } });
    expect(denied.isError).toBe(true);
    expect((await viaApi(`&feature=${f.id}`)).features[0].accepted).toBe(1);
    await read.client.close();
  });
});

describe('check_tickets (PRODUCTCREATOR-40, mcp.server.serve A3)', () => {
  it('returns the issues of POST /api/tracker/check, also with the read scope; the token is not in the answer', async () => {
    const asked: string[] = [];
    // a local fake YouTrack that has MCP-1 only
    const tracker = http.createServer((req, res) => {
      asked.push(String(req.headers.authorization));
      const keys = (new URL(req.url ?? '/', 'http://x').searchParams.get('query') ?? '').replace(/^issue ID:\s*/, '').split(',').map((k) => k.trim());
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(keys.filter((k) => k === 'MCP-1').map((k) => ({ idReadable: k, resolved: null }))));
    });
    await new Promise<void>((resolve) => tracker.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(tracker.address() as { port: number }).port}`;
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-data-'));
    setTrackerDataDir(data);
    process.env.PC_MCP_TEST_TOKEN = 'mcp-secret-token';
    const before = readProject(root)?.tracker;
    try {
      updateProject(root, { tracker: { issueUrl: `${url}/issue/{id}`, kind: 'youtrack', url, token_env: 'PC_MCP_TEST_TOKEN' } });
      const { client } = await connect(bearer());
      const f = { id: 'tickets.probe.run', name: 'Tickets probe', bounded_context: 'tickets', entity: 'probe', action: 'run', owner: 'team-a', lifecycle: 'implemented', description: 'Probe', tickets: ['MCP-1', 'MCP-2'] };
      expect((await client.callTool({ name: 'apply_plan', arguments: { project: project.slug, changes: [{ kind: 'feature', data: f, component: 'svc' }] } })).isError).toBeFalsy();
      const { dispatch } = await import('@pc/core/http/router');
      const viaApi = (await (await dispatch(new Request('http://pc.local/api/tracker/check', { method: 'POST', body: JSON.stringify({ project: project.id }) }))).json()) as { issues: unknown[] };
      const answer = json(await client.callTool({ name: 'check_tickets', arguments: { project: project.slug } }));
      // the tool shows the issues as the other tools do (paths relative to the project): same issues as the API
      type Row = { code: string; id: string; field?: string; message: string };
      const brief = (rows: unknown[]) => (rows as Row[]).map((i) => `${i.code} ${i.id} ${i.field} ${i.message}`).sort();
      expect(brief(answer.issues)).toEqual(brief(viaApi.issues));
      expect(answer.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'unknown_ticket', severity: 'warning', id: 'tickets.probe.run', field: 'tickets[1]' })]));
      expect((answer.issues as Row[]).some((i) => i.id === 'tickets.probe.run' && i.field === 'tickets[0]')).toBe(false);
      expect(answer.warnings).toBe(answer.issues.filter((i: { severity: string }) => i.severity === 'warning').length);
      expect(JSON.stringify(answer)).not.toContain('mcp-secret-token');
      expect(asked).toEqual(['Bearer mcp-secret-token']);
      await client.close();

      const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-tickets', [RELAY_HEADERS.scope]: 'READ' };
      const read = await connect(relay);
      expect((await read.client.listTools()).tools.map((t) => t.name)).toContain('check_tickets');
      expect(brief(json(await read.client.callTool({ name: 'check_tickets', arguments: { project: project.slug } })).issues)).toEqual(brief(viaApi.issues));
      await read.client.close();
      // the second call used the answers kept for an hour
      expect(asked).toHaveLength(1);
      expect(audit.recent().some((e) => e.action === 'check_tickets' && e.outcome === 'ok' && !e.write)).toBe(true);
    } finally {
      updateProject(root, { tracker: before ?? null });
      setTrackerDataDir(undefined);
      delete process.env.PC_MCP_TEST_TOKEN;
      fs.rmSync(data, { recursive: true, force: true });
      await new Promise<void>((resolve) => {
        tracker.closeAllConnections();
        tracker.close(() => resolve());
      });
    }
  });
});

describe('scope and callers', () => {
  it('read-only relay token: no write tools; local token works with a stray session id', async () => {
    const relay = { authorization: `Bearer ${RELAY_KEY}`, [RELAY_HEADERS.token]: 'bot-1', [RELAY_HEADERS.scope]: 'READ', [RELAY_HEADERS.userAgent]: 'ChatGPT-User' };
    const { client, transport } = await connect(relay);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain('list_projects');
    expect(names).not.toContain('create_catalog_entry');
    expect(names).not.toContain('generate_openapi');
    const denied = await client.callTool({ name: 'create_catalog_entry', arguments: { project: project.slug, component: 'svc', kind: 'feature', data: FN } });
    expect(denied.isError).toBe(true);
    await client.callTool({ name: 'list_projects', arguments: {} });
    expect(audit.recent(50).find((e) => e.principal === 'relay:bot-1' && e.userAgent === 'ChatGPT-User' && e.action === 'list_projects')).toBeTruthy();

    const hijack = await rawRequest({ ...bearer(), 'mcp-session-id': transport.sessionId ?? 'stray' }, 'POST', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    expect(hijack.status).toBe(200);
    await client.close();
  });

  it('the relay headers are ignored with the local token (no scope escalation)', async () => {
    scope = 'read';
    server.configure({ scope });
    const { client } = await connect({ ...bearer(), [RELAY_HEADERS.scope]: 'READ_WRITE' });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('create_catalog_entry');
    // the agent is told why writing is not possible and what to do (PRODUCTCREATOR-33)
    expect(client.getInstructions()).toContain('Settings → MCP → scope');
    // the skill of a read-only session says so (PRODUCTCREATOR-61)
    const skill = await client.readResource({ uri: 'product-creator://skill' });
    expect((skill.contents[0] as { text: string }).text).toContain('This session is read-only');
    await client.close();
  });

  it('after configure({ token }) the new token works with a stray session id; the old token is 401', async () => {
    server.configure({ scope: 'write' });
    const { client, transport } = await connect(bearer());
    server.configure({ token: 'rotated' });
    const res = await rawRequest({ ...bearer('rotated'), 'mcp-session-id': transport.sessionId ?? 'stray' }, 'POST', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    expect(res.status).toBe(200);
    expect((await rawRequest(bearer())).status).toBe(401);
    server.configure({ token: TOKEN });
    await client.close().catch(() => undefined);
  });
});

// PRODUCTCREATOR-83 (catalog.project.isolate A1): two open projects that define the same entry ids — a lookup
// by id returns the project's own entry, never the same-id entry of the other project
describe('the catalogs of projects are isolated (PRODUCTCREATOR-83)', () => {
  it('get_catalog_entry returns each project its own entry for the same id', async () => {
    const { client } = await connect(bearer());
    const mine = json(await client.callTool({ name: 'get_catalog_entry', arguments: { project: project.slug, kind: 'feature', id: FN.id } }));
    expect(mine).toMatchObject({ component: 'svc', entry: { id: FN.id, name: 'Create invoice', owner: 'team-a' } });
    const theirs = json(await client.callTool({ name: 'get_catalog_entry', arguments: { project: second.slug, kind: 'feature', id: FN.id } }));
    expect(theirs).toMatchObject({ entry: { id: FN.id, name: 'Second invoice', owner: 'team-b' } });
    await client.close();
  });

  it('list_catalog of a project lists only its own entries', async () => {
    const { client } = await connect(bearer());
    // the earlier tests have created features v1-v3, so the query narrows this project to its own invoice.create
    const mine = json(await client.callTool({ name: 'list_catalog', arguments: { project: project.slug, kind: 'feature', query: 'Create invoice' } }));
    expect(mine.items.map((i: { id: string }) => i.id)).toEqual([FN.id]);
    expect(mine.items[0].name).toBe('Create invoice');
    const theirs = json(await client.callTool({ name: 'list_catalog', arguments: { project: second.slug, kind: 'feature' } }));
    expect(theirs.items.map((i: { id: string; name: string }) => `${i.id}:${i.name}`)).toEqual([`${FN.id}:Second invoice`]);
    await client.close();
  });
});
