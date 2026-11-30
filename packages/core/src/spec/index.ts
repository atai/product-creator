import * as fs from 'fs';
import * as path from 'path';
import { projectLanguages, type ProjectModel } from '../project/model';
import { specOutputDir } from './output';
import type { CatalogModel } from '../validation/model';
import { overBudgetOf, renderAgent, type OverBudget, type SizeFinding } from './agent';
import { resolveLimits } from './limits';
import { reportProblem } from '../problems';
import { buildSpec, type SpecModel } from './build';
import { renderHuman } from './human';
import { messagesFor } from './messages';
import { filterFolderName, selectScope, type ScopeProblem, type ScopeRef, type ScopeSelection } from './scope';

export { specOutputDir };
export * from './scope';

/** Folder of scopes inside the output folder (PRODUCTCREATOR-38) */
export const SCOPES_DIR = 'scopes';

/** A scope that selects nothing or names unknown values: nothing is written */
export class ScopeError extends Error {
  constructor(public readonly problems: ScopeProblem[]) {
    super(problems.map((p) => p.message).join('; '));
    this.name = 'ScopeError';
  }
}

/** Folder of a scope relative to the output folder: scopes/<id> for a saved scope, scopes/_<name> for a filter */
export const scopeFolder = (selection: Pick<ScopeSelection, 'id' | 'filter'>): string => `${SCOPES_DIR}/${selection.id ?? filterFolderName(selection.filter)}`;

/**
 * Spec generation (PRODUCTCREATOR-35, -37): the catalog of a project → `<lang>/spec.md` per project language
 * (people) + `agent/` (manifest and chunks for agents, primary language), written to `spec.output` of product-creator.yml (default docs/spec). Used by the CLI
 * (`product-creator spec`), the API (/api/spec), the Doc page and MCP (get_spec).
 */
export const HUMAN_FILE = 'spec.md';
export const AGENT_DIR = 'agent';
/** The human spec of a language: <spec.output>/<lang>/spec.md (PRODUCTCREATOR-37) */
export const humanFile = (language: string) => `${language}/${HUMAN_FILE}`;

export interface SpecLanguage {
  language: string;
  /** Path of its spec.md relative to the output folder */
  file: string;
  /** Language of the labels (differs from `language` when there is no label catalog for it) */
  labelsLanguage: string;
  labelsFallback: boolean;
  untranslated: number;
  counts: SpecModel['counts'];
}

export interface GeneratedSpec {
  /** The spec in the primary language (the agent bundle is built from it) */
  spec: SpecModel;
  /** Files relative to the output folder */
  files: Record<string, string>;
  languages: SpecLanguage[];
  /** Labels of the primary language */
  labelsLanguage: string;
  labelsFallback: boolean;
  /** The part of the product this spec covers, with its warnings (PRODUCTCREATOR-38) */
  scope?: ScopeSelection;
  /** Files of the agent bundle above block, per kind (reported to the host, PRODUCTCREATOR-62) */
  overBudget: OverBudget[];
  /** Every file of the agent bundle above warn, with its level (spec.bundle.generate R7, R8) */
  sizes: SizeFinding[];
}

/** Human specs in the given languages (default: all project languages) and the agent bundle in the primary one */
export function generateSpec(project: ProjectModel, model: CatalogModel, options: { languages?: string[]; scope?: ScopeRef } = {}): GeneratedSpec {
  const all = projectLanguages(project);
  const primary = all[0];
  const files: Record<string, string> = {};
  const languages: SpecLanguage[] = [];
  const scope = options.scope ? selectScope(project, model, options.scope) : undefined;
  if (scope?.errors.length) throw new ScopeError(scope.errors);
  // a scope is written to <output>/scopes/<folder>: images are three levels up
  const imageBase = scope ? '../../..' : undefined;
  let main: SpecModel | undefined;
  for (const language of options.languages?.length ? options.languages : all) {
    const { messages, language: labelsLanguage, fallback } = messagesFor(language);
    const mark = (text: string) => `${text} [${messages.untranslatedMark(primary)}]`;
    const spec = buildSpec(project, model, { language, mark, scope, imageBase });
    if (language === primary) main = spec;
    files[humanFile(language)] = renderHuman(spec, messages);
    languages.push({ language, file: humanFile(language), labelsLanguage, labelsFallback: fallback, untranslated: spec.untranslated, counts: spec.counts });
  }
  const spec = main ?? buildSpec(project, model, { scope, imageBase });
  const labels = messagesFor(primary);
  const { files: agent, findings: sizes } = renderAgent(spec, { labelsLanguage: labels.language, labelsFallback: labels.fallback, limits: resolveLimits(project.limits) });
  for (const [file, content] of Object.entries(agent)) files[`${AGENT_DIR}/${file}`] = content;
  const overBudget = overBudgetOf(sizes);
  for (const o of overBudget) reportProblem({ code: 'agent_spec_over_budget', ...o });
  return { spec, files, languages, ...(scope ? { scope } : {}), labelsLanguage: labels.language, labelsFallback: labels.fallback, overBudget, sizes };
}

/** Writes the files; every <lang>/spec.md, the old root spec.md and agent/ are replaced (no stale files), other files are kept */
export function writeSpec(project: ProjectModel, generated: GeneratedSpec): { dir: string; files: string[] } {
  const dir = specOutputDir(project);
  // a scope replaces only its own folder: the whole spec and the other scopes stay as they are
  if (generated.scope) return writeScope(dir, generated);
  fs.rmSync(path.join(dir, AGENT_DIR), { recursive: true, force: true });
  fs.rmSync(path.join(dir, HUMAN_FILE), { force: true });
  if (fs.existsSync(dir)) {
    for (const sub of fs.readdirSync(dir, { withFileTypes: true })) if (sub.isDirectory()) fs.rmSync(path.join(dir, sub.name, HUMAN_FILE), { force: true });
  }
  const written = Object.keys(generated.files).sort();
  for (const rel of written) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generated.files[rel]);
  }
  return { dir, files: written };
}

function writeScope(output: string, generated: GeneratedSpec): { dir: string; files: string[] } {
  const folder = scopeFolder(generated.scope as ScopeSelection);
  const dir = path.join(output, folder);
  fs.rmSync(dir, { recursive: true, force: true });
  const written = Object.keys(generated.files).sort();
  for (const rel of written) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generated.files[rel]);
  }
  return { dir, files: written.map((f) => `${folder}/${f}`) };
}
