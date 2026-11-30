import type { ReactElement } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import type { MessageKey } from '@/i18n';
import Home from '@/pages/home';
import Features from '@/pages/features';
import FeatureView from '@/pages/features-id';
import NewFeature from '@/pages/features-new';
import BusinessObjects from '@/pages/business-objects';
import NewBusinessObject from '@/pages/business-objects-new';
import Workflows from '@/pages/workflows';
import WorkflowView from '@/pages/workflows-id';
import Streams from '@/pages/streams';
import StreamView from '@/pages/streams-id';
import Changes from '@/pages/changes';
import ChangeView from '@/pages/changes-id';
import Graph from '@/pages/graph';
import Matrix from '@/pages/matrix';
import Doc from '@/pages/doc';
import Projects from '@/pages/projects';
import WorkspacePage from '@/pages/workspace';
import InterfacesPage from '@/pages/interfaces';
import SettingsPage from '@/pages/settings';
import ProblemsPage from '@/pages/problems';

/**
 * The pages of the app in one table (PRODUCTCREATOR-45, item 8): the router (main.tsx), the main menu, the
 * Presentation menu and the app-aware paths of the header (which keep the chosen app when it changes) all read
 * it, so a page cannot be in the menu without a route or be sent to / by a forgotten whitelist.
 */
export interface Page {
  path: string;
  element: ReactElement;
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

export const PAGES: readonly Page[] = [
  { path: '/', element: <Home />, appAware: true },
  { path: '/business-objects', element: <BusinessObjects />, menu: { at: 'main', label: 'nav.objects' } },
  { path: '/business-objects/new', element: <NewBusinessObject /> },
  { path: '/workflows', element: <Workflows />, menu: { at: 'main', label: 'nav.workflows' } },
  { path: '/workflows/:id', element: <WorkflowView /> },
  { path: '/features', element: <Features />, menu: { at: 'main', label: 'nav.features' } },
  { path: '/features/new', element: <NewFeature /> },
  { path: '/features/:id', element: <FeatureView /> },
  { path: '/streams', element: <Streams />, menu: { at: 'main', label: 'nav.streams' } },
  { path: '/streams/:id', element: <StreamView /> },
  { path: '/changes', element: <Changes />, menu: { at: 'main', label: 'nav.changes' } },
  { path: '/changes/:id', element: <ChangeView /> },
  { path: '/interfaces', element: <InterfacesPage />, menu: { at: 'main', label: 'nav.interfaces' } },
  { path: '/problems', element: <ProblemsPage />, menu: { at: 'main', label: 'nav.problems' } },
  { path: '/graph', element: <Graph />, menu: { at: 'presentation', label: 'nav.graph' } },
  { path: '/matrix', element: <Matrix />, menu: { at: 'presentation', label: 'nav.matrix' } },
  { path: '/doc', element: <Doc />, menu: { at: 'presentation', label: 'nav.doc' } },
  { path: '/projects', element: <Projects /> },
  { path: '/workspace', element: <WorkspacePage /> },
  { path: '/settings', element: <SettingsPage /> },
  { path: '/functions', element: <LegacyFunctions /> },
  { path: '/f/:id', element: <LegacyFunction /> },
  { path: '/new', element: <Navigate to="/features/new" replace /> },
  { path: '*', element: <Home /> },
];

export const menuPages = (at: 'main' | 'presentation') => PAGES.filter((p) => p.menu?.at === at);

/** Paths that keep the chosen app: the menu pages and the ones marked appAware */
export const APP_AWARE_PATHS: ReadonlySet<string> = new Set(PAGES.filter((p) => p.menu || p.appAware).map((p) => p.path));
