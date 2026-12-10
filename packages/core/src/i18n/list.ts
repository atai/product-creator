import type { ProjectModel } from '../project/model';
import { primaryLanguage, projectLanguages } from '../project/model';
import productSchema from '../../schema/product.schema.json';
import { catalogSchemas, changeSchema } from '../validation/schemas';
import type { CatalogModel } from '../validation/model';
import { isLive } from '../change/model';
import type { Change } from '../types';
import { compareEn } from '../utils/sort';
import { translationProblems } from './index';
import { getAt, isRec, primaryTexts, text } from './text';

/**
 * Texts that are not translated (PRODUCTCREATOR-57): for a language of the project, every translatable text of the
 * catalog and of the product context that has no translation (missing: the spec shows it in the primary language,
 * marked) or whose primary text changed after it was translated (stale). A row names the entry, the field path in the
 * form apply_plan writes (`i18n.<language>.<path>`), the primary text and, for a stale text, the translation in use.
 */
export type TranslationState = 'missing' | 'stale';
export type TranslationKind = 'project' | 'feature' | 'business_object' | 'workflow' | 'stream' | 'change';

export interface TranslationRow {
  kind: TranslationKind;
  /** Id of the entry (the slug of the project for the product context) */
  id: string;
  /** Slug of the component that holds the entry */
  component?: string;
  /** i18n.<language>.<path>, e.g. i18n.ru.requirements.R1.text */
  path: string;
  state: TranslationState;
  /** The primary text */
  text: string;
  /** The translation in use (stale texts) */
  translation?: string;
}

export interface TranslationList {
  language: string;
  primary: string;
  /** Totals over the whole project, not the page */
  missing: number;
  stale: number;
  /** Rows of the chosen states, before paging */
  total: number;
  limit: number;
  offset: number;
  rows: TranslationRow[];
}

/** The language is the primary one or is not a language of the project: the list of languages the project translates into */
export class TranslationLanguageError extends Error {
  constructor(message: string, readonly languages: string[]) {
    super(message);
  }
}

export const TRANSLATION_PAGE = 100;
export const TRANSLATION_PAGE_MAX = 500;
const KIND_ORDER: TranslationKind[] = ['project', 'feature', 'business_object', 'workflow', 'stream', 'change'];

/** Every missing and stale text of a language, in the order of the spec: product context, then entries by kind and id */
export function translationRows(project: ProjectModel, model: CatalogModel, language: string): TranslationRow[] {
  const languages = projectLanguages(project);
  const primary = primaryLanguage(project);
  const targets = languages.filter((l) => l !== primary);
  if (language === primary) throw new TranslationLanguageError(`"${language}" is the primary language of the project: its texts are the normal fields. Languages to translate into: ${targets.join(', ') || 'none (the project has one language)'}`, targets);
  if (!languages.includes(language)) throw new TranslationLanguageError(`"${language}" is not a language of the project. Languages to translate into: ${targets.join(', ') || 'none (the project has one language)'}`, targets);

  const slugs = new Map(project.components.map((c) => [c.id, c.slug]));
  const mine = <T,>(entries: { data: T; component?: string }[]) => entries.filter((e) => e.component !== undefined && slugs.has(e.component));
  const rows: { order: number; id: string; row: TranslationRow }[] = [];
  const add = (kind: TranslationKind, id: string, component: string | undefined, data: unknown, schema: object) => {
    const block = isRec(data) && isRec(data.i18n) ? data.i18n[language] : undefined;
    const stale = new Map(translationProblems(data, schema, languages).filter((p) => p.kind === 'stale' && p.language === language).map((p) => [p.path as string, true]));
    for (const [path, primaryText] of primaryTexts(data, schema)) {
      const translated = text(getAt(block, path));
      const key = path.join('.');
      const base = { kind, id, ...(component ? { component } : {}), path: `i18n.${language}.${key}`, text: primaryText };
      if (!translated) rows.push({ order: KIND_ORDER.indexOf(kind), id, row: { ...base, state: 'missing' } });
      else if (stale.has(key)) rows.push({ order: KIND_ORDER.indexOf(kind), id, row: { ...base, state: 'stale', translation: translated } });
    }
  };

  add('project', project.slug, project.components[0]?.slug, project, productSchema);
  for (const e of mine(model.features).filter((e) => e.data.lifecycle !== 'removed')) add('feature', e.data.id, slugs.get(e.component as string), e.data, catalogSchemas.feature);
  for (const e of mine(model.objects).filter((e) => e.data.lifecycle !== 'removed')) add('business_object', e.data.id, slugs.get(e.component as string), e.data, catalogSchemas.business_object);
  for (const e of mine(model.workflows).filter((e) => e.data.lifecycle !== 'removed')) add('workflow', e.data.workflow, slugs.get(e.component as string), e.data, catalogSchemas.workflow);
  for (const e of mine(model.streams ?? []).filter((e) => e.data.lifecycle !== 'removed')) add('stream', e.data.stream, slugs.get(e.component as string), e.data, catalogSchemas.stream);
  for (const e of mine<Change>(model.changes ?? []).filter((e) => isLive(e.data))) add('change', e.data.change, slugs.get(e.component as string), e.data, changeSchema);
  // stable: the project first, then by kind and id; the texts of one entry keep the order of its schema
  return rows.sort((a, b) => a.order - b.order || (a.order === 0 ? 0 : compareEn(a.id, b.id))).map((r) => r.row);
}

export interface ListOptions {
  state?: TranslationState;
  limit?: number;
  offset?: number;
}

/** A page of the texts that are not translated into `language`, with the totals of each state */
export function listTranslations(project: ProjectModel, model: CatalogModel, language: string, options: ListOptions = {}): TranslationList {
  const all = translationRows(project, model, language);
  const chosen = options.state ? all.filter((r) => r.state === options.state) : all;
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? TRANSLATION_PAGE), 1), TRANSLATION_PAGE_MAX);
  const offset = Math.max(Math.trunc(options.offset ?? 0), 0);
  return {
    language,
    primary: primaryLanguage(project),
    missing: all.filter((r) => r.state === 'missing').length,
    stale: all.filter((r) => r.state === 'stale').length,
    total: chosen.length,
    limit,
    offset,
    rows: chosen.slice(offset, offset + limit),
  };
}
