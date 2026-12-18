import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { DOCUMENTS_FILE } from './documentsFile';
import { projectLanguages, type ProjectModel } from './model';
import { fingerprint } from '../i18n';
import { translatableTexts } from './documentTexts';

/**
 * Documents, parties and brands of a project (PRODUCTCREATOR-19, spec.document.configure): kept in
 * product-creator.documents.yml next to product-creator.yml, so legal and personal data stay out of the project file
 * and out of what agents read. Without the file the project has one built-in document per profile.
 * Error messages name fields, never values: they are reported to the host.
 */
export { DOCUMENTS_FILE, translatableTexts };
export const DOCUMENTS_VERSION = 1;
export const PROFILE_IDS = ['review', 'contract', 'overview'] as const;
export type ProfileId = (typeof PROFILE_IDS)[number];
export const ROLES = ['customer', 'contractor', 'other'] as const;
export type Role = (typeof ROLES)[number];
export const FONTS = ['sans', 'serif'] as const;

/** Sheets of the two paper families; Letter documents use the second */
export const SHEETS_A = ['A4', 'A3', 'A2', 'A1'] as const;
export const SHEETS_LETTER = ['Letter', 'Tabloid', 'ANSI C', 'ANSI D'] as const;
export type Sheet = (typeof SHEETS_A)[number] | (typeof SHEETS_LETTER)[number];
export const PAGE_SIZES = ['A4', 'Letter'] as const;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
/** Narrowest column of text in mm */
export const MIN_COLUMN_MM = 80;
export const PAGE_MARGIN_MM = 15;
/** Page width in mm by size and orientation */
export const PAGE_MM: Record<(typeof PAGE_SIZES)[number], { w: number; h: number }> = { A4: { w: 210, h: 297 }, Letter: { w: 215.9, h: 279.4 } };

export interface Signatory {
  name: string;
  position?: string;
  basis?: string;
}
export interface Party {
  id: string;
  name: string;
  shortName?: string;
  details?: { label: string; value: string }[];
  signatory?: Signatory;
  logo?: string;
  i18n?: Record<string, Record<string, unknown>>;
}
export interface Brand {
  id: string;
  logo?: string;
  accent?: string;
  font?: (typeof FONTS)[number];
  footer?: string;
  i18n?: Record<string, Record<string, unknown>>;
}
export interface PartyRef {
  party: string;
  role: Role;
  label?: string;
}
export interface PageSettings {
  size?: (typeof PAGE_SIZES)[number];
  orientation?: 'landscape' | 'portrait';
  columns?: 1 | 2;
  bindingMm?: number;
}
export interface DiagramSettings {
  overview?: 'scopes' | 'goals' | 'both' | 'none';
  details?: ('stream' | 'workflow' | 'links' | 'data')[];
  place?: 'appendix' | 'inline';
  overviewSheet?: 'auto' | Sheet;
  detailSheet?: 'auto' | Sheet;
  orientation?: 'auto' | 'landscape' | 'portrait';
  maxSheet?: Sheet;
  files?: 'one' | 'by_size';
}
export interface OwnText {
  id: string;
  place: 'intro' | 'before_acceptance' | 'before_signatures';
  title: string;
  body: string;
}
export interface DocumentSettings {
  id: string;
  name: string;
  profile: ProfileId;
  language: string;
  scope?: string;
  parties?: PartyRef[];
  brand?: string;
  page?: PageSettings;
  diagrams?: DiagramSettings;
  sections?: Record<string, boolean>;
  texts?: OwnText[];
  number?: string;
  version?: string;
  date?: string;
  basis?: string;
  revisions?: { version: string; date?: string; summary?: string }[];
  i18n?: Record<string, Record<string, unknown>>;
}
export interface DocumentsFile {
  version: number;
  parties: Party[];
  brands: Brand[];
  documents: DocumentSettings[];
}

