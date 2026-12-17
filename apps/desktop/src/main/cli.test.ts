import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { openProject, updateProject, PROJECT_FILE } from '@pc/core/project/model';
import { runCli } from './cli';
import { skillFile, skillText } from '@pc/mcp/skill';

let root: string;
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function io() {
  const out: string[] = [];
  return { out, io: { log: (l: string) => out.push(l), error: (l: string) => out.push(l), cwd: root } };
}

describe('product-creator migrate', () => {
  it('moves functions/ to features/, dry run first', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    const legacy = path.join(root, project.components[0].catalog, 'functions', 'orders', 'order.create.yml');
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(
      legacy,
      'id: orders.order.create\nname: Create\nbounded_context: orders\nentity: order\naction: create\nowner: team\nlifecycle: draft\n'
    );

    const dry = io();
    expect(await runCli(['migrate', '--dry-run'], dry.io)).toBe(0);
    expect(dry.out.join('\n')).toContain('would move 1');
    expect(dry.out.join('\n')).toMatch(/Catalog validation: no errors/);
    expect(fs.existsSync(legacy)).toBe(true);

    const run = io();
    expect(await runCli(['migrate', root], run.io)).toBe(0);
    expect(run.out.join('\n')).toContain('moved 1');
    expect(run.out.join('\n')).toMatch(/file moves succeeded/i);
    expect(fs.existsSync(path.join(root, project.components[0].catalog, 'features', 'orders', 'order.create.yml'))).toBe(true);
    expect(fs.existsSync(path.join(root, project.components[0].catalog, 'functions'))).toBe(false);
  });

  it('after migrate prints a compatibility report and exits 1 when the catalog still has errors (PRODUCTCREATOR-79)', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"legacy"}');
    const project = openProject(root).project;
    const catalog = path.join(root, project.components[0].catalog);
    const write = (rel: string, body: string) => {
      const file = path.join(catalog, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    };
    // invalid id (brackets/hyphens), id_mismatch path, unknown_type on a BO, broken calls
    write(
      'functions/[id]/convert-to-project.route.yml',
      'id: "[id].convert-to-project.route"\nname: Convert\nbounded_context: "[id]"\nentity: convert-to-project\naction: route\nowner: t\nlifecycle: draft\ncalls: [prisma.seed.projects]\n'
    );
    write(
      'functions/lib/auth-headers.yml',
      'id: lib.auth-headers\nname: Auth\nbounded_context: lib\nentity: auth\naction: headers\nowner: t\nlifecycle: draft\n'
    );
    write(
      'business-objects/config.flags.yml',
      'id: config.flags\nname: Flags\nowner: t\nlifecycle: implemented\nfields:\n  - { name: kind, type: LegacyStatusEnum }\n'
    );

    const dry = io();
    expect(await runCli(['migrate', '--dry-run'], dry.io)).toBe(1);
    expect(dry.out.join('\n')).toMatch(/would move/);
    expect(dry.out.join('\n')).toMatch(/dry-run; files were not moved|File moves were a dry-run/);
    expect(dry.out.join('\n')).toMatch(/id_pattern|id_mismatch|unknown_type|unknown_feature/);
    expect(fs.existsSync(path.join(catalog, 'functions'))).toBe(true);

    const run = io();
    expect(await runCli(['migrate'], run.io)).toBe(1);
    const text = run.out.join('\n');
    expect(text).toContain('moved');
    expect(text).toMatch(/File moves succeeded/);
    expect(text).toMatch(/id_pattern/);
    expect(text).toMatch(/hint:/);
    expect(text).toMatch(/unknown_feature|unknown_type|id_mismatch/);
    expect(fs.existsSync(path.join(catalog, 'features'))).toBe(true);
    expect(fs.existsSync(path.join(catalog, 'functions'))).toBe(false);
  });

  it('lint reports model errors with exit code 1, also for a bare catalog folder', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    const wf = path.join(root, project.components[0].catalog, 'workflows', 'orders.checkout.yml');
    fs.mkdirSync(path.dirname(wf), { recursive: true });
    fs.writeFileSync(wf, 'workflow: orders.checkout\nlifecycle: draft\nsteps:\n  - orders.order.create\n');

    const run = io();
    expect(await runCli(['lint'], run.io)).toBe(1);
    expect(run.out.join('\n')).toMatch(/unknown_feature[\s\S]*1 error/);

    const bare = io();
    expect(await runCli(['lint', '--catalog', path.join(root, project.components[0].catalog), '--json'], bare.io)).toBe(1);
    // --json: the issues for tools
    const report = JSON.parse(bare.out.join('\n')) as { errors: number; issues: { code: string }[] };
    expect(report.errors).toBeGreaterThan(0);
    expect(report.issues.map((i) => i.code)).toContain('unknown_feature');
    expect(JSON.parse(bare.out.join('\n')).errors).toBe(1);

    fs.unlinkSync(wf);
    expect(await runCli(['lint'], io().io)).toBe(0);
  });

  it('lint --warnings prints code_call_missing of a feature in links_check: auto (PRODUCTCREATOR-66, validation.code_links.compare A5)', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    // the checks are advisory by default (a warning is shown as info): strict shows the intended warning
    updateProject(root, { checks: { mode: 'strict' } });
    const card = (id: string, extra: string) => {
      const [ctx, entity, action] = id.split('.');
      const file = path.join(root, project.components[0].catalog, 'features', ctx, `${entity}.${action}.yml`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `id: ${id}\nname: ${id}\nbounded_context: ${ctx}\nentity: ${entity}\naction: ${action}\nowner: team\nlifecycle: draft\n${extra}`);
    };
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src/orders.ts'), "import { notify } from './notify';\nexport function createOrder() {\n  notify();\n}\n");
    fs.writeFileSync(path.join(root, 'src/notify.ts'), 'export function notify() {}\n');
    card('notify.mail.send', 'source_file: src/notify.ts\n');
    card('orders.order.create', 'source_file: src/orders.ts\nlinks_check: auto\n');

    const hidden = io();
    expect(await runCli(['lint'], hidden.io)).toBe(0);
    expect(hidden.out.join('\n')).not.toContain('code_call_missing');
    const run = io();
    expect(await runCli(['lint', '--warnings'], run.io)).toBe(0);
    expect(run.out.join('\n')).toMatch(/warn\s+code_call_missing\s+calls: The code calls notify\.mail\.send \(src\/orders\.ts:3\)/);

    // in agent (the default) nothing is compared
    card('orders.order.create', 'source_file: src/orders.ts\n');
    const agent = io();
    expect(await runCli(['lint', '--warnings'], agent.io)).toBe(0);
    expect(agent.out.join('\n')).not.toContain('code_call');
  });

  it('reports usage and missing projects', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    expect(await runCli(['bogus'], io().io)).toBe(2);
    expect(await runCli(['migrate', root], io().io)).toBe(2);
  });
});

