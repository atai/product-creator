import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { handOver, handOverText } from '../../../spec/work';
import { describeReport } from '../../../spec/limits';
import { projectOf } from '../../handlers';

/**
 * GET /api/work-package?project=<id>&change=<id> | &feature=<id> (PRODUCTCREATOR-61, spec.work_package.build):
 * what an agent needs to build a change or a feature. Nothing is written.
 *
 * With no-go (spec.size.check R4) there is no package: status 409 with the target and the report only. The limits
 * are read from the project on every call, so a raised limit or a smaller part works at once.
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
      // the compact text, the same as get_work_package and the prompt implement return; bytes is its size
      const result = handOver(project, storage.modelSnapshot(), change ? { change } : { feature: feature as string });
      if (result.package) return new Response(handOverText(result), { headers: { 'content-type': 'application/json' } });
      const body = JSON.parse(handOverText(result)) as Record<string, unknown>;
      return Response.json({ error: `no-go: the work cannot be handed over\n${describeReport(result.size)}`, code: 'no_go', ...body }, { status: 409 });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 404 });
    }
  } catch (error) {
    logger.error('Failed to build the work package', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
