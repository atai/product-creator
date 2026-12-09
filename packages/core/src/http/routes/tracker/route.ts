import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { projectOf } from '../../handlers';
import { isToken, resolveToken } from '../../../tracker/token';
import { TRACKER_KINDS } from '../../../tracker/config';
import { appDataDir, tokenFile } from '../../../tracker/dataDir';
import * as fs from 'fs';

/**
 * GET /api/tracker?project=<id> (PRODUCTCREATOR-40, tracker.connection.edit): the tracker settings of the project, the kinds there are,
 * and which source gives the token now (vault, file, env or none). The token itself is never in the answer.
 */
export async function GET(request: Request) {
  try {
    const project = projectOf(await getStorage(), new URL(request.url).searchParams.get('project'));
    if (project instanceof Response) return project;
    const token = project.tracker ? await resolveToken(project.tracker, project.id) : { reason: 'no tracker is set' };
    return Response.json({
      kinds: TRACKER_KINDS,
      tracker: project.tracker ?? null,
      source: isToken(token) ? token.source : null,
      reason: isToken(token) ? null : token.reason,
      tokenFile: fs.existsSync(tokenFile(project.id, appDataDir())),
    });
  } catch (error) {
    logger.error('Failed to read the tracker settings', { error: error instanceof Error ? error.message : String(error) });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
