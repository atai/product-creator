import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStorage, resetStorage } from '@pc/core/storage';
import { openProject } from '@pc/core/project/model';
import { Workspace } from './workspace';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ws-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('workspace', () => {
  it('adds and removes projects and remembers them in the app data folder', () => {
    const a = path.join(dir, 'a');
    const b = path.join(dir, 'b');
    fs.mkdirSync(a);
    fs.mkdirSync(b);
    const state = path.join(dir, 'userData', 'workspace.json');
    const ws = new Workspace(state);
    expect(ws.add(a, b, a)).toBe(true);
    expect(ws.getRoots()).toEqual([a, b]);
    expect(ws.remove(a)).toBe(true);
    expect(ws.remove(a)).toBe(false);
    // the next launch (same user data folder) opens what was open
    expect(new Workspace(state).getRoots()).toEqual([b]);
    // folders that no longer exist are dropped
    fs.rmSync(b, { recursive: true });
    expect(new Workspace(state).getRoots()).toEqual([]);
  });

  it('reloads the project when product-creator.yml changes on disk (new system, new component with its catalog)', async () => {
    const root = path.join(dir, 'proj');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true }));
    const project = openProject(root).project;
    const ws = new Workspace(path.join(dir, 'userData', 'workspace.json'));
    ws.add(root);
    try {
      await ws.reload();
      await (await getStorage()).whenWatching();
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(ws.info().projects[0].project?.components.length).toBe(project.components.length);

      const file = path.join(root, 'product-creator.yml');
      fs.appendFileSync(file, '\nsystems:\n  - id: billing_system\n    name: Billing system\n');
      const catalog = path.join(root, project.catalogRoot, 'billing');
      fs.mkdirSync(path.join(catalog, 'features'), { recursive: true });
      fs.writeFileSync(path.join(catalog, 'service.pc.yml'), 'id: 7f9c0a64-2a1b-4c43-9d55-0f0e3b1a9c11\nslug: billing\nname: Billing\npath: billing\n');
      fs.writeFileSync(
        path.join(catalog, 'features/bill.create.yml'),
        'id: billing.bill.create\nname: Create bill\nbounded_context: billing\nentity: bill\naction: create\nowner: team\nlifecycle: implemented\n'
      );
      await vi.waitFor(() => expect(ws.info().projects[0].project?.components.map((c) => c.slug)).toContain('billing'), { timeout: 15000 });
      expect(ws.info().projects[0].project?.systems?.map((s) => s.id)).toContain('billing_system');
      await vi.waitFor(async () => expect((await getStorage()).getFeatureById('billing.bill.create')).not.toBeNull(), { timeout: 15000 });
    } finally {
      ws.dispose();
      await resetStorage();
    }
  }, 40000);
});
