import * as path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ENTRY_KINDS, idOf, KIND_INFO, type EntityKind } from '@pc/core/catalog/kinds';
import { CONTEXT_LISTS, deleteComponent, mergeProjectPatch, readProject, saveComponent, updateProject, type ComponentInput, type ComponentModel, type ContextListKey, type ProjectModel, type ProjectPatch } from '@pc/core/project/model';
import { mergePatch } from '@pc/core/utils/merge-patch';
import type { HandOver } from '@pc/core/spec/work';
import { describeReport, limitsView, resolveLimits } from '@pc/core/spec/limits';
import { catalogSchemas } from '@pc/core/validation/schemas';
import type { ActionLog } from './audit.js';
import { compactArgs } from './audit.js';
import type { McpHost, Principal } from './host.js';

/** Entity kinds of the feature catalog and how the core API addresses them */
/** API of every entry kind; the kinds and their id fields come from the registry (PRODUCTCREATOR-45) */
const KINDS: { readonly [K in EntityKind]: { list: string; save: string; key: string; idOf: (e: Rec) => string } } = {
  feature: { list: '/api/features', save: '/api/save-feature', key: 'data', idOf: (e) => idOf('feature', e) },
  business_object: { list: '/api/business-objects', save: '/api/save-business-object', key: 'businessObject', idOf: (e) => idOf('business_object', e) },
  workflow: { list: '/api/workflows', save: '/api/save-workflow', key: 'workflow', idOf: (e) => idOf('workflow', e) },
  stream: { list: '/api/streams', save: '/api/save-stream', key: 'stream', idOf: (e) => idOf('stream', e) },
};
type Kind = EntityKind;
/** Kinds accepted in tool inputs: the registry plus 'function', the old name of 'feature' */
const KIND_INPUT = [...ENTRY_KINDS, 'function'] as const;
type Rec = Record<string, unknown>;

const kindSchema = z
  .enum(KIND_INPUT)
  .describe("Catalog entry type. A feature is a business capability (id <bounded_context>.<entity>.<action>); 'function' is its old name, accepted for one version");
/** 'function' → 'feature' (renamed in PRODUCTCREATOR-28) */
const kindOf = (kind: z.infer<typeof kindSchema>): Kind => (kind === 'function' ? 'feature' : kind);
const projectArg = z.string().describe('Project id, slug, name or root path (see list_projects)');
const componentArg = z.string().describe('Component (service/library) id or slug (see list_components)');

class ToolError extends Error {}

const MAX_LIST = 500;
const TIMEOUT_MIN_S = 10;
const TIMEOUT_MAX_S = 600;
const TIMEOUT_DEFAULT_S = 30;
const timeoutArg = z
  .number()
  .int()
  .min(TIMEOUT_MIN_S)
  .max(TIMEOUT_MAX_S)
  .optional()
  .describe(`How long the dialog waits for the owner, in seconds (${TIMEOUT_MIN_S} to ${TIMEOUT_MAX_S}, default ${TIMEOUT_DEFAULT_S}); then it closes and the answer is \`timeout\``);
const DEFAULT_LIST = 100;
const SYNC_TIMEOUT_MS = 180_000;

function ok(data: unknown, compact = false): CallToolResult {
  return { content: [{ type: 'text', text: compact ? JSON.stringify(data) : JSON.stringify(data, null, 2) }] };
}
function fail(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

export interface ToolContext {
  host: McpHost;
  principal: Principal;
  audit: ActionLog;
}

function resolveProject(host: McpHost, ref: string): ProjectModel {
  const projects = host.projects();
  const needle = ref.trim();
  const resolved = path.resolve(needle);
  const hits = projects.filter((p) => p.id === needle || p.slug === needle || p.root === resolved);
  const byName = hits.length ? hits : projects.filter((p) => p.name.toLowerCase() === needle.toLowerCase());
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) throw new ToolError(`Project "${ref}" is ambiguous: use one of the ids ${byName.map((p) => p.id).join(', ')}`);
  throw new ToolError(`Project "${ref}" is not open in Product Creator. Open projects: ${projects.map((p) => p.slug).join(', ') || 'none'}`);
}

function resolveComponent(project: ProjectModel, ref: string): ComponentModel {
  const hit = project.components.find((c) => c.id === ref || c.slug === ref);
  if (!hit) throw new ToolError(`Component "${ref}" not found in project ${project.slug}. Components: ${project.components.map((c) => c.slug).join(', ') || 'none'}`);
  return hit;
}

const componentSummary = (c: ComponentModel) => ({
  id: c.id,
  kind: c.kind,
  slug: c.slug,
  name: c.name,
  description: c.description,
  path: c.path,
  catalog: c.catalog,
  codeBasePath: c.codeBasePath,
  dbSchemaPath: c.dbSchemaPath,
  openapi: c.openapi,
  openapiGenerate: Boolean(c.openapiGenerate),
  dependsOn: c.dependsOn,
  emits: c.emits,
});

/**
 * Issues of a rejection as every other answer shows them (PRODUCTCREATOR-45, item 5): the component as its slug,
 * the file relative to its project, whatever project of the workspace they belong to.
 */
function presentIssues(host: McpHost, issues: unknown[]): unknown[] {
  const projects = host.projects();
  return issues.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const issue = raw as Issue;
    const owner = projects.find((p) => p.components.some((c) => c.id === issue.component)) ?? (issue.file ? projects.find((p) => !path.relative(p.root, issue.file as string).startsWith('..')) : undefined);
    const slug = owner?.components.find((c) => c.id === issue.component)?.slug;
    return { ...issue, ...(slug ? { component: slug } : {}), ...(issue.file && owner ? { file: relativeSpec(owner, issue.file) } : {}) };
  });
}

async function api(host: McpHost, method: string, url: string, body?: unknown): Promise<unknown> {
  const res = await host.api({ method, url, body: body === undefined ? undefined : JSON.stringify(body) });
  let json: unknown;
  try {
    json = res.body ? JSON.parse(res.body) : undefined;
  } catch {
    json = res.body;
  }
  if (res.status >= 400) {
    const err = json as { error?: string; details?: unknown; issues?: unknown[] } | undefined;
    const details = err?.details ? ` ${JSON.stringify(err.details)}` : '';
    // model validation of the save handlers (PRODUCTCREATOR-29): the write was rejected, nothing changed
    const issues = err?.issues?.length ? `\nissues: ${JSON.stringify(presentIssues(host, err.issues))}` : '';
    throw new ToolError(`${err?.error ?? `HTTP ${res.status}`}${details}${issues}`);
  }
  return json;
}

const summarize = (kind: Kind, e: Rec): Rec => {
  switch (kind) {
    case 'feature':
      return { id: e.id, name: e.name, bounded_context: e.bounded_context, entity: e.entity, action: e.action, lifecycle: e.lifecycle, owner: e.owner, source_file: e.source_file, apis: e.apis, tags: e.tags };
    case 'business_object':
      return { id: e.id, name: e.name, lifecycle: e.lifecycle, owner: e.owner, fields: Array.isArray(e.fields) ? e.fields.length : 0 };
    case 'workflow':
      return { workflow: e.workflow, name: e.name, lifecycle: e.lifecycle, steps: Array.isArray(e.steps) ? e.steps.length : 0 };
    case 'stream':
      return { stream: e.stream, name: e.name, lifecycle: e.lifecycle, goal: e.goal, stages: Array.isArray(e.stages) ? e.stages.length : 0 };
  }
};

/** Pending (draft, approved) changes of a project per entry: `<kind>|<id>` → change ids (PRODUCTCREATOR-44) */
interface ChangeRow {
  change: string;
  name: string;
  lifecycle: string;
  tickets: string[];
  component?: string;
  entries: { kind: string; id: string; op: string }[];
  errors: number;
  warnings: number;
}
async function pendingChanges(host: McpHost, project: ProjectModel): Promise<Map<string, string[]>> {
  const ids = new Set(project.components.map((c) => c.id));
  const rows = (await api(host, 'GET', '/api/changes')) as ChangeRow[];
  const pending = new Map<string, string[]>();
  for (const c of rows) {
    if ((c.lifecycle !== 'draft' && c.lifecycle !== 'approved') || (c.component && !ids.has(c.component))) continue;
    for (const e of c.entries) pending.set(`${e.kind}|${e.id}`, [...(pending.get(`${e.kind}|${e.id}`) ?? []), c.change]);
  }
  return pending;
}

async function listEntries(host: McpHost, kind: Kind, component: ComponentModel): Promise<Rec[]> {
  return (await api(host, 'GET', `${KINDS[kind].list}?app=${encodeURIComponent(component.id)}`)) as Rec[];
}

function relativeSpec(project: ProjectModel, file: string): string {
  const rel = path.relative(project.root, file);
  return rel.startsWith('..') ? path.basename(file) : rel;
}

