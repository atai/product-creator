import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_FILE, openProject, toStorageEntities, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';

// GET /api/links/review (PRODUCTCREATOR-66, mcp.links.review A3)
let root: string;
let project: ProjectModel;
const get = async (query: string) => {
  const res = await dispatch(new Request(`http://pc.local/api/links/review?${query}`));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-links-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  fs.mkdirSync(path.join(root, 'svc/src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true }));
  fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n');
  fs.writeFileSync(path.join(root, 'svc/package.json'), JSON.stringify({ name: 'svc' }));
  fs.writeFileSync(path.join(root, 'svc/src/a.ts'), 'export function a() { return 1; }\n');
  project = openProject(root).project;
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  const storage = await getStorage();
  const component = path.join(root, project.components[0].catalog);
  const base = { bounded_context: 'rev', owner: 't', lifecycle: 'draft' };
  await storage.saveFeature({ ...base, id: 'rev.own.run', name: 'Run own', entity: 'own', action: 'run', source_file: 'src/a.ts', objects: [{ id: 'rev-box', access: 'write' }] } as never, component);
  await storage.saveBusinessObject({ id: 'rev-box', name: 'Box', owner: 't', lifecycle: 'draft', fields: [{ name: 'code', type: 'string' }], tables: [{ name: 'boxes' }] } as never, component);
});

afterAll(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('GET /api/links/review', () => {
  it('returns the links, the code paths and the reasons of a feature and of an object, and writes nothing', async () => {
    const before = fs.readdirSync(root, { recursive: true }).map(String).sort();
    const feature = await get(`kind=feature&id=rev.own.run&project=${project.id}`);
    expect(feature.status).toBe(200);
    expect(feature.body.links).toContain('objects: rev-box (write)');
    expect(feature.body.codePaths).toContain('source_file: svc/src/a.ts');
    expect(feature.body.mode).toBe('agent');
    expect(Array.isArray(feature.body.reasons)).toBe(true);
    const object = await get(`kind=business_object&id=rev-box&project=${project.id}`);
    expect(object.status).toBe(200);
    expect(object.body.links).toContain('fields: code: string');
    expect(object.body.questions).toContain('fields code: does the code or the schema have this field, with a type that matches string?');
    expect(fs.readdirSync(root, { recursive: true }).map(String).sort()).toEqual(before);
  });

  it('404 for an unknown id, 400 for an unknown kind', async () => {
    expect((await get(`kind=feature&id=nope.none.none&project=${project.id}`)).status).toBe(404);
    const kind = await get(`kind=workflow&id=rev.own.run&project=${project.id}`);
    expect(kind.status).toBe(400);
    expect(kind.body.error).toMatch(/Unknown kind/);
  });
});
