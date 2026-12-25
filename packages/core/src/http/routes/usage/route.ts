import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { saveUsage, usageTotals } from '../../../usage/store';

/** GET /api/usage[?change=<id>&project=<id>]: token usage summed by change, ticket, role, model and feature (PRODUCTCREATOR-64) */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const change = params.get('change') ?? undefined;
    const project = params.get('project') ?? undefined;
    const storage = await getStorage();
    if (change && !storage.getChangeById(change, project)) return Response.json({ error: `change "${change}" does not exist` }, { status: 404 });
    return Response.json(usageTotals(storage, change, project));
  } catch (error) {
    logger.error('Failed to sum token usage', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/usage?project=<id> { change, features?, role, agent, model, run, total, ... }: saves the record of a run */
export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'body: a JSON record is required' }, { status: 400 });
    }
    const project = new URL(request.url).searchParams.get('project') ?? undefined;
    const result = saveUsage(await getStorage(), body, new Date(), project);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to save token usage', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
