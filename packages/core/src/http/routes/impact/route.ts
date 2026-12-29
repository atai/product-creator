import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { impactOf } from '../../../validation/plan';
import { normalizeKind } from '../../../validation/model';
import { modelInProject, projectIdFromApp } from '../../handlers';

/** GET /api/impact?kind=feature|business_object&id=…: features, workflows and objects affected by changing the entry */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const kind = normalizeKind(params.get('kind'));
    const id = params.get('id');
    if ((kind !== 'feature' && kind !== 'business_object') || !id) {
      return Response.json({ error: 'kind (feature or business_object) and id are required' }, { status: 400 });
    }
    const storage = await getStorage();
    const project = params.get('project') ?? projectIdFromApp(storage, params.get('app')) ?? undefined;
    if (project) {
      const scoped = storage.getEntry(kind, id, project);
      if (!scoped) return Response.json({ error: `${kind === 'feature' ? 'Feature' : 'Business object'} not found` }, { status: 404 });
    } else if (!storage.getEntry(kind, id)) {
      return Response.json({ error: `${kind === 'feature' ? 'Feature' : 'Business object'} not found` }, { status: 404 });
    }
    const model = project ? modelInProject(storage.modelSnapshot(), project) : storage.modelSnapshot();
    return Response.json(impactOf(model, kind, id));
  } catch (error) {
    logger.error('Failed to compute impact', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
