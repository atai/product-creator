import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { buildMatrix } from '../../../catalog/matrix';
import type { Feature } from '../../../types';

/**
 * GET /api/matrix[?context=<bounded context>&app=<component id>]: the feature matrix (bounded context → entity →
 * actions with their features, planned features marked) and its summary (PRODUCTCREATOR-65, catalog.matrix.build).
 * Rows are attributed to their project when the same id is defined by more than one open project
 * (PRODUCTCREATOR-83, catalog.project.isolate R4); a scope keeps only its own project's rows.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const context = params.get('context') || undefined;
    const app = params.get('app');
    const storage = await getStorage();
    const only = app ? new Set(storage.entriesOf('feature', app).map((f) => f.id)) : undefined;
    // the project of every feature, for rows that several projects define (PRODUCTCREATOR-83)
    const rows = storage.featuresWithProject();
    const names = new Map(storage.getAllProjects().map((p) => [p.id, p.name] as const));
    const projectMap = new Map(rows.map((r) => [r.feature, r.project] as const));
    const onlyProject = app ? storage.appsOfScope(app)[0]?.projectId ?? '' : undefined;
    const projectOf = (f: Feature) => {
      const id = projectMap.get(f);
      return id ? { id, name: names.get(id) } : undefined;
    };
    const matrix = buildMatrix(rows.map((r) => r.feature), storage.getAllChanges(), { context, only, onlyProject, projectOf });
    if (context && !matrix.contexts.length) return Response.json({ error: `bounded context "${context}" has no features` }, { status: 404 });
    return Response.json(matrix);
  } catch (error) {
    logger.error('Failed to build the feature matrix', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
