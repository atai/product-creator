import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { featureSpecRefs } from '../../../validation/specRefs';
import { modelInProject, projectIdFromApp } from '../../handlers';

/** GET /api/spec-refs?feature=<id>: the references of the spec items of the feature to items of other features, resolved, and the items of other features that refer to them */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const feature = params.get('feature');
    if (!feature) return Response.json({ error: 'feature is required' }, { status: 400 });
    const storage = await getStorage();
    const project = params.get('project') ?? projectIdFromApp(storage, params.get('app')) ?? undefined;
    if (project) {
      if (!storage.getFeatureById(feature, project)) return Response.json({ error: 'Feature not found' }, { status: 404 });
    } else if (!storage.getFeatureById(feature)) {
      return Response.json({ error: 'Feature not found' }, { status: 404 });
    }
    const features = project ? modelInProject(storage.modelSnapshot(), project).features : storage.modelSnapshot().features;
    return Response.json(featureSpecRefs(features, feature));
  } catch (error) {
    logger.error('Failed to compute spec references', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
