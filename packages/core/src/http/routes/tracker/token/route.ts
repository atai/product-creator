import { getStorage } from '../../../../storage';
import logger from '../../../../logger';
import { removeToken, saveToken } from '../../../../tracker/token';
import { projectOf } from '../../../handlers';

/**
 * POST /api/tracker/token { project?, token } (PRODUCTCREATOR-40, tracker.connection.edit): keeps a typed token in the token file of the project
 * in the app data folder (mode 0600), never in the repository. DELETE removes it. The token is never in an answer.
 */
export async function POST(request: Request) {
  try {
    let body: { project?: unknown; token?: unknown } = {};
    try {
      body = ((await request.json()) ?? {}) as typeof body;
    } catch {
      return Response.json({ error: 'body: { token } is required' }, { status: 400 });
    }
    if (typeof body.token !== 'string' || !body.token.trim()) return Response.json({ error: 'token: a non-empty text is required' }, { status: 400 });
    const project = projectOf(await getStorage(), typeof body.project === 'string' ? body.project : null);
    if (project instanceof Response) return project;
    saveToken(project.id, body.token);
    return Response.json({ saved: true });
  } catch (error) {
    logger.error('Failed to save the tracker token', { error: error instanceof Error ? error.message : String(error) });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const project = projectOf(await getStorage(), new URL(request.url).searchParams.get('project'));
    if (project instanceof Response) return project;
    removeToken(project.id);
    return Response.json({ removed: true });
  } catch (error) {
    logger.error('Failed to remove the tracker token', { error: error instanceof Error ? error.message : String(error) });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
