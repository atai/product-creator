import { getStorage } from '../../../storage';
import { projectOf } from '../../handlers';
import logger from '../../../logger';
import { listTranslations, TranslationLanguageError, type TranslationState } from '../../../i18n/list';

/**
 * GET /api/translations?project=<id>&language=<tag>[&state=missing|stale][&limit=][&offset=] (PRODUCTCREATOR-57):
 * the texts of the catalog and of the product context that are not translated into `language`: missing ones and
 * stale ones (the primary text changed after the translation), each with its entry, the field path apply_plan writes
 * (i18n.<language>.<path>) and the primary text. Totals of both states come with every page. The primary language and
 * a language the project does not have are refused (400) with the languages to translate into. Nothing is written.
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const storage = await getStorage();
    const project = projectOf(storage, params.get('project'));
    if (project instanceof Response) return project;
    const language = params.get('language');
    if (!language) return Response.json({ error: 'language is required (a language of the project other than the primary one)' }, { status: 400 });
    const state = params.get('state');
    if (state !== null && state !== 'missing' && state !== 'stale') return Response.json({ error: 'state must be missing or stale (both when absent)' }, { status: 400 });
    const number = (name: string): number | undefined | Response => {
      const raw = params.get(name);
      if (raw === null) return undefined;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : Response.json({ error: `${name} must be a whole number` }, { status: 400 });
    };
    const limit = number('limit');
    if (limit instanceof Response) return limit;
    const offset = number('offset');
    if (offset instanceof Response) return offset;
    try {
      return Response.json(listTranslations(project, storage.modelSnapshot(), language, { ...(state ? { state: state as TranslationState } : {}), limit, offset }));
    } catch (error) {
      if (error instanceof TranslationLanguageError) return Response.json({ error: error.message, languages: error.languages }, { status: 400 });
      throw error;
    }
  } catch (error) {
    logger.error('Failed to list translations', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
