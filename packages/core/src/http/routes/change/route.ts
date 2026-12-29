import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { projectIdFromApp } from '../../handlers';
import { validateModel } from '../../../validation/model';
import { currentEntry, currentModel, entryFingerprint, isLive } from '../../../change/model';
import { readProject } from '../../../project/model';
import { changeSize } from '../../../spec/work';

/**
 * GET /api/change?id=: a change with, per entry, the current and the proposed version and whether the entry
 * changed since the proposal; plus the issues of the change (PRODUCTCREATOR-44) and the report of its sizes.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = params.get('id');
    if (!id) return Response.json({ error: 'id is required' }, { status: 400 });
    const storage = await getStorage();
    const project = params.get('project') ?? projectIdFromApp(storage, params.get('app')) ?? undefined;
    const change = storage.getChangeById(id, project);
    if (!change) return Response.json({ error: `change "${id}" does not exist` }, { status: 404 });
    const model = storage.modelSnapshot();
    const entry = (model.changes ?? []).find((c) => c.data.change === id && (!project || c.project === project));
    if (!entry) return Response.json({ error: `change "${id}" does not exist` }, { status: 404 });
    const now = currentModel(model);
    const entries = entry.data.entries.map((e) => {
      const current = currentEntry(now, e.kind, e.id);
      // stale only means something while the change waits: an implemented change wrote these entries itself
      return { ...e, op: e.op ?? 'upsert', current: current?.data ?? null, stale: isLive(entry.data) && Boolean(current && e.base && entryFingerprint(current.data) !== e.base) };
    });
    // the report of the sizes, next to Approve (spec.size.check R5): only while the change waits; reading never fails because of it
    let size;
    if (isLive(entry.data)) {
      const app = entry.component ? storage.getAppById(entry.component) : null;
      const root = app?.projectId ? storage.getProjectRoot(app.projectId) : null;
      const project = root ? readProject(root) : null;
      try {
        if (project) size = changeSize(project, model, id);
      } catch (error) {
        logger.error('Failed to measure a change', { id, error });
      }
    }
    return Response.json({ change: { ...entry.data, entries }, component: entry.component, issues: validateModel(model).filter((i) => i.kind === 'change' && i.id === id), ...(size ? { size } : {}) });
  } catch (error) {
    logger.error('Failed to read a change', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
