import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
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

/**
 * On macOS the file system events of a new watcher can start up to about a second after chokidar's 'ready' when the
 * machine is busy: a file changed in that window gives no event at all. Wait before the first change.
 */
async function watching(storage: Awaited<ReturnType<typeof getStorage>>) {
  await storage.whenWatching();
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

async function load() {
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE } });
  return getStorage();
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-watcher-'));
  process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
  write('package.json', { name: 'demo', private: true });
  project = openProject(root).project;
  catalog = path.join(root, project.components[0].catalog);
});

afterEach(async () => {
  await resetStorage();
  fs.rmSync(root, { recursive: true, force: true });
});

/**
 * File watcher (PRODUCTCREATOR-58): these tests wait for file system events, so they run as their own group
 * after the other tests (vitest.config.ts, sequence.groupOrder): under the load of parallel test files events
 * came too late.
 */
describe('file watcher', () => {
  it('reports an id defined in functions/ and features/, and recovers when one is removed', async () => {
    const cat = project.components[0].catalog;
    write(path.join(cat, 'functions/orders/order.create.yml'), card('orders.order.create', 'Old'));
    write(path.join(cat, 'features/orders/order.create.yml'), card('orders.order.create', 'New'));
    const storage = await load();
    const dup = validateModel(storage.modelSnapshot()).filter((i) => i.code === 'duplicate_id');
    expect(dup).toHaveLength(1);
    expect(dup[0].message).toContain('2 files');

    const legacy = path.join(catalog, 'functions/orders/order.create.yml');
    await watching(storage);
    fs.unlinkSync(legacy);
    // the file watcher drops the removed file and re-reads the remaining one
    await vi.waitFor(() => expect(validateModel(storage.modelSnapshot()).filter((i) => i.code === 'duplicate_id')).toHaveLength(0), { timeout: 15000 });
    expect(storage.getFeatureById('orders.order.create')?.name).toBe('New');
  }, 20000);

  it('picks up files written outside the app, also in a features/ folder created later', async () => {
    write(path.join(project.components[0].catalog, 'functions/orders/order.create.yml'), card('orders.order.create'));
    const storage = await load();
    await watching(storage);
    write(path.join(project.components[0].catalog, 'features/orders/order.pay.yml'), card('orders.order.pay'));
    write(path.join(project.components[0].catalog, 'notes/readme.yml'), card('orders.order.noise'));
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.pay')).not.toBeNull(), { timeout: 15000 });
    expect(storage.getFeatureById('orders.order.noise')).toBeNull();
  }, 20000);

  it('reads a component folder again after it was moved away and back, deleted and created again', async () => {
    const cat = project.components[0].catalog;
    write(path.join(cat, 'features/orders/order.create.yml'), card('orders.order.create'));
    const storage = await load();
    await watching(storage);

    const away = path.join(root, 'moved-away');
    fs.renameSync(catalog, away);
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.create')).toBeNull(), { timeout: 15000 });
    fs.renameSync(away, catalog);
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.create')).not.toBeNull(), { timeout: 15000 });
    write(path.join(cat, 'changes/PC-1.yml'), 'id: PC-1\nname: Later\nlifecycle: draft\nentries: []\n');
    write(path.join(cat, 'features/orders/order.pay.yml'), card('orders.order.pay'));
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.pay')).not.toBeNull(), { timeout: 15000 });

    fs.rmSync(catalog, { recursive: true, force: true });
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.pay')).toBeNull(), { timeout: 15000 });
    write(path.join(cat, 'features/orders/order.ship.yml'), card('orders.order.ship'));
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.ship')).not.toBeNull(), { timeout: 15000 });
  }, 60000);

  it('picks up the catalog folder of a component that is created after the project was opened', async () => {
    fs.rmSync(catalog, { recursive: true, force: true });
    const storage = await load();
    await watching(storage);
    write(path.join(project.components[0].catalog, 'features/orders/order.create.yml'), card('orders.order.create'));
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.create')).not.toBeNull(), { timeout: 15000 });
  }, 30000);

  it('reads nothing from node_modules, .git, build output or non-YAML files, and does not walk into them', async () => {
    const cat = project.components[0].catalog;
    write('node_modules/pkg/features/x.yml', card('orders.order.noise1'));
    write('.git/features/x.yml', card('orders.order.noise2'));
    write('out/features/x.yml', card('orders.order.noise3'));
    write(path.join(cat, 'features/orders/order.ts'), 'export {}');
    const storage = await load();
    const watcher = (storage as unknown as { watcher: import('chokidar').FSWatcher }).watcher;
    const seen: string[] = [];
    watcher.on('all', (_event, file) => seen.push(file));
    await watching(storage);
    write('node_modules/pkg/features/y.yml', card('orders.order.noise1'));
    write('.git/features/y.yml', card('orders.order.noise2'));
    write('out/features/y.yml', card('orders.order.noise3'));
    write(path.join(cat, 'features/orders/other.ts'), 'export {}');
    write(path.join(cat, 'features/orders/order.keep.yml'), card('orders.order.keep'));
    await vi.waitFor(() => expect(storage.getFeatureById('orders.order.keep')).not.toBeNull(), { timeout: 15000 });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(seen.filter((f) => /\.ts$|node_modules|\.git|[\\/]out[\\/]/.test(f.slice(root.length)))).toEqual([]);
    for (const id of ['noise1', 'noise2', 'noise3']) expect(storage.getFeatureById(`orders.order.${id}`)).toBeNull();
    const listed = Object.entries(watcher.getWatched()).flatMap(([dir, names]) => [dir, ...names.map((n) => path.join(dir, n))]);
    expect(listed.filter((p) => /[\\/](node_modules|\.git)([\\/]|$)/.test(p.slice(root.length)))).toEqual([]);
  }, 30000);
});