export interface SettingsError {
  /** Path of the field, e.g. documents[0].page.columns */
  field: string;
  message: string;
}

export interface ReadDocuments {
  /** The file, or the three built-in documents when there is none or it is broken */
  settings: DocumentsFile;
  source: 'file' | 'builtin';
  /** The file exists and has these errors; it is left as it is */
  errors: SettingsError[];
}

/** Required sections of a profile cannot be switched off (spec.profile.resolve R4) */
export const REQUIRED_SECTIONS: Record<ProfileId, string[]> = {
  review: [],
  contract: ['parties', 'control', 'requirements', 'acceptance', 'signatures'],
  overview: [],
};
/** Optional sections that can be switched on or off, per profile */
export const OPTIONAL_SECTIONS: Record<ProfileId, string[]> = {
  review: ['parties', 'product', 'data', 'workflows', 'streams', 'changes', 'drafts', 'problems', 'glossary'],
  contract: ['product', 'subject', 'constraints', 'data', 'processes', 'glossary'],
  overview: ['parties', 'key_screens', 'streams', 'glossary'],
};

export const documentsPath = (root: string) => path.join(root, DOCUMENTS_FILE);

export const builtinDocuments = (language: string): DocumentsFile => ({
  version: DOCUMENTS_VERSION,
  parties: [],
  brands: [],
  documents: [
    { id: 'review', name: 'Review', profile: 'review', language },
    { id: 'contract', name: 'Contract', profile: 'contract', language },
    { id: 'overview', name: 'Overview', profile: 'overview', language },
  ],
});

/** Page of a document after the profile defaults: used by the width check */
export function pageWidthMm(page: Required<Pick<PageSettings, 'size' | 'orientation' | 'columns' | 'bindingMm'>>): number {
  const { w, h } = PAGE_MM[page.size];
  const width = page.orientation === 'landscape' ? h : w;
  return width - 2 * PAGE_MARGIN_MM - page.bindingMm;
}

const PAGE_DEFAULTS: Record<ProfileId, Required<Pick<PageSettings, 'size' | 'orientation' | 'columns' | 'bindingMm'>>> = {
  review: { size: 'A4', orientation: 'landscape', columns: 2, bindingMm: 0 },
  contract: { size: 'A4', orientation: 'portrait', columns: 1, bindingMm: 10 },
  overview: { size: 'A4', orientation: 'landscape', columns: 1, bindingMm: 0 },
};
export const pageDefaults = (profile: ProfileId) => PAGE_DEFAULTS[profile];

const ID = /^[a-z0-9][a-z0-9_]*$/;
const DOC_ID = /^[a-z0-9][a-z0-9-]*$/;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sheetsOf = (size: 'A4' | 'Letter'): readonly string[] => (size === 'Letter' ? SHEETS_LETTER : SHEETS_A);

/** Checks the logo file: PNG, JPEG or SVG, up to 2 MB, inside the project also after symlinks are resolved */
export function checkLogo(root: string, file: string, field: string): SettingsError | null {
  if (path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) return { field, message: 'must be a file inside the project' };
  if (!/\.(png|jpe?g|svg)$/i.test(file)) return { field, message: 'must be a PNG, JPEG or SVG file' };
  try {
    const real = fs.realpathSync(path.resolve(root, file));
    const realRoot = fs.realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return { field, message: 'must be a file inside the project (a link leaves it)' };
    const stat = fs.statSync(real);
    if (!stat.isFile()) return { field, message: 'must be a file' };
    if (stat.size > MAX_LOGO_BYTES) return { field, message: 'must be at most 2 MB' };
  } catch {
    return { field, message: 'the file is missing or cannot be read' };
  }
  return null;
}

/**
 * Checks a documents file. `scopes` are the ids of the saved scopes. Messages name the field and the reason, never the value.
 */
