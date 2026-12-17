import * as fs from 'fs';
import * as path from 'path';
import type { ProjectModel } from '../project/model';
import { projectLanguages } from '../project/model';
import type { CatalogModel } from '../validation/model';
import { compareEn } from '../utils/sort';
import { generateSpec, scopeFolder, specOutputDir, SCOPES_DIR, AGENT_DIR, HUMAN_FILE, type ScopeError, ScopeError as ScopeErrorClass } from './index';
import { filterFolderName, normalizeFilter, type ScopeFilter } from './scope';

/**
 * Is the committed spec up to date? (PRODUCTCREATOR-38, spec.output.check): the whole spec and every scope are generated in
 * memory and compared with the files in the output folder. Nothing is written, no screenshots are captured and no project
 * command runs. Line endings do not matter; images are not compared (the spec shows whether they exist, and that is in
 * the text). Only files the generator owns are compared: other files in the folder are ignored.
 */
export interface FileDifference {
  file: string;
  /** 1-based line of the first difference */
  line: number;
  expected: string;
  actual: string;
}
export interface FreshnessResult {
  upToDate: boolean;
  missing: string[];
  different: FileDifference[];
  /** Generated files in the folder that the generator would not write now */
  extra: string[];
  /** Scope folders whose manifest cannot be read, or scopes that cannot be generated */
  broken: { folder: string; reason: string }[];
  /** Errors of the model (the CLI exits with 1 for them with --strict) */
  modelErrors: number;
  /** Untranslated texts across languages of the whole spec (PRODUCTCREATOR-79: `spec --check --fail-untranslated`) */
  untranslated: number;
  /** Per-language untranslated counts of the whole spec */
  untranslatedByLanguage: { language: string; file: string; count: number }[];
  /** The command that updates the spec */
  update: string;
}

const norm = (text: string) => text.replace(/\r\n?/g, '\n');
const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};
const readOwned = (dir: string, rel: string): string | undefined => (isFile(path.join(dir, rel)) ? norm(fs.readFileSync(path.join(dir, rel), 'utf8')) : undefined);

/** Files in `dir` (relative, `/`-separated) of the folders and names the generator owns under `base` */
function ownedFiles(output: string, base: string, languages: string[]): string[] {
  const root = path.join(output, base);
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else out.push(r);
    }
  };
  if (!fs.existsSync(root)) return [];
  // <lang>/spec.md (also of languages the project no longer has), agent/**
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (e.isDirectory() && e.name === AGENT_DIR) walk(AGENT_DIR);
    else if (e.isDirectory() && e.name !== SCOPES_DIR && isFile(path.join(root, e.name, HUMAN_FILE))) out.push(`${e.name}/${HUMAN_FILE}`);
    else if (e.isFile() && e.name === HUMAN_FILE) out.push(HUMAN_FILE);
  }
  void languages;
  return out.map((f) => (base ? `${base}/${f}` : f));
}

function firstDifference(expected: string, actual: string): { line: number; expected: string; actual: string } {
  const a = expected.split('\n');
  const b = actual.split('\n');
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return { line: i + 1, expected: a[i] ?? '', actual: b[i] ?? '' };
  return { line: 0, expected: '', actual: '' };
}

export function checkSpec(project: ProjectModel, model: CatalogModel, options: { update?: string } = {}): FreshnessResult {
  const output = specOutputDir(project);
  const languages = projectLanguages(project);
  const missing: string[] = [];
  const different: FileDifference[] = [];
  const extra: string[] = [];
  const broken: FreshnessResult['broken'] = [];
  const expectedAll = new Set<string>();
  const compare = (base: string, files: Record<string, string>) => {
    for (const [rel, content] of Object.entries(files)) {
      const file = base ? `${base}/${rel}` : rel;
      expectedAll.add(file);
      const actual = readOwned(output, file);
      if (actual === undefined) missing.push(file);
      else if (actual !== norm(content)) different.push({ file, ...firstDifference(norm(content), actual) });
    }
  };

  const whole = generateSpec(project, model);
  compare('', whole.files);

  // saved scopes, by their current definition
  const saved = project.spec?.scopes ?? [];
  for (const s of saved) {
    try {
      const generated = generateSpec(project, model, { scope: { scope: s.id } });
      compare(scopeFolder({ id: s.id, filter: normalizeFilter(s) }), generated.files);
    } catch (error) {
      broken.push({ folder: `${SCOPES_DIR}/${s.id}`, reason: error instanceof ScopeErrorClass ? (error as ScopeError).message : 'cannot be generated' });
    }
  }
  // folders of scopes in the output: filters (by the scope in their manifest) and deleted saved scopes
  const scopesRoot = path.join(output, SCOPES_DIR);
  if (fs.existsSync(scopesRoot)) {
    for (const e of fs.readdirSync(scopesRoot, { withFileTypes: true }).filter((x) => x.isDirectory()).sort((a, b) => compareEn(a.name, b.name))) {
      const folder = `${SCOPES_DIR}/${e.name}`;
      if (saved.some((s) => s.id === e.name)) continue;
      if (!e.name.startsWith('_')) {
        // the scope was deleted: its files are out of date
        extra.push(...ownedFiles(output, folder, languages));
        continue;
      }
      const manifestFile = path.join(scopesRoot, e.name, AGENT_DIR, 'manifest.json');
      let filter: ScopeFilter | undefined;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { scope?: { filter?: ScopeFilter } };
        filter = manifest.scope?.filter;
        if (!filter) throw new Error('no scope in the manifest');
      } catch (error) {
        broken.push({ folder, reason: `manifest.json cannot be read (${error instanceof Error ? error.message : 'error'})` });
        extra.push(...ownedFiles(output, folder, languages).filter((f) => !f.endsWith('manifest.json')));
        continue;
      }
      if (`${SCOPES_DIR}/${filterFolderName(filter)}` !== folder) {
        broken.push({ folder, reason: 'the folder does not match the filter in its manifest' });
        continue;
      }
      try {
        compare(folder, generateSpec(project, model, { scope: { filter } }).files);
      } catch (error) {
        broken.push({ folder, reason: error instanceof Error ? error.message : 'cannot be generated' });
      }
    }
  }
  // generated files nobody would write now
  for (const f of ownedFiles(output, '', languages)) if (!expectedAll.has(f)) extra.push(f);
  for (const f of [...extra]) if (expectedAll.has(f)) extra.splice(extra.indexOf(f), 1);
  extra.sort(compareEn);
  missing.sort(compareEn);
  different.sort((a, b) => compareEn(a.file, b.file));
  const update = options.update ?? 'product-creator spec';
  const untranslatedByLanguage = whole.languages
    .filter((l) => l.untranslated > 0)
    .map((l) => ({ language: l.language, file: l.file, count: l.untranslated }));
  const untranslated = whole.languages.reduce((n, l) => n + l.untranslated, 0);
  return {
    upToDate: !missing.length && !different.length && !extra.length && !broken.length,
    missing,
    different,
    extra: [...new Set(extra)],
    broken,
    modelErrors: whole.spec.counts.errors,
    untranslated,
    untranslatedByLanguage,
    update,
  };
}