describe('product-creator spec with a scope (PRODUCTCREATOR-38, spec.scope.select A4)', () => {
  function demo() {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo","private":true}');
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n  - web\n');
    fs.mkdirSync(path.join(root, 'svc'));
    fs.mkdirSync(path.join(root, 'web'));
    fs.writeFileSync(path.join(root, 'svc/package.json'), '{"name":"svc"}');
    fs.writeFileSync(path.join(root, 'web/package.json'), '{"name":"web"}');
    const project = openProject(root).project;
    const feature = (component: string, id: string, extra = '') => {
      const [bc, entity, action] = id.split('.');
      const file = path.join(root, project.components.find((c) => c.slug === component)!.catalog, 'features', bc, `${entity}.${action}.yml`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `id: ${id}\nname: ${entity} ${action}\nbounded_context: ${bc}\nentity: ${entity}\naction: ${action}\nowner: t\nlifecycle: approved\n${extra}`);
    };
    feature('svc', 'shop.order.create', 'tickets: [PC-1]\nscreens:\n  - { id: S1, title: Form, path: /f }\n');
    feature('web', 'web.page.show', 'calls: [shop.order.create]\n');
    return project;
  }
  const tree = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);

  it('writes a saved scope and a filter to their folders, the same filter in another order to the same folder, and nothing else changes', async () => {
    demo();
    const written = io();
    expect(await runCli(['spec', '--no-screens'], written.io)).toBe(0);
    const whole = fs.readFileSync(path.join(root, 'docs/spec/en/spec.md'), 'utf8');
    fs.writeFileSync(path.join(root, 'docs/spec/screens-note.png'), 'x');
    const yamlFile = path.join(root, 'product-creator.yml');
    fs.appendFileSync(yamlFile, 'spec:\n  scopes:\n    - { id: web-part, name: Web part, components: [web] }\n');
    expect(await runCli(['spec', '--scope', 'web-part'], io().io)).toBe(0);
    expect(fs.existsSync(path.join(root, 'docs/spec/scopes/web-part/en/spec.md'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'docs/spec/en/spec.md'), 'utf8')).toBe(whole);
    const a = io();
    expect(await runCli(['spec', '--tickets', 'PC-1', '--component', 'svc,web'], a.io)).toBe(0);
    const b = io();
    expect(await runCli(['spec', '--component', 'web,svc', '--tickets', 'PC-1'], b.io)).toBe(0);
    const folders = tree(path.join(root, 'docs/spec/scopes')).filter((f) => f.startsWith('_') && !f.includes('/'));
    expect(folders).toEqual(['_component-svc+web_tickets-PC-1']);
    // the whole spec again keeps the scopes
    expect(await runCli(['spec', '--no-screens'], io().io)).toBe(0);
    expect(tree(path.join(root, 'docs/spec/scopes')).length).toBeGreaterThan(5);
    expect(fs.readFileSync(path.join(root, 'docs/spec/screens-note.png'), 'utf8')).toBe('x');
  });

  it('image paths work from the scope folder and no capture command runs', async () => {
    const project = demo();
    fs.writeFileSync(path.join(root, 'captured.txt'), '');
    const yamlFile = path.join(root, 'product-creator.yml');
    fs.appendFileSync(yamlFile, `screenshots:\n  capture: { command: "node -e \\"require('fs').writeFileSync('ran.txt','1')\\"" }\n`);
    fs.mkdirSync(path.join(root, 'docs/spec/screens/shop.order.create'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/spec/screens/shop.order.create/S1.png'), 'png');
    expect(project.components.length).toBe(2);
    const run = io();
    expect(await runCli(['spec', '--feature', 'shop.order.create'], run.io)).toBe(0);
    expect(fs.existsSync(path.join(root, 'ran.txt'))).toBe(false);
    const md = fs.readFileSync(path.join(root, 'docs/spec/scopes/_feature-shop-order-create/en/spec.md'), 'utf8');
    expect(md).toContain('](../../../screens/shop.order.create/S1.png)');
    expect(path.resolve(root, 'docs/spec/scopes/_feature-shop-order-create/en', '../../../screens/shop.order.create/S1.png')).toBe(path.join(root, 'docs/spec/screens/shop.order.create/S1.png'));
  });

  it('--scope together with a filter exits with 2, as do an unknown scope, a missing value and an empty result', async () => {
    demo();
    const both = io();
    expect(await runCli(['spec', '--scope', 'x', '--component', 'svc'], both.io)).toBe(2);
    expect(both.out.join('\n')).toContain('--scope cannot be used together');
    expect(await runCli(['spec', '--scope', 'ghost'], io().io)).toBe(2);
    expect(await runCli(['spec', '--tickets'], io().io)).toBe(2);
    const empty = io();
    expect(await runCli(['spec', '--tickets', 'NOPE-1'], empty.io)).toBe(2);
    expect(empty.out.join('\n')).toContain('selects nothing');
    expect(fs.existsSync(path.join(root, 'docs/spec/scopes'))).toBe(false);
  });
});

describe('product-creator spec --check (PRODUCTCREATOR-38, spec.output.check A2)', () => {
  function demo(extraFeature = '') {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    const file = path.join(root, project.components[0].catalog, 'features', 'shop', 'order.create.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `id: shop.order.create\nname: Create\nbounded_context: shop\nentity: order\naction: create\nowner: t\nlifecycle: approved\n${extraFeature}`);
    return { project, file };
  }

  it('never written is 1, written is 0, a changed catalog is 1 again with the file and the update command; nothing is written by the check', async () => {
    const { file } = demo();
    const never = io();
    expect(await runCli(['spec', '--check'], never.io)).toBe(1);
    expect(never.out.join('\n')).toContain('missing    en/spec.md');
    expect(never.out.join('\n')).toContain('update it with: product-creator spec');
    expect(fs.existsSync(path.join(root, 'docs/spec/en'))).toBe(false);
    expect(await runCli(['spec', '--no-screens'], io().io)).toBe(0);
    const ok = io();
    expect(await runCli(['spec', '--check'], ok.io)).toBe(0);
    expect(ok.out.join('\n')).toContain('up to date');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: Create', 'name: Create an order'));
    const stale = io();
    expect(await runCli(['spec', '--check'], stale.io)).toBe(1);
    expect(stale.out.join('\n')).toMatch(/different {2}en\/spec\.md \(line \d+/);
    fs.writeFileSync(path.join(root, 'docs/spec/extra-notes.md'), 'mine');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: Create an order', 'name: Create'));
    expect(await runCli(['spec', '--check'], io().io)).toBe(0);
  });

  it('--strict also gives 1 for model errors; --check with --language, --scope or a filter is a usage error', async () => {
    demo('calls: [shop.order.missing]\n');
    await runCli(['spec', '--no-screens'], io().io);
    expect(await runCli(['spec', '--check'], io().io)).toBe(0);
    expect(await runCli(['spec', '--check', '--strict'], io().io)).toBe(1);
    for (const extra of [['--language', 'en'], ['--scope', 'x'], ['--component', 'a'], ['--tickets', 'T-1'], ['--lifecycle', 'draft'], ['--feature', 'shop.order.create']]) {
      const run = io();
      expect(await runCli(['spec', '--check', ...extra], run.io), extra.join(' ')).toBe(2);
      expect(run.out.join('\n')).toContain('--check cannot be used together');
    }
    const nowhere = io();
    expect(await runCli(['spec', '--check', path.join(root, 'nope')], nowhere.io)).toBe(2);
  });

  it('a capture command in the project is never run', async () => {
    demo();
    fs.appendFileSync(path.join(root, 'product-creator.yml'), `screenshots:\n  capture: { command: "node -e \\"require('fs').writeFileSync('ran.txt','1')\\"" }\n`);
    await runCli(['spec', '--no-screens'], io().io);
    await runCli(['spec', '--check'], io().io);
    await runCli(['spec', '--check', '--no-screens'], io().io);
    expect(fs.existsSync(path.join(root, 'ran.txt'))).toBe(false);
  });
});

describe('product-creator lint --tracker (PRODUCTCREATOR-40, validation.catalog.lint A3)', () => {
  /** A local fake YouTrack: it has PC-1 only; `urls` counts the requests it got */
  async function fakeTracker() {
    const urls: string[] = [];
    const server = http.createServer((req, res) => {
      urls.push(req.url ?? '');
      const keys = (new URL(req.url ?? '/', 'http://x').searchParams.get('query') ?? '').replace(/^issue ID:\s*/, '').split(',').map((k) => k.trim());
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(keys.filter((k) => k === 'PC-1').map((k) => ({ idReadable: k, resolved: null }))));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { urls, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
  }

  function demo(url: string) {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    updateProject(root, { tracker: { issueUrl: `${url}/issue/{id}`, kind: 'youtrack', url, token_env: 'PC_TEST_TOKEN' } });
    const file = path.join(root, project.components[0].catalog, 'features', 'orders', 'order.create.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'id: orders.order.create\nname: Create order\nbounded_context: orders\nentity: order\naction: create\nowner: team\nlifecycle: implemented\ntickets:\n  - PC-1\n  - PC-2\n');
  }
  const withTracker = (extra: Record<string, string> = { PC_TEST_TOKEN: 'secret-for-the-test' }) => ({ env: extra as NodeJS.ProcessEnv, dataDir: path.join(root, 'appdata') });

  it('without --tracker no request is made; with it a missing key is unknown_ticket', async () => {
    const fake = await fakeTracker();
    try {
      demo(fake.url);
      const plain = io();
      let fetched = 0;
      expect(await runCli(['lint', '--info'], { ...plain.io, ...withTracker(), fetch: (async () => { fetched++; throw new Error('network'); }) as unknown as typeof fetch })).toBe(0);
      expect(fake.urls).toEqual([]);
      expect(fetched).toBe(0);
      expect(plain.out.join('\n')).not.toContain('unknown_ticket');

      const run = io();
      expect(await runCli(['lint', '--tracker'], { ...run.io, ...withTracker() })).toBe(0);
      expect(fake.urls).toHaveLength(1);
      const text = run.out.join('\n');
      expect(text).toMatch(/warn\s+unknown_ticket\s+tickets\[1\]: The ticket PC-2 is not in the tracker/);
      expect(text).not.toContain('PC-1 is not');
      expect(text).not.toContain('secret-for-the-test');
    } finally {
      await fake.close();
    }
  });

  it('with the tracker down the only tracker issue is tracker_unavailable with the reason', async () => {
    const fake = await fakeTracker();
    const url = fake.url;
    await fake.close();
    demo(url);
    const run = io();
    expect(await runCli(['lint', '--tracker', '--json'], { ...run.io, ...withTracker() })).toBe(0);
    const report = JSON.parse(run.out.join('\n')) as { issues: { code: string; message: string }[] };
    const tracker = report.issues.filter((i) => ['unknown_ticket', 'ticket_resolved', 'tracker_unavailable'].includes(i.code));
    expect(tracker.map((i) => i.code)).toEqual(['tracker_unavailable']);
    expect(tracker[0].message).toContain('tracker unreachable');
    expect(run.out.join('\n')).not.toContain('secret-for-the-test');
  });
});

describe('product-creator skill (PRODUCTCREATOR-61, mcp.skill.serve A4)', () => {
  it('writes SKILL.md with frontmatter, equal to the skill the MCP server serves', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-skill-'));
    const run = io();
    expect(await runCli(['skill', '--out', '.claude/skills/product-creator/SKILL.md'], { ...run.io, version: '9.9.9' })).toBe(0);
    const file = fs.readFileSync(path.join(root, '.claude/skills/product-creator/SKILL.md'), 'utf8');
    expect(file).toBe(skillFile('9.9.9'));
    expect(file).toMatch(/^---\nname: product-creator\n/);
    expect(file.endsWith(skillText('write'))).toBe(true);
    expect(await runCli(['skill', '--out'], io().io)).toBe(2);
  });
});

describe('product-creator init (PRODUCTCREATOR-67, project.repository.init)', () => {
  const write = (dir: string, rel: string, content: string | object) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content));
  };
  function workspace(dir: string) {
    write(dir, 'package.json', { name: 'shop', private: true });
    write(dir, 'pnpm-workspace.yaml', 'packages:\n  - api\n  - packages/*\n');
    write(dir, 'api/package.json', { name: '@shop/api', scripts: { 'openapi:generate': 'node gen.js' }, dependencies: { '@shop/shared': 'workspace:*' } });
    write(dir, 'api/prisma/schema.prisma', 'datasource db { provider = "postgresql" }\n');
    write(dir, 'packages/shared/package.json', { name: '@shop/shared' });
  }
  const tree = (dir: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else out[path.relative(dir, f)] = fs.readFileSync(f, 'utf8');
      }
    };
    walk(dir);
    return out;
  };
  const noIds = (t: Record<string, string>) =>
    Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>')]));
  const fresh = () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    return root;
  };

  it('writes the files the first open writes, apart from UUIDs; a folder without workspaces gets one service (A1)', async () => {
    const dir = fresh();
    const repo = path.join(dir, 'repo');
    const copy = path.join(dir, 'copy');
    workspace(repo);
    workspace(copy);
    const run = io();
    expect(await runCli(['init', repo], run.io)).toBe(0);
    openProject(copy);
    expect(Object.keys(tree(repo)).some((f) => f.endsWith('service.pc.yml'))).toBe(true);
    expect(noIds(tree(repo))).toEqual(noIds(tree(copy)));
    const text = fs.readFileSync(path.join(repo, 'docs/product/api/service.pc.yml'), 'utf8');
    expect(text).toContain('prisma/schema.prisma');
    expect(text).toContain('pnpm run openapi:generate');
    expect(fs.existsSync(path.join(repo, 'docs/product/packages/shared/library.pc.yml'))).toBe(true);
    expect(run.out.join('\n')).toMatch(/service +api/);

    const single = path.join(dir, 'single');
    write(single, 'package.json', { name: 'solo' });
    expect(await runCli(['init'], { ...io().io, cwd: single })).toBe(0);
    expect(openProject(single).project.components.map((c) => c.kind)).toEqual(['service']);
    expect(openProject(single).origin).toBe('read');
  });

  it('takes the options; invalid ones and --dry-run leave the folder unchanged (A2)', async () => {
    const dir = fresh();
    const repo = path.join(dir, 'repo');
    workspace(repo);
    const before = tree(repo);
    for (const bad of [['--slug', 'Bad Slug'], ['--issue-url', 'https://t.example/issue/1'], ['--catalog-root', '../x']]) {
      const run = io();
      expect(await runCli(['init', repo, ...bad], run.io)).toBe(1);
      expect(run.out.join('\n')).toContain('init:');
      expect(tree(repo)).toEqual(before);
    }
    const dry = io();
    expect(await runCli(['init', repo, '--dry-run'], dry.io)).toBe(0);
    const listed = dry.out.join('\n');
    expect(listed).toContain('Would write');
    expect(listed).toContain('product-creator.yml');
    expect(listed).toContain('docs/product/api/service.pc.yml');
    expect(listed).toMatch(/library +packages-shared/);
    expect(tree(repo)).toEqual(before);

    expect(await runCli(['init', repo, '--name', 'My Shop', '--slug', 'my-shop', '--catalog-root', 'catalog', '--language', 'ru', '--language', 'en', '--issue-url', 'https://t.example/issue/{id}'], io().io)).toBe(0);
    const project = openProject(repo).project;
    expect(project).toMatchObject({ name: 'My Shop', slug: 'my-shop', catalogRoot: 'catalog', languages: ['ru', 'en'], tracker: { issueUrl: 'https://t.example/issue/{id}' } });
    expect(fs.existsSync(path.join(repo, 'catalog/api/service.pc.yml'))).toBe(true);
    expect(fs.existsSync(path.join(repo, 'docs/product'))).toBe(false);
    expect(await runCli(['init', repo, '--slug'], io().io)).toBe(2);
  });

  it('refuses an existing project, a missing folder, the home directory and the filesystem root (A3)', async () => {
    const dir = fresh();
    const repo = path.join(dir, 'repo');
    workspace(repo);
    expect(await runCli(['init', repo], io().io)).toBe(0);
    const after = tree(repo);
    const again = io();
    expect(await runCli(['init', repo], again.io)).toBe(1);
    expect(again.out.join('\n')).toContain('already has product-creator.yml');
    expect(tree(repo)).toEqual(after);

    const missing = io();
    expect(await runCli(['init', path.join(dir, 'nope')], missing.io)).toBe(1);
    expect(missing.out.join('\n')).toContain('Folder not found');
    expect(fs.existsSync(path.join(dir, 'nope'))).toBe(false);

    const home = path.join(dir, 'home');
    write(home, 'package.json', { name: 'h' });
    const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    try {
      expect(await runCli(['init', home], io().io)).toBe(1);
      expect(fs.existsSync(path.join(home, PROJECT_FILE))).toBe(false);
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    const top = path.parse(dir).root;
    const rootRun = io();
    expect(await runCli(['init', top], rootRun.io)).toBe(1);
    expect(fs.existsSync(path.join(top, PROJECT_FILE))).toBe(false);
  });

  it('lint exits with 0 and spec --no-screens writes the spec after init; the usage and the skill name init (A4)', async () => {
    const dir = fresh();
    const repo = path.join(dir, 'repo');
    workspace(repo);
    expect(await runCli(['init', repo], io().io)).toBe(0);
    expect(await runCli(['lint', repo], io().io)).toBe(0);
    expect(await runCli(['spec', repo, '--no-screens'], io().io)).toBe(0);
    expect(fs.existsSync(path.join(repo, 'docs/spec/en/spec.md'))).toBe(true);
    const usage = io();
    expect(await runCli(['nothing'], usage.io)).toBe(2);
    expect(usage.out.join('\n')).toContain('product-creator init');
    expect(skillFile('1.0.0')).toContain('product-creator init');
    expect(fs.readFileSync(path.join(__dirname, '../../bin/product-creator.mjs'), 'utf8')).toContain("'init'");
  });
});

