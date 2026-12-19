import { lazy, type ReactElement } from 'react';
import { matchPath, Navigate, useLocation, useParams } from 'react-router-dom';
import type { MessageKey } from '@/i18n';
// pages load on first use: the table (crumbs, screen state) is read without them, e.g. by routes.test.ts
const Home = lazy(() => import('@/pages/home'));
const Features = lazy(() => import('@/pages/features'));
const FeatureView = lazy(() => import('@/pages/features-id'));
const NewFeature = lazy(() => import('@/pages/features-new'));
const BusinessObjects = lazy(() => import('@/pages/business-objects'));
const NewBusinessObject = lazy(() => import('@/pages/business-objects-new'));
const Workflows = lazy(() => import('@/pages/workflows'));
const WorkflowView = lazy(() => import('@/pages/workflows-id'));
const Streams = lazy(() => import('@/pages/streams'));
const StreamView = lazy(() => import('@/pages/streams-id'));
const Changes = lazy(() => import('@/pages/changes'));
const ChangeView = lazy(() => import('@/pages/changes-id'));
const Graph = lazy(() => import('@/pages/graph'));
const Matrix = lazy(() => import('@/pages/matrix'));
const Doc = lazy(() => import('@/pages/doc'));
const Projects = lazy(() => import('@/pages/projects'));
const GoalsPage = lazy(() => import('@/pages/goals'));
const GoalView = lazy(() => import('@/pages/goals-id'));
const WorkspacePage = lazy(() => import('@/pages/workspace'));
const InterfacesPage = lazy(() => import('@/pages/interfaces'));
const SettingsPage = lazy(() => import('@/pages/settings'));
const ProblemsPage = lazy(() => import('@/pages/problems'));

/** A crumb of the page table: a fixed text (a link when `to` is set), or the entry the page shows */
export type CrumbSpec = { label: MessageKey; to?: string } | { entry: EntryKind };
/** Entries a page can show: their name (and, for a feature, its bounded context) end the crumbs */
export type EntryKind = 'feature' | 'workflow' | 'stream' | 'change' | 'goal';

/**
 * The pages of the app in one table (PRODUCTCREATOR-45, item 8): the router (main.tsx), the main menu, the
 * Presentation menu and the app-aware paths of the header (which keep the chosen app when it changes) all read
 * it, so a page cannot be in the menu without a route or be sent to / by a forgotten whitelist. The breadcrumbs
 * and the saved screen state (PRODUCTCREATOR-50) come from it too: `crumbs` is required, so a new page cannot be
 * left without them.
 */
export interface Page {
  path: string;
  element: ReactElement;
  /** Breadcrumbs from the menu section to the page (app.page.navigate); empty only for a redirect */
  crumbs: readonly CrumbSpec[];
  /** Old route that only redirects (no crumbs, no screen) */
  redirect?: true;
  /**
   * Query parameters that are the saved view of this screen (app.screen_state.restore): filters, search,
   * sorting, tabs, the chosen component (`app`). The screen key is `path`.
   */
  state?: readonly string[];
  /** In a menu of the header, with this label, in table order */
  menu?: { at: 'main' | 'presentation'; label: MessageKey };
  /** The page keeps the chosen app (?app=) when the app changes; every menu page does */
  appAware?: boolean;
}

// Old routes of features (named "functions" before PRODUCTCREATOR-28), kept as redirects
function LegacyFunctions() {
  return <Navigate to={`/features${useLocation().search}`} replace />;
}
function LegacyFunction() {
  const { id = '' } = useParams();
  return <Navigate to={`/features/${encodeURIComponent(id)}${useLocation().search}`} replace />;
}

const HOME: CrumbSpec = { label: 'nav.home', to: '/' };
const OBJECTS: CrumbSpec = { label: 'nav.objects', to: '/business-objects' };
const WORKFLOWS: CrumbSpec = { label: 'nav.workflows', to: '/workflows' };
const FEATURES: CrumbSpec = { label: 'nav.features', to: '/features' };
const STREAMS: CrumbSpec = { label: 'nav.streams', to: '/streams' };
const CHANGES: CrumbSpec = { label: 'nav.changes', to: '/changes' };
const GOALS: CrumbSpec = { label: 'nav.goals', to: '/goals' };
const LIST_STATE = ['app', 'q', 'sort'] as const;
const ENTRY_STATE = ['lang'] as const;