export function validateDocuments(project: Pick<ProjectModel, 'root' | 'languages' | 'spec'>, file: DocumentsFile, options: { checkLogos?: boolean } = {}): SettingsError[] {
  const errors: SettingsError[] = [];
  const add = (field: string, message: string) => errors.push({ field, message });
  const languages = projectLanguages(project);
  const scopes = new Set((project.spec?.scopes ?? []).map((s) => s.id));
  const unique = (ids: string[], field: string) => ids.forEach((id, i) => ids.indexOf(id) !== i && add(`${field}[${i}].id`, 'must be unique'));
  if (file.version !== DOCUMENTS_VERSION) add('version', `must be ${DOCUMENTS_VERSION}`);
  file.parties.forEach((p, i) => {
    const f = `parties[${i}]`;
    if (!ID.test(p.id)) add(`${f}.id`, 'use a-z, 0-9 and _');
    if (!p.name?.trim()) add(`${f}.name`, 'is required');
    (p.details ?? []).forEach((d, j) => {
      if (!d.label?.trim()) add(`${f}.details[${j}].label`, 'is required');
    });
    if (p.signatory && !p.signatory.name?.trim()) add(`${f}.signatory.name`, 'is required');
    if (p.logo && options.checkLogos !== false) {
      const e = checkLogo(project.root, p.logo, `${f}.logo`);
      if (e) errors.push(e);
    }
  });
  unique(file.parties.map((p) => p.id), 'parties');
  file.brands.forEach((b, i) => {
    const f = `brands[${i}]`;
    if (!ID.test(b.id)) add(`${f}.id`, 'use a-z, 0-9 and _');
    if (b.accent && !/^#[0-9a-fA-F]{6}$/.test(b.accent)) add(`${f}.accent`, 'must be #rrggbb');
    if (b.font && !(FONTS as readonly string[]).includes(b.font)) add(`${f}.font`, 'must be sans or serif');
    if (b.logo && options.checkLogos !== false) {
      const e = checkLogo(project.root, b.logo, `${f}.logo`);
      if (e) errors.push(e);
    }
  });
  unique(file.brands.map((b) => b.id), 'brands');
  const partyIds = new Set(file.parties.map((p) => p.id));
  const brandIds = new Set(file.brands.map((b) => b.id));
  file.documents.forEach((d, i) => {
    const f = `documents[${i}]`;
    if (!DOC_ID.test(d.id)) add(`${f}.id`, 'use a-z, 0-9 and -');
    if (!d.name?.trim()) add(`${f}.name`, 'is required');
    if (!(PROFILE_IDS as readonly string[]).includes(d.profile)) add(`${f}.profile`, `unknown profile; one of ${PROFILE_IDS.join(', ')}`);
    if (!languages.includes(d.language)) add(`${f}.language`, `must be one of the project languages (${languages.join(', ')})`);
    if (d.scope && !scopes.has(d.scope)) add(`${f}.scope`, 'unknown scope');
    if (d.brand && !brandIds.has(d.brand)) add(`${f}.brand`, 'unknown brand');
    (d.parties ?? []).forEach((r, j) => {
      if (!partyIds.has(r.party)) add(`${f}.parties[${j}].party`, 'unknown party');
      if (!(ROLES as readonly string[]).includes(r.role)) add(`${f}.parties[${j}].role`, `role must be one of ${ROLES.join(', ')}`);
    });
    const profile = (PROFILE_IDS as readonly string[]).includes(d.profile) ? d.profile : undefined;
    if (profile) {
      const known = new Set([...OPTIONAL_SECTIONS[profile], ...REQUIRED_SECTIONS[profile]]);
      for (const [section, on] of Object.entries(d.sections ?? {})) {
        if (!known.has(section)) add(`${f}.sections.${section}`, 'unknown section');
        else if (on === false && REQUIRED_SECTIONS[profile].includes(section)) add(`${f}.sections.${section}`, 'a required section cannot be switched off');
      }
      const page = { ...PAGE_DEFAULTS[profile], ...Object.fromEntries(Object.entries(d.page ?? {}).filter(([, v]) => v !== undefined)) } as ReturnType<typeof pageDefaults>;
      if (d.page?.size && !(PAGE_SIZES as readonly string[]).includes(d.page.size)) add(`${f}.page.size`, 'must be A4 or Letter');
      else if (d.page?.orientation && !['landscape', 'portrait'].includes(d.page.orientation)) add(`${f}.page.orientation`, 'must be landscape or portrait');
      else if (d.page?.columns !== undefined && ![1, 2].includes(d.page.columns)) add(`${f}.page.columns`, 'must be 1 or 2');
      else if (d.page?.bindingMm !== undefined && !(Number.isInteger(d.page.bindingMm) && d.page.bindingMm >= 0 && d.page.bindingMm <= 30)) add(`${f}.page.bindingMm`, 'must be a whole number from 0 to 30');
      else if ((PAGE_SIZES as readonly string[]).includes(page.size)) {
        const column = (pageWidthMm(page) - (page.columns - 1) * 8) / page.columns;
        if (column < MIN_COLUMN_MM) add(`${f}.page.columns`, `a column is ${Math.floor(column)} mm: at least ${MIN_COLUMN_MM} mm after margins and binding`);
      }
      const dg = d.diagrams;
      if (dg) {
        const sheets = sheetsOf(page.size);
        const check = (key: 'overviewSheet' | 'detailSheet' | 'maxSheet') => {
          const v = dg[key];
          if (v !== undefined && v !== 'auto' && !sheets.includes(v)) add(`${f}.diagrams.${key}`, `${(v as string) === 'A0' ? 'A0 and larger sizes are not supported' : 'size of the other paper family or unknown'}: ${sheets.join(', ')}${key === 'maxSheet' ? '' : ' or auto'}`);
          if (key === 'maxSheet' && v === 'auto') add(`${f}.diagrams.maxSheet`, 'must be a size');
        };
        check('overviewSheet');
        check('detailSheet');
        check('maxSheet');
        if (dg.overview && !['scopes', 'goals', 'both', 'none'].includes(dg.overview)) add(`${f}.diagrams.overview`, 'must be scopes, goals, both or none');
        for (const k of dg.details ?? []) if (!['stream', 'workflow', 'links', 'data'].includes(k)) add(`${f}.diagrams.details`, 'must be stream, workflow, links or data');
        if (dg.place && !['appendix', 'inline'].includes(dg.place)) add(`${f}.diagrams.place`, 'must be appendix or inline');
        if (dg.orientation && !['auto', 'landscape', 'portrait'].includes(dg.orientation)) add(`${f}.diagrams.orientation`, 'must be auto, landscape or portrait');
        if (dg.files && !['one', 'by_size'].includes(dg.files)) add(`${f}.diagrams.files`, 'must be one or by_size');
      }
    }
    unique((d.texts ?? []).map((t) => t.id), `${f}.texts`);
    (d.texts ?? []).forEach((t, j) => {
      if (!ID.test(t.id)) add(`${f}.texts[${j}].id`, 'use a-z, 0-9 and _');
      if (!['intro', 'before_acceptance', 'before_signatures'].includes(t.place)) add(`${f}.texts[${j}].place`, 'must be intro, before_acceptance or before_signatures');
      if (/<[a-zA-Z!/]/.test(t.body ?? '')) add(`${f}.texts[${j}].body`, 'must be Markdown without HTML');
    });
    if (d.date && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) add(`${f}.date`, 'must be YYYY-MM-DD');
  });
  unique(file.documents.map((d) => d.id), 'documents');
  return errors;
}

/** The documents of the project: the file, or the built-in ones; a broken file is reported and kept */
export function readDocuments(project: ProjectModel): ReadDocuments {
  const language = projectLanguages(project)[0];
  const file = documentsPath(project.root);
  if (!fs.existsSync(file)) return { settings: builtinDocuments(language), source: 'builtin', errors: [] };
  let parsed: unknown;
  try {
    parsed = yaml.load(fs.readFileSync(file, 'utf8'));
  } catch {
    return { settings: builtinDocuments(language), source: 'builtin', errors: [{ field: '(file)', message: 'the file is not valid YAML' }] };
  }
  if (!isRec(parsed)) return { settings: builtinDocuments(language), source: 'builtin', errors: [{ field: '(file)', message: 'the file must be a mapping' }] };
  const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v.filter(isRec) as unknown as T[]) : []);
  const settings: DocumentsFile = { version: typeof parsed.version === 'number' ? parsed.version : 0, parties: list<Party>(parsed.parties), brands: list<Brand>(parsed.brands), documents: list<DocumentSettings>(parsed.documents) };
  const errors = validateDocuments(project, settings);
  return errors.length ? { settings: builtinDocuments(language), source: 'builtin', errors } : { settings, source: 'file', errors: [] };
}

