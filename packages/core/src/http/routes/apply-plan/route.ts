import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import logger from '../../../logger';
import { parsePlanChanges } from '../../../validation/plan';
import { parseChangeTarget, planIntoChange, writeEntries } from '../../../change/write';

/**
 * POST /api/apply-plan { changes: [{ kind, op?, data?, id?, component? }], change? } (PRODUCTCREATOR-33, -44)
 *
 * The plan is checked as a whole (same check as /api/validate-plan), so entries that reference each other can be
 * written together in any order. Nothing is written when the plan adds errors (400 with the issues). If a write
 * fails, the files of this write are put back (a file someone changed since is left and named). `component` (app id) is required for new entries.
 * With `change` (an id, or { id, name?, description?, tickets? }) the plan is written into that change
 * (changes/<id>.yml, created as a draft) and the entries are not touched.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = parsePlanChanges(body);
    if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
    const target = parseChangeTarget(body);
    if ('error' in target) return Response.json({ error: target.error }, { status: 400 });
    const storage = await getStorage();
    let result;
    if (target.target) {
      const project = projectOf(storage, typeof (body as { project?: unknown }).project === 'string' ? (body as { project: string }).project : null);
      if (project instanceof Response) return project;
      result = await planIntoChange(storage, project, parsed.changes, target.target);
    } else {
      result = await writeEntries(storage, parsed.changes);
    }
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    logger.error('Failed to apply a plan', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
