import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { KIND_INFO, normalizeKind } from '../../../catalog/kinds';
import { rejectInvalidSave } from '../../../validation/guard';
import { resolveSaveTarget } from '../../handlers';

/**
 * POST /api/entry-lifecycle { kind, id, lifecycle: approved | draft }: approve a draft entry or set an approved one
 * back to draft from its page, without opening the form. Implemented, deprecated and removed are set elsewhere
 * (implementing a change, the form). The entry is checked like every save.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { kind?: unknown; id?: unknown; lifecycle?: unknown; app?: unknown };
    const kind = normalizeKind(body.kind);
    if (!kind) return Response.json({ error: 'kind must be feature, business_object, workflow or stream' }, { status: 400 });
    if (typeof body.id !== 'string' || !body.id) return Response.json({ error: 'id is required' }, { status: 400 });
    if (body.lifecycle !== 'approved' && body.lifecycle !== 'draft') return Response.json({ error: 'lifecycle must be approved or draft' }, { status: 400 });
    const storage = await getStorage();
    // the lookup happens within the project of the given component or project scope (PRODUCTCREATOR-83)
    const appArg = typeof body.app === 'string' && storage.getAppById(body.app) ? body.app : undefined;
    const scope = typeof body.app === 'string' && body.app ? storage.appsOfScope(body.app)[0]?.projectId ?? undefined : undefined;
    const entry = storage.getEntry(kind, body.id, scope) as { lifecycle?: string } | null;
    const target = resolveSaveTarget(storage, kind, body.id, appArg);
    if (!entry || 'error' in target) return Response.json({ error: `${KIND_INFO[kind].label} "${body.id}" not found` }, { status: 404 });
    const from = body.lifecycle === 'approved' ? 'draft' : 'approved';
    if ((entry.lifecycle ?? 'draft') !== from) return Response.json({ error: `${KIND_INFO[kind].label} "${body.id}" is ${entry.lifecycle}: only a ${from} entry can be set to ${body.lifecycle}` }, { status: 400 });
    const data = { ...entry, lifecycle: body.lifecycle };
    const rejected = rejectInvalidSave(storage, kind, data, target.appId);
    if (rejected) return rejected;
    const saved = await storage.saveEntry(kind, data, target.root);
    if (!saved.success) return Response.json({ error: saved.error ?? 'could not save' }, { status: 500 });
    return Response.json({ ok: true, kind, id: body.id, lifecycle: body.lifecycle });
  } catch (error) {
    logger.error('Failed to set the lifecycle of an entry', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
