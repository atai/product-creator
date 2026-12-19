import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { countIssues } from '../../../validation/model';
import { validateWithCode } from '../../../validation/withCode';

/**
 * GET /api/validation?app=<component or project id>: model issues of the catalog (references are resolved across
 * all projects), with the comparison of the entries in links_check: auto with the code (PRODUCTCREATOR-66)
 */
export async function GET(request: Request) {
  try {
    const appId = new URL(request.url).searchParams.get('app');
    const storage = await getStorage();
    const components = appId ? new Set(storage.appsOfScope(appId).map((a) => a.id)) : null;
    const issues = validateWithCode(storage.modelSnapshot()).filter((i) => !components || (i.component !== undefined && components.has(i.component)));
    return Response.json({ ...countIssues(issues), issues });
  } catch (error) {
    logger.error('Failed to validate the catalog', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
