import * as path from 'path';
import { resolveCodeLink } from '../codePath';
import type { ProjectModel } from '../project/model';
import { kindOf, type BusinessObject, type Feature } from '../types';
import { linkReasons } from './codeLinks';
import type { CatalogModel, ModelEntry } from './model';

/**
 * The data of the link review of one entry (PRODUCTCREATOR-66, mcp.links.review): the link values, the paths of the
 * code, one question per link kind and the reasons why auto cannot work. Read only; the route GET /api/links/review
 * returns it and the MCP prompt check_links turns it into a message.
 */
export const LINK_KINDS = ['feature', 'business_object'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface LinkReviewData {
  kind: LinkKind;
  id: string;
  name: string;
  /** links_check of the entry, agent when not set */
  mode: 'auto' | 'agent';
  /** Why auto cannot work (agent mode only), empty when it can */
  reasons: string[];
  links: string[];
  codePaths: string[];
  questions: string[];
}

/** An error with the HTTP status the route answers with */
export class LinkReviewError extends Error {
  constructor(message: string, readonly status: 400 | 404) {
    super(message);
  }
}

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Why auto cannot work for the entry (from the checks of the catalog), empty when it can */
function autoReasons(model: CatalogModel, kind: LinkKind, entry: ModelEntry<Feature> | ModelEntry<BusinessObject>): string[] {
  if (!model.context) return [];
  const asAuto = { ...entry, data: { ...entry.data, links_check: 'auto' as const } };
  const probe: CatalogModel =
    kind === 'feature'
      ? { ...model, features: model.features.map((e) => (e === entry ? (asAuto as ModelEntry<Feature>) : e)), objects: [] }
      : { ...model, objects: model.objects.map((e) => (e === entry ? (asAuto as ModelEntry<BusinessObject>) : e)), features: [] };
  return linkReasons(probe, model.context)
    .filter((r) => r.kind === kind && r.id === entry.data.id)
    .map((r) => r.message);
}

/** The review data of a feature or business object of the project; throws LinkReviewError (400 unknown kind, 404 unknown id) */
export function reviewLinks(model: CatalogModel, project: ProjectModel, kind: string, id: string): LinkReviewData {
  if (!(LINK_KINDS as readonly string[]).includes(kind)) throw new LinkReviewError(`Unknown kind "${kind}": use ${LINK_KINDS.join(' or ')}`, 400);
  const list = (kind === 'feature' ? model.features : model.objects) as ModelEntry<Feature | BusinessObject>[];
  const found = list.find((e) => e.data.id === id);
  const own = found && project.components.find((c) => c.id === found.component);
  if (!found || !own) throw new LinkReviewError(`${kind} "${id}" not found`, 404);
  const entry = found as ModelEntry<Feature> | ModelEntry<BusinessObject>;
  const mode = entry.data.links_check ?? 'agent';
  const rel = (file: string | null): string => (file ? path.relative(project.root, file).split(path.sep).join('/') : 'unknown');
  const links: string[] = [];
  const questions: string[] = [];
  const codePaths: string[] = [];
  const component = (ref: string) => project.components.find((c) => c.slug === ref || c.id === ref);

  if (kind === 'feature') {
    const f = entry.data as Feature;
    const calls = f.calls ?? [];
    const objects = f.objects ?? [];
    const refs = f.code_refs ?? [];
    links.push(`calls: ${calls.length ? calls.join(', ') : '(none)'}`);
    links.push(`objects: ${objects.length ? objects.map((o) => `${o.id} (${o.access})`).join(', ') : '(none)'}`);
    links.push(`source_file: ${f.source_file ?? '(none)'}`);
    links.push(`code_refs: ${refs.length ? refs.map((r) => `${r.component}:${r.file}${r.symbol ? `#${r.symbol}` : ''}${r.role ? ` (${r.role})` : ''}`).join(', ') : '(none)'}`);
    if (f.source_file) codePaths.push(`source_file: ${rel(resolveCodeLink(project.root, own.codeBasePath ?? own.path, f.source_file))}`);
    for (const r of refs) {
      const c = component(r.component);
      codePaths.push(`code_ref ${r.component}:${r.file}${r.symbol ? `#${r.symbol}` : ''}: ${c ? rel(resolveCodeLink(project.root, c.codeBasePath ?? c.path, r.file)) : 'unknown component'}`);
    }
    if (mode === 'auto') {
      questions.push('calls: not asked. The application compares the calls with the code of the feature (validate_catalog: code_call_missing, code_call_extra).');
    } else {
      for (const cid of calls) questions.push(`calls ${cid}: does the code of this feature call the feature ${cid} (by import and name), directly or through a helper it owns?`);
      questions.push('calls (missing): does the code call a feature of the catalog that calls does not list?');
    }
    for (const o of objects) questions.push(`objects ${o.id}: does the code ${o.access === 'write' ? 'create, change or delete' : 'only read'} the data of ${o.id}? Is the access ${o.access} right?`);
    questions.push('objects (missing): does the code read or write a business object that objects does not list?');
    questions.push('source_file: does the file exist, and is it the code of this feature?');
    for (const r of refs) questions.push(`code_refs ${r.file}${r.symbol ? `#${r.symbol}` : ''}: does the file exist${r.symbol ? ', does it declare the symbol' : ''}, and does it play the role${r.role ? ` "${r.role}"` : ''} for this feature?`);
  } else {
    const o = entry.data as BusinessObject;
    const fields = o.fields ?? [];
    const tables = o.tables ?? [];
    const computedBy = o.computedBy ?? [];
    links.push(`kind: ${kindOf(o)}`);
    links.push(`fields: ${fields.length ? fields.map((x) => `${x.name}: ${x.type}`).join(', ') : '(none)'}`);
    links.push(`tables: ${tables.length ? tables.map((t) => t.name).join(', ') : '(none)'}`);
    links.push(`computedBy: ${computedBy.length ? computedBy.join(', ') : '(none)'}`);
    codePaths.push(`component ${own.slug}: ${rel(own.codeBasePath ?? own.path)}`);
    if (own.dbSchemaPath) codePaths.push(`Prisma schema: ${rel(own.dbSchemaPath)}`);
    if (mode === 'auto') {
      questions.push('fields: not asked. The application compares the fields with the Prisma model of the object (validate_catalog: code_field_missing, code_field_extra).');
    } else {
      for (const x of fields) questions.push(`fields ${x.name}: does the code or the schema have this field, with a type that matches ${x.type}?`);
      questions.push('fields (missing): does the code or the schema have a field that fields does not list?');
    }
    for (const t of tables) questions.push(`tables ${t.name}: does this table exist in the schema or migrations?`);
    questions.push('tables (missing): does the code use a table of this object that tables does not list?');
    for (const cid of computedBy) questions.push(`computedBy ${cid}: does the feature ${cid} produce this object in its code?`);
    if (kindOf(o) === 'computed') questions.push('computedBy (missing): does another feature produce this object?');
  }

  return {
    kind: kind as LinkKind,
    id: entry.data.id,
    name: entry.data.name,
    mode,
    reasons: mode === 'agent' ? autoReasons(model, kind as LinkKind, entry).map(flat) : [],
    links,
    codePaths,
    questions,
  };
}
