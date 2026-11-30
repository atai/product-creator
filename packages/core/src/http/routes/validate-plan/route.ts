import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import logger from '../../../logger';
import { parsePlanChanges, planIssues } from '../../../validation/plan';
import { checkPlanIntoChange, parseChangeTarget } from '../../../change/write';

/**
 * POST /api/validate-plan { changes: [{ kind, op?, data?, id?, component? }], change? }: issues the changes would
 * add; nothing is written. With `change` the plan is checked as written into that change, against the planned
 * model (the catalog with the other changes applied) (PRODUCTCREATOR-44); the answer has the report of the sizes of the
 * whole change as it would be stored (`size`, spec.size.check R5).
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = parsePlanChanges(body);
    if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
    const target = parseChangeTarget(body);
    if ('error' in target) return Response.json({ error: target.error }, { status: 400 });
    const storage = await getStorage();
    if (!target.target) return Response.json(planIssues(storage.modelSnapshot(), parsed.changes));
    const project = projectOf(storage, typeof (body as { project?: unknown }).project === 'string' ? (body as { project: string }).project : null);
    if (project instanceof Response) return project;
    const result = checkPlanIntoChange(storage, project, parsed.changes, target.target);
    return 'error' in result ? Response.json(result, { status: 400 }) : Response.json(result);
  } catch (error) {
    logger.error('Failed to validate a plan', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
