import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { implementChange } from '../../../change/write';
import { projectIdFromApp } from '../../handlers';

/** POST /api/implement-change { id }: writes an approved change into its entries and marks it implemented (PRODUCTCREATOR-44) */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { id?: unknown; app?: unknown; project?: unknown };
    if (typeof body.id !== 'string') return Response.json({ error: 'id is required' }, { status: 400 });
    const storage = await getStorage();
    const app = typeof body.app === 'string' ? body.app : undefined;
    const project =
      (typeof body.project === 'string' ? body.project : undefined) ?? projectIdFromApp(storage, app);
    const result = await implementChange(storage, body.id, project);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to implement a change', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
