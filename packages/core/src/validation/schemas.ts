import Ajv, { type ValidateFunction } from 'ajv';
import featureSchema from '../../schema/feature.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import businessObjectSchema from '../../schema/business-object.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import changeSchema from '../../schema/change.schema.json';

/**
 * One Ajv instance for all catalog schemas (model validation, save routes, MCP).
 * `x-audience: human | agent | both` marks who a field is for (PRODUCTCREATOR-32); it is an annotation, not a check.
 * verbose: errors carry their schema, so messages can quote the field's description (model.ts).
 */
export const ajv = new Ajv({ allErrors: true, verbose: true });
ajv.addVocabulary(['x-audience', 'x-translatable', 'x-i18n-key']);

import type { EntityKind } from '../catalog/kinds';

/** Every entry kind has a schema (the registry of catalog/kinds.ts) */
export type SchemaKind = EntityKind;

export const catalogSchemas: Record<SchemaKind, object> = {
  feature: featureSchema,
  workflow: workflowSchema,
  business_object: businessObjectSchema,
  stream: streamSchema,
};

/** A change (PRODUCTCREATOR-44) is not an entry kind: it holds proposed entries of the kinds above */
export { changeSchema };
export const validateChange: ValidateFunction = ajv.compile(changeSchema);

export const validators: Record<SchemaKind, ValidateFunction> = {
  feature: ajv.compile(featureSchema),
  workflow: ajv.compile(workflowSchema),
  business_object: ajv.compile(businessObjectSchema),
  stream: ajv.compile(streamSchema),
};