export const PAGES: readonly Page[] = [
  { path: '/', element: <Home />, appAware: true, crumbs: [HOME] },
  { path: '/business-objects', element: <BusinessObjects />, menu: { at: 'main', label: 'nav.objects' }, crumbs: [OBJECTS], state: [...LIST_STATE, 'goal'] },
  { path: '/business-objects/new', element: <NewBusinessObject />, crumbs: [OBJECTS, { label: 'nav.new' }] },
  { path: '/workflows', element: <Workflows />, menu: { at: 'main', label: 'nav.workflows' }, crumbs: [WORKFLOWS], state: LIST_STATE },
  { path: '/workflows/:id', element: <WorkflowView />, crumbs: [WORKFLOWS, { entry: 'workflow' }], state: ENTRY_STATE },
  { path: '/features', element: <Features />, menu: { at: 'main', label: 'nav.features' }, crumbs: [FEATURES], state: ['app', 'q', 'context', 'owner', 'lifecycle', 'goal', 'sort'] },
  { path: '/features/new', element: <NewFeature />, crumbs: [FEATURES, { label: 'nav.new' }] },
  { path: '/features/:id', element: <FeatureView />, crumbs: [FEATURES, { entry: 'feature' }], state: ENTRY_STATE },
  { path: '/streams', element: <Streams />, menu: { at: 'main', label: 'nav.streams' }, crumbs: [STREAMS], state: LIST_STATE },
  { path: '/streams/:id', element: <StreamView />, crumbs: [STREAMS, { entry: 'stream' }], state: ENTRY_STATE },
  { path: '/changes', element: <Changes />, menu: { at: 'main', label: 'nav.changes' }, crumbs: [CHANGES], state: [...LIST_STATE, 'status'] },
  { path: '/changes/:id', element: <ChangeView />, crumbs: [CHANGES, { entry: 'change' }] },
  { path: '/goals', element: <GoalsPage />, menu: { at: 'main', label: 'nav.goals' }, crumbs: [GOALS], state: ['app'] },
  { path: '/goals/:id', element: <GoalView />, crumbs: [GOALS, { entry: 'goal' }] },
  { path: '/interfaces', element: <InterfacesPage />, menu: { at: 'main', label: 'nav.interfaces' }, crumbs: [{ label: 'nav.interfaces', to: '/interfaces' }], state: ['app'] },
  { path: '/problems', element: <ProblemsPage />, menu: { at: 'main', label: 'nav.problems' }, crumbs: [{ label: 'nav.problems', to: '/problems' }], state: ['app', 'level', 'design', 'translations'] },
  {
    path: '/graph',
    element: <Graph />,
    menu: { at: 'presentation', label: 'nav.graph' },
    crumbs: [{ label: 'nav.graph', to: '/graph' }],
    state: ['app', 'mode', 'context', 'lifecycle', 'stream', 'focus', 'expand', 'group', 'view', 'sort', 'dir'],
  },
  { path: '/matrix', element: <Matrix />, menu: { at: 'presentation', label: 'nav.matrix' }, crumbs: [{ label: 'nav.matrix', to: '/matrix' }], state: ['app', 'context'] },
  { path: '/doc', element: <Doc />, menu: { at: 'presentation', label: 'nav.doc' }, crumbs: [{ label: 'nav.doc', to: '/doc' }] },
  { path: '/projects', element: <Projects />, crumbs: [{ label: 'nav.projects', to: '/projects' }] },
  { path: '/workspace', element: <WorkspacePage />, crumbs: [{ label: 'nav.workspace', to: '/workspace' }] },
  { path: '/settings', element: <SettingsPage />, crumbs: [{ label: 'nav.settings', to: '/settings' }] },
  { path: '/functions', element: <LegacyFunctions />, crumbs: [], redirect: true },
  { path: '/f/:id', element: <LegacyFunction />, crumbs: [], redirect: true },
  { path: '/new', element: <Navigate to="/features/new" replace />, crumbs: [], redirect: true },
  // the settings of documents were a page of their own before PRODUCTCREATOR-19 (documents-ui): now the Settings tab of Documents
  { path: '/documents', element: <Navigate to="/doc?tab=settings" replace />, crumbs: [], redirect: true },
  { path: '*', element: <Home />, crumbs: [HOME] },
];

export const menuPages = (at: 'main' | 'presentation') => PAGES.filter((p) => p.menu?.at === at);

/** Paths that keep the chosen app: the menu pages and the ones marked appAware */
export const APP_AWARE_PATHS: ReadonlySet<string> = new Set(PAGES.filter((p) => p.menu || p.appAware).map((p) => p.path));

/** The page of a location (table order, so `/features/new` wins over `/features/:id`) and its path parameters */
export function matchPage(pathname: string): { page: Page; params: Record<string, string | undefined> } {
  for (const page of PAGES) {
    if (page.path === '*') continue;
    const match = matchPath({ path: page.path, end: true }, pathname);
    if (match) return { page, params: match.params };
  }
  return { page: PAGES[PAGES.length - 1], params: {} };
}

/** What the crumbs know about the entry of the page */
export interface EntryInfo {
  name?: string;
  /** Bounded context of a feature */
  context?: string;
}

export interface Crumb {
  text: string;
  /** Link; every crumb but the last has one */
  to?: string;
}

/**
 * Crumbs of a page (app.page.navigate R1): the fixed crumbs of the table, then the entry: a feature adds its
 * bounded context (a link to the features of that context), then its name (the id while it loads). The last
 * crumb is the page itself and is not a link.
 */
export function buildCrumbs(page: Page, params: Record<string, string | undefined>, entry: EntryInfo | undefined, translate: (key: MessageKey) => string): Crumb[] {
  const crumbs: Crumb[] = [];
  for (const spec of page.crumbs) {
    if ('label' in spec) {
      crumbs.push({ text: translate(spec.label), to: spec.to });
      continue;
    }
    const id = params.id ?? '';
    if (spec.entry === 'feature' && entry?.context) crumbs.push({ text: entry.context, to: `/features?context=${encodeURIComponent(entry.context)}` });
    crumbs.push({ text: id === 'new' ? translate('nav.new') : entry?.name || id });
  }
  return crumbs.map((c, i) => (i === crumbs.length - 1 ? { text: c.text } : c));
}
