import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openProject, readProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '@pc/core/project/model';
import { saveDocuments } from '@pc/core/project/documents';
import { configureStorage, resetStorage } from '@pc/core/storage';
import { OpenApiGenerationManager } from '@pc/core/interfaces/generator';
import { ActionLog } from '../src/audit';
import type { McpHost } from '../src/host';
import { McpHttpServer } from '../src/server';

/** Parties and signatories never reach agents (spec.document.configure R9, A4) */
const MARKERS = ['MARKER-PARTY-5521', 'MARKER-SIGNER-8830', 'MARKER-TAXID-1147', 'MARKER-BRAND-FOOTER'];
const TOKEN = 'pc_test_token';
let root: string;
let project: ProjectModel;
let server: McpHttpServer;
let audit: ActionLog;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-mcp-priv-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo","private":true}');
  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n');
  fs.mkdirSync(path.join(root, 'svc'));
  fs.writeFileSync(path.join(root, 'svc/package.json'), '{"name":"svc"}');
  project = openProject(root).project;
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE } });
  const generation = new OpenApiGenerationManager();
  const host: McpHost = {
    projects: () => [readProject(root) ?? project],
    api: async (req) => {
      const { dispatch } = await import('@pc/core/http/router');
      const res = await dispatch(new Request(new URL(req.url, 'http://pc.local'), { method: req.method, body: req.body, headers: { 'content-type': 'application/json' } }));
      return { status: res.status, body: await res.text() };
    },
    generation,
  };
  audit = new ActionLog();
  server = new McpHttpServer({ host, token: TOKEN, scope: 'write', port: 0, audit, relayKey: 'k' });
  await server.start();
  const saved = saveDocuments(readProject(root) as ProjectModel, {
    version: 1,
    parties: [{ id: 'acme', name: MARKERS[0], details: [{ label: 'Tax', value: MARKERS[2] }], signatory: { name: MARKERS[1], position: 'Director' } }],
    brands: [{ id: 'plain', footer: MARKERS[3] }],
    documents: [{ id: 'contract', name: 'Contract', profile: 'contract', language: 'en', brand: 'plain', parties: [{ party: 'acme', role: 'customer' }] }],
  });
  expect(saved.ok).toBe(true);
});
afterAll(async () => {
  await server.stop();
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('parties and signatories stay out of what agents read', () => {
  it('no marker is in the answers of the read tools, the bundle or the action log', async () => {
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: { authorization: `Bearer ${TOKEN}` } } }));
    const call = async (name: string, args: Record<string, unknown> = {}) => JSON.stringify(await client.callTool({ name, arguments: { project: project.slug, ...args } }));
    const feature = { id: 'docs.spec.read', name: 'Read', bounded_context: 'docs', entity: 'spec', action: 'read', owner: 't', lifecycle: 'approved' };
    await call('apply_plan', { changes: [{ kind: 'feature', data: feature, component: 'svc' }] });
    const answers = [
      await call('list_projects'),
      await call('list_components'),
      await call('get_project'),
      await call('list_catalog', { kind: 'feature' }),
      await call('get_catalog_entry', { kind: 'feature', id: 'docs.spec.read' }),
      await call('validate_catalog'),
      await call('get_spec'),
      await call('get_spec', { human: true }),
      await call('get_spec', { entry: 'features/docs.spec.read.json' }),
      await call('get_spec', { components: ['svc'] }),
      await call('get_schema', { kind: 'feature' }),
      await call('get_work_package', { feature: 'docs.spec.read' }),
    ];
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('get_documents');
    // a settings tool does not exist; the file is also not reachable through the generic read of the project
    for (const text of answers) for (const marker of MARKERS) expect(text).not.toContain(marker);
    const log = JSON.stringify(audit.recent(500));
    expect(log.length).toBeGreaterThan(100);
    for (const marker of MARKERS) expect(log).not.toContain(marker);
    await client.close();
  });
});