/** What uses a party or a brand: the ids of the documents */
export const documentsUsingParty = (file: DocumentsFile, id: string) => file.documents.filter((d) => d.parties?.some((r) => r.party === id)).map((d) => d.id);
export const documentsUsingBrand = (file: DocumentsFile, id: string) => file.documents.filter((d) => d.brand === id).map((d) => d.id);

// --- translations (R4): flat paths with the fingerprint of the primary text, like the catalog ---

const SOURCE = '_source';

export interface TextProblem {
  language: string;
  path: string;
  kind: 'untranslated' | 'stale';
}

/** Untranslated and stale texts of an entry in a language (the same marks as the catalog) */
export function textProblems(kind: 'party' | 'brand' | 'document', e: Party | Brand | DocumentSettings, language: string, primary: string): TextProblem[] {
  if (language === primary) return [];
  const block = (e.i18n?.[language] ?? {}) as Record<string, unknown>;
  const sources = (isRec(block[SOURCE]) ? block[SOURCE] : {}) as Record<string, string>;
  const problems: TextProblem[] = [];
  for (const [p, primaryText] of Object.entries(translatableTexts(kind, e))) {
    const t = block[p];
    if (typeof t !== 'string' || !t) problems.push({ language, path: p, kind: 'untranslated' });
    else if (sources[p] !== fingerprint(primaryText)) problems.push({ language, path: p, kind: 'stale' });
  }
  return problems;
}

