import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import { readProject, type ProjectModel } from '../../../project/model';
import logger from '../../../logger';
import { listAcceptance, recordAcceptance } from '../../../acceptance/store';

/**
 * The project of a request: `project`, or the only open one; with several open projects and a feature, the project the
 * feature belongs to (the feature page does not know its project)
 */
function projectFor(storage: Awaited<ReturnType<typeof getStorage>>, id: string | null, feature: string | null | undefined): ProjectModel | Response {
  if (!id && feature && storage.getAllProjects().length > 1) {
    const component = storage.modelSnapshot().features.find((e) => e.data.id === feature)?.component;
    for (const p of storage.getAllProjects()) {
      const root = storage.getProjectRoot(p.id);
      const project = root ? readProject(root) : null;
      if (project?.components.some((c) => c.id === component)) return project;
    }
  }
  return projectOf(storage, id);
}

/**
 * GET /api/acceptance?project=<id>[&feature=<id>] (PRODUCTCREATOR-55): the state of each acceptance criterion
 * (accepted, failed, outdated, not_accepted) with its latest result and the history, for a feature or for all features
 * of the project, and the version of the project (the default of a new result). Nothing is written.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const storage = await getStorage();
    const feature = params.get('feature') ?? undefined;
    const project = projectFor(storage, params.get('project'), feature);
    if (project instanceof Response) return project;
    const model = storage.modelSnapshot();
    if (feature && !model.features.some((e) => e.data.id === feature)) return Response.json({ error: `feature "${feature}" does not exist` }, { status: 404 });
    return Response.json(listAcceptance(project, model, feature));
  } catch (error) {
    logger.error('Failed to read acceptance results', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/acceptance { project?, feature, criterion, way: run|manual|external, outcome: pass|fail, version, evidence?,
 * note?, recorded_by? }: saves a result to the acceptance file of the feature and returns the state of its criteria.
 * A refused result answers 400 with the `field`; the feature file is never written.
 */
export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: 'body: a JSON result is required' }, { status: 400 });
    }
    const storage = await getStorage();
    const projectId = typeof (body as { project?: unknown } | null)?.project === 'string' ? (body as { project: string }).project : null;
    const project = projectFor(storage, projectId, typeof (body as { feature?: unknown } | null)?.feature === 'string' ? (body as { feature: string }).feature : null);
    if (project instanceof Response) return project;
    const result = recordAcceptance(project, storage.modelSnapshot(), body);
    if (!result.ok) return Response.json({ error: `${result.error.field}: ${result.error.message}`, field: result.error.field }, { status: result.status });
    return Response.json({ ok: true, result: result.result, ...result.feature });
  } catch (error) {
    logger.error('Failed to record an acceptance result', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
