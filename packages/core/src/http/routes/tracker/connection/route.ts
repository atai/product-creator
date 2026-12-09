import { getStorage } from '../../../../storage';
import logger from '../../../../logger';
import { checkConnection } from '../../../../tracker/check';
import { projectOf } from '../../../handlers';

/** POST /api/tracker/connection { project? } (PRODUCTCREATOR-40, tracker.connection.edit): Check connection: { ok, message, source? }; the token is never in the answer */
export async function POST(request: Request) {
  try {
    let body: { project?: unknown } = {};
    try {
      body = ((await request.json()) ?? {}) as typeof body;
    } catch {
      /* no body */
    }
    const project = projectOf(await getStorage(), typeof body.project === 'string' ? body.project : null);
    if (project instanceof Response) return project;
    return Response.json(await checkConnection(project));
  } catch (error) {
    logger.error('Failed to check the tracker connection', { error: error instanceof Error ? error.message : String(error) });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