async function pollSync(host: McpHost, componentId: string, kind: 'sync-code' | 'sync-schema', syncId: string, until: string[]): Promise<Rec> {
  const deadline = Date.now() + SYNC_TIMEOUT_MS;
  for (;;) {
    const state = (await api(host, 'GET', `/api/apps/${componentId}/${kind}/status/${syncId}`)) as Rec & { stage?: string; progress?: { error?: string } };
    if (state.stage && (until.includes(state.stage) || state.stage === 'error')) {
      if (state.stage === 'error') throw new ToolError(`Sync failed: ${state.progress?.error ?? 'unknown error'}`);
      return state;
    }
    if (Date.now() > deadline) throw new ToolError(`Sync did not finish within ${SYNC_TIMEOUT_MS / 1000}s (stage: ${state.stage})`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

interface SyncItem {
  key: string;
  name: string;
  status: unknown;
  action: unknown;
  file?: string;
  id?: unknown;
  changes?: unknown;
}

function syncItems(kind: 'sync-code' | 'sync-schema', state: Rec): SyncItem[] {
  if (kind === 'sync-code') {
    return ((state.matchedFunctions as Rec[]) ?? []).map((m) => {
      const ef = (m.exportedFunction ?? {}) as Rec;
      return { key: `${ef.relativePath}:${ef.name}`, name: String(ef.name), file: String(ef.relativePath), status: m.status, action: m.action, id: m.functionId, reason: m.reason, changes: m.changes };
    });
  }
  return ((state.matchedObjects as Rec[]) ?? []).map((m) => {
    const model = (m.prismaModel ?? {}) as Rec;
    return { key: String(model.name), name: String(model.name), status: m.status, action: m.action, id: m.businessObjectId, changes: m.changes };
  });
}

const countBy = (items: SyncItem[]) => {
  const out: Record<string, number> = {};
  for (const i of items) out[String(i.action)] = (out[String(i.action)] ?? 0) + 1;
  return out;
};

async function syncPreview(host: McpHost, component: ComponentModel, kind: 'sync-code' | 'sync-schema', limit: number) {
  const start = (await api(host, 'POST', `/api/apps/${component.id}/${kind}/start`, {})) as { syncId?: string };
  if (!start.syncId) throw new ToolError('Sync did not start');
  const state = await pollSync(host, component.id, kind, start.syncId, ['matching']);
  const items = syncItems(kind, state);
  return { syncId: start.syncId, total: items.length, plannedActions: countBy(items), items: items.slice(0, limit), truncated: items.length > limit };
}

async function syncApply(host: McpHost, component: ComponentModel, kind: 'sync-code' | 'sync-schema', allowDelete: boolean, create: string[] = []) {
  const start = (await api(host, 'POST', `/api/apps/${component.id}/${kind}/start`, {})) as { syncId?: string };
  if (!start.syncId) throw new ToolError('Sync did not start');
  const state = await pollSync(host, component.id, kind, start.syncId, ['matching']);
  const items = syncItems(kind, state);
  const overrides: Record<string, string> = {};
  let skippedDeletes = 0;
  for (const i of items) {
    if (kind === 'sync-code' && i.status === 'stale') {
      // features whose code file is gone: unlink only when allowed
      if (allowDelete) overrides[i.key] = 'unlink';
      else skippedDeletes++;
    } else if (!allowDelete && (i.action === 'delete' || i.action === 'unlink')) {
      overrides[i.key] = 'skip';
      skippedDeletes++;
    }
  }
  // code sync: create features only for the candidates named by the caller (PRODUCTCREATOR-30)
  const unknown = create.filter((key) => !items.some((i) => i.key === key && i.status === 'candidate'));
  if (unknown.length) throw new ToolError(`Not candidates of this sync (see sync_code_preview): ${unknown.join(', ')}`);
  for (const key of create) overrides[key] = 'create';
  await api(host, 'POST', `/api/apps/${component.id}/${kind}/actions`, { syncId: start.syncId, actions: overrides });
  await api(host, 'POST', `/api/apps/${component.id}/${kind}/execute`, { syncId: start.syncId });
  await pollSync(host, component.id, kind, start.syncId, ['completed']);
  await host.changed?.();
  const applied = items.map((i) => ({ ...i, action: overrides[i.key] ?? i.action })).filter((i) => i.action !== 'skip');
  return {
    syncId: start.syncId,
    applied: countBy(applied),
    skippedDeletes,
    note: skippedDeletes ? `${kind === 'sync-code' ? 'unlink' : 'delete'} actions were skipped; pass ${kind === 'sync-code' ? 'allow_unlink' : 'allow_delete'}=true to apply them` : undefined,
  };
}

/** Model checks are global; tools report the entries of one project, with component slugs instead of ids */
type Issue = { severity: string; code: string; kind: string; id: string; field?: string; message: string; file?: string; component?: string };
function projectView<T extends { component?: string; file?: string }>(project: ProjectModel, items: T[], keepOthers = false): (T & { component?: string })[] {
  const slugs = new Map(project.components.map((c) => [c.id, c.slug]));
  return items
    .filter((i) => keepOthers || (i.component !== undefined && slugs.has(i.component)))
    .map((i) => ({ ...i, component: i.component ? slugs.get(i.component) ?? i.component : undefined, ...(i.file ? { file: relativeSpec(project, i.file) } : {}) }));
}

/** A change to plan into (PRODUCTCREATOR-44): an id (the ticket key), or the id with name, description and tickets */
const changeArg = z
  .union([
    z.string(),
    z.object({
      id: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
      tickets: z.array(z.string()).optional(),
      i18n: z.record(z.string(), z.object({ name: z.string().optional(), description: z.string().optional() })).optional().describe('Translations of name and description: { ru: { name, description } }'),
    }),
  ])
  .optional()
  .describe(
    'Plan into a change instead of the entries (PRODUCTCREATOR-44): the proposed versions go to changes/<id>.yml (a draft, created if missing) and the entries stay as they are until the change is approved and implemented. Use it for work on entries that are approved or implemented; the id is usually the ticket key.'
  );

const planChangeSchema = z.object({
  kind: z.enum(KIND_INPUT).describe("Entry type ('function' = old name of 'feature')"),
  op: z.enum(['upsert', 'delete']).optional().describe('upsert (default): create or replace the entry with data; delete: remove entry `id`'),
  data: z.record(z.string(), z.unknown()).optional().describe('Full proposed entry (for upsert)'),
  id: z.string().optional().describe('Entry id (for delete)'),
  component: componentArg.optional().describe('Component the entry goes to (default: where it is now)'),
});

/**
 * Input of update_project (PRODUCTCREATOR-45, item 3): every field of ProjectPatch except the app-only ones, checked
 * by the compiler — a field added to the project model without an MCP input fails to compile here.
 * App-only: slug, docs, catalogRoot (structure and paths of the project, changed in the Workspace).
 */
type AppOnlyProjectKeys = 'slug' | 'docs' | 'catalogRoot';
const updateProjectInput = {
  project: projectArg,
  limits: z.unknown().optional().describe('Refused: the size limits of work packages are changed by a person in the project form of the app, never through MCP (get_project shows them)'),
  name: z.string().optional(),
  description: z.string().optional(),
  vision: z.string().optional(),
  goals: z
    .array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() }))
    .optional()
    .describe('Goals of the product (G1, G2, …): a short name and an optional description; features and streams name the goals they serve in `goals`'),
  actors: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() })).optional(),
  systems: z
    .array(z.object({ id: z.string(), name: z.string(), description: z.string().optional(), emits: z.array(z.string()).optional(), consumes: z.array(z.string()).optional() }))
    .optional()
    .describe('External systems the product works with (error tracker, issue tracker, release host): the events they emit count as emitted, those they consume as consumed'),
  glossary: z.array(z.object({ term: z.string(), definition: z.string() })).optional(),
  tracker: z.object({ issueUrl: z.string() }).nullable().optional(),
  languages: z.array(z.string()).nullable().optional().describe('Languages of the content, first = primary, e.g. ["ru", "en"]'),
  i18n: z.record(z.string(), z.record(z.string(), z.unknown())).nullable().optional().describe('Translations of the product context: { <lang>: { description, vision, goals: { G1: { name, description } }, actors: { <id>: { name, description } }, systems: { <id>: { name, description } }, glossary: { <term>: { definition } } } }'),
  screenshots: z
    .object({
      baseUrl: z.string().optional(),
      env: z.record(z.string(), z.string()).optional(),
      setup: z.array(z.object({ command: z.string(), cwd: z.string().optional(), timeoutSec: z.number().optional() })).optional(),
      start: z.array(z.object({ command: z.string(), cwd: z.string().optional(), timeoutSec: z.number().optional(), readyUrl: z.string().optional(), readyTimeoutSec: z.number().optional() })).optional(),
      capture: z.object({ command: z.string(), cwd: z.string().optional(), timeoutSec: z.number().optional() }),
      teardown: z.array(z.object({ command: z.string(), cwd: z.string().optional(), timeoutSec: z.number().optional() })).optional(),
      perLanguage: z.boolean().optional().describe('Capture once per project language (PC_SCREENS_LANGUAGE), images in screens/<lang>/'),
    })
    .nullable()
    .optional()
    .describe('How screenshots are captured: setup → start (background, readyUrl) → capture (the project command; contract: PC_SCREENS_REQUEST) → teardown'),
  spec: z
    .object({
      language: z.string().optional().describe('Language the catalog is written in (en, ru, pt-BR); spec labels follow it'),
      output: z.string().optional().describe('Output folder of product-creator spec, default docs/spec'),
      scopes: z
        .array(z.object({ id: z.string(), name: z.string(), components: z.array(z.string()).optional(), tickets: z.array(z.string()).optional(), lifecycles: z.array(z.string()).optional(), features: z.array(z.string()).optional(), i18n: z.record(z.string(), z.unknown()).optional() }))
        .optional()
        .describe('Saved scopes: a part of the product for specs and documents (ids a-z, 0-9, -). Sent whole; the other spec settings and scopes survive a patch that does not name scopes. A scope a document uses cannot be deleted'),
    })
    .nullable()
    .optional(),
  checks: z
    .object({ mode: z.enum(['advisory', 'strict']).optional(), overrides: z.record(z.string(), z.enum(['off', 'info', 'warning', 'error'])).optional() })
    .nullable()
    .optional()
    .describe('Design checks: advisory (default: one level milder) or strict, and per-code overrides (off, info, warning, error)'),
} satisfies { project: z.ZodTypeAny } & { [K in Exclude<keyof ProjectPatch, AppOnlyProjectKeys>]-?: z.ZodTypeAny };

