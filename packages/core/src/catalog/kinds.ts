/**
 * The kinds of catalog entries in one place (PRODUCTCREATOR-45, item 1). Storage, validation, plans, changes,
 * MCP enums and the UI read this registry instead of switching over kinds by hand, so a new kind is added here
 * and the type checker points at every place that must handle it (exhaustive records and `assertNever`).
 * Pure: no Node modules (the renderer imports it).
 */
import type { BusinessObject, Feature, Stream, Workflow } from '../types';

export const ENTRY_KINDS = ['feature', 'business_object', 'workflow', 'stream'] as const;
export type EntityKind = (typeof ENTRY_KINDS)[number];

/** The data type of each kind */
export interface EntryOf {
  feature: Feature;
  business_object: BusinessObject;
  workflow: Workflow;
  stream: Stream;
}
export type AnyEntry = EntryOf[EntityKind];

export interface KindInfo {
  kind: EntityKind;
  /** Field that holds the id of an entry */
  idField: 'id' | 'workflow' | 'stream';
  /** Table of the in-memory store */
  table: 'features' | 'business_objects' | 'workflows' | 'streams';
  /** List of the catalog model (CatalogModel) */
  modelKey: 'features' | 'objects' | 'workflows' | 'streams';
  /** Readable name, singular */
  label: string;
  /** Names must be unique per component (duplicate_name); workflow names are optional and not checked */
  uniqueName: boolean;
  /** Fields an API answer adds for the UI that are never written (the hierarchical object list) */
  uiOnly: readonly string[];
}

export const KIND_INFO: { readonly [K in EntityKind]: KindInfo & { kind: K } } = {
  feature: { kind: 'feature', idField: 'id', table: 'features', modelKey: 'features', label: 'feature', uniqueName: true, uiOnly: [] },
  business_object: { kind: 'business_object', idField: 'id', table: 'business_objects', modelKey: 'objects', label: 'business object', uniqueName: true, uiOnly: ['childObjects'] },
  workflow: { kind: 'workflow', idField: 'workflow', table: 'workflows', modelKey: 'workflows', label: 'workflow', uniqueName: false, uiOnly: [] },
  stream: { kind: 'stream', idField: 'stream', table: 'streams', modelKey: 'streams', label: 'stream', uniqueName: true, uiOnly: [] },
};

export const isEntityKind = (value: unknown): value is EntityKind => typeof value === 'string' && (ENTRY_KINDS as readonly string[]).includes(value);

/** Kind from user input; 'function' is the old name of 'feature' (PRODUCTCREATOR-28). null: not a kind */
export const normalizeKind = (kind: unknown): EntityKind | null => {
  const k = kind === 'function' ? 'feature' : kind;
  return isEntityKind(k) ? k : null;
};

/** The id of an entry of a kind ('' when missing) */
export const idOf = (kind: EntityKind, data: unknown): string => {
  const rec = (data ?? {}) as Record<string, unknown>;
  return String(rec[KIND_INFO[kind].idField] ?? '');
};

/** Data as it is written to YAML: no undefined values, no UI-only fields of its kind */
export function writable(kind: EntityKind, data: unknown): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(data ?? {})) as Record<string, unknown>;
  for (const field of KIND_INFO[kind].uiOnly) delete copy[field];
  return copy;
}

/** For an exhaustive switch over kinds: a new kind that is not handled fails to compile */
export function assertNever(value: never): never {
  throw new Error(`Unhandled kind: ${String(value)}`);
}
