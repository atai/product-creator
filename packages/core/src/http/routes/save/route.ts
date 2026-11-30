import { createSaveHandler } from '../../handlers';
import { Feature } from '../../../types';

/**
 * POST /api/save (also /api/save-feature, /api/save) { data, appId? }: the same pipeline as the other kinds
 * (PRODUCTCREATOR-45): the target component, the model check of what will be written (schema, id pattern,
 * references) and the save; 201 for a new feature, 200 for a change.
 */
export const POST = createSaveHandler<Feature>((storage, data, targetRoot) => storage.saveFeature(data, targetRoot), 'data', 'feature', { bodyIsEntry: true });
