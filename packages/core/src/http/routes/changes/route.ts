import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { validateModel } from '../../../validation/model';
import { compareEn } from '../../../utils/sort';

/** GET /api/changes?app=<component or project id>: planned changes with status, tickets, entries and issue counts (PRODUCTCREATOR-44) */
export async function GET(request: Request) {
  try {
    const appId = new URL(request.url).searchParams.get('app');
    const storage = await getStorage();
    const components = appId ? new Set(storage.appsOfScope(appId).map((a) => a.id)) : null;
    const model = storage.modelSnapshot();
    const issues = validateModel(model).filter((i) => i.kind === 'change');
    const changes = (model.changes ?? [])
      .filter((c) => !components || (c.component !== undefined && components.has(c.component)))
      .map((c) => {
        const own = issues.filter((i) => i.id === c.data.change);
        return {
          change: c.data.change,
          name: c.data.name,
          lifecycle: c.data.lifecycle,
          tickets: c.data.tickets ?? [],
          component: c.component,
          entries: (c.data.entries ?? []).map((e) => ({ kind: e.kind, id: e.id, op: e.op ?? 'upsert' })),
          ...(c.data.updated ? { updated: c.data.updated } : {}),
          errors: own.filter((i) => i.severity === 'error').length,
          warnings: own.filter((i) => i.severity === 'warning').length,
        };
      })
      .sort((a, b) => compareEn(a.change, b.change));
    return Response.json(changes);
  } catch (error) {
    logger.error('Failed to list changes', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
