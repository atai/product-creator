import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectModel } from '@pc/core/project/model';
import type { WorkspaceInfo } from '../../shared/ipc';
import { createCatalogRefresh, reloadNeeded, REFRESH_DELAY_MS, workspaceSignature } from '@/catalogRefresh';
import { loadChange, loadChanges } from '@/pages/changesData';

/**
 * Refresh of the screens on catalog writes (app.ui.refresh, PRODUCTCREATOR-91): the decision between refresh
 * and reload (A1), one refresh per burst of writes (A2), a subscriber that fetches again on the refresh event
 * and a reload when the set of projects or components changed (A3). The bridge is a fake that captures the
 * workspace-changed listener.
 */

const model = (componentIds: string[]): ProjectModel =>
  ({ components: componentIds.map((id) => ({ id })) }) as unknown as ProjectModel;

const info = (projects: string[][]): WorkspaceInfo => ({
  projects: projects.map((componentIds, i) => ({ root: `p${i}`, project: model(componentIds) })),
});

const fakeBridge = () => {
  let listener: ((info: WorkspaceInfo) => void) | null = null;
  return {
    stopped: 0,
    /** the workspace-changed event as the main process sends it */
    send(info: WorkspaceInfo) {
      listener?.(info);
    },
    onWorkspaceChanged(cb: (info: WorkspaceInfo) => void) {
      listener = cb;
      return () => {
        listener = null;
        this.stopped += 1;
      };
    },
  };
};

describe('the decision between refresh and reload (A1)', () => {
  it('the same projects with the same components refresh, in any order of the component ids', () => {
    expect(reloadNeeded(info([['a', 'b']]), info([['a', 'b']]))).toBe(false);
    expect(reloadNeeded(info([['a', 'b']]), info([['b', 'a']]))).toBe(false);
    expect(workspaceSignature(info([['a', 'b']]))).toBe(workspaceSignature(info([['b', 'a']])));
  });

  it('a project opened or closed reloads', () => {
    expect(reloadNeeded(info([['a']]), info([['a'], ['b']]))).toBe(true);
    expect(reloadNeeded(info([['a'], ['b']]), info([['a']]))).toBe(true);
  });

  it('a component added or removed reloads', () => {
    expect(reloadNeeded(info([['a']]), info([['a', 'b']]))).toBe(true);
    expect(reloadNeeded(info([['a', 'b']]), info([['a']]))).toBe(true);
  });

  it('content changes of a project or a component only refresh, and the first event of a window refreshes', () => {
    const before = info([['a']]);
    const renamed = { ...before, projects: [{ root: 'p0', project: { ...model(['a']), name: 'Renamed' } }] };
    expect(reloadNeeded(before, renamed)).toBe(false);
    expect(reloadNeeded(null, before)).toBe(false);
  });
});

describe('a burst of workspace-changed events (A2)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('three events with an unchanged workspace fire the refresh exactly once', () => {
    const bridge = fakeBridge();
    const reloads = vi.fn();
    const refreshes = vi.fn();
    const refresh = createCatalogRefresh({ onWorkspaceChanged: (cb) => bridge.onWorkspaceChanged(cb), reload: reloads });
    const stop = refresh.onRefresh(refreshes);
    bridge.send(info([['a']]));
    bridge.send(info([['a']]));
    bridge.send(info([['a']]));
    expect(refreshes).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REFRESH_DELAY_MS + 1);
    expect(refreshes).toHaveBeenCalledTimes(1);
    expect(reloads).not.toHaveBeenCalled();
    stop();
    bridge.send(info([['a']]));
    vi.advanceTimersByTime(REFRESH_DELAY_MS + 1);
    expect(refreshes).toHaveBeenCalledTimes(1);
    refresh.dispose();
  });

  it('a reload within a burst drops its pending refresh', () => {
    const bridge = fakeBridge();
    const reloads = vi.fn();
    const refreshes = vi.fn();
    const refresh = createCatalogRefresh({ onWorkspaceChanged: (cb) => bridge.onWorkspaceChanged(cb), reload: reloads });
    refresh.onRefresh(refreshes);
    bridge.send(info([['a']]));
    bridge.send(info([['a'], ['b']]));
    vi.advanceTimersByTime(REFRESH_DELAY_MS + 1);
    expect(reloads).toHaveBeenCalledTimes(1);
    expect(refreshes).not.toHaveBeenCalled();
    refresh.dispose();
  });
});

describe('a subscriber of the refresh event: the changes list (A3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, statusText: 'OK', json: async () => [] }))
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('fetches its data again on the refresh event, once per burst; a changed workspace reloads instead', async () => {
    const bridge = fakeBridge();
    const reloads = vi.fn();
    const refresh = createCatalogRefresh({ onWorkspaceChanged: (cb) => bridge.onWorkspaceChanged(cb), reload: reloads });
    // what ChangesPage wires (pages/changes.tsx): load on mount and on every refresh event
    const load = vi.fn(() => void loadChanges(''));
    load();
    refresh.onRefresh(load);
    expect(fetch).toHaveBeenCalledTimes(1);

    bridge.send(info([['a']]));
    bridge.send(info([['a']]));
    await vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS + 1);
    expect(load).toHaveBeenCalledTimes(2); // one refresh for the whole burst
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(reloads).not.toHaveBeenCalled();

    bridge.send(info([['a'], ['b']])); // a project opened: reload instead of refresh
    expect(reloads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS + 1);
    expect(load).toHaveBeenCalledTimes(2); // no refresh on top of the reload
    refresh.dispose();
  });

  it('a detail page (the change page) fetches its entry again on the refresh event, once per burst', async () => {
    const bridge = fakeBridge();
    const reloads = vi.fn();
    const refresh = createCatalogRefresh({ onWorkspaceChanged: (cb) => bridge.onWorkspaceChanged(cb), reload: reloads });
    // what ChangePage wires (pages/changes-id.tsx): load the entry on mount and on every refresh event
    const load = vi.fn(() => void loadChange('PRODUCTCREATOR-91'));
    load();
    refresh.onRefresh(load);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenLastCalledWith('/api/change?id=PRODUCTCREATOR-91');

    bridge.send(info([['a']]));
    await vi.advanceTimersByTimeAsync(REFRESH_DELAY_MS + 1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(reloads).not.toHaveBeenCalled();
    refresh.dispose();
  });
});
