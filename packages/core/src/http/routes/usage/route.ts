import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { saveUsage, usageTotals } from '../../../usage/store';

/** GET /api/usage[?change=<id>]: token usage summed by change, ticket, role, model and feature (PRODUCTCREATOR-64) */
export async function GET(request: Request) {
  try {
    const change = new URL(request.url).searchParams.get('change') ?? undefined;
    const storage = await getStorage();
    if (change && !storage.getChangeById(change)) return Response.json({ error: `change "${change}" does not exist` }, { status: 404 });
    return Response.json(usageTotals(storage, change));
  } catch (error) {
    logger.error('Failed to sum token usage', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/usage { change, features?, role, agent, model, run, total, input?, output?, cache_read?, cache_write?, sent_bytes?, received_bytes?, source? }: saves the record of a run */
export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'body: a JSON record is required' }, { status: 400 });
    }
    const result = saveUsage(await getStorage(), body);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to save token usage', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
