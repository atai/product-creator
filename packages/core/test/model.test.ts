import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COMPONENT_FILES,
  deleteComponent,
  importNewComponents,
  isUuid,
  issueLink,
  openProject,
  importFromLayout,
  projectFiles,
  PROJECT_FILE,
  readProject,
  saveComponent,
  toStorageEntities,
  updateProject,
} from '../src/project/model';

let root: string;

function write(rel: string, content: string | object) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

/** Emperor-like monorepo: services in frontend/ and integrations/*, libraries in packages/* */
function monorepo() {
  write('package.json', { name: 'emperor', private: true });
  write('pnpm-workspace.yaml', 'packages:\n  - frontend\n  - packages/*\n  - integrations/*\n');
  write('frontend/package.json', { name: 'emperor-frontend', dependencies: { '@emperor/shared': 'workspace:*', react: '^19' } });
  write('frontend/prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');
  write('frontend/openapi.yaml', 'openapi: 3.0.0\ninfo: { title: t, version: "1" }\npaths: {}\n');
  write('packages/shared/package.json', { name: '@emperor/shared' });
  write('integrations/wb/package.json', { name: '@emperor/wb', dependencies: { '@emperor/shared': 'workspace:^' } });
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-model-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('one-time import', () => {
  it('importFromLayout gives the model the first open writes, and writes nothing (project.layout.import A3)', () => {
    monorepo();
    const model = importFromLayout(root, { name: 'Emperor', slug: 'emp', languages: ['ru', 'en'], issueUrl: 'https://t.example/issue/{id}', catalogRoot: 'catalog/' });
    expect(fs.readdirSync(root).sort()).toEqual(['frontend', 'integrations', 'package.json', 'packages', 'pnpm-workspace.yaml']);
    expect(model).toMatchObject({ name: 'Emperor', slug: 'emp', languages: ['ru', 'en'], catalogRoot: 'catalog', tracker: { issueUrl: 'https://t.example/issue/{id}' } });
    expect(projectFiles(model)).toContain('catalog/frontend/service.pc.yml');
    expect(() => importFromLayout(root, { slug: 'Bad Slug' })).toThrow(/Invalid slug/);
    expect(() => importFromLayout(root, { issueUrl: 'https://t.example/issue' })).toThrow(/\{id\}/);
    expect(() => importFromLayout(root, { catalogRoot: '../out' })).toThrow(/inside the project/);
    // the same components as the first open
    const plain = importFromLayout(root);
    const opened = openProject(root).project;
    const shape = (p: typeof plain) => p.components.map((c) => ({ slug: c.slug, kind: c.kind, catalog: c.catalog, dependsOn: (c.dependsOn ?? []).length, db: c.dbSchemaPath }));
    expect(shape(plain)).toEqual(shape(opened));
  });


  it('imports services and libraries with UUIDs and writes the YAML database', () => {
    monorepo();
    const { project, origin } = openProject(root);
    expect(origin).toBe('imported');
    expect(isUuid(project.id)).toBe(true);
    const bySlug = Object.fromEntries(project.components.map((c) => [c.slug, c]));
    expect(Object.keys(bySlug).sort()).toEqual(['frontend', 'integrations-wb', 'packages-shared']);
    expect(bySlug['packages-shared'].kind).toBe('library');
    expect(bySlug.frontend.kind).toBe('service');
    expect(bySlug.frontend.dbSchemaPath).toBe('frontend/prisma/schema.prisma');
    expect(bySlug.frontend.openapi).toEqual(['frontend/openapi.yaml']);
    expect(bySlug.frontend.dependsOn).toEqual([bySlug['packages-shared'].id]);
    expect(bySlug['integrations-wb'].dependsOn).toEqual([bySlug['packages-shared'].id]);
    project.components.forEach((c) => expect(isUuid(c.id)).toBe(true));

    expect(fs.existsSync(path.join(root, PROJECT_FILE))).toBe(true);
    expect(fs.existsSync(path.join(root, 'docs/product/frontend', COMPONENT_FILES.service))).toBe(true);
    expect(fs.existsSync(path.join(root, 'docs/product/packages/shared', COMPONENT_FILES.library))).toBe(true);
  });

  it('does not re-run discovery on the next open', () => {
    monorepo();
    const first = openProject(root).project;
    write('packages/new-lib/package.json', { name: '@emperor/new-lib' });
    const second = openProject(root);
    expect(second.origin).toBe('read');
    expect(second.project.id).toBe(first.id);
    expect(second.project.components.map((c) => c.id).sort()).toEqual(first.components.map((c) => c.id).sort());
    // explicit import adds only the new folder
    const added = importNewComponents(root);
    expect(added.map((c) => c.slug)).toEqual(['packages-new-lib']);
    expect(readProject(root)!.components).toHaveLength(4);
  });

  it('single-package repo becomes one service', () => {
    write('package.json', { name: 'solo-app' });
    const { project } = openProject(root);
    expect(project.components).toHaveLength(1);
    expect(project.components[0]).toMatchObject({ kind: 'service', path: '.', slug: 'solo-app', catalog: 'docs/product/solo-app' });
  });

  it('takes only committed OpenAPI specs inside a git repository', () => {
    monorepo();
    write('frontend/dist/openapi.json', '{"openapi":"3.0.0","paths":{}}');
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', 'frontend/openapi.yaml', 'frontend/package.json'], { cwd: root });
    const frontend = openProject(root).project.components.find((c) => c.slug === 'frontend')!;
    expect(frontend.openapi).toEqual(['frontend/openapi.yaml']);
  });
});

describe('editing (UUID stability)', () => {
  it('rename keeps the id and references', () => {
    monorepo();
    const project = openProject(root).project;
    const shared = project.components.find((c) => c.slug === 'packages-shared')!;
    saveComponent(root, { ...shared, name: 'Shared kernel', slug: 'shared-kernel' });
    const after = readProject(root)!;
    const renamed = after.components.find((c) => c.id === shared.id)!;
    expect(renamed).toMatchObject({ slug: 'shared-kernel', name: 'Shared kernel', catalog: shared.catalog });
    expect(after.components.find((c) => c.slug === 'frontend')!.dependsOn).toEqual([shared.id]);

    updateProject(root, { name: 'Emperor', slug: 'emperor-renamed' });
    expect(readProject(root)!).toMatchObject({ id: project.id, slug: 'emperor-renamed', name: 'Emperor' });
  });

  it('creates, changes kind and deletes components', () => {
    monorepo();
    openProject(root);
    const created = saveComponent(root, { kind: 'service', slug: '', name: 'Billing API', path: 'apps/billing' });
    expect(isUuid(created.id)).toBe(true);
    expect(created).toMatchObject({ slug: 'billing-api', catalog: 'docs/product/apps/billing' });
    expect(() => saveComponent(root, { kind: 'service', slug: 'billing-api', name: 'x', path: 'apps/x' })).toThrow(/already used/);

    saveComponent(root, { ...created, kind: 'library' });
    const dir = path.join(root, created.catalog);
    expect(fs.existsSync(path.join(dir, COMPONENT_FILES.library))).toBe(true);
    expect(fs.existsSync(path.join(dir, COMPONENT_FILES.service))).toBe(false);

    const shared = readProject(root)!.components.find((c) => c.slug === 'packages-shared')!;
    fs.mkdirSync(path.join(root, shared.catalog, 'functions'), { recursive: true });
    fs.writeFileSync(path.join(root, shared.catalog, 'functions/f.yml'), 'id: f\n');
    deleteComponent(root, shared.id);
    const after = readProject(root)!;
    expect(after.components.find((c) => c.id === shared.id)).toBeUndefined();
    expect(after.components.find((c) => c.slug === 'frontend')!.dependsOn).toBeUndefined();
    expect(fs.existsSync(path.join(root, shared.catalog, 'functions/f.yml'))).toBe(true);
  });

  it('maps components to storage apps keyed by UUID', () => {
    monorepo();
    const project = openProject(root).project;
    const { projects, apps } = toStorageEntities([project]);
    expect(projects[0].id).toBe(project.id);
    expect(apps.map((a) => a.id).sort()).toEqual(project.components.map((c) => c.id).sort());
    expect(apps.find((a) => a.servicePath === 'packages/shared')!.name).toMatch(/\(lib\)$/);
  });
});

describe('migration from v1', () => {
  it('replaces slug ids by UUIDs and resolves dependsOn', () => {
    write(
      PROJECT_FILE,
      yaml.dump({
        id: 'legacy',
        name: 'Legacy',
        services: [
          { id: 'api', name: 'API', path: 'api', catalog: 'docs/product/api', dbSchemaPath: 'api/schema.prisma', dependsOn: ['core'] },
          { id: 'core', name: 'Core', path: 'packages/core', catalog: 'docs/product/core' },
          { id: 'old', name: 'Old', path: 'old', catalog: 'old/product' },
        ],
      })
    );
    const { project, origin, notes } = openProject(root);
    expect(origin).toBe('migrated');
    expect(project.slug).toBe('legacy');
    expect(isUuid(project.id)).toBe(true);
    const core = project.components.find((c) => c.slug === 'core')!;
    expect(core.kind).toBe('library');
    expect(project.components.find((c) => c.slug === 'api')!.dependsOn).toEqual([core.id]);
    expect(project.components.find((c) => c.slug === 'old')!.catalog).toBe('docs/product/old');
    expect(notes.some((n) => n.includes('outside catalogRoot'))).toBe(true);
    // stored as v2 and stable on re-open
    const again = openProject(root);
    expect(again.origin).toBe('read');
    expect(again.project.components.map((c) => c.id).sort()).toEqual(project.components.map((c) => c.id).sort());
  });
});

describe('safety', () => {
  it('refuses to import the home directory or filesystem root', () => {
    expect(() => openProject(os.homedir())).toThrow(/not a project folder/);
    expect(() => openProject(path.parse(process.cwd()).root)).toThrow(/not a project folder/);
  });
});

describe('size limits of the project (PRODUCTCREATOR-19-gate, spec.size.check R6)', () => {
  const fileLimits = () => (yaml.load(fs.readFileSync(path.join(root, PROJECT_FILE), 'utf8')) as { limits?: unknown }).limits;
  const setLimits = (text: string) => fs.appendFileSync(path.join(root, PROJECT_FILE), text);

  it('a partial override is saved by the form, read back as it is, and null returns to the defaults', () => {
    monorepo();
    openProject(root);
    expect(readProject(root)!.limits).toBeUndefined();
    updateProject(root, { limits: { package: { warn: 40_000 }, item: { block: 5_000 } } });
    expect(fileLimits()).toEqual({ package: { warn: 40_000 }, item: { block: 5_000 } });
    expect(readProject(root)!.limits).toEqual({ package: { warn: 40_000 }, item: { block: 5_000 } });
    updateProject(root, { limits: null });
    expect(fileLimits()).toBeUndefined();
    expect(readProject(root)!.limits).toBeUndefined();
  });

  it('a value that is not valid cannot be saved, and the message names it; nothing is written', () => {
    monorepo();
    openProject(root);
    updateProject(root, { limits: { package: { warn: 1000 } } });
    for (const bad of [{ package: { warn: 0 } }, { package: { warn: 'x' } }, { nope: {} }, 'text', [], { feature: { warn: 50_000 } }]) {
      expect(() => updateProject(root, { limits: bad }), JSON.stringify(bad)).toThrow(/limits: /);
    }
    expect(fileLimits()).toEqual({ package: { warn: 1000 } });
  });

  it('other settings never drop or rewrite the limits, valid or not', () => {
    monorepo();
    openProject(root);
    const cases: unknown[] = [{ package: { warn: 40_000 }, chunk: { block: 70_000 } }, { package: { warn: 'many' }, pakage: { warn: 1 } }, 'text', [], '', null, 5, { package: 5 }, {}];
    for (const limits of cases) {
      const text = fs.readFileSync(path.join(root, PROJECT_FILE), 'utf8').replace(/\nlimits:[\s\S]*?(?=\n[a-z]|$)/, '');
      fs.writeFileSync(path.join(root, PROJECT_FILE), `${text.trimEnd()}\n${yaml.dump({ limits }).trimEnd()}\n`);
      const before = readProject(root)!.limits;
      expect(before).toEqual(limits);
      updateProject(root, { name: 'Renamed', vision: 'v', glossary: [{ term: 'A', definition: 'b' }], languages: ['en'], spec: { output: 'docs/spec' } });
      const first = readProject(root)!.components[0];
      saveComponent(root, { ...first, name: `${first.name} again` });
      expect(readProject(root)!.limits, JSON.stringify(limits)).toEqual(limits);
      expect(fileLimits(), JSON.stringify(limits)).toEqual(limits);
      // the lines of the file are the same, not only the values
      expect(fs.readFileSync(path.join(root, PROJECT_FILE), 'utf8')).toContain(yaml.dump({ limits }).trimEnd());
    }
  });

  it('an invalid file still opens, and a person corrects it with the form', () => {
    monorepo();
    openProject(root);
    setLimits('limits:\n  package:\n    warn: abc\n  pakage:\n    warn: 1\n');
    const project = readProject(root)!;
    expect(project.limits).toEqual({ package: { warn: 'abc' }, pakage: { warn: 1 } });
    updateProject(root, { limits: { package: { warn: 12_345 } } });
    expect(readProject(root)!.limits).toEqual({ package: { warn: 12_345 } });
  });
});

describe('product context (PRODUCTCREATOR-33)', () => {
  it('saves vision, goals, actors, glossary and tracker in product-creator.yml and reads them back', () => {
    monorepo();
    openProject(root);
    updateProject(root, {
      vision: 'Specs people and agents can check',
      goals: [{ id: 'G1', name: 'Planning errors are visible', description: 'In the editor, through MCP and in CI' }],
      actors: [{ id: 'ai_agent', name: 'AI agent', description: 'Plans and writes through MCP' }],
      glossary: [{ term: 'Feature', definition: 'A business capability' }],
      tracker: { issueUrl: 'https://example.youtrack.cloud/issue/{id}' },
    });
    const file = yaml.load(fs.readFileSync(path.join(root, PROJECT_FILE), 'utf8')) as Record<string, unknown>;
    expect(file.goals).toEqual([{ id: 'G1', name: 'Planning errors are visible', description: 'In the editor, through MCP and in CI' }]);
    const project = readProject(root)!;
    expect(project.actors?.[0]).toEqual({ id: 'ai_agent', name: 'AI agent', description: 'Plans and writes through MCP' });
    expect(issueLink(project.tracker, 'PC-12')).toBe('https://example.youtrack.cloud/issue/PC-12');

    // other edits keep the context; empty lists and null clear it
    updateProject(root, { name: 'Renamed' });
    expect(readProject(root)!.glossary).toHaveLength(1);
    updateProject(root, { glossary: [], tracker: null });
    expect(readProject(root)!).toMatchObject({ glossary: undefined, tracker: undefined, vision: 'Specs people and agents can check' });
  });

  it('saved scopes are kept in spec.scopes, survive other edits, refuse duplicate ids and a deletion a document uses (PRODUCTCREATOR-38)', () => {
    monorepo();
    openProject(root);
    updateProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['frontend'] }, { id: 'release-1', name: 'Release 1', tickets: ['PC-1', 'PC-2'] }] } });
    const file = yaml.load(fs.readFileSync(path.join(root, PROJECT_FILE), 'utf8')) as { spec: { scopes: { id: string }[] } };
    expect(file.spec.scopes.map((x) => x.id)).toEqual(['web-part', 'release-1']);
    updateProject(root, { name: 'Renamed', glossary: [{ term: 'A', definition: 'b' }] });
    updateProject(root, { spec: { language: 'en' } });
    updateProject(root, { spec: null });
    expect(readProject(root)!.spec?.scopes?.map((x) => x.id)).toEqual(['web-part', 'release-1']);
    expect(() => updateProject(root, { spec: { scopes: [{ id: 'a', name: 'A', components: ['x'] }, { id: 'a', name: 'B', components: ['x'] }] } })).toThrow(/Scope id/);
    expect(() => updateProject(root, { spec: { scopes: [{ id: 'Bad Id', name: 'A', components: ['x'] }] } })).toThrow(/scope id/);
    expect(() => updateProject(root, { spec: { scopes: [{ id: 'empty', name: 'A' }] } })).toThrow(/at least one filter/);
    // a scope a document uses cannot be deleted; the message names the document
    fs.writeFileSync(path.join(root, 'product-creator.documents.yml'), yaml.dump({ version: 1, documents: [{ id: 'rel-doc', name: 'Release', profile: 'contract', language: 'en', scope: 'release-1' }] }));
    expect(() => updateProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['frontend'] }] } })).toThrow(/rel-doc/);
    expect(readProject(root)!.spec?.scopes?.length).toBe(2);
    updateProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web', components: ['frontend'] }, { id: 'release-1', name: 'Release 1', tickets: ['PC-1'] }] } });
    expect(readProject(root)!.spec?.scopes?.[0].name).toBe('Web');
  });

  it('goals written in the earlier format (text) are read with the text as the name, translations too (PRODUCTCREATOR-46)', () => {
    monorepo();
    openProject(root);
    const file = path.join(root, PROJECT_FILE);
    const raw = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    raw.languages = ['en', 'ru'];
    raw.goals = [{ id: 'G1', text: 'Errors are visible' }];
    raw.i18n = { ru: { goals: { G1: { text: 'Ошибки видны' } }, _source: { goals: { G1: { text: 'abcd1234' } } } } };
    fs.writeFileSync(file, yaml.dump(raw));
    const project = readProject(root)!;
    expect(project.goals).toEqual([{ id: 'G1', name: 'Errors are visible' }]);
    expect(project.i18n).toEqual({ ru: { goals: { G1: { name: 'Ошибки видны' } }, _source: { goals: { G1: { name: 'abcd1234' } } } } });
    // the next save writes the new format
    updateProject(root, { vision: 'v' });
    const saved = yaml.load(fs.readFileSync(file, 'utf8')) as { goals: unknown; i18n: { ru: { goals: unknown } } };
    expect(saved.goals).toEqual([{ id: 'G1', name: 'Errors are visible' }]);
    expect(saved.i18n.ru.goals).toEqual({ G1: { name: 'Ошибки видны' } });
  });

  it('external systems: saved with their events, ids unique and apart from actors (PRODUCTCREATOR-43)', () => {
    monorepo();
    openProject(root);
    updateProject(root, {
      actors: [{ id: 'developer', name: 'Developer' }],
      systems: [{ id: 'glitchtip', name: 'GlitchTip', description: 'Error tracker', emits: ['glitchtip.issue.created'], consumes: ['app.error.reported'] }],
    });
    expect(readProject(root)!.systems).toEqual([{ id: 'glitchtip', name: 'GlitchTip', description: 'Error tracker', emits: ['glitchtip.issue.created'], consumes: ['app.error.reported'] }]);
    expect(() => updateProject(root, { systems: [{ id: 'developer', name: 'x' }] })).toThrow(/actor id/);
    expect(() => updateProject(root, { systems: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] })).toThrow(/used twice/);
    expect(() => updateProject(root, { systems: [{ id: 'gt', name: 'GT', emits: ['Issue Created'] }] })).toThrow(/dotted/);
    updateProject(root, { systems: [] });
    expect(readProject(root)!.systems).toBeUndefined();
  });

  it('rejects bad ids, duplicates and a tracker URL without {id}', () => {
    monorepo();
    openProject(root);
    expect(() => updateProject(root, { goals: [{ id: 'goal-1', name: 'x' }] })).toThrow(/G1, G2/);
    expect(() => updateProject(root, { actors: [{ id: 'AI Agent', name: 'x' }] })).toThrow(/a-z, 0-9 and _/);
    expect(() => updateProject(root, { glossary: [{ term: 'Feature', definition: 'a' }, { term: 'feature', definition: 'b' }] })).toThrow(/used twice/);
    expect(() => updateProject(root, { tracker: { issueUrl: 'https://example.com/issue' } })).toThrow(/\{id\}/);
  });
});
