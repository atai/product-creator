import * as fs from 'fs';
import * as path from 'path';
import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import logger from '../../../logger';
import { AGENT_DIR, generateSpec, humanFile, ScopeError, specOutputDir, writeSpec, FILTER_KEYS, type ScopeFilter, type ScopeRef } from '../../../spec';
import { primaryLanguage, projectLanguages } from '../../../project/model';


const LIST = { components: 'components', tickets: 'tickets', lifecycles: 'lifecycle', features: 'feature' } as const;

/** The scope a request names: `scope=<saved id>` or the filters `components`, `tickets`, `lifecycle`, `feature` (comma-separated); a scope together with a filter is refused */
export function scopeOf(params: { get(name: string): string | null }): ScopeRef | undefined | Response {
  const scope = params.get('scope');
  const filter: ScopeFilter = {};
  for (const key of FILTER_KEYS) {
    const raw = params.get(LIST[key]) ?? (key === 'lifecycles' ? params.get('lifecycles') : key === 'features' ? params.get('features') : null);
    const list = (raw ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (list.length) filter[key] = list;
  }
  const hasFilter = Object.keys(filter).length > 0;
  if (scope && hasFilter) return Response.json({ error: 'Use either a saved scope or filters, not both' }, { status: 400 });
  if (scope) return { scope };
  return hasFilter ? { filter } : undefined;
}

/**
 * GET /api/spec?project=<id>[&language=<tag>][&entry=<path>] (PRODUCTCREATOR-35, -37)
 *   no entry: the human view (markdown) in `language` (default: primary) with counts, languages and the output folder
 *   scope=<id> | components= tickets= lifecycle= feature= (comma-separated): the spec of a part of the product (PRODUCTCREATOR-38)
 *   entry=manifest.json | features/<id>.json | …: one file of the agent bundle
 * Nothing is written.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const storage = await getStorage();
    const project = projectOf(storage, url.searchParams.get('project'));
    if (project instanceof Response) return project;
    // an image of the spec folder for the Doc page (PRODUCTCREATOR-36): PNG only, inside spec.output
    const asset = url.searchParams.get('asset');
    if (asset) {
      const dir = specOutputDir(project);
      const file = path.resolve(dir, asset);
      if (!file.startsWith(dir + path.sep) || !file.endsWith('.png') || !fs.existsSync(file)) return Response.json({ error: `no image "${asset}"` }, { status: 404 });
      return Response.json({ dataUrl: `data:image/png;base64,${fs.readFileSync(file).toString('base64')}` });
    }
    const entry = url.searchParams.get('entry');
    const scope = scopeOf(url.searchParams);
    if (scope instanceof Response) return scope;
    const requested = url.searchParams.get('language');
    const language = requested && projectLanguages(project).includes(requested) ? requested : primaryLanguage(project);
    const generated = generateSpec(project, storage.modelSnapshot(), { languages: entry ? [primaryLanguage(project)] : [language], ...(scope ? { scope } : {}) });
    if (entry) {
      const content = generated.files[`${AGENT_DIR}/${entry}`];
      if (content === undefined) return Response.json({ error: generated.scope ? `no entry "${entry}" in the scope "${generated.scope.name}": it is outside the scope; read manifest.json for the list` : `no entry "${entry}" in the agent bundle; read manifest.json for the list` }, { status: 404 });
      return Response.json(JSON.parse(content));
    }
    let output: string | undefined;
    try {
      output = specOutputDir(project);
    } catch {
      output = undefined;
    }
    const info = generated.languages[0];
    return Response.json({
      project: { id: project.id, name: project.name },
      language,
      languages: projectLanguages(project),
      primary: primaryLanguage(project),
      labelsLanguage: info.labelsLanguage,
      labelsFallback: info.labelsFallback,
      untranslated: info.untranslated,
      counts: info.counts,
      output,
      markdown: generated.files[humanFile(language)],
      ...(generated.scope ? { scope: { id: generated.scope.id, name: generated.scope.name, filter: generated.scope.filter, warnings: generated.scope.warnings } } : {}),
    });
  } catch (error) {
    if (error instanceof ScopeError) return Response.json({ error: error.message, problems: error.problems }, { status: 400 });
    logger.error('Failed to generate the spec', { error });
    return Response.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}

/** POST /api/spec { project?, scope?, components?, tickets?, lifecycles?, features? }: write <lang>/spec.md per project language and agent/ to spec.output (default docs/spec); a scope goes to scopes/<id> */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { project?: string; scope?: string } & ScopeFilter;
    const storage = await getStorage();
    const project = projectOf(storage, body.project ?? null);
    if (project instanceof Response) return project;
    const filter: ScopeFilter = {};
    for (const key of FILTER_KEYS) if (Array.isArray(body[key]) && body[key]?.length) filter[key] = body[key];
    if (body.scope && Object.keys(filter).length) return Response.json({ error: 'Use either a saved scope or filters, not both' }, { status: 400 });
    const scope: ScopeRef | undefined = body.scope ? { scope: body.scope } : Object.keys(filter).length ? { filter } : undefined;
    const generated = generateSpec(project, storage.modelSnapshot(), scope ? { scope } : {});
    const written = writeSpec(project, generated);
    return Response.json({ ...written, counts: generated.spec.counts, languages: generated.languages.map((l) => l.language), ...(generated.scope ? { scope: { id: generated.scope.id, name: generated.scope.name, warnings: generated.scope.warnings } } : {}) });
  } catch (error) {
    if (error instanceof ScopeError) return Response.json({ error: error.message, problems: error.problems }, { status: 400 });
    logger.error('Failed to write the spec', { error });
    return Response.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 400 });
  }
}
