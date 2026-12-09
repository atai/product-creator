import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { buildMatrix } from '../../../catalog/matrix';

/**
 * GET /api/matrix[?context=<bounded context>&app=<component id>]: the feature matrix (bounded context → entity →
 * actions with their features, planned features marked) and its summary (PRODUCTCREATOR-65, catalog.matrix.build).
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const context = params.get('context') || undefined;
    const app = params.get('app');
    const storage = await getStorage();
    const only = app ? new Set(storage.entriesOf('feature', app).map((f) => f.id)) : undefined;
    const matrix = buildMatrix(storage.getAllFeatures(), storage.getAllChanges(), { context, only });
    if (context && !matrix.contexts.length) return Response.json({ error: `bounded context "${context}" has no features` }, { status: 404 });
    return Response.json(matrix);
  } catch (error) {
    logger.error('Failed to build the feature matrix', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