describe('subcommand --help and unknown options (PRODUCTCREATOR-79)', () => {
  const outside = () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-help-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  };

  it('prints help and exits 0 for every subcommand outside a project; unknown flags exit 2 without writing', async () => {
    outside();
    for (const cmd of ['init', 'migrate', 'lint', 'spec', 'skill'] as const) {
      const help = io();
      expect(await runCli([cmd, '--help'], help.io), cmd).toBe(0);
      expect(help.out.join('\n')).toMatch(new RegExp(`Usage: product-creator ${cmd}`));
      const h = io();
      expect(await runCli([cmd, '-h'], h.io), `${cmd} -h`).toBe(0);
      const bad = io();
      expect(await runCli([cmd, '--not-a-real-flag'], bad.io), `${cmd} unknown`).toBe(2);
      expect(bad.out.join('\n')).toContain('Unknown option --not-a-real-flag');
      expect(bad.out.join('\n')).toMatch(new RegExp(`Usage: product-creator ${cmd}`));
    }
    expect(fs.existsSync(path.join(root, PROJECT_FILE))).toBe(false);
    expect(fs.existsSync(path.join(root, 'docs'))).toBe(false);
  });

  it('inside a project, spec/migrate/lint --help do not run the command; unknown flags exit 2', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-help-in-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    const feature = path.join(root, project.components[0].catalog, 'features', 'shop', 'order.create.yml');
    fs.mkdirSync(path.dirname(feature), { recursive: true });
    fs.writeFileSync(feature, 'id: shop.order.create\nname: Create\nbounded_context: shop\nentity: order\naction: create\nowner: t\nlifecycle: approved\n');
    expect(await runCli(['spec', '--no-screens'], io().io)).toBe(0);
    const before = fs.readFileSync(path.join(root, 'docs/spec/en/spec.md'), 'utf8');
    const mtime = fs.statSync(path.join(root, 'docs/spec/en/spec.md')).mtimeMs;

    for (const cmd of ['spec', 'migrate', 'lint'] as const) {
      const help = io();
      expect(await runCli([cmd, '--help'], help.io), cmd).toBe(0);
      expect(help.out.join('\n')).toMatch(new RegExp(`Usage: product-creator ${cmd}`));
      expect(help.out.join('\n')).not.toMatch(/up to date|moved |error\(s\)/);
    }
    expect(fs.readFileSync(path.join(root, 'docs/spec/en/spec.md'), 'utf8')).toBe(before);
    expect(fs.statSync(path.join(root, 'docs/spec/en/spec.md')).mtimeMs).toBe(mtime);

    const unknown = io();
    expect(await runCli(['spec', '--nope'], unknown.io)).toBe(2);
    expect(unknown.out.join('\n')).toContain('Unknown option --nope');
    expect(fs.readFileSync(path.join(root, 'docs/spec/en/spec.md'), 'utf8')).toBe(before);
  });
});

