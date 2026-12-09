import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { featureSpecRefs } from '../../../validation/specRefs';

/** GET /api/spec-refs?feature=<id>: the references of the spec items of the feature to items of other features, resolved, and the items of other features that refer to them */
export async function GET(request: Request) {
  try {
    const feature = new URL(request.url).searchParams.get('feature');
    if (!feature) return Response.json({ error: 'feature is required' }, { status: 400 });
    const storage = await getStorage();
    return Response.json(featureSpecRefs(storage.modelSnapshot().features, feature));
  } catch (error) {
    logger.error('Failed to compute spec references', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