/** The entry with its texts in a language; untranslated texts stay primary */
export function localizedEntry<T extends Party | Brand | DocumentSettings>(kind: 'party' | 'brand' | 'document', e: T, language: string, primary: string): T {
  if (language === primary) return e;
  const block = (e.i18n?.[language] ?? {}) as Record<string, unknown>;
  const copy = JSON.parse(JSON.stringify(e)) as T & Record<string, unknown>;
  const t = (p: string) => (typeof block[p] === 'string' && block[p] ? (block[p] as string) : undefined);
  if (kind === 'party') {
    const p = copy as unknown as Party;
    p.name = t('name') ?? p.name;
    if (p.shortName) p.shortName = t('shortName') ?? p.shortName;
    p.details?.forEach((d, i) => {
      d.label = t(`details.${i}.label`) ?? d.label;
      d.value = t(`details.${i}.value`) ?? d.value;
    });
    if (p.signatory) {
      if (p.signatory.position) p.signatory.position = t('signatory.position') ?? p.signatory.position;
      if (p.signatory.basis) p.signatory.basis = t('signatory.basis') ?? p.signatory.basis;
    }
  } else if (kind === 'brand') {
    const b = copy as unknown as Brand;
    if (b.footer) b.footer = t('footer') ?? b.footer;
  } else {
    const d = copy as unknown as DocumentSettings;
    d.name = t('name') ?? d.name;
    if (d.basis) d.basis = t('basis') ?? d.basis;
    d.parties?.forEach((r, i) => {
      if (r.label) r.label = t(`parties.${i}.label`) ?? r.label;
    });
    d.texts?.forEach((x) => {
      x.title = t(`texts.${x.id}.title`) ?? x.title;
      x.body = t(`texts.${x.id}.body`) ?? x.body;
    });
    d.revisions?.forEach((r, i) => {
      if (r.summary) r.summary = t(`revisions.${i}.summary`) ?? r.summary;
    });
  }
  return copy;
}