describe('spec --check --fail-untranslated (PRODUCTCREATOR-79)', () => {
  it('default --check exits 0 with untranslated strings; --fail-untranslated exits 1; fully translated exits 0', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cli-untranslated-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}');
    const project = openProject(root).project;
    updateProject(root, { languages: ['en', 'ru'] });
    const file = path.join(root, project.components[0].catalog, 'features', 'shop', 'order.create.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      'id: shop.order.create\nname: Create order\nbounded_context: shop\nentity: order\naction: create\nowner: t\nlifecycle: approved\ndescription: Makes an order\n'
    );
    expect(await runCli(['spec', '--no-screens'], io().io)).toBe(0);

    const plain = io();
    expect(await runCli(['spec', '--check'], plain.io)).toBe(0);
    expect(plain.out.join('\n')).toContain('up to date');

    const fail = io();
    expect(await runCli(['spec', '--check', '--fail-untranslated'], fail.io)).toBe(1);
    expect(fail.out.join('\n')).toMatch(/untranslated/);

    // translate the feature texts so nothing remains untranslated
    fs.writeFileSync(
      file,
      'id: shop.order.create\nname: Create order\nbounded_context: shop\nentity: order\naction: create\nowner: t\nlifecycle: approved\ndescription: Makes an order\n' +
        'i18n:\n  ru:\n    name: Создать заказ\n    description: Создаёт заказ\n'
    );
    expect(await runCli(['spec', '--no-screens'], io().io)).toBe(0);
    const ok = io();
    expect(await runCli(['spec', '--check', '--fail-untranslated'], ok.io)).toBe(0);
    expect(ok.out.join('\n')).toContain('up to date');
    expect(ok.out.join('\n')).not.toMatch(/untranslated text/);
  });
});