/** upsert / remove of single items of the context lists (PRODUCTCREATOR-45, item 6), one entry per list of CONTEXT_LISTS */
const listKeys: ContextListKey[] = CONTEXT_LISTS.map((l) => l.key);
const contextListOpsInput = {
  upsert: z
    .object(Object.fromEntries(listKeys.map((k) => [k, z.array(z.record(z.string(), z.unknown())).optional()])) as { [K in ContextListKey]: z.ZodOptional<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>> })
    .optional()
    .describe(`Items to add or change without sending the whole list, keyed by their id (${CONTEXT_LISTS.map((l) => `${l.key}: ${l.idField}`).join(', ')}): a known item is merge-patched, a new one is added`),
  remove: z
    .object(Object.fromEntries(listKeys.map((k) => [k, z.array(z.string()).optional()])) as { [K in ContextListKey]: z.ZodOptional<z.ZodArray<z.ZodString>> })
    .optional()
    .describe('Ids (glossary: terms) of items to remove; their translations are removed too'),
};

/** Fields of a component an agent sets (PRODUCTCREATOR-45, item 7); null clears an optional field on update */
const componentFields = {
  name: z.string().optional(),
  description: z.string().nullable().optional(),
  path: z.string().optional().describe("Source folder relative to the project root ('.' for a single-package repo)"),
  codeBasePath: z.string().nullable().optional().describe('Code base analysed by sync_code_preview, relative to the root'),
  dbSchemaPath: z.string().nullable().optional().describe('Prisma schema used by sync_schema_preview, relative to the root'),
  openapi: z.array(z.string()).optional().describe('OpenAPI spec files relative to the root; [] clears'),
  openapiGenerate: z
    .object({ command: z.string(), cwd: z.string().optional(), timeoutSec: z.number().int().positive().optional() })
    .nullable()
    .optional()
    .describe('Command that generates the OpenAPI spec (run by generate_openapi); null removes it'),
  dependsOn: z.array(z.string()).optional().describe('Component ids or slugs; [] clears'),
  emits: z.array(z.string()).optional().describe('Runtime events the running service emits by itself (unhandled errors, start, scheduled jobs), dotted: app.error.raised; a library declares none'),
};
type ComponentFields = { [K in keyof typeof componentFields]?: z.infer<(typeof componentFields)[K]> };

/** A component with the fields an agent sent: undefined keeps, null clears, references are resolved to ids */
function withComponentFields(project: ProjectModel, base: ComponentInput, fields: ComponentFields): ComponentInput {
  const next: ComponentInput = { ...base };
  if (fields.name !== undefined) next.name = fields.name;
  if (fields.path !== undefined) next.path = fields.path;
  if (fields.description !== undefined) next.description = fields.description ?? undefined;
  if (fields.codeBasePath !== undefined) next.codeBasePath = fields.codeBasePath ?? undefined;
  if (fields.dbSchemaPath !== undefined) next.dbSchemaPath = fields.dbSchemaPath ?? undefined;
  if (fields.openapi !== undefined) next.openapi = fields.openapi;
  if (fields.openapiGenerate !== undefined) next.openapiGenerate = fields.openapiGenerate ?? undefined;
  if (fields.dependsOn !== undefined) next.dependsOn = fields.dependsOn.map((d) => resolveComponent(project, d).id);
  if (fields.emits !== undefined) next.emits = fields.emits;
  return next;
}

/** Tools that change files; offered only to read-write principals (named in the server instructions for read-only ones) */
export const WRITE_TOOLS = ['apply_plan', 'implement_change', 'set_change_lifecycle', 'record_usage', 'update_project', 'create_component', 'update_component', 'delete_component', 'capture_screens', 'create_catalog_entry', 'update_catalog_entry', 'sync_code_apply', 'sync_schema_apply', 'generate_openapi', 'record_acceptance'] as const;

/** The text of a no-go: what is over and what to split; it never has plan content */
export const noGoMessage = (what: string, size: HandOver['size']): string =>
  `no-go: the work of ${what} cannot be handed over because the plan is too large or not valid. Split the plan into smaller changes or entries; the limits are changed by a person in the project form, not through MCP.\n${describeReport(size)}`;

/**
 * The work of a change or a feature of a project (get_work_package, the prompt `implement`): the package, or with
 * no-go only the report (spec.size.check R4). Without a project the only open one is meant. Errors (unknown
 * project, change or feature) are thrown with the reason.
 */
export async function workPackage(host: McpHost, project: string | undefined, target: { change?: string; feature?: string }): Promise<{ project: ProjectModel; handOver: HandOver }> {
  const { change, feature } = target;
  if (!change === !feature) throw new ToolError('Pass change or feature');
  let p: ProjectModel;
  if (project) p = resolveProject(host, project);
  else {
    const open = host.projects();
    if (open.length !== 1) throw new ToolError(`Pass project: open projects are ${open.map((o) => o.slug).join(', ') || 'none'}`);
    p = open[0];
  }
  const res = await host.api({ method: 'GET', url: `/api/work-package?project=${encodeURIComponent(p.id)}&${change ? `change=${encodeURIComponent(change)}` : `feature=${encodeURIComponent(feature as string)}`}` });
  let body: unknown;
  try {
    body = JSON.parse(res.body);
  } catch {
    body = res.body;
  }
  const rec = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  // no-go: the answer has the target and the report only
  if (res.status === 409 && rec.code === 'no_go') return { project: p, handOver: { target: rec.target as HandOver['target'], size: rec.size as HandOver['size'] } };
  if (res.status >= 400) throw new ToolError(typeof rec.error === 'string' ? rec.error : `HTTP ${res.status}`);
  const pkg = body as NonNullable<HandOver['package']>;
  return { project: p, handOver: { target: pkg.target, size: pkg.size ?? { verdict: 'go', bytes: pkg.bytes, criteria: pkg.checklist.length, parts: [] }, package: pkg } };
}

