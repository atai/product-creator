import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { loadOpenApiSpec } from '../../../interfaces/openapi';

/** GET /api/interfaces?app=<component or project id> — OpenAPI operations of a scope (or of all services) */
export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const appId = new URL(request.url).searchParams.get('app');
    const apps = appId ? storage.appsOfScope(appId) : storage.getAllApps();
    const result = apps
      .filter((a) => a.openapi && a.openapi.length > 0)
      .map((a) => ({ appId: a.id, appName: a.name, projectId: a.projectId, specs: (a.openapi ?? []).map(loadOpenApiSpec) }));
    return Response.json(result);
  } catch (error) {
    logger.error('Failed to load interfaces', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
