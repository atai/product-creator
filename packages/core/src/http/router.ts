// Generated route table: maps /api/* paths to framework-agnostic handlers (Web Request/Response).
// Used by apps/desktop (IPC). When adding a route: create routes/<path>/route.ts and register it here.

import * as r_apps__id_ from './routes/apps/[id]/route';
import * as r_apps__id__sync_code_actions from './routes/apps/[id]/sync-code/actions/route';
import * as r_apps__id__sync_code_execute from './routes/apps/[id]/sync-code/execute/route';
import * as r_apps__id__sync_code_start from './routes/apps/[id]/sync-code/start/route';
import * as r_apps__id__sync_code_status__syncId_ from './routes/apps/[id]/sync-code/status/[syncId]/route';
import * as r_apps__id__sync_schema_actions from './routes/apps/[id]/sync-schema/actions/route';
import * as r_apps__id__sync_schema_execute from './routes/apps/[id]/sync-schema/execute/route';
import * as r_apps__id__sync_schema from './routes/apps/[id]/sync-schema/route';
import * as r_apps__id__sync_schema_start from './routes/apps/[id]/sync-schema/start/route';
import * as r_apps__id__sync_schema_status__syncId_ from './routes/apps/[id]/sync-schema/status/[syncId]/route';
import * as r_apps from './routes/apps/route';
import * as r_apply_plan from './routes/apply-plan/route';
import * as r_spec from './routes/spec/route';
import * as r_documents from './routes/documents/route';
import * as r_screens from './routes/screens/route';
import * as r_business_objects from './routes/business-objects/route';
import * as r_card from './routes/card/route';
import * as r_card_root from './routes/card-root/route';
import * as r_graph from './routes/graph/route';
import * as r_diagram from './routes/diagram/route';
import * as r_changes from './routes/changes/route';
import * as r_change from './routes/change/route';
import * as r_change_lifecycle from './routes/change-lifecycle/route';
import * as r_entry_lifecycle from './routes/entry-lifecycle/route';
import * as r_work_package from './routes/work-package/route';
import * as r_implement_change from './routes/implement-change/route';
import * as r_index from './routes/index/route';
import * as r_interfaces from './routes/interfaces/route';
import * as r_projects__id_ from './routes/projects/[id]/route';
import * as r_projects from './routes/projects/route';
import * as r_roots from './routes/roots/route';
import * as r_save from './routes/save/route';
import * as r_save_business_object from './routes/save-business-object/route';
import * as r_save_stream from './routes/save-stream/route';
import * as r_save_workflow from './routes/save-workflow/route';
import * as r_stream from './routes/stream/route';
import * as r_streams from './routes/streams/route';
import * as r_tracker from './routes/tracker/route';
import * as r_tracker_check from './routes/tracker/check/route';
import * as r_tracker_connection from './routes/tracker/connection/route';
import * as r_tracker_token from './routes/tracker/token/route';
import * as r_validate from './routes/validate/route';
import * as r_validate_plan from './routes/validate-plan/route';
import * as r_validation from './routes/validation/route';
import * as r_impact from './routes/impact/route';
import * as r_spec_refs from './routes/spec-refs/route';
import * as r_links_review from './routes/links/route';
import * as r_duplicates from './routes/duplicates/route';
import * as r_workflow from './routes/workflow/route';
import * as r_workflows from './routes/workflows/route';
import * as r_workspace from './routes/workspace/route';
import * as r_usage from './routes/usage/route';
import * as r_matrix from './routes/matrix/route';
import * as r_translations from './routes/translations/route';
import * as r_acceptance from './routes/acceptance/route';

export type RouteHandler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response> | Response;
type RouteModule = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH', RouteHandler>>;

interface RouteEntry {
  pattern: string;
  regex: RegExp;
  keys: string[];
  module: RouteModule;
}