/** Fingerprints of the translations: a new or changed translation gets the fingerprint of its primary text, an unchanged one keeps its own */
function stamp<T extends Party | Brand | DocumentSettings>(kind: 'party' | 'brand' | 'document', next: T, before: T | undefined): T {
  if (!next.i18n) return next;
  const out = JSON.parse(JSON.stringify(next)) as T;
  const texts = translatableTexts(kind, next);
  for (const [lang, block] of Object.entries(out.i18n ?? {})) {
    const old = (before?.i18n?.[lang] ?? {}) as Record<string, unknown>;
    const sources: Record<string, string> = isRec(block[SOURCE]) ? { ...(block[SOURCE] as Record<string, string>) } : {};
    for (const [p, primary] of Object.entries(texts)) {
      const t = block[p];
      if (typeof t !== 'string' || !t) continue;
      if (t !== old[p] || typeof sources[p] !== 'string') sources[p] = fingerprint(primary);
    }
    block[SOURCE] = sources;
  }
  return out;
}

export interface SaveResult {
  ok: boolean;
  errors: SettingsError[];
}

/**
 * Saves the documents: checked first; a file with errors is never overwritten (not even by a save that would fix it
 * is silently accepted: the person fixes the file or deletes it). Written to a temporary file and renamed.
 */
export function saveDocuments(project: ProjectModel, next: DocumentsFile): SaveResult {
  const file = documentsPath(project.root);
  const current = readDocuments(project);
  if (fs.existsSync(file) && current.errors.length) return { ok: false, errors: [{ field: '(file)', message: `${DOCUMENTS_FILE} has errors and is left as it is: fix it by hand or delete it` }, ...current.errors] };
  const before = current.source === 'file' ? current.settings : undefined;
  const stamped: DocumentsFile = {
    ...next,
    version: DOCUMENTS_VERSION,
    parties: next.parties.map((p) => stamp('party', p, before?.parties.find((x) => x.id === p.id))),
    brands: next.brands.map((b) => stamp('brand', b, before?.brands.find((x) => x.id === b.id))),
    documents: next.documents.map((d) => stamp('document', d, before?.documents.find((x) => x.id === d.id))),
  };
  const errors = validateDocuments(project, stamped);
  // a party or brand that documents still use cannot be deleted: the message names the documents
  for (const p of before?.parties ?? []) if (!stamped.parties.some((x) => x.id === p.id)) {
    const using = documentsUsingParty(stamped, p.id);
    if (using.length) errors.push({ field: `parties.${p.id}`, message: `the party is used by the document(s) ${using.join(', ')}` });
  }
  for (const b of before?.brands ?? []) if (!stamped.brands.some((x) => x.id === b.id)) {
    const using = documentsUsingBrand(stamped, b.id);
    if (using.length) errors.push({ field: `brands.${b.id}`, message: `the brand is used by the document(s) ${using.join(', ')}` });
  }
  if (errors.length) return { ok: false, errors };
  const text = '# Documents, parties and brands of the project: edited in Product Creator.\n# Parties and signatories are personal data: add this file to .gitignore to keep it out of git.\n' + yaml.dump(JSON.parse(JSON.stringify(stamped)), { lineWidth: 120, noRefs: true });
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    return { ok: false, errors: [{ field: '(file)', message: `cannot write the file: ${(error as NodeJS.ErrnoException).code ?? 'error'}` }] };
  }
  return { ok: true, errors: [] };
}

/** Short hash of a value for fingerprints */
export const hashOf = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12);
