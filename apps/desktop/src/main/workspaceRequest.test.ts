import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workspace } from './workspace';
import { requestClose, requestOpen, type ConfirmDialog } from './workspaceRequest';

let dir: string;
let folder: string;
let ws: Workspace;
let changed: number;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-wsreq-'));
  folder = path.join(dir, 'proj');
  fs.mkdirSync(folder);
  ws = new Workspace(path.join(dir, 'userData', 'workspace.json'));
  changed = 0;
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

const deps = (confirm: (d: ConfirmDialog, signal: AbortSignal) => Promise<boolean>) => ({ workspace: ws, confirm, changed: async () => void changed++ });

describe('workspace requests of an agent (project.workspace.open A3)', () => {
  it('an agreement opens and closes the project', async () => {
    expect(await requestOpen(deps(async () => true), folder, 30)).toEqual({ outcome: 'opened', root: folder });
    expect(ws.getRoots()).toEqual([folder]);
    expect(await requestClose(deps(async () => true), folder, 'Proj', 30)).toEqual({ outcome: 'closed', root: folder });
    expect(ws.getRoots()).toEqual([]);
    expect(changed).toBe(2);
  });

  it('a refusal changes nothing and returns the outcome', async () => {
    expect((await requestOpen(deps(async () => false), folder, 30)).outcome).toBe('declined');
    expect(ws.getRoots()).toEqual([]);
    ws.add(folder);
    expect((await requestClose(deps(async () => false), folder, 'Proj', 30)).outcome).toBe('declined');
    expect(ws.getRoots()).toEqual([folder]);
    expect(changed).toBe(0);
  });

  it('no answer in time changes nothing and returns the timeout', async () => {
    vi.useFakeTimers();
    const never = () => new Promise<boolean>(() => undefined);
    const open = requestOpen(deps(never), folder, 30);
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await open).outcome).toBe('timeout');
    expect(ws.getRoots()).toEqual([]);
    ws.add(folder);
    const close = requestClose(deps(never), folder, 'Proj', 45);
    await vi.advanceTimersByTimeAsync(45_000);
    expect((await close).outcome).toBe('timeout');
    expect(ws.getRoots()).toEqual([folder]);
  });

  it('the dialog is closed by its signal after the timeout, and not after an answer', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const never = (_d: ConfirmDialog, signal: AbortSignal) => (signals.push(signal), new Promise<boolean>(() => undefined));
    const open = requestOpen(deps(never), folder, 45);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await open).outcome).toBe('timeout');
    expect(signals[0].aborted).toBe(true);
    const answered = (_d: ConfirmDialog, signal: AbortSignal) => (signals.push(signal), Promise.resolve(false));
    await requestOpen(deps(answered), folder, 30);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signals[1].aborted).toBe(false);
  });

  it('the open dialog names the folder and says whether files will be written; the close dialog says the files stay', async () => {
    const seen: ConfirmDialog[] = [];
    const record = async (d: ConfirmDialog) => (seen.push(d), false);
    await requestOpen(deps(record), folder, 30);
    expect(seen[0].message).toContain(folder);
    expect(seen[0].detail).toContain('will be written');
    fs.writeFileSync(path.join(folder, 'product-creator.yml'), 'name: x\n');
    await requestOpen(deps(record), folder, 30);
    expect(seen[1].detail).toContain('nothing is written');
    ws.add(folder);
    await requestClose(deps(record), folder, 'Proj', 30);
    expect(seen[2].message).toContain('Proj');
    expect(seen[2].detail).toContain('files of the project stay on disk');
  });

  it('a folder that does not exist, an open folder and a closed project need no dialog', async () => {
    const never = vi.fn(async () => true);
    expect((await requestOpen(deps(never), path.join(dir, 'missing'), 30)).outcome).toBe('error');
    ws.add(folder);
    expect((await requestOpen(deps(never), folder, 30)).outcome).toBe('unchanged');
    expect((await requestClose(deps(never), path.join(dir, 'other'), 'Other', 30)).outcome).toBe('unchanged');
    expect(never).not.toHaveBeenCalled();
  });
});
