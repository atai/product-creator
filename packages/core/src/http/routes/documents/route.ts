import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import logger from '../../../logger';
import { readDocuments, saveDocuments, textProblems, type DocumentsFile } from '../../../project/documents';
import { primaryLanguage, projectLanguages } from '../../../project/model';

/**
 * GET /api/documents?project=<id>: the documents, parties and brands of the project (PRODUCTCREATOR-19,
 * spec.document.configure): the file, or the three built-in documents; `errors` when the file is broken.
 * Only the app reads this route: it is not in the MCP tools, so parties never reach agents.
 */
export async function GET(request: Request) {
  try {
    const storage = await getStorage();
    const project = projectOf(storage, new URL(request.url).searchParams.get('project'));
    if (project instanceof Response) return project;
    const read = readDocuments(project);
    const primary = primaryLanguage(project);
    const problems = [
      ...read.settings.parties.flatMap((e) => projectLanguages(project).flatMap((l) => textProblems('party', e, l, primary).map((p) => ({ ...p, kind2: 'party', id: e.id })))),
      ...read.settings.brands.flatMap((e) => projectLanguages(project).flatMap((l) => textProblems('brand', e, l, primary).map((p) => ({ ...p, kind2: 'brand', id: e.id })))),
      ...read.settings.documents.flatMap((e) => projectLanguages(project).flatMap((l) => textProblems('document', e, l, primary).map((p) => ({ ...p, kind2: 'document', id: e.id })))),
    ];
    return Response.json({ ...read, languages: projectLanguages(project), scopes: (project.spec?.scopes ?? []).map((s) => ({ id: s.id, name: s.name })), textProblems: problems });
  } catch (error) {
    logger.error('Failed to read the documents', { error });
    return Response.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}

/** PUT /api/documents { project?, settings }: saves the file; refused with the fields when it has errors (the file stays as it was) */
export async function PUT(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { project?: string; settings?: DocumentsFile };
    const storage = await getStorage();
    const project = projectOf(storage, body.project ?? null);
    if (project instanceof Response) return project;
    if (!body.settings) return Response.json({ error: 'settings are required' }, { status: 400 });
    const result = saveDocuments(project, body.settings);
    return Response.json(result, { status: result.ok ? 200 : 400 });
  } catch (error) {
    logger.error('Failed to save the documents', { error });
    return Response.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}
