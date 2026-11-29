import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { implementChange } from '../../../change/write';

/** POST /api/implement-change { id }: writes an approved change into its entries and marks it implemented (PRODUCTCREATOR-44) */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { id?: unknown };
    if (typeof body.id !== 'string') return Response.json({ error: 'id is required' }, { status: 400 });
    const result = await implementChange(await getStorage(), body.id);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to implement a change', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
