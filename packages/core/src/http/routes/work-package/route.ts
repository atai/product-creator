import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { buildWorkPackage } from '../../../spec/work';
import { projectOf } from '../../handlers';

/**
 * GET /api/work-package?project=<id>&change=<id> | &feature=<id> (PRODUCTCREATOR-61, spec.work_package.build):
 * what an agent needs to build a change or a feature. Nothing is written.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const storage = await getStorage();
    const project = projectOf(storage, url.searchParams.get('project'));
    if (project instanceof Response) return project;
    const change = url.searchParams.get('change');
    const feature = url.searchParams.get('feature');
    if (!change === !feature) return Response.json({ error: 'pass change or feature' }, { status: 400 });
    try {
      return Response.json(buildWorkPackage(project, storage.modelSnapshot(), change ? { change } : { feature: feature as string }));
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 404 });
    }
  } catch (error) {
    logger.error('Failed to build the work package', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
