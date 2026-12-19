/**
 * Saved state of the screens (PRODUCTCREATOR-50, app.screen_state.restore). The view settings of a screen are
 * the query parameters its page declares in the page table (`state`: filters, search, sorting, tabs, the chosen
 * scope — a component or a project) plus fields a page saves itself (the diagram viewport). They are kept by the main process in
 * screen-state.json of the app data folder, per set of open projects, and cached here: loaded once before the
 * first render, written back (debounced) on every change.
 *
 * - A screen opened without parameters of its own (only `?app=`, or none) gets its saved parameters;
 * - a link with parameters of its own (a crumb, a link from another page) wins and becomes the saved state;
 * - Reset view drops the saved state of the screen, Settings → Reset all screens of the open projects.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import type { ScreenStates, ScreenStateValue } from '../../shared/ipc';
import { matchPage } from '@/routes';
import { validScopes } from '@/scope';

let cache: ScreenStates = {};
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const WRITE_DELAY_MS = 300;

/** Load the saved screens of the open projects; a screen whose saved scope (a component or a project) no longer exists is reset (R5, app.scope.choose) */
export async function loadScreenStates(): Promise<void> {
  try {
    cache = await window.pc.screenState.get();
  } catch {
    cache = {};
  }
  const withApp = Object.entries(cache).filter(([, state]) => typeof state.app === 'string' && state.app);
  if (!withApp.length) return;
  try {
    const [appsRes, projectsRes] = await Promise.all([fetch('/api/apps'), fetch('/api/projects')]);
    const ids = validScopes(
      ((await appsRes.json()) as { apps?: { id: string }[] }).apps ?? [],
      ((await projectsRes.json()) as { projects?: { id: string }[] }).projects ?? []
    );
    for (const [screen, state] of withApp) if (!ids.has(String(state.app))) resetScreen(screen);
  } catch {
    /* the apps are unknown: keep the state, the page shows what it can */
  }
}

export const savedState = (screen: string): ScreenStateValue | undefined => cache[screen];

function persist(screen: string) {
  clearTimeout(pending.get(screen));
  pending.set(
    screen,
    setTimeout(() => {
      pending.delete(screen);
      void window.pc.screenState.set(screen, cache[screen] ?? null).catch(() => undefined);
    }, WRITE_DELAY_MS)
  );
}

/** Replace the state of a screen (`null` or empty: its defaults) */
export function saveScreen(screen: string, state: ScreenStateValue | null) {
  if (state && Object.keys(state).length) cache[screen] = state;
  else delete cache[screen];
  persist(screen);
}

/** Merge fields into the state of a screen (e.g. the diagram viewport); `null` removes a field */
export function patchScreen(screen: string, patch: Record<string, ScreenStateValue[string] | undefined>) {
  const next: ScreenStateValue = { ...(cache[screen] ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null) delete next[key];
    else next[key] = value;
  }
  saveScreen(screen, next);
}

/** Forget the state of one screen: it opens with its defaults */
export function resetScreen(screen: string) {
  clearTimeout(pending.get(screen));
  pending.delete(screen);
  delete cache[screen];
  void window.pc.screenState.reset(screen).catch(() => undefined);
}

/** Settings → Reset all screens of the open projects */
export async function resetAllScreens(): Promise<void> {
  for (const timer of pending.values()) clearTimeout(timer);
  pending.clear();
  cache = {};
  await window.pc.screenState.reset();
}

/** The saved parameters of a screen in its URL: the declared keys with a value */
export function paramsOf(search: URLSearchParams, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = search.get(key);
    if (value) out[key] = value;
  }
  return out;
}

/** New state of a screen from its URL: the URL parameters replace the saved ones, other saved fields stay */
export function stateFromUrl(saved: ScreenStateValue | undefined, search: URLSearchParams, keys: readonly string[]): ScreenStateValue {
  const kept: ScreenStateValue = {};
  for (const [key, value] of Object.entries(saved ?? {})) if (!keys.includes(key)) kept[key] = value;
  return { ...kept, ...paramsOf(search, keys) };
}

/**
 * Query to restore when a screen is opened, or `null` to keep the URL: a URL with parameters of its own (any but
 * `app`) is a link and wins; a URL with `app` (even empty: "all apps") keeps it.
 */
export function restoreSearch(search: URLSearchParams, saved: ScreenStateValue | undefined, keys: readonly string[]): URLSearchParams | null {
  if (!saved || [...search.keys()].some((key) => key !== 'app')) return null;
  const next = new URLSearchParams(search);
  for (const key of keys) {
    if (key === 'app' && search.has('app')) continue;
    const value = saved[key];
    if (typeof value === 'string' && value) next.set(key, value);
  }
  return next.toString() === search.toString() ? null : next;
}

/**
 * Keeps the URL of the screen and its saved state in step (mounted once inside the router): opening a screen
 * (a push: menu, link, crumb) restores its saved parameters; every URL of the screen is saved.
 */
export function ScreenStateSync() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  useEffect(() => {
    const { page } = matchPage(location.pathname);
    if (!page.state) return;
    const screen = page.path;
    const search = new URLSearchParams(location.search);
    // only a new visit restores: Back / Forward and a reload show the URL of their history entry
    if (navigationType === 'PUSH') {
      const next = restoreSearch(search, cache[screen], page.state);
      if (next) {
        navigate({ pathname: location.pathname, search: `?${next}` }, { replace: true });
        return;
      }
    }
    saveScreen(screen, stateFromUrl(cache[screen], search, page.state));
  }, [location, navigationType, navigate]);
  return null;
}

/**
 * Save the parameters a page is about to push for its own screen, so that the new URL is not taken for a visit
 * without parameters (e.g. the diagram going back to its default mode and filters).
 */
export function rememberSearch(pathname: string, search: URLSearchParams) {
  const { page } = matchPage(pathname);
  if (page.state) saveScreen(page.path, stateFromUrl(cache[page.path], search, page.state));
}

/**
 * The view parameters of a page in its URL with their defaults: `set` changes them in place (no new history
 * entry; the sync saves them). A value equal to its default, or empty, is left out of the URL.
 */
export function useScreenParams<K extends string>(defaults: Record<K, string>) {
  const [params, setParams] = useSearchParams();
  const values = useMemo(() => {
    const out = { ...defaults };
    for (const key of Object.keys(defaults) as K[]) out[key] = params.get(key) ?? defaults[key];
    return out;
    // the defaults are constants of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const set = useCallback(
    (patch: Partial<Record<K, string | null>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch) as [K, string | null | undefined][]) {
            if (!value || value === defaults[key]) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams]
  );
  return { values, set };
}

/** Reset view of the current screen: forget its state and show the defaults (the chosen component stays) */
export function useResetScreen() {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(() => {
    const { page } = matchPage(location.pathname);
    if (!page.state) return;
    resetScreen(page.path);
    const app = new URLSearchParams(location.search).get('app');
    navigate({ pathname: location.pathname, search: app ? `?app=${encodeURIComponent(app)}` : '' }, { replace: true, state: { screenReset: Date.now() } });
  }, [location, navigate]);
}
