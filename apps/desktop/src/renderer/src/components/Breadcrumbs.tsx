import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { t } from '@/i18n';
import { buildCrumbs, matchPage, type EntryInfo, type EntryKind } from '@/routes';
import { useResetScreen } from '@/screenState';

/**
 * Navigation bar under the menu (PRODUCTCREATOR-50, app.page.navigate): Back / Forward through the visited pages,
 * the breadcrumbs of the page from the page table, and Reset view on a screen with saved state.
 *
 * History: the router keeps the index of the entry (`history.state.idx`); the highest index reached is kept in
 * sessionStorage. Both survive a reload of the window (a change of the open projects or of the language).
 */
const MAX_INDEX_KEY = 'pc.history.max';

const historyIndex = (): number => {
  const state = window.history.state as { idx?: unknown } | null;
  return typeof state?.idx === 'number' ? state.idx : 0;
};

function readMax(): number {
  try {
    return Number(sessionStorage.getItem(MAX_INDEX_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeMax(value: number) {
  try {
    sessionStorage.setItem(MAX_INDEX_KEY, String(value));
  } catch {
    /* no session storage: Forward is enabled only within this page load */
  }
}

const isMac = navigator.platform.toLowerCase().includes('mac');

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)));
}

/** Back / Forward state and the keyboard, mouse and OS triggers */
function useHistoryNavigation() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [position, setPosition] = useState({ index: historyIndex(), max: Math.max(readMax(), historyIndex()) });

  useEffect(() => {
    const index = historyIndex();
    // a new page drops the pages ahead of it; Back / Forward and a replace keep them
    const max = navigationType === 'PUSH' ? index : Math.max(readMax(), index);
    writeMax(max);
    setPosition({ index, max });
  }, [location, navigationType]);

  useEffect(() => {
    const go = (direction: 'back' | 'forward') => {
      const index = historyIndex();
      if (direction === 'back' && index > 0) navigate(-1);
      if (direction === 'forward' && index < readMax()) navigate(1);
    };
    const onKey = (e: KeyboardEvent) => {
      const command = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      // e.code: the bracket keys whatever the keyboard layout
      if (command && !e.altKey && !e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        e.preventDefault();
        go(e.code === 'BracketLeft' ? 'back' : 'forward');
      } else if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !isEditable(e.target)) {
        e.preventDefault();
        go(e.key === 'ArrowLeft' ? 'back' : 'forward');
      }
    };
    // the mouse back / forward buttons (3 / 4); on Windows / Linux they also come from the OS as app commands
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        go(e.button === 3 ? 'back' : 'forward');
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    const offOs = window.pc.onNavigate(go);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
      offOs();
    };
  }, [navigate]);

  const canBack = position.index > 0;
  const canForward = position.max > position.index;
  return { canBack, canForward, back: () => navigate(-1), forward: () => navigate(1) };
}

const ENTRY_URL: Record<Exclude<EntryKind, 'goal'>, string> = {
  feature: '/api/feature',
  workflow: '/api/workflow',
  stream: '/api/stream',
  change: '/api/change',
};

/** Name of the entry: a goal of the product comes from the open projects (first project wins), the others from the API */
async function entryInfo(kind: EntryKind, id: string, app?: string | null): Promise<EntryInfo | null> {
  if (kind === 'goal') {
    const info = await window.pc.workspace.get();
    const goal = info.projects.flatMap((p) => p.project?.goals ?? []).find((g) => g.id === id);
    return goal ? { name: goal.name } : null;
  }
  const r = await fetch(
    app
      ? `${ENTRY_URL[kind]}?id=${encodeURIComponent(id)}&app=${encodeURIComponent(app)}`
      : `${ENTRY_URL[kind]}?id=${encodeURIComponent(id)}`
  );
  const body = (r.ok ? await r.json() : null) as { name?: string; bounded_context?: string; change?: { name?: string } } | null;
  if (!body) return null;
  const data = kind === 'change' ? body.change : body;
  return { name: data?.name, context: kind === 'feature' ? body.bounded_context : undefined };
}

/** Name (and bounded context) of the entry the page shows */
function useEntry(kind: EntryKind | undefined, id: string | undefined, app?: string | null): EntryInfo | undefined {
  const [entry, setEntry] = useState<{ key: string; info: EntryInfo } | undefined>();
  const key = kind && id && id !== 'new' ? `${kind}:${id}:${app ?? ''}` : '';
  useEffect(() => {
    if (!kind || !key || !id) return;
    let live = true;
    entryInfo(kind, id, app)
      .then((info) => {
        if (live && info) setEntry({ key, info });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [kind, id, key, app]);
  return entry?.key === key ? entry.info : undefined;
}

const button = 'inline-flex h-7 w-7 items-center justify-center rounded border border-border-strong bg-surface text-fg-2 hover:bg-bg disabled:opacity-40 disabled:hover:bg-surface';

export default function Breadcrumbs() {
  const location = useLocation();
  const { canBack, canForward, back, forward } = useHistoryNavigation();
  const resetScreen = useResetScreen();
  const { page, params } = useMemo(() => matchPage(location.pathname), [location.pathname]);
  const entryKind = page.crumbs.map((c) => ('entry' in c ? c.entry : undefined)).find(Boolean);
  const app = new URLSearchParams(location.search).get('app');
  const entry = useEntry(entryKind, params.id, app);
  const crumbs = buildCrumbs(page, params, entry, t);
  // a crumb keeps the chosen component
  const withApp = (to: string) => (app ? `${to}${to.includes('?') ? '&' : '?'}app=${encodeURIComponent(app)}` : to);
  const shortcut = isMac ? '⌘' : 'Ctrl+';

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 sm:px-8 pb-2 text-sm" data-testid="nav-bar">
      <div className="flex items-center gap-1">
        <button type="button" className={button} onClick={back} disabled={!canBack} aria-label={t('nav.back')} title={`${t('nav.back')} (${shortcut}[)`} data-testid="nav-back">
          ←
        </button>
        <button type="button" className={button} onClick={forward} disabled={!canForward} aria-label={t('nav.forward')} title={`${t('nav.forward')} (${shortcut}])`} data-testid="nav-forward">
          →
        </button>
      </div>
      <nav aria-label={t('nav.breadcrumbs')} className="min-w-0 flex-1" data-testid="breadcrumbs">
        <ol className="flex flex-wrap items-center gap-1 text-fg-2">
          {crumbs.map((crumb, i) => (
            <li key={`${i}|${crumb.text}`} className="flex items-center gap-1 min-w-0">
              {i > 0 && <span className="text-meta" aria-hidden>›</span>}
              {crumb.to ? (
                <Link to={withApp(crumb.to)} className="text-accent-fg hover:underline truncate">
                  {crumb.text}
                </Link>
              ) : (
                <span className="font-medium text-fg truncate" aria-current="page">
                  {crumb.text}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {page.state && (
        <button type="button" onClick={resetScreen} className="rounded border border-border-strong bg-surface px-2 py-1 text-xs text-fg-2 hover:bg-bg" title={t('nav.resetViewTitle')} data-testid="reset-view">
          {t('nav.resetView')}
        </button>
      )}
    </div>
  );
}
