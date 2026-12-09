import { getStorage } from '../../../../storage';
import logger from '../../../../logger';
import { countIssues } from '../../../../validation/model';
import { checkTickets } from '../../../../tracker/check';
import { projectOf } from '../../../handlers';

/**
 * POST /api/tracker/check { project?, refresh? } (PRODUCTCREATOR-40, tracker.ticket.check): the ticket keys of the catalog are checked in the
 * tracker of the project. Only on demand; the answers of the tracker are kept for an hour (`refresh: true` asks again). Nothing is written to the catalog.
 */
export async function POST(request: Request) {
  try {
    let body: { project?: unknown; refresh?: unknown } = {};
    try {
      body = ((await request.json()) ?? {}) as typeof body;
    } catch {
      /* no body: the only open project */
    }
    const storage = await getStorage();
    const project = projectOf(storage, typeof body.project === 'string' ? body.project : null);
    if (project instanceof Response) return project;
    const issues = await checkTickets(project, storage.modelSnapshot(), { refresh: body.refresh === true });
    return Response.json({ ...countIssues(issues), issues });
  } catch (error) {
    // the message of an error is not passed on: it could name a place the token came from
    logger.error('Failed to check the tickets', { error: error instanceof Error ? error.message : String(error) });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