/** All tools. `write: true` tools exist only for read-write principals. */
export function registerTools(server: McpServer, ctx: ToolContext): void {
  const { host, principal, audit } = ctx;

  const define = <S extends z.ZodRawShape>(
    name: string,
    spec: { title: string; description: string; write?: boolean; /** The result as JSON without indentation */ compact?: boolean; input: S },
    run: (args: z.infer<z.ZodObject<S>>) => Promise<unknown>
  ) => {
    const write = spec.write === true;
    if (write && principal.scope !== 'write') return; // not offered to read-only tokens
    server.registerTool(
      name,
      {
        title: spec.title,
        description: spec.description + (write ? ' (changes files; needs a read-write token)' : ''),
        inputSchema: spec.input,
        annotations: { readOnlyHint: !write, destructiveHint: false, openWorldHint: false },
      },
      (async (args: z.infer<z.ZodObject<S>>): Promise<CallToolResult> => {
        const started = Date.now();
        const base = { principal: principal.id, scope: principal.scope, userAgent: principal.userAgent, action: name, write, args: compactArgs(args) };
        if (write && principal.scope !== 'write') {
          audit.record({ ...base, outcome: 'denied', message: 'token is read-only' });
          return fail('This token is read-only');
        }
        try {
          const result = await run(args);
          audit.record({ ...base, outcome: 'ok', durationMs: Date.now() - started });
          return ok(result, spec.compact);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          audit.record({ ...base, outcome: 'error', durationMs: Date.now() - started, message: message.slice(0, 300) });
          return fail(message);
        }
      }) as never
    );
  };

  define('list_projects', { title: 'List projects', description: 'Projects open in Product Creator (the only ones agents can access) with their component counts.', input: {} }, async () =>
    host.projects().map((p) => ({ id: p.id, slug: p.slug, name: p.name, description: p.description, root: p.root, catalogRoot: p.catalogRoot, docs: p.docs, components: p.components.length }))
  );

  define(
    'open_project',
    {
      title: 'Open a project',
      description: 'Ask the owner to open a folder as a project of the workspace. The app shows its own dialog (a folder without product-creator.yml gets the files written) and the workspace changes only after the owner agrees; the answer is `opened`, `declined`, `timeout` (no answer in time) or `unchanged`.',
      write: true,
      input: { folder: z.string().describe('Absolute path of the project folder'), timeout_seconds: timeoutArg },
    },
    async ({ folder, timeout_seconds }) => {
      if (!host.workspace) throw new ToolError('This host cannot open projects');
      if (!path.isAbsolute(folder)) throw new ToolError('folder must be an absolute path');
      return host.workspace.open(path.resolve(folder), timeout_seconds ?? TIMEOUT_DEFAULT_S);
    }
  );

  define(
    'close_project',
    {
      title: 'Close a project',
      description: 'Ask the owner to close a project of the workspace. The app shows its own dialog (the files stay on disk) and the project leaves the workspace only after the owner agrees; the answer is `closed`, `declined`, `timeout` (no answer in time) or `unchanged`.',
      write: true,
      input: { project: projectArg, timeout_seconds: timeoutArg },
    },
    async ({ project, timeout_seconds }) => {
      if (!host.workspace) throw new ToolError('This host cannot close projects');
      return host.workspace.close(resolveProject(host, project), timeout_seconds ?? TIMEOUT_DEFAULT_S);
    }
  );

  define(
    'list_components',
    { title: 'List services and libraries', description: 'Components (services and libraries) of a project with their paths, code base, DB schema and OpenAPI settings.', input: { project: projectArg, kind: z.enum(['service', 'library']).optional() } },
    async ({ project, kind }) => resolveProject(host, project).components.filter((c) => !kind || c.kind === kind).map(componentSummary)
  );

  define(
    'list_catalog',
    {
      title: 'List catalog entries',
      description: 'List catalog entries (features, business objects, workflows, streams) of a project or one component. Returns compact summaries; use get_catalog_entry for the full card. Features carry `source_file` links to the code that implements them.',
      input: {
        project: projectArg,
        kind: kindSchema,
        component: componentArg.optional().describe('Limit to one component; default: all components of the project'),
        query: z.string().optional().describe('Case-insensitive text filter'),
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async ({ project, kind: kindArg, component, query, limit, offset }) => {
      const kind = kindOf(kindArg);
      const p = resolveProject(host, project);
      const components = component ? [resolveComponent(p, component)] : p.components;
      const rows: Rec[] = [];
      const pending = await pendingChanges(host, p);
      for (const c of components) {
        for (const e of await listEntries(host, kind, c)) {
          if (query && !JSON.stringify(e).toLowerCase().includes(query.toLowerCase())) continue;
          const changes = pending.get(`${kind}|${KINDS[kind].idOf(e)}`);
          rows.push({ component: c.slug, ...summarize(kind, e), ...(changes ? { pendingChanges: changes } : {}) });
        }
      }
      const start = offset ?? 0;
      const size = limit ?? DEFAULT_LIST;
      return { total: rows.length, offset: start, items: rows.slice(start, start + size) };
    }
  );

  define(
    'get_project',
    {
      title: 'Get the product context of a project',
      description:
        'Product-level context for specs: vision, goals (G1…), actors (ids that features use in `actors`), external systems (with the events they emit and consume; stream stages name actors or systems in `performed_by`), glossary, tracker (issueUrl with {id}, for ticket links), plus name, description and components.',
      input: { project: projectArg },
    },
    async ({ project }) => {
      const p = resolveProject(host, project);
      return {
        id: p.id, slug: p.slug, name: p.name, description: p.description,
        languages: p.languages ?? [p.spec?.language ?? 'en'], i18n: p.i18n,
        vision: p.vision, goals: p.goals ?? [], actors: p.actors ?? [], systems: p.systems ?? [], glossary: p.glossary ?? [], tracker: p.tracker,
        // design checks: advisory (default) or strict, per-code overrides (PRODUCTCREATOR-61: the skill reads them)
        checks: { mode: p.checks?.mode ?? 'advisory', ...(p.checks?.overrides ? { overrides: p.checks.overrides } : {}) },
        // size limits of work packages (spec.size.check R6): the values in use (null where the value is invalid), which are overridden, which are invalid. Read only: people change them
        limits: limitsView(resolveLimits(p.limits)),
        components: p.components.map((c) => ({ slug: c.slug, kind: c.kind, name: c.name })),
      };
    }
  );

  define(
    'get_spec',
    {
      title: 'Read the generated spec',
      description:
        'The spec (ТЗ) generated from the catalog, for agents. Without `entry`: manifest.json (product context, components, counts, ready=false when the model has errors, the list of entries with their chunk file, and all issues). With `entry` (a `file` from the manifest, e.g. features/catalog.feature.edit.json): that chunk — the feature with requirements, acceptance (verify commands), code places, the business objects it uses with their fields, callers, workflows and its issues. Generated on every call; nothing is written. Use `human: true` for the Markdown people read. `scope` (a saved scope) or `components`, `tickets`, `lifecycles`, `features` give the spec of a part of the product; a chunk outside it is an error that names the scope.',
      input: {
        project: projectArg,
        entry: z.string().optional(),
        human: z.boolean().optional(),
        language: z.string().optional().describe('Language of the human view (one of the project languages; default: primary)'),
        scope: z.string().optional().describe('Id of a saved scope (spec.scopes of product-creator.yml): the spec of a part of the product'),
        components: z.array(z.string()).optional().describe('Scope filter: component slugs'),
        tickets: z.array(z.string()).optional().describe('Scope filter: ticket keys (a release); also selects the entries a live change of the ticket proposes'),
        lifecycles: z.array(z.string()).optional().describe('Scope filter: draft, approved, implemented, deprecated'),
        features: z.array(z.string()).optional().describe('Scope filter: feature ids'),
      },
    },
    async ({ project, entry, human, language, scope, components, tickets, lifecycles, features }) => {
      const p = resolveProject(host, project);
      const filters = [['components', components], ['tickets', tickets], ['lifecycle', lifecycles], ['feature', features]] as const;
      const part = [...(scope ? [`scope=${encodeURIComponent(scope)}`] : []), ...filters.filter(([, v]) => v?.length).map(([k, v]) => `${k}=${encodeURIComponent((v ?? []).join(','))}`)].join('&');
      const query = `project=${encodeURIComponent(p.id)}${part ? `&${part}` : ''}`;
      if (human) return api(host, 'GET', `/api/spec?${query}${language ? `&language=${encodeURIComponent(language)}` : ''}`);
      return api(host, 'GET', `/api/spec?${query}&entry=${encodeURIComponent(entry ?? 'manifest.json')}`);
    }
  );

  define(
    'get_work_package',
    {
      title: 'Get the work package of a change or a feature',
      compact: true,
      description:
        'What you need to build a change (or a feature) and nothing more (PRODUCTCREATOR-61): per entry only what the change adds, changes or removes (requirements and acceptance with verify, other fields from → to, exact, with nested properties and the order of lists; never the full versions), the context it touches (business objects with all their fields, called features, code places with component paths, goals), the issues, and the checklist of acceptance criteria with their verify commands — run every one before implement_change. The package is always complete, never cut: when it is too large (above block of a limit of the project, a part of it above its block, an incomplete package or an invalid limit) the answer is an error with only the report (what is over, its size, the limit, what to split), and nothing of the plan; above warn the package carries `size`, the report. It is JSON without indentation and bytes is its size. Nothing is written.',
      input: { project: projectArg, change: z.string().optional().describe('Change id (usually the ticket key)'), feature: z.string().optional().describe('Feature id, for new work planned without a change') },
    },
    async ({ project, change, feature }) => {
      const { handOver } = await workPackage(host, project, { change, feature });
      if (!handOver.package) throw new ToolError(JSON.stringify({ error: noGoMessage(change ? `change ${change}` : `feature ${feature}`, handOver.size).split('\n')[0], target: handOver.target, size: handOver.size }));
      return handOver.package;
    }
  );

  define(
    'get_catalog_entry',
    {
      title: 'Get a catalog entry',
      description: 'Full card of a feature, business object, workflow or stream. `id` is the feature/business-object id, the workflow key or the stream key.',
      input: { project: projectArg, kind: kindSchema, id: z.string(), component: componentArg.optional() },
    },
    async ({ project, kind: kindArg, id, component }) => {
      const kind = kindOf(kindArg);
      const p = resolveProject(host, project);
      for (const c of component ? [resolveComponent(p, component)] : p.components) {
        const hit = (await listEntries(host, kind, c)).find((e) => KINDS[kind].idOf(e) === id);
        if (hit) {
          const changes = (await pendingChanges(host, p)).get(`${kind}|${id}`);
          return { component: c.slug, entry: hit, ...(changes ? { pendingChanges: changes } : {}) };
        }
      }
      throw new ToolError(`${kind} "${id}" not found in project ${p.slug}`);
    }
  );

  define(
    'get_schema',
    {
      title: 'Get the schema of a catalog entry',
      description:
        'JSON Schema of a feature, business object, workflow or stream card: fields, required fields, id patterns, enums, and `x-audience` (human | agent | both: who a field is for). Read it before writing a card. A feature carries its spec: actors, requirements (R1…), acceptance (A1…, given/when/then or text, `covers` requirement ids, `verify` command), constraints (C1…), decisions (D1…), open_questions (Q1…). A stream has KPIs (K1…) and stages (ST1…) with entry/exit events and the features, workflows and performers (actor or system ids of the project) that do the work.',
      input: { kind: z.enum(KIND_INPUT).describe("'function' is the old name of 'feature'") },
    },
    async ({ kind }) => ({ kind: kind === 'function' ? 'feature' : kind, schema: catalogSchemas[kind === 'function' ? 'feature' : kind] })
  );

  define(
    'validate_catalog',
    {
      title: 'Validate the catalog',
      description:
        'Model problems of a project: references (calls, steps, objects, field types, computedBy, stream workflows), duplicates, id patterns, schemas, and design checks (check: design — architecture vs dependsOn, cycles, events, object usage and kinds, lifecycle consistency, completeness of agreed features, code links, OpenAPI, actors, streams). Design checks are advisory by default: reported one level below their intended severity (`intended`), info for hints; they block nothing unless checks.mode is strict. `severity` filters: error, warning (errors too), info (everything).',
      input: { project: projectArg, component: componentArg.optional(), severity: z.enum(['error', 'warning', 'info']).optional(), limit: z.number().int().min(1).max(MAX_LIST).optional() },
    },
    async ({ project, component, severity, limit }) => {
      const p = resolveProject(host, project);
      const c = component ? resolveComponent(p, component) : undefined;
      const res = (await api(host, 'GET', `/api/validation${c ? `?app=${encodeURIComponent(c.id)}` : ''}`)) as { issues: Issue[] };
      const all = projectView(p, res.issues);
      const rank: Record<string, number> = { error: 0, warning: 1, info: 2 };
      const issues = all.filter((i) => !severity || rank[i.severity] <= rank[severity]).sort((a, b) => rank[a.severity] - rank[b.severity]);
      return {
        errors: all.filter((i) => i.severity === 'error').length,
        warnings: all.filter((i) => i.severity === 'warning').length,
        infos: all.filter((i) => i.severity === 'info').length,
        issues: issues.slice(0, limit ?? DEFAULT_LIST),
      };
    }
  );

  define(
    'check_tickets',
    {
      title: 'Check the ticket keys in the issue tracker',
      description:
        'Checks the ticket keys of the entries and changes of a project in its issue tracker (Settings → Tracker): `unknown_ticket` (warning) for a key the tracker does not have, `ticket_resolved` (info) for an approved or draft entry whose keys are all resolved. When the tracker cannot be reached, has no token or refuses it, the only issue is `tracker_unavailable` (info) with the reason. Answers of the tracker are kept for an hour (`refresh` asks again). The token never leaves the app. Writes nothing.',
      input: { project: projectArg, refresh: z.boolean().optional().describe('Ask the tracker again instead of using the answers kept for an hour'), limit: z.number().int().min(1).max(MAX_LIST).optional() },
    },
    async ({ project, refresh, limit }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'POST', '/api/tracker/check', { project: p.id, ...(refresh ? { refresh: true } : {}) })) as { issues: Issue[] };
      const all = projectView(p, res.issues);
      return {
        warnings: all.filter((i) => i.severity === 'warning').length,
        infos: all.filter((i) => i.severity === 'info').length,
        issues: all.slice(0, limit ?? DEFAULT_LIST),
      };
    }
  );

  define(
    'validate_plan',
    {
      title: 'Check a plan before writing',
      description:
        'Check proposed catalog changes (new or changed features, workflows, business objects, streams; deletions) against the model without writing anything. Returns ok=false and the errors the plan would add (unknown features/objects/types, duplicates, schema), plus problems the touched entries already have. `approval_gaps` lists apart from them what a draft feature of the plan still lacks to be agreed (no description or requirements, a requirement without acceptance, open questions, a criterion without verify) with the level each will have when approved; they never make ok false, close them before the owner sees the change. Write tools run the same check and reject changes that add errors.',
      input: { project: projectArg, changes: z.array(planChangeSchema).min(1).max(200), change: changeArg },
    },
    async ({ project, changes, change }) => {
      const p = resolveProject(host, project);
      const body = changes.map((ch) => ({ ...ch, component: ch.component ? resolveComponent(p, ch.component).id : undefined }));
      const res = (await api(host, 'POST', '/api/validate-plan', { changes: body, project: p.id, ...(change ? { change } : {}) })) as { ok: boolean; introduced: Issue[]; existing: Issue[]; approval_gaps?: unknown[]; size?: unknown };
      // with a change: the report of the sizes of the whole change as it would be stored (spec.size.check R5)
      return { ok: res.ok, introduced: projectView(p, res.introduced, true), existing: projectView(p, res.existing, true), approval_gaps: res.approval_gaps ?? [], ...(res.size ? { size: res.size } : {}) };
    }
  );

  define(
    'impact_of_change',
    {
      title: 'Impact of changing a feature or object',
      description:
        'What a change of a business object or a feature affects: features that use the object (read/write) or call the feature, their callers (one level), workflows that contain them, objects whose fields reference the object; for a feature also the features it calls and the objects it uses, and per spec item (R1, A1, …) the items of other features that refer to it (spec_refs: <featureId>#R1 in texts, covers, refines, supersedes).',
      input: { project: projectArg, kind: z.enum(['business_object', 'feature', 'function']), id: z.string() },
    },
    async ({ project, kind, id }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'GET', `/api/impact?kind=${kind === 'function' ? 'feature' : kind}&id=${encodeURIComponent(id)}`)) as Record<string, unknown> & {
        features: { component?: string }[];
        workflows: { component?: string }[];
        objects: { component?: string }[];
        calls: { component?: string }[];
      };
      return { ...res, features: projectView(p, res.features, true), workflows: projectView(p, res.workflows, true), objects: projectView(p, res.objects, true), calls: projectView(p, res.calls, true) };
    }
  );

  define(
    'find_duplicates',
    {
      title: 'Find duplicates',
      description:
        'Before creating an entry: pass the proposed name and/or id to get existing entries with the same name (ignoring case, spaces, punctuation), the same id, or (features) the same <entity>.<action> in another bounded context. Without name/id: duplicate ids and names already in the catalog.',
      input: { project: projectArg, kind: z.enum(KIND_INPUT).optional(), name: z.string().optional(), id: z.string().optional() },
    },
    async ({ project, kind, name, id }) => {
      const p = resolveProject(host, project);
      const q = new URLSearchParams();
      if (kind) q.set('kind', kind === 'function' ? 'feature' : kind);
      if (name) q.set('name', name);
      if (id) q.set('id', id);
      const res = (await api(host, 'GET', `/api/duplicates?${q}`)) as { issues: Issue[]; matches: { component?: string }[] };
      // matches of the queried project only: what a new entry of this project would duplicate (PRODUCTCREATOR-83)
      return { matches: projectView(p, res.matches), issues: projectView(p, res.issues) };
    }
  );

  define(
    'get_object',
    {
      title: 'Get a business object',
      description: 'A business object with its fields (name, type, description) and tables, and the features that read or write it. Use it to check which fields exist before planning a change.',
      input: { project: projectArg, id: z.string().describe('Business object id'), component: componentArg.optional() },
    },
    async ({ project, id, component }) => {
      const p = resolveProject(host, project);
      for (const c of component ? [resolveComponent(p, component)] : p.components) {
        const hit = (await listEntries(host, 'business_object', c)).find((e) => e.id === id);
        if (!hit) continue;
        const { childObjects: _children, ...object } = hit;
        const impact = (await api(host, 'GET', `/api/impact?kind=business_object&id=${encodeURIComponent(id)}`)) as { features: { id: string; via: string; component?: string }[] };
        const usedBy = projectView(p, impact.features, true).filter((f) => f.via.startsWith('objects:'));
        return { component: c.slug, object, usedBy };
      }
      throw new ToolError(`business_object "${id}" not found in project ${p.slug}`);
    }
  );

  define(
    'list_interfaces',
    {
      title: 'List API operations',
      description: 'OpenAPI operations of the services of a project (from the committed or generated specs).',
      input: { project: projectArg, component: componentArg.optional(), query: z.string().optional(), limit: z.number().int().min(1).max(MAX_LIST).optional() },
    },
    async ({ project, component, query, limit }) => {
      const p = resolveProject(host, project);
      const out: Rec[] = [];
      for (const c of component ? [resolveComponent(p, component)] : p.components) {
        const res = (await api(host, 'GET', `/api/interfaces?app=${encodeURIComponent(c.id)}`)) as { specs: { file: string; title?: string; version?: string; error?: string; missing?: boolean; operations: Rec[] }[] }[];
        for (const entry of res) {
          for (const spec of entry.specs) {
            const ops = spec.operations.filter((o) => !query || JSON.stringify(o).toLowerCase().includes(query.toLowerCase()));
            out.push({ component: c.slug, spec: relativeSpec(p, spec.file), title: spec.title, version: spec.version, error: spec.error, missing: spec.missing, operationCount: spec.operations.length, operations: ops.slice(0, limit ?? DEFAULT_LIST) });
          }
        }
      }
      return out;
    }
  );

  define(
    'get_openapi_status',
    { title: 'OpenAPI generation status', description: 'Which components can generate an OpenAPI spec, spec files and the state of the last generation.', input: { project: projectArg } },
    async ({ project }) => {
      const p = resolveProject(host, project);
      return host.generation.info(p).map((i) => ({ component: p.components.find((c) => c.id === i.componentId)?.slug, canGenerate: i.canGenerate, specs: i.specs, state: i.status.state, message: i.status.message, operations: i.status.operations }));
    }
  );

  define(
    'sync_code_preview',
    {
      title: 'Preview code sync',
      description:
        'Analyse the code base of a component and match exported code functions with catalog features (code functions implement features; they are not features). Status per code function: linked (feature already points to it), proposed (an existing feature matches by mapping, file+name or name/entity/action; action link sets its source_file and calls), candidate (no feature; skipped unless sync_code_apply gets it in `create`, or link it yourself with update_catalog_entry source_file), stale (feature points to a file that is gone; unlink clears source_file). Nothing is written.',
      input: { project: projectArg, component: componentArg, limit: z.number().int().min(1).max(MAX_LIST).optional() },
    },
    async ({ project, component, limit }) => {
      const c = resolveComponent(resolveProject(host, project), component);
      return syncPreview(host, c, 'sync-code', limit ?? DEFAULT_LIST);
    }
  );

  define(
    'sync_schema_preview',
    {
      title: 'Preview Prisma schema sync',
      description: 'Match Prisma models of a component with catalog business objects. Nothing is written.',
      input: { project: projectArg, component: componentArg, limit: z.number().int().min(1).max(MAX_LIST).optional() },
    },
    async ({ project, component, limit }) => {
      const c = resolveComponent(resolveProject(host, project), component);
      return syncPreview(host, c, 'sync-schema', limit ?? DEFAULT_LIST);
    }
  );

  define(
    'apply_plan',
    {
      title: 'Apply a plan',
      write: true,
      description:
        'Write several catalog changes at once (same `changes` as validate_plan: upserts and deletes of features, business objects, workflows, streams). The plan is checked as a whole, so entries that reference each other can be written together in any order. Nothing is written if the plan adds errors (the issues are returned); after a failed write the files of that write are put back (a file that someone changed meanwhile is left as it is, and the answer names it). `component` is required for new entries. With `change` the plan is written into that change (changes/<id>.yml) and checked against the planned model; the entries are not touched. A plan that changes the entries of an approved change makes it a draft again (the answer has lifecycle and a note): the product owner approves it again. The answer has `approval_gaps` like validate_plan.',
      input: { project: projectArg, changes: z.array(planChangeSchema).min(1).max(200), change: changeArg },
    },
    async ({ project, changes, change }) => {
      const p = resolveProject(host, project);
      const body = changes.map((ch) => ({ ...ch, component: ch.component ? resolveComponent(p, ch.component).id : undefined }));
      const res = (await api(host, 'POST', '/api/apply-plan', { changes: body, project: p.id, ...(change ? { change } : {}) })) as {
        applied?: { kind: string; op: string; id: string; created: boolean }[];
        change?: string;
        created?: boolean;
        proposed?: { kind: string; op: string; id: string }[];
        lifecycle?: string;
        note?: string;
        size?: unknown;
        warnings: Issue[];
        approval_gaps?: unknown[];
      };
      await host.changed?.();
      if (res.change) return { change: res.change, created: res.created, lifecycle: res.lifecycle, ...(res.note ? { note: res.note } : {}), proposed: res.proposed, size: res.size, warnings: projectView(p, res.warnings, true), approval_gaps: res.approval_gaps ?? [] };
      return { applied: res.applied, warnings: projectView(p, res.warnings, true), approval_gaps: res.approval_gaps ?? [] };
    }
  );

  // changes of the catalog (PRODUCTCREATOR-44, mcp.change.manage)
  define(
    'list_changes',
    {
      title: 'List planned changes',
      description:
        'Planned changes of a project (changes/<id>.yml): id, name, lifecycle (draft → approved → implemented, or removed), tickets, the entries each proposes and its issue counts. A change holds proposed versions of entries; the entries stay as they are until it is implemented.',
      input: { project: projectArg, lifecycle: z.enum(['draft', 'approved', 'implemented', 'removed']).optional() },
    },
    async ({ project, lifecycle }) => {
      const p = resolveProject(host, project);
      const ids = new Set(p.components.map((c) => c.id));
      const slugs = new Map(p.components.map((c) => [c.id, c.slug]));
      const rows = (await api(host, 'GET', '/api/changes')) as ChangeRow[];
      return rows.filter((c) => (!c.component || ids.has(c.component)) && (!lifecycle || c.lifecycle === lifecycle)).map((c) => ({ ...c, component: c.component ? slugs.get(c.component) : undefined }));
    }
  );

  define(
    'get_change',
    {
      title: 'Get a planned change',
      description:
        'A change with, per entry, the current and the proposed version (`current`, `data`), whether the entry was edited since the proposal (`stale`), and the issues of the change (what it brings to the planned model; change_stale, change_conflict, change_unknown_entry).',
      input: { project: projectArg, id: z.string() },
    },
    async ({ project, id }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'GET', `/api/change?id=${encodeURIComponent(id)}&app=${encodeURIComponent(p.id)}`)) as { change: Rec; component?: string; issues: Issue[] };
      return { change: res.change, component: p.components.find((c) => c.id === res.component)?.slug, issues: projectView(p, res.issues, true) };
    }
  );

  define(
    'set_change_lifecycle',
    {
      title: 'Approve or drop a change',
      write: true,
      description:
        'Set the lifecycle of a change: approved (agreed, ready to build), draft (back to work) or removed (dropped). Approve only what the product owner agreed. Implementing is implement_change.',
      input: { project: projectArg, id: z.string(), lifecycle: z.enum(['draft', 'approved', 'removed']) },
    },
    async ({ project, id, lifecycle }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'POST', '/api/change-lifecycle', { id, lifecycle, project: p.id })) as Rec;
      await host.changed?.();
      return res;
    }
  );

  define(
    'implement_change',
    {
      title: 'Implement a change',
      write: true,
      description:
        'Write an approved change into its entries (all of them, or nothing) and mark it implemented; it stays as the record of what changed. An entry proposed as draft is written as approved (the owner approved it with the change) and listed in `approved` of the answer; every other lifecycle is written as proposed, and implementing never sets implemented: after the code is done and verified, set those entries to implemented with update_catalog_entry. A draft, stale or conflicting change is refused with the reason (also a new entry that would be incomplete as approved, in strict mode). Implement when the code of the change is done.',
      input: { project: projectArg, id: z.string() },
    },
    async ({ project, id }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'POST', '/api/implement-change', { id, project: p.id })) as Rec & { warnings?: Issue[] };
      await host.changed?.();
      return { ...res, ...(res.warnings ? { warnings: projectView(p, res.warnings, true) } : {}) };
    }
  );

  define(
    'record_usage',
    {
      title: 'Record the token usage of a run',
      write: true,
      description:
        'Save the tokens a run reported for a change (PRODUCTCREATOR-64, PRODUCTCREATOR-76): the records are kept in the repository next to the change (usage/<change>.yml; not part of the change, its brief or the spec) and summed by feature, change, ticket, role and model (get_usage, the Token spent mode of the Graph page). Record only numbers the client reported (the completion notification of a sub-agent, a transcript, a hook); when it reports nothing, record nothing: usage that is not reported is shown as no data. A run may report several models: each model is a separate record with the same `run` id; a new record of the same change, run and model (empty model when none was reported) replaces the earlier one. At least one of `model` (non-empty) or `total` is required; a model without `total` records the model with an unknown count; `total` without `model` records an attributable total with unknown model breakdown. Token parts (input, output, cache_read, cache_write) only when `total` is given. `features` are features of the change the run worked on; leave it out when the run covered the whole change. A record with an unknown change, a feature outside the change, a bad run id, neither model nor total, or a negative or fractional number is refused and names the field.',
      input: {
        project: projectArg,
        change: z.string().describe('Id of the change the run worked on'),
        features: z.array(z.string()).optional().describe('Features of the change the run worked on; omit when it covered the whole change'),
        role: z.enum(['planner', 'implementer', 'reviewer', 'other']),
        agent: z.string().describe('The client that ran the model (claude-code, codex, cursor, ...)'),
        model: z.string().optional().describe('Model id as the client reports it; omit when only an attributable total is known'),
        run: z.string().describe('Id of the run (A-Z, a-z, 0-9, _ and -, at most 64); the same run and model again replaces its record'),
        total: z.number().optional().describe('Tokens of this model or of the run in total, as reported (a whole number, 0 or more); omit when the model is known but no count was reported'),
        input: z.number().optional().describe('Uncached input tokens, when reported'),
        output: z.number().optional().describe('Output tokens, when reported'),
        cache_read: z.number().optional().describe('Tokens read from the cache, when reported'),
        cache_write: z.number().optional().describe('Tokens written to the cache, when reported'),
        sent_bytes: z.number().optional().describe('Bytes sent to the agent: the task and the files handed to it (a whole number, 0 or more), when known'),
        received_bytes: z.number().optional().describe('Bytes received from the agent: its report (a whole number, 0 or more), when known'),
        source: z.enum(['notification', 'transcript', 'hook', 'api', 'manual']).optional().describe('Where the numbers come from (default api)'),
      },
    },
    async ({ project, ...record }) => {
      const p = resolveProject(host, project);
      // the change is looked up in its project (PRODUCTCREATOR-83)
      const res = (await api(host, 'POST', `/api/usage?project=${encodeURIComponent(p.id)}`, record)) as Rec;
      await host.changed?.();
      return res;
    }
  );

  define(
    'get_usage',
    {
      title: 'Token usage totals',
      description:
        'The tokens agents reported, summed by change (every change; `usage: null` is no data, never 0), by ticket, role and model, and by feature: `exact` (records naming only this feature, and records naming none in a change whose only feature entry is this feature) and `shared` (the other records of a change with this feature: several features named, or none in a change with several). Each sum has `runs` (unique run ids where that applies), `total` (null when no known token total, never 0 for no data) and the reported parts (input, output, cache_read, cache_write, sent_bytes, received_bytes; null when none was reported). Each change with records also has `roles`: role totals with the `models` of that role. `change` limits the answer to one change.',
      input: { project: projectArg, change: z.string().optional() },
    },
    async ({ project, change }) => {
      const p = resolveProject(host, project);
      // the changes of one project (PRODUCTCREATOR-83)
      const q = new URLSearchParams({ project: p.id });
      if (change) q.set('change', change);
      return api(host, 'GET', `/api/usage?${q}`);
    }
  );

  define(
    'get_feature_matrix',
    {
      title: 'Feature matrix',
      description:
        'The feature matrix of the catalog (the Matrix page of the app, GET /api/matrix): bounded context → entity → actions, each action with its features, and a summary (features per action; entities that are in several contexts). A cell exists only when it has a feature. Features that are only planned in a live change (draft or approved) are included with `planned: new` or `removed` and the id of their `change`. Use it before planning to see which entity × action cells exist and which names to reuse. It lists and counts; it judges nothing. `context` limits the matrix to one bounded context.',
      input: { project: projectArg, context: z.string().optional().describe('A bounded context; omitted: all of them') },
    },
    async ({ project, context }) => {
      resolveProject(host, project);
      return api(host, 'GET', `/api/matrix${context ? `?context=${encodeURIComponent(context)}` : ''}`);
    }
  );

  define(
    'list_translations',
    {
      title: 'List texts that are not translated',
      description:
        'The texts of a language that need a translation (GET /api/translations): `missing` (the spec shows the primary text, marked) and `stale` (the primary text changed after it was translated), of features, business objects, workflows, streams, changes and the product context. Each row has the entry (kind, id, component), the field path in the form apply_plan and update_catalog_entry write (`i18n.<language>.<path>`, e.g. i18n.ru.requirements.R1.text), the primary text and, for a stale one, the translation in use. The totals `missing` and `stale` count the whole project, `total` the rows of the chosen state; page with `limit` and `offset`. Translate the texts of a page, write them with apply_plan (a product context text with update_project), and the rows disappear. The primary language and a language the project does not have are refused with the languages to translate into. Nothing is written.',
      input: {
        project: projectArg,
        language: z.string().describe('A language of the project other than the primary one (ru)'),
        state: z.enum(['missing', 'stale']).optional().describe('Only these texts; omitted: both'),
        limit: z.number().int().min(1).max(500).optional().describe('Rows per page (default 100)'),
        offset: z.number().int().min(0).optional().describe('Rows to skip'),
      },
    },
    async ({ project, language, state, limit, offset }) => {
      const p = resolveProject(host, project);
      const query = [`project=${encodeURIComponent(p.id)}`, `language=${encodeURIComponent(language)}`, ...(state ? [`state=${state}`] : []), ...(limit !== undefined ? [`limit=${limit}`] : []), ...(offset !== undefined ? [`offset=${offset}`] : [])].join('&');
      return api(host, 'GET', `/api/translations?${query}`);
    }
  );

  define(
    'get_acceptance',
    {
      title: 'Acceptance results of criteria',
      description:
        'The state of each acceptance criterion of a feature, or of every feature of the project (GET /api/acceptance): `accepted` (its latest result passed and the criterion is as it was), `failed`, `outdated` (the criterion changed after its latest result) or `not_accepted` (no result), with the latest result (way run|manual|external, outcome pass|fail, version, date, who recorded it, evidence, note) and the history, oldest first. `version` is the version of the project, the default of a new result. A feature without criteria is not listed. Nothing is written; record a result with record_acceptance.',
      input: { project: projectArg, feature: z.string().optional().describe('A feature id; omitted: every feature of the project that has criteria') },
    },
    async ({ project, feature }) => {
      const p = resolveProject(host, project);
      return api(host, 'GET', `/api/acceptance?project=${encodeURIComponent(p.id)}${feature ? `&feature=${encodeURIComponent(feature)}` : ''}`);
    }
  );

  define(
    'record_acceptance',
    {
      title: 'Record the result of an acceptance criterion',
      write: true,
      description:
        'Save the result of checking one acceptance criterion of a feature (POST /api/acceptance): to <catalog folder>/acceptance/<feature id>.yml, after the earlier results; the feature file, its dates, lifecycle and approval stay as they are. `way`: run (you ran the verify command), manual (a person checked it), external (checked in another system). Record a pass only for a check that really passed; a fail is recorded as well. `version` is the release, commit or build it was checked on. `evidence` is an http(s) link or a file of the repository (it must exist). The date is set when saved. A result with an unknown feature or criterion, another way or outcome, an empty version or an evidence file that does not exist is refused and names the field. Returns the state of the criteria of the feature.',
      input: {
        project: projectArg,
        feature: z.string().describe('Feature id'),
        criterion: z.string().describe('Id of an acceptance criterion of the feature (A1)'),
        way: z.enum(['run', 'manual', 'external']),
        outcome: z.enum(['pass', 'fail']),
        version: z.string().describe('The release, commit or build the criterion was checked on'),
        evidence: z.string().optional().describe('An http(s) link or a file of the repository (the log of the run, a screenshot)'),
        note: z.string().optional(),
        recorded_by: z.string().optional().describe('Who recorded it (default: agent)'),
      },
    },
    async ({ project, ...result }) => {
      const p = resolveProject(host, project);
      const res = (await api(host, 'POST', '/api/acceptance', { recorded_by: 'agent', ...result, project: p.id })) as Rec;
      await host.changed?.();
      return res;
    }
  );

  define(
    'update_project',
    {
      title: 'Update the product context',
      write: true,
      description:
        'Change name, description, vision, goals, actors, systems, glossary, tracker, languages, translations, screenshots, spec settings or design-check settings of a project (product-creator.yml). Omitted fields stay. To change some items of goals, actors, systems or glossary use `upsert` (a known id is merge-patched, a new one added) and `remove` (ids; their translations go too); a list sent whole replaces the list ([] clears it). `i18n` is merged into the stored translations per language and item (null removes a key; i18n: null removes all). tracker: null removes it. Goal ids are G1, G2, …; actor and system ids use a-z, 0-9 and _ and must differ; system events are dotted (glitchtip.issue.created).',
      input: { ...updateProjectInput, ...contextListOpsInput },
    },
    async ({ project, ...input }) => {
      // the limits are not for agents: a gate an agent can open is not a gate (spec.size.check R6)
      if ((input as { limits?: unknown }).limits !== undefined) throw new ToolError('limits cannot be changed through MCP: a person changes them in the project form of the app (Settings of the project)');
      const p = resolveProject(host, project);
      // merged with what is on disk now, not the copy the server holds
      const current = readProject(p.root);
      if (!current) throw new ToolError(`Project ${p.slug} has no readable product-creator.yml`);
      const next = updateProject(p.root, mergeProjectPatch(current, input));
      await host.changed?.();
      return { updated: next.slug, changed: Object.keys(input) };
    }
  );

  define(
    'create_component',
    {
      title: 'Create a service or library',
      write: true,
      description:
        'Add a service or library to a project: its file (service.pc.yml / library.pc.yml) goes to `catalog` (default: a folder for it under the catalog root), which becomes its catalog folder. The slug is derived from the name when omitted and must be unique. Checked like in the app (slug, paths inside the root, event names).',
      input: {
        project: projectArg,
        kind: z.enum(['service', 'library']),
        slug: z.string().optional().describe('a-z, 0-9 and -; default: from the name'),
        catalog: z.string().optional().describe('Catalog folder relative to the root, inside the catalog root of the project'),
        ...componentFields,
        name: z.string(),
        path: componentFields.path.unwrap(),
      },
    },
    async ({ project, kind, slug, catalog, ...fields }) => {
      const p = resolveProject(host, project);
      const saved = saveComponent(p.root, withComponentFields(p, { kind, name: fields.name, path: fields.path, ...(slug ? { slug } : {}), ...(catalog ? { catalog } : {}) } as ComponentInput, fields));
      await host.changed?.();
      return componentSummary(saved);
    }
  );

  define(
    'update_component',
    {
      title: 'Update a service or library',
      write: true,
      description:
        'Change a component (*.pc.yml): name, description, paths, OpenAPI specs and the command that generates them, the components it depends on, runtime events. `emits`: events the running service emits by itself, not through a feature (unhandled errors, start, scheduled jobs), e.g. app.error.raised; a library declares none (it runs inside a service). Omitted fields stay, null clears an optional field, a list replaces the whole list ([] clears it). The id, slug and catalog folder do not change.',
      input: { project: projectArg, component: componentArg, ...componentFields },
    },
    async ({ project, component, ...fields }) => {
      const p = resolveProject(host, project);
      const c = resolveComponent(p, component);
      const saved = saveComponent(p.root, withComponentFields(p, c, fields));
      await host.changed?.();
      return componentSummary(saved);
    }
  );

  define(
    'delete_component',
    {
      title: 'Delete a service or library',
      write: true,
      description:
        'Remove a component from the project: its *.pc.yml is deleted and other components stop depending on it. A component that still has catalog entries is refused: move them to another component or delete them with apply_plan first.',
      input: { project: projectArg, component: componentArg },
    },
    async ({ project, component }) => {
      const p = resolveProject(host, project);
      const c = resolveComponent(p, component);
      const left: string[] = [];
      for (const kind of ENTRY_KINDS) {
        const count = (await listEntries(host, kind, c)).length;
        if (count) left.push(`${count} ${KIND_INFO[kind].label}${count > 1 ? 's' : ''}`);
      }
      if (left.length) throw new ToolError(`Component ${c.slug} still has ${left.join(', ')}: move or delete them with apply_plan first`);
      deleteComponent(p.root, c.id);
      await host.changed?.();
      return { deleted: c.slug };
    }
  );

  define(
    'capture_screens',
    {
      title: 'Capture UI screenshots for the spec',
      write: true,
      description:
        'Runs the screenshot commands of the project (screenshots in product-creator.yml: setup, start, capture, teardown) for the screens features declare (`screens` of a feature). Images go to <spec.output>/screens and are embedded by get_spec / product-creator spec. Waits until the run ends (up to 15 minutes) and returns the report.',
      input: { project: projectArg },
    },
    async ({ project }) => {
      const p = resolveProject(host, project);
      const query = `/api/screens?project=${encodeURIComponent(p.id)}`;
      await api(host, 'POST', '/api/screens', { project: p.id });
      const deadline = Date.now() + 15 * 60_000;
      for (;;) {
        const status = (await api(host, 'GET', query)) as { running: boolean; report?: Rec; log: string };
        if (!status.running) return { report: status.report, logTail: status.log.slice(-4000) };
        if (Date.now() > deadline) {
          await api(host, 'DELETE', query);
          throw new ToolError('The capture did not finish in 15 minutes and was cancelled');
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  );

  define(
    'create_catalog_entry',
    {
      title: 'Create a catalog entry',
      write: true,
      description: 'Create a feature (id = <bounded_context>.<entity>.<action>), business object, workflow or stream in a component catalog. `data` is the full card (see get_schema for its fields, including the spec of a feature). It is validated before writing (schema and model: references to features/objects, field types, duplicates); a change that adds errors is rejected with the issues. Use validate_plan / find_duplicates first.',
      input: { project: projectArg, component: componentArg, kind: kindSchema, data: z.record(z.string(), z.unknown()) },
    },
    async ({ project, component, kind: kindArg, data }) => {
      const kind = kindOf(kindArg);
      const p = resolveProject(host, project);
      const c = resolveComponent(p, component);
      const id = KINDS[kind].idOf(data);
      if (!id) throw new ToolError(`data.${KIND_INFO[kind].idField} is required`);
      for (const other of p.components) {
        if ((await listEntries(host, kind, other)).some((e) => KINDS[kind].idOf(e) === id)) throw new ToolError(`${kind} "${id}" already exists (component ${other.slug})`);
      }
      await api(host, 'POST', KINDS[kind].save, { [KINDS[kind].key]: data, appId: c.id });
      await host.changed?.();
      return { created: id, component: c.slug };
    }
  );

  define(
    'update_catalog_entry',
    {
      title: 'Update a catalog entry',
      write: true,
      description: 'Change fields of an existing entry. `patch` is a JSON merge patch (RFC 7386) of the stored card: objects such as i18n are merged key by key, null removes a key, lists (requirements, objects, steps…) are replaced whole; the id cannot change. Translations: patch `i18n` with { <lang>: { name, requirements: { R1: { text } }, … } } (the translatable fields of get_schema, items keyed by id): only the keys sent change, the other translations stay; fingerprints are set on save. The result is validated before writing; a change that adds model errors is rejected with the issues.',
      input: { project: projectArg, kind: kindSchema, id: z.string(), patch: z.record(z.string(), z.unknown()), component: componentArg.optional() },
    },
    async ({ project, kind: kindArg, id, patch, component }) => {
      const kind = kindOf(kindArg);
      const p = resolveProject(host, project);
      let found: { c: ComponentModel; entry: Rec } | undefined;
      for (const c of component ? [resolveComponent(p, component)] : p.components) {
        const entry = (await listEntries(host, kind, c)).find((e) => KINDS[kind].idOf(e) === id);
        if (entry) {
          found = { c, entry };
          break;
        }
      }
      if (!found) throw new ToolError(`${kind} "${id}" not found in project ${p.slug}`);
      // UI-only fields (the grouping of the business-object list) are dropped by the save pipeline (PRODUCTCREATOR-45)
      const merged = mergePatch(found.entry, patch) as Rec;
      const changed = Object.keys(patch);
      if (KINDS[kind].idOf(merged) !== id) throw new ToolError('The id of an entry cannot be changed');
      await api(host, 'POST', KINDS[kind].save, { [KINDS[kind].key]: merged, appId: found.c.id });
      await host.changed?.();
      return { updated: id, component: found.c.slug, fields: changed };
    }
  );

  define(
    'sync_code_apply',
    {
      title: 'Sync catalog from code',
      write: true,
      description:
        'Apply the code sync: link proposed code functions to their features (source_file, calls). Candidates are not turned into features unless their keys (`<file>:<name>` from sync_code_preview) are listed in `create`. Stale links are kept unless allow_unlink is true. Features are never marked removed. Run sync_code_preview first.',
      input: {
        project: projectArg,
        component: componentArg,
        create: z.array(z.string()).max(500).optional().describe('Keys of candidate code functions to create draft features for'),
        allow_unlink: z.boolean().optional().describe('Clear source_file of stale features'),
        allow_delete: z.boolean().optional().describe('Old name of allow_unlink'),
      },
    },
    async ({ project, component, create, allow_unlink, allow_delete }) =>
      syncApply(host, resolveComponent(resolveProject(host, project), component), 'sync-code', allow_unlink === true || allow_delete === true, create ?? [])
  );

  define(
    'sync_schema_apply',
    {
      title: 'Sync business objects from Prisma schema',
      write: true,
      description: 'Run the Prisma schema sync with the matcher\'s default actions. Deletions are skipped unless allow_delete is true.',
      input: { project: projectArg, component: componentArg, allow_delete: z.boolean().optional() },
    },
    async ({ project, component, allow_delete }) => syncApply(host, resolveComponent(resolveProject(host, project), component), 'sync-schema', allow_delete === true)
  );

  define(
    'generate_openapi',
    {
      title: 'Generate OpenAPI specs',
      write: true,
      description: 'Run the configured OpenAPI generate command of one component, or of all components of the project that have one. The command is exactly the one saved in the component settings.',
      input: { project: projectArg, component: componentArg.optional() },
    },
    async ({ project, component }) => {
      const p = resolveProject(host, project);
      const results = component ? [await host.generation.generate(p, resolveComponent(p, component))] : await host.generation.generateAll(p);
      await host.changed?.();
      return results.map((r) => ({ component: p.components.find((c) => c.id === r.componentId)?.slug, state: r.state, message: r.message, operations: r.operations, exitCode: r.exitCode, logTail: r.log.slice(-600) }));
    }
  );
}
