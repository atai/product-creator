import { getStorage } from '../../../storage';
import { validators } from '../../../validation/schemas';
import logger from '../../../logger';
import { Feature } from '../../../types';
import { rejectInvalidSave } from '../../../validation/guard';
import { resolveSaveTarget } from '../../handlers';

const validate = validators.feature;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const data: Feature = body.data || body;
    const appId: string | undefined = body.appId;

    logger.info('Save request received', {
      id: data.id,
      bounded_context: data.bounded_context,
      entity: data.entity,
      action: data.action,
      name: data.name,
      appId,
      fullData: JSON.stringify(data)
    });

    // the chosen app, or — with "All apps" — the component the feature is stored in now
    const storage = await getStorage();
    const target = resolveSaveTarget(storage, 'feature', typeof data.id === 'string' ? data.id : '', appId);
    if ('error' in target) {
      logger.warn('No component to save into', { appId, id: data.id });
      return Response.json({ error: target.error }, { status: 400 });
    }

    const targetRoot = target.root;

    // Validate
    const valid = validate(data);
    if (!valid) {
      logger.warn('Validation failed', { errors: validate.errors });
      return Response.json(
        { error: 'Validation failed', details: validate.errors },
        { status: 400 }
      );
    }

    // Check path pattern
    const expectedPath = `${data.bounded_context}/${data.entity}.${data.action}.yml`;
    const idParts = data.id.split('.');
    if (
      idParts.length !== 3 ||
      idParts[0] !== data.bounded_context ||
      idParts[1] !== data.entity ||
      idParts[2] !== data.action
    ) {
      logger.warn('ID pattern mismatch', { id: data.id, expected: expectedPath });
      return Response.json(
        { error: 'ID does not match pattern: <bounded_context>.<entity>.<action>' },
        { status: 400 }
      );
    }

    // References, duplicates and the other model rules (PRODUCTCREATOR-29)
    const rejected = rejectInvalidSave(storage, 'feature', data, target.appId);
    if (rejected) return rejected;

    const existing = storage.getFeatureById(data.id);

    logger.info('Attempting save', {
      id: data.id,
      existingFound: !!existing,
      isUpdate: !!existing
    });

    const result = await storage.saveFeature(data, targetRoot);

    if (!result.success) {
      logger.error('Save failed in storage layer', { error: result.error });
      if (result.error?.includes('already exists')) {
        return Response.json({ error: result.error }, { status: 409 });
      }
      if (result.error?.includes('Missing required fields')) {
        return Response.json({ error: result.error }, { status: 400 });
      }
      return Response.json({ error: result.error }, { status: 500 });
    }

    const statusCode = existing ? 200 : 201;
    return Response.json({ success: true, id: data.id }, { status: statusCode });
  } catch (error) {
    logger.error('Failed to save feature', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
