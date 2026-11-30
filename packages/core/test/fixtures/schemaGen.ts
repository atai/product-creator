import featureSchema from '../../schema/feature.schema.json';
import objectSchema from '../../schema/business-object.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import type { ChangeEntryKind } from '../../src/types';

/** Entries generated from the catalog schemas with every property (PRODUCTCREATOR-19): the expected fields come from the schema, not from a list */
export type Json = Record<string, unknown>;
export interface Schema {
  type?: string;
  enum?: unknown[];
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  minimum?: number;
}
export const LONG = 'long text. '.repeat(500); // 5500 characters
export const skipped = new Set(['i18n', 'created', 'updated']);

/** A value for every property: texts with new lines, numbers, lists of three, nested objects, `variant` 1 is the changed one */
export function gen(schema: Schema, key: string, variant: number): unknown {
  if (schema.enum) return schema.enum[variant % schema.enum.length];
  switch (schema.type) {
    case 'string':
      return `${key} v${variant}\nsecond line | "quoted" ${variant ? LONG : ''}`;
    case 'integer':
    case 'number':
      return (schema.minimum ?? 1) + variant;
    case 'boolean':
      return variant % 2 === 0;
    case 'array':
      return [0, 1, 2].map((i) => {
        const item = gen(schema.items ?? { type: 'string' }, `${key}${i}`, variant);
        return typeof item === 'object' && item !== null && !Array.isArray(item) ? { ...(item as Json), ...(schema.items?.properties?.id ? { id: `${key}-${i}` } : schema.items?.properties?.name ? { name: `${key}-${i}` } : {}) } : typeof item === 'string' ? `${key}-${i}${variant ? ' changed' : ''}` : item;
      });
    case 'object': {
      if (!schema.properties) return { first: `${key} v${variant}`, second: [`${key}1`, `${key}2`] };
      return Object.fromEntries(Object.entries(schema.properties).filter(([k]) => !skipped.has(k)).map(([k, s]) => [k, gen(s, k, variant)]));
    }
    default:
      return `${key} v${variant}`;
  }
}
export const reverse = (v: unknown): unknown => (Array.isArray(v) ? [...v].reverse().map(reverse) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reverse(x)])) : v);

export const KINDS: { kind: ChangeEntryKind; schema: Schema; idKey: string; list: 'features' | 'objects' | 'workflows' | 'streams' }[] = [
  { kind: 'feature', schema: featureSchema as Schema, idKey: 'id', list: 'features' },
  { kind: 'business_object', schema: objectSchema as Schema, idKey: 'id', list: 'objects' },
  { kind: 'workflow', schema: workflowSchema as Schema, idKey: 'workflow', list: 'workflows' },
  { kind: 'stream', schema: streamSchema as Schema, idKey: 'stream', list: 'streams' },
];
export const base = (k: (typeof KINDS)[number], id: string, variant: number): Json => ({
  ...(gen(k.schema, id, variant) as Json),
  [k.idKey]: id,
  i18n: { ru: { name: `ru ${variant}` } },
  created: '2026-01-01T00:00:00Z',
  updated: `2026-01-0${variant + 1}T00:00:00Z`,
});