function compile(pattern: string, module: RouteModule): RouteEntry {
  const keys: string[] = [];
  const source = pattern
    .split('/')
    .map((segment) => {
      const m = /^\[(\w+)\]$/.exec(segment);
      if (m) {
        keys.push(m[1]);
        return '([^/]+)';
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { pattern, regex: new RegExp(`^/api/${source}/?$`), keys, module };
}

// Static routes first so that e.g. /api/apps is not shadowed by /api/apps/[id]
export const routes: RouteEntry[] = [
  compile('apps', r_apps as RouteModule),
  compile('business-objects', r_business_objects as RouteModule),
  compile('card', r_card as RouteModule),
  compile('card-root', r_card_root as RouteModule),
  // Feature names (PRODUCTCREATOR-28); index/card/save stay as the old names of the same handlers
  compile('features', r_index as RouteModule),
  compile('feature', r_card as RouteModule),
  compile('save-feature', r_save as RouteModule),
  compile('graph', r_graph as RouteModule),
  // diagram modes (PRODUCTCREATOR-51)
  compile('diagram', r_diagram as RouteModule),
  // changes of the catalog (PRODUCTCREATOR-44)
  compile('changes', r_changes as RouteModule),
  compile('change', r_change as RouteModule),
  compile('change-lifecycle', r_change_lifecycle as RouteModule),
  compile('entry-lifecycle', r_entry_lifecycle as RouteModule),
  compile('work-package', r_work_package as RouteModule),
  compile('implement-change', r_implement_change as RouteModule),
  compile('index', r_index as RouteModule),
  compile('interfaces', r_interfaces as RouteModule),
  compile('projects', r_projects as RouteModule),
  compile('roots', r_roots as RouteModule),
  compile('save', r_save as RouteModule),
  compile('save-business-object', r_save_business_object as RouteModule),
  compile('save-stream', r_save_stream as RouteModule),
  compile('save-workflow', r_save_workflow as RouteModule),
  compile('stream', r_stream as RouteModule),
  compile('streams', r_streams as RouteModule),
  compile('validate', r_validate as RouteModule),
  // model checks (PRODUCTCREATOR-29)
  compile('validate-plan', r_validate_plan as RouteModule),
  compile('apply-plan', r_apply_plan as RouteModule),
  compile('spec', r_spec as RouteModule),
  compile('documents', r_documents as RouteModule),
  compile('screens', r_screens as RouteModule),
  compile('validation', r_validation as RouteModule),
  // texts that are not translated (PRODUCTCREATOR-57)
  compile('translations', r_translations as RouteModule),
  // acceptance results of criteria (PRODUCTCREATOR-55)
  compile('acceptance', r_acceptance as RouteModule),
  // tickets in the issue tracker (PRODUCTCREATOR-40)
  compile('tracker', r_tracker as RouteModule),
  compile('tracker/check', r_tracker_check as RouteModule),
  compile('tracker/connection', r_tracker_connection as RouteModule),
  compile('tracker/token', r_tracker_token as RouteModule),
  compile('impact', r_impact as RouteModule),
  compile('spec-refs', r_spec_refs as RouteModule),
  compile('links/review', r_links_review as RouteModule),
  compile('duplicates', r_duplicates as RouteModule),
  compile('workflow', r_workflow as RouteModule),
  compile('workflows', r_workflows as RouteModule),
  compile('workspace', r_workspace as RouteModule),
  // token usage (PRODUCTCREATOR-64)
  compile('usage', r_usage as RouteModule),
  // feature matrix (PRODUCTCREATOR-65)
  compile('matrix', r_matrix as RouteModule),
  compile('apps/[id]', r_apps__id_ as RouteModule),
  compile('apps/[id]/sync-code/actions', r_apps__id__sync_code_actions as RouteModule),
  compile('apps/[id]/sync-code/execute', r_apps__id__sync_code_execute as RouteModule),
  compile('apps/[id]/sync-code/start', r_apps__id__sync_code_start as RouteModule),
  compile('apps/[id]/sync-schema', r_apps__id__sync_schema as RouteModule),
  compile('apps/[id]/sync-schema/actions', r_apps__id__sync_schema_actions as RouteModule),
  compile('apps/[id]/sync-schema/execute', r_apps__id__sync_schema_execute as RouteModule),
  compile('apps/[id]/sync-schema/start', r_apps__id__sync_schema_start as RouteModule),
  compile('projects/[id]', r_projects__id_ as RouteModule),
  compile('apps/[id]/sync-code/status/[syncId]', r_apps__id__sync_code_status__syncId_ as RouteModule),
  compile('apps/[id]/sync-schema/status/[syncId]', r_apps__id__sync_schema_status__syncId_ as RouteModule),
];

/** Dispatch a Web Request to the matching handler (404/405 when nothing matches) */
export async function dispatch(request: Request): Promise<Response> {
  const url = new URL(request.url);
  for (const route of routes) {
    const match = route.regex.exec(url.pathname);
    if (!match) continue;
    const handler = route.module[request.method.toUpperCase() as keyof RouteModule];
    if (!handler) return Response.json({ error: 'Method not allowed' }, { status: 405 });
    const params: Record<string, string> = {};
    route.keys.forEach((key, i) => (params[key] = decodeURIComponent(match[i + 1])));
    return handler(request, { params: Promise.resolve(params) });
  }
  return Response.json({ error: `No route for ${url.pathname}` }, { status: 404 });
}
