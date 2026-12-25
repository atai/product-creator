import { getStorage } from '../../../storage';
import logger from '../../../logger';

/**
 * GET /api/card?id=<feature id>&app=<component or project id>: the card of a feature. The lookup happens within
 * the project of the component (catalog.project.isolate R3), so the same id of another project is not returned.
 */
export async function GET(request: Request) {
  try {
    const searchParams = new URL(request.url).searchParams;
    const id = searchParams.get('id');
    const app = searchParams.get('app');

    if (!id) {
      return Response.json({ error: 'Missing id parameter' }, { status: 400 });
    }

    const storage = await getStorage();
    const project = app ? storage.appsOfScope(app)[0]?.projectId ?? null : undefined;
    const card = storage.getFeatureById(id, project ?? undefined);

    if (!card) {
      return Response.json({ error: 'Feature not found' }, { status: 404 });
    }

    return Response.json(card);
  } catch (error) {
    logger.error('Failed to fetch card', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
