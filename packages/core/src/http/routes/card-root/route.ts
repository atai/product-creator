import { getStorage } from '../../../storage';
import logger from '../../../logger';

export async function GET(request: Request) {
  try {
    const searchParams = new URL(request.url).searchParams;
    const id = searchParams.get('id');
    const app = searchParams.get('app');

    if (!id) {
      return Response.json({ error: 'Missing id parameter' }, { status: 400 });
    }

    const storage = await getStorage();
    // the lookup happens within the project of the component or project scope (PRODUCTCREATOR-83)
    const project = app ? storage.appsOfScope(app)[0]?.projectId ?? undefined : undefined;
    const filePath = storage.getFilePathById(id, project);

    if (!filePath) {
      return Response.json({ error: 'Card not found' }, { status: 404 });
    }

    const root = storage.getRootForFilePath(filePath);

    if (!root) {
      return Response.json({ error: 'Root not found for file' }, { status: 404 });
    }

    return Response.json({ root });
  } catch (error) {
    logger.error('Failed to fetch card root', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
