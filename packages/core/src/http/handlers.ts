import { getStorage } from '../storage';
import { idOf, type EntityKind } from '../validation/model';
import { rejectInvalidSave } from '../validation/guard';
import { readProject, type ProjectModel } from '../project/model';
import type { CatalogModel, ModelEntry } from '../validation/model';

/**
 * Generic API handlers to eliminate duplication across routes
 * Factory pattern for creating handlers
 */

/**
 * Create a GET handler for fetching all entities
 * Usage: export const GET = createGetAllHandler((storage) => storage.getAllWorkflows());
 */
export function createGetAllHandler<T>(
  getter: (storage: Awaited<ReturnType<typeof getStorage>>) => T[]
) {
  return async function GET() {
    try {
      const storage = await getStorage();
      const items = getter(storage);
      return Response.json(items);
    } catch (error) {
      console.error('Failed to fetch items:', error);
      return Response.json(
        { error: 'Failed to fetch items' },
        { status: 500 }
      );
    }
  };
}

/** Project id of a scope: a component id or a project id (`app` on entry routes, PRODUCTCREATOR-93 D1) */
export function projectIdFromApp(storage: Awaited<ReturnType<typeof getStorage>>, app?: string | null): string | undefined {
  if (!app) return undefined;
  return storage.appsOfScope(app)[0]?.projectId ?? undefined;
}

/**
 * Create a GET handler for fetching single entity by ID
 * Usage: export const GET = createGetByIdHandler((storage, id) => storage.getWorkflowById(id), 'Workflow');
 */
export function createGetByIdHandler<T>(
  getter: (storage: Awaited<ReturnType<typeof getStorage>>, id: string, project?: string) => T | null,
  entityName: string
) {
  return async function GET(request: Request) {
    try {
      const { searchParams } = new URL(request.url);
      const id = searchParams.get('id');

      if (!id) {
        return Response.json(
          { error: `${entityName} ID is required` },
          { status: 400 }
        );
      }

      const storage = await getStorage();
      const project = projectIdFromApp(storage, searchParams.get('app'));
      const item = getter(storage, id, project);

      if (!item) {
        return Response.json(
          { error: `${entityName} not found` },
          { status: 404 }
        );
      }

      return Response.json(item);
    } catch (error) {
      console.error(`Failed to fetch ${entityName}:`, error);
      return Response.json(
        { error: `Failed to fetch ${entityName}` },
        { status: 500 }
      );
    }
  };
}

/**
 * Create a POST handler for saving entities
 * Usage: export const POST = createSaveHandler(
 *   (storage, data, targetRoot) => storage.saveWorkflow(data, targetRoot),
 *   'workflow'
 * );
 */
/**
 * Where a save writes: the chosen component (appId), or — when none is chosen ("All apps") — the component the
 * entry is stored in now. Only a new entry needs a component.
 */
export function resolveSaveTarget(
  storage: Awaited<ReturnType<typeof getStorage>>,
  kind: EntityKind,
  id: string,
  appId: string | undefined
): { root: string; appId: string } | { error: string } {
  const kindLabel = kind.replace('_', ' ');
  if (appId) {
    const app = storage.getAppById(appId);
    if (app?.directory) return { root: app.directory, appId };
  }
  const projectId = appId && !storage.getAppById(appId) ? storage.getProjectById(appId)?.id : undefined;
  if (projectId) {
    if (!id) {
      return { error: `Choose the app (component) for the new ${kindLabel}: a project scope does not pick a component by itself` };
    }
    const root = storage.getEntryRoot(kind, id, projectId);
    const owner = root ? storage.getAllApps().find((a) => a.directory === root)?.id : undefined;
    if (root && owner) return { root, appId: owner };
    return { error: `${kindLabel} "${id}" not found in the chosen project` };
  }
  if (appId) {
    return { error: 'App not found or directory not configured' };
  }
  const root = id ? storage.getEntryRoot(kind, id) : null;
  const owner = root ? storage.getAllApps().find((a) => a.directory === root)?.id : undefined;
  if (root && owner) return { root, appId: owner };
  return { error: `Choose the app (component) for the new ${kindLabel}: it is not stored anywhere yet` };
}

export function createSaveHandler<T>(
  saver: (
    storage: Awaited<ReturnType<typeof getStorage>>,
    data: T,
    targetRoot: string
  ) => Promise<{ success: boolean; error?: string }>,
  entityKey: string,
  /** Run the model validation before writing (PRODUCTCREATOR-29) */
  validateAs?: EntityKind,
  /** The entry may also be the whole body (the old form of /api/save) */
  options: { bodyIsEntry?: boolean } = {}
) {
  return async function POST(request: Request) {
    try {
      const body = await request.json();
      const entity = body[entityKey] ?? (options.bodyIsEntry ? body : undefined);
      const { appId } = body;

      if (!entity) {
        return Response.json(
          { error: `${entityKey} data is required` },
          { status: 400 }
        );
      }

      const storage = await getStorage();
      // without a kind there is no stored entry to fall back to: the component must be chosen
      const target = validateAs ? resolveSaveTarget(storage, validateAs, idOf(validateAs, entity), appId) : resolveSaveTarget(storage, 'feature', '', appId);
      if ('error' in target) return Response.json({ error: target.error }, { status: 400 });

      const targetRoot = target.root;
      const rejected = validateAs ? rejectInvalidSave(storage, validateAs, entity, target.appId) : null;
      if (rejected) return rejected;
      const id = validateAs ? idOf(validateAs, entity) : undefined;
      const saveProject = storage.getAppById(target.appId)?.projectId;
      const existed = Boolean(validateAs && id && storage.getEntry(validateAs, id, saveProject));
      const result = await saver(storage, entity as T, targetRoot);

      if (!result.success) {
        return Response.json({ error: result.error || `Failed to save ${entityKey}` }, { status: result.error?.includes('already exists') ? 409 : 400 });
      }

      // 201 for a new entry, 200 for a change; the id for the page to open next
      return Response.json({ success: true, ...(id ? { id } : {}) }, { status: existed || !validateAs ? 200 : 201 });
    } catch (error) {
      console.error(`Failed to save ${entityKey}:`, error);
      return Response.json(
        { error: `Failed to save ${entityKey}` },
        { status: 500 }
      );
    }
  };
}

/** Catalog entries of one open project (impact, spec-refs, PRODUCTCREATOR-93 R7) */
export function modelInProject(model: CatalogModel, projectId: string): CatalogModel {
  const keep = <T>(rows: ModelEntry<T>[]) => rows.filter((e) => e.project === projectId);
  return {
    ...model,
    features: keep(model.features),
    workflows: keep(model.workflows),
    objects: keep(model.objects),
    streams: keep(model.streams ?? []),
    changes: keep(model.changes ?? []),
  };
}

/** Project of a request: `project` (id), or the only open project (spec, work package) */
export function projectOf(storage: Awaited<ReturnType<typeof getStorage>>, id: string | null): ProjectModel | Response {
  const ids = id ? [id] : storage.getAllProjects().map((p) => p.id);
  if (ids.length !== 1) return Response.json({ error: 'project is required (several projects are open)' }, { status: 400 });
  const root = storage.getProjectRoot(ids[0]);
  const project = root ? readProject(root) : null;
  return project ?? Response.json({ error: `project "${ids[0]}" not found` }, { status: 404 });
}
