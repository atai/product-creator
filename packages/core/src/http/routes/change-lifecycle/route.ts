import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { setChangeLifecycle } from '../../../change/write';

/** POST /api/change-lifecycle { id, lifecycle: draft | approved | removed }: approve or drop a change (PRODUCTCREATOR-44) */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { id?: unknown; lifecycle?: unknown };
    if (typeof body.id !== 'string') return Response.json({ error: 'id is required' }, { status: 400 });
    if (body.lifecycle !== 'draft' && body.lifecycle !== 'approved' && body.lifecycle !== 'removed') return Response.json({ error: 'lifecycle must be draft, approved or removed (implement with /api/implement-change)' }, { status: 400 });
    const result = await setChangeLifecycle(await getStorage(), body.id, body.lifecycle);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to change the lifecycle of a change', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
