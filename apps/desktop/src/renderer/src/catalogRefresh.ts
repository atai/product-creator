import { useEffect } from 'react';
import type { WorkspaceInfo } from '../../shared/ipc';

/**
 * Refresh of the screens on catalog writes (app.ui.refresh, PRODUCTCREATOR-91). The main process keeps sending
 * the workspace-changed event for every write (debounced there); this module decides per window what to do with
 * it (PRODUCTCREATOR-91 D1): the same open projects with the same components refresh — every subscribed screen
 * fetches its data again (D2), the screen keeps its scroll position, focus and unsubmitted input — while a
 * project opened or closed or a component added or removed reloads the window, as does a change of the
 * interface language (which the main process reloads itself). Writes that arrive as a burst fire the refresh
 * event once.
 */

/** How long the refresh of a burst of writes waits for the next one */
export const REFRESH_DELAY_MS = 150;

/**
 * The part of the workspace info the decision is made on (app.ui.refresh A1): the open projects in their order
 * and the component ids of each. Content changes of a project or a component are not in the signature — they
 * refresh, they do not reload.
 */
export function workspaceSignature(info: WorkspaceInfo): string {
  return info.projects.map((p) => `${p.root}#${(p.project?.components ?? []).map((c) => c.id).sort().join(',')}`).join('|');
}

/**
 * Reload instead of refresh (app.ui.refresh A1)? A pure function of the workspace info before and after the
 * event; `before` is null for the first event of a window (nothing is on the screen yet, a refresh is enough).
 */
export function reloadNeeded(before: WorkspaceInfo | null, after: WorkspaceInfo): boolean {
  return before !== null && workspaceSignature(before) !== workspaceSignature(after);
}

/** The refresh controller of one window: the decision above plus the coalesced refresh event */
export interface CatalogRefresh {
  /** Subscribe to the refresh event: fired at most once per burst of writes that changed no project or component */
  onRefresh(callback: () => void): () => void;
  /** Unsubscribe from the workspace-changed event and drop the subscribers and the pending refresh */
  dispose(): void;
}

/** The window-specific parts of the controller, injected so tests can use a fake bridge */
export interface CatalogRefreshDeps {
  onWorkspaceChanged(callback: (info: WorkspaceInfo) => void): () => void;
  reload(): void;
  /** Burst window; REFRESH_DELAY_MS unless a test shortens it */
  refreshDelayMs?: number;
}

export function createCatalogRefresh(deps: CatalogRefreshDeps): CatalogRefresh {
  const listeners = new Set<() => void>();
  let last: WorkspaceInfo | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = () => {
    for (const listener of [...listeners]) listener();
  };
  const schedule = () => {
    if (timer !== undefined) return; // a burst of writes fires the refresh once (app.ui.refresh R3)
    timer = setTimeout(() => {
      timer = undefined;
      fire();
    }, deps.refreshDelayMs ?? REFRESH_DELAY_MS);
  };
  const stop = deps.onWorkspaceChanged((info) => {
    const reload = reloadNeeded(last, info);
    last = info;
    if (reload) {
      clearTimeout(timer);
      timer = undefined;
      deps.reload();
      return;
    }
    schedule();
  });
  return {
    onRefresh(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    dispose() {
      stop();
      clearTimeout(timer);
      timer = undefined;
      listeners.clear();
      last = null;
    },
  };
}

let instance: CatalogRefresh | null = null;

/** The refresh controller of this window, bound to the window.pc bridge and window.location */
export function catalogRefresh(): CatalogRefresh {
  if (!instance) {
    instance = createCatalogRefresh({
      onWorkspaceChanged: (callback) => window.pc.onWorkspaceChanged(callback),
      reload: () => window.location.reload(),
    });
  }
  return instance;
}

/** Subscribe to the refresh event of catalog writes; the callback should be stable (useCallback) */
export function onCatalogRefresh(callback: () => void): () => void {
  return catalogRefresh().onRefresh(callback);
}

/** Subscribe for the lifetime of a screen: fetch its data again on every refresh event */
export function useOnCatalogRefresh(callback: () => void): void {
  useEffect(() => onCatalogRefresh(callback), [callback]);
}
