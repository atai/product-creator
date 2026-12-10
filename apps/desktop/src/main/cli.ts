import * as fs from 'fs';
import * as path from 'path';
import { readProject, toStorageEntities, PROJECT_FILE, assertProjectFolder, importFromLayout, projectFiles, writeProject, type ImportOptions } from '@pc/core/project/model';
import { migrateProject, summarizeMigration } from '@pc/core/catalog/migrate';
import { checkSpec } from '@pc/core/spec/freshness';
import { generateSpec, writeSpec, type ScopeFilter, type ScopeRef } from '@pc/core/spec/index';
import { captureScreens } from '@pc/core/screens/index';
import { configureStorage, getStorage, resetStorage } from '@pc/core/storage';
import { countIssues, type ValidationIssue } from '@pc/core/validation/model';
import { validateWithCode } from '@pc/core/validation/withCode';
import type { AppEntity } from '@pc/core/types';
import logger from '@pc/core/logger';
import { skillFile } from '@pc/mcp/skill';
import { checkTickets, isTrackerCode } from '@pc/core/tracker/check';

/**
 * Command-line mode without Electron (bin/product-creator.mjs runs it with node):
 *   product-creator migrate [folder...] [--dry-run]   move functions/ → features/ in all catalogs (PRODUCTCREATOR-28)
 *   product-creator lint [folder...] [--warnings] [--info] [--json]   model validation of the catalogs (PRODUCTCREATOR-29);
 *                                                     design checks (PRODUCTCREATOR-34) are advisory by default: warnings and info
 *   product-creator lint --catalog <dir> [...]        validate one catalog folder of a repo without product-creator.yml (read only)
 *   product-creator spec [folder...] [--strict] [--no-screens] [--language <tag>] [--scope <id> | --component <a,b> --tickets <k,k> --lifecycle <l> --feature <id,id>]   write <lang>/spec.md per project
 *                                                     language + agent/ to spec.output (PRODUCTCREATOR-35, -37);
 *                                                     screenshots are captured first when configured (PRODUCTCREATOR-36);
 *                                                     --no-screens reuses the images there are;
 *                                                     --strict: exit 1 when the model has errors (the spec is written anyway)
 *                                                     a scope (a saved one, or the filters) is written to <output>/scopes/<id> or
 *                                                     <output>/scopes/_<name>, with no capture; --scope with a filter is a usage error
 *   product-creator spec --check [folder...] [--strict]   compares the spec in the repository with the one the catalog gives (the whole
 *                                                     spec and every scope), writes nothing, captures nothing: 0 up to date,
 *                                                     1 out of date or never written (PRODUCTCREATOR-38)
 *   product-creator skill [--out <file>]              the agent skill as SKILL.md (PRODUCTCREATOR-61): to stdout, or written
 *                                                     to <file> (e.g. .claude/skills/product-creator/SKILL.md)
 *   product-creator lint --tracker                    adds the check of the ticket keys in the issue tracker of the project (PRODUCTCREATOR-40):
 *                                                     unknown_ticket, ticket_resolved, or only tracker_unavailable with the reason; they are
 *                                                     always shown. Without --tracker lint never reaches the network.
 *   product-creator init [folder] [--name <n>] [--slug <s>] [--catalog-root <dir>] [--language <tag>]... [--issue-url <url with {id}>] [--dry-run]
 *                                                     first import of a repository without the app (PRODUCTCREATOR-67): product-creator.yml
 *                                                     and one catalog per component, by the same core import as the first open of the folder;
 *                                                     --language repeats (the first is the source language); --dry-run writes nothing;
 *                                                     exit 1 for an existing project, a missing folder, the home directory, the filesystem
 *                                                     root and invalid options
 * Exit code: 0 ok, 1 problems found (conflicts, model errors), 2 usage error.
 */
export const CLI_COMMANDS = ['init', 'migrate', 'lint', 'spec', 'skill'] as const;
export type CliCommand = (typeof CLI_COMMANDS)[number];

export interface CliIo {
  log(line: string): void;
  error(line: string): void;
  cwd: string;
  /** Version of the app (written into the generated skill) */
  version?: string;
  /** Environment of the tracker check (the token variable, VAULT_TOKEN); default process.env */
  env?: NodeJS.ProcessEnv;
  /** App data folder of the tracker check (token file, kept answers); default: the folder of the app */
  dataDir?: string;
  /** Fetch of the tracker check (tests) */
  fetch?: typeof fetch;
}

function projectsOf(folders: string[], io: CliIo) {
  const roots = (folders.length ? folders : [io.cwd]).map((f) => path.resolve(io.cwd, f));
  return roots.map((root) => ({ root, project: readProject(root) }));
}

export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const [command, ...rest] = argv;
  const flags = new Set(rest.filter((a) => a.startsWith('-')));
  const folders = rest.filter((a) => !a.startsWith('-'));
  if (command === 'migrate') {
    let exit = 0;
    for (const { root, project } of projectsOf(folders, io)) {
      if (!project) {
        io.error(`${root}: no product-creator.yml (open the folder in the app once to create it)`);
        exit = 2;
        continue;
      }
      const dryRun = flags.has('--dry-run');
      const results = migrateProject(project, { dryRun });
      io.log(`${project.name} (${root})`);
      io.log(`  ${summarizeMigration(results, { dryRun }).replace(/\n/g, '\n  ')}`);
      if (results.some((r) => r.conflicts.length)) exit = Math.max(exit, 1);
    }
    return exit;
  }
  if (command === 'init') return init(rest, io);
  if (command === 'lint') return lint(rest, io);
  if (command === 'spec') {
    const parsed = parseSpecArgs(rest);
    if (typeof parsed === 'string') {
      io.error(parsed);
      return 2;
    }
    if (parsed.flags.has('--check')) {
      // --check compares and writes nothing: a language, a scope or a filter would compare something else
      if (parsed.language || parsed.scope) {
        io.error('--check cannot be used together with --language, --scope, --component, --tickets, --lifecycle or --feature: it checks the whole spec and every scope');
        return 2;
      }
      return specCheck(parsed.folders, parsed.flags, io);
    }
    return spec(parsed.folders, parsed.flags, io, parsed.language, parsed.scope);
  }
  if (command === 'skill') {
    const text = skillFile(io.version ?? 'dev');
    const at = rest.indexOf('--out');
    if (at < 0) {
      io.log(text);
      return 0;
    }
    if (!rest[at + 1]) {
      io.error('Usage: product-creator skill [--out <file>]');
      return 2;
    }
    const file = path.resolve(io.cwd, rest[at + 1]);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    io.log(`Wrote ${file}`);
    return 0;
  }
  io.error(`Usage: product-creator [folder...] | ${CLI_COMMANDS.map((c) => `product-creator ${c} [folder...]`).join(' | ')}`);
  return 2;
}

const INIT_VALUE_FLAGS = ['--name', '--slug', '--catalog-root', '--language', '--issue-url'];
const INIT_USAGE = 'Usage: product-creator init [folder] [--name <name>] [--slug <slug>] [--catalog-root <dir>] [--language <tag>]... [--issue-url <url with {id}>] [--dry-run]';

/** `init` (PRODUCTCREATOR-67, project.repository.init): 0 written (or listed with --dry-run), 1 refused, 2 usage error */
async function init(args: string[], io: CliIo): Promise<number> {
  const folders: string[] = [];
  const options: ImportOptions = {};
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dry-run') dryRun = true;
    else if (INIT_VALUE_FLAGS.includes(arg)) {
      const value = args[++i];
      if (value === undefined || value.startsWith('--')) {
        io.error(`${arg} needs a value\n${INIT_USAGE}`);
        return 2;
      }
      if (arg === '--name') options.name = value;
      else if (arg === '--slug') options.slug = value;
      else if (arg === '--catalog-root') options.catalogRoot = value;
      else if (arg === '--issue-url') options.issueUrl = value;
      else options.languages = [...(options.languages ?? []), value];
    } else if (arg.startsWith('-')) {
      io.error(`Unknown option ${arg}\n${INIT_USAGE}`);
      return 2;
    } else folders.push(arg);
  }
  if (folders.length > 1) {
    io.error(`init takes one folder\n${INIT_USAGE}`);
    return 2;
  }
  try {
    const root = assertProjectFolder(path.resolve(io.cwd, folders[0] ?? '.'));
    if (fs.existsSync(path.join(root, PROJECT_FILE))) throw new Error(`${root} already has ${PROJECT_FILE}: nothing was changed (open it in the app, or run lint)`);
    const project = importFromLayout(root, options);
    const files = projectFiles(project);
    if (!dryRun) writeProject(project);
    io.log(`${project.name} (${root})`);
    io.log(dryRun ? 'Would write:' : 'Wrote:');
    for (const f of files) io.log(`  ${f}`);
    io.log(`${project.components.length} component(s):`);
    for (const c of project.components) io.log(`  ${c.kind.padEnd(7)} ${c.slug}  catalog ${c.catalog}`);
    if (dryRun) io.log('Dry run: nothing was written.');
    return 0;
  } catch (error) {
    io.error(`init: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function lint(args: string[], io: CliIo): Promise<number> {
  const flags = new Set(args.filter((a) => a.startsWith('--') && a !== '--catalog'));
  const catalogs: string[] = [];
  const folders: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--catalog' && args[i + 1]) catalogs.push(path.resolve(io.cwd, args[++i]));
    else if (!args[i].startsWith('--')) folders.push(args[i]);
  }
  const projects = [];
  const apps: AppEntity[] = [];
  for (const dir of catalogs) {
    if (!fs.existsSync(dir)) {
      io.error(`${dir}: no such folder`);
      return 2;
    }
    apps.push({ id: `catalog:${dir}`, name: path.basename(dir), projectId: 'catalogs', directory: dir });
  }
  if (!catalogs.length || folders.length) {
    for (const { root, project } of projectsOf(folders, io)) {
      if (!project) {
        io.error(`${root}: no product-creator.yml (open the folder in the app once, or use --catalog <dir>)`);
        return 2;
      }
      projects.push(project);
    }
  }
  const entities = toStorageEntities(projects);
  // the CLI prints a report; the storage debug log would drown it
  for (const t of logger.transports) t.silent = true;
  await resetStorage();
  configureStorage({ manifest: { projects: [...entities.projects, ...(apps.length ? [{ id: 'catalogs', name: 'catalogs' }] : [])], apps: [...entities.apps, ...apps], source: PROJECT_FILE }, watch: false });
  const storage = await getStorage();
  const tracker = flags.has('--tracker');
  const shown = (s: string) => s === 'error' || (s === 'warning' && (flags.has('--warnings') || flags.has('--info'))) || (s === 'info' && flags.has('--info'));
  // with the comparison of the entries in links_check: auto with the code (PRODUCTCREATOR-66)
  const snapshot = storage.modelSnapshot();
  const all = validateWithCode(snapshot);
  // only on request (PRODUCTCREATOR-40): the tracker is asked for the keys of every project; its issues are shown at every level
  if (tracker) {
    for (const project of projects) all.push(...(await checkTickets(project, snapshot, { env: io.env, dataDir: io.dataDir, fetch: io.fetch })));
  }
  const issues = all.filter((i) => shown(i.severity) || (tracker && isTrackerCode(i.code)));
  await resetStorage();
  const counts = countIssues(all);
  const names = new Map([...entities.apps, ...apps].map((a) => [a.id, a.name]));
  if (flags.has('--json')) {
    io.log(JSON.stringify({ ...counts, issues }, null, 2));
  } else {
    const byFile = new Map<string, ValidationIssue[]>();
    for (const i of issues) byFile.set(i.file ?? `(${i.kind} ${i.id})`, [...(byFile.get(i.file ?? `(${i.kind} ${i.id})`) ?? []), i]);
    for (const [file, list] of byFile) {
      io.log(path.isAbsolute(file) ? path.relative(io.cwd, file) || file : file);
      for (const i of list) io.log(`  ${i.severity === 'error' ? 'error' : i.severity === 'warning' ? 'warn ' : 'info '}  ${i.code.padEnd(28)} ${i.field ? `${i.field}: ` : ''}${i.message}`);
    }
    const scope = [...new Set([...entities.apps, ...apps].map((a) => names.get(a.id)))].join(', ');
    const hidden = flags.has('--info') ? '' : flags.has('--warnings') ? ' (info hidden; --info shows it)' : ' (warnings and info hidden; --warnings / --info show them)';
    io.log(`${counts.errors} error(s), ${counts.warnings} warning(s), ${counts.infos} info in ${scope || 'no catalogs'}${hidden}`);
  }
  return counts.errors > 0 ? 1 : 0;
}

/** Flags that take a value in `spec`; filters are comma-separated lists, also when repeated (PRODUCTCREATOR-38) */
const SPEC_VALUE_FLAGS: Record<string, keyof ScopeFilter | 'language' | 'scope'> = {
  '--language': 'language',
  '--scope': 'scope',
  '--component': 'components',
  '--components': 'components',
  '--tickets': 'tickets',
  '--ticket': 'tickets',
  '--lifecycle': 'lifecycles',
  '--lifecycles': 'lifecycles',
  '--feature': 'features',
  '--features': 'features',
};

export function parseSpecArgs(args: string[]): { folders: string[]; flags: Set<string>; language?: string; scope?: ScopeRef } | string {
  const folders: string[] = [];
  const flags = new Set<string>();
  const filter: ScopeFilter = {};
  let language: string | undefined;
  let saved: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const key = SPEC_VALUE_FLAGS[arg];
    if (key) {
      const value = args[++i];
      if (!value || value.startsWith('--')) return `${arg} needs a value`;
      if (key === 'language') language = value;
      else if (key === 'scope') saved = value;
      else filter[key] = [...(filter[key] ?? []), ...value.split(',').map((v) => v.trim()).filter(Boolean)];
    } else if (arg.startsWith('-')) flags.add(arg);
    else folders.push(arg);
  }
  const hasFilter = Object.keys(filter).length > 0;
  if (saved && hasFilter) return '--scope cannot be used together with --component, --tickets, --lifecycle or --feature';
  return { folders, flags, ...(language ? { language } : {}), ...(saved ? { scope: { scope: saved } } : hasFilter ? { scope: { filter } } : {}) };
}

/** `spec --check` (PRODUCTCREATOR-38, spec.output.check): 0 up to date, 1 out of date or never written (also model errors with --strict), 2 usage or project error */
async function specCheck(folders: string[], flags: Set<string>, io: CliIo): Promise<number> {
  const projects = [];
  for (const { root, project } of projectsOf(folders, io)) {
    if (!project) {
      io.error(`${root}: no product-creator.yml (open the folder in the app once to create it)`);
      return 2;
    }
    projects.push(project);
  }
  for (const t of logger.transports) t.silent = true;
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities(projects), source: PROJECT_FILE }, watch: false });
  const model = (await getStorage()).modelSnapshot();
  await resetStorage();
  let exit = 0;
  for (const project of projects) {
    try {
      const result = checkSpec(project, model, { update: `product-creator spec${project.screenshots ? ' --no-screens' : ''}` });
      if (result.upToDate) io.log(`${project.name}: the spec is up to date`);
      else {
        io.log(`${project.name}: the spec is out of date`);
        for (const f of result.missing) io.log(`  missing    ${f}`);
        for (const d of result.different) io.log(`  different  ${d.file} (line ${d.line}: expected "${d.expected.slice(0, 120)}", found "${d.actual.slice(0, 120)}")`);
        for (const f of result.extra) io.log(`  extra      ${f}`);
        for (const b of result.broken) io.log(`  broken     ${b.folder}: ${b.reason}`);
        io.log(`  update it with: ${result.update}`);
        exit = Math.max(exit, 1);
      }
      if (result.modelErrors && flags.has('--strict')) {
        io.log(`  the model has ${result.modelErrors} error(s)`);
        exit = Math.max(exit, 1);
      }
    } catch (error) {
      io.error(`${project.name}: ${error instanceof Error ? error.message : String(error)}`);
      exit = 2;
    }
  }
  return exit;
}

async function spec(folders: string[], flags: Set<string>, io: CliIo, language?: string, scope?: ScopeRef): Promise<number> {
  const projects = [];
  for (const { root, project } of projectsOf(folders, io)) {
    if (!project) {
      io.error(`${root}: no product-creator.yml (open the folder in the app once to create it)`);
      return 2;
    }
    projects.push(project);
  }
  for (const t of logger.transports) t.silent = true;
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities(projects), source: PROJECT_FILE }, watch: false });
  const model = (await getStorage()).modelSnapshot();
  await resetStorage();
  let exit = 0;
  for (const project of projects) {
    try {
      // a scoped spec uses the images there are and captures none (PRODUCTCREATOR-38)
      if (project.screenshots && !flags.has('--no-screens') && !scope) {
        io.log(`${project.name}: capturing screenshots`);
        // command output, line by line through io
        let pending = '';
        const onLog = (chunk: string) => {
          const lines = (pending + chunk).split('\n');
          pending = lines.pop() ?? '';
          lines.forEach((l) => io.log(`  | ${l}`));
        };
        const report = await captureScreens(project, model, { onLog });
        if (pending) io.log(`  | ${pending}`);
        io.log(`  screenshots: ${report.state}${report.message ? ` (${report.message})` : ''}, ${report.captured}/${report.requested} with an image`);
        for (const f of report.failed) io.log(`  failed ${f.feature} ${f.id}: ${f.error ?? 'capture failed'}`);
        if (report.state === 'failed' || report.state === 'cancelled') exit = Math.max(exit, 1);
      }
      const generated = generateSpec(project, model, { ...(language ? { languages: [language] } : {}), ...(scope ? { scope } : {}) });
      const { dir, files } = writeSpec(project, generated);
      const { errors, warnings } = generated.spec.counts;
      io.log(`${project.name}: ${files.length} file(s) in ${path.relative(io.cwd, dir) || dir}`);
      io.log(`  ${generated.spec.features.length} feature(s), ${generated.spec.objects.length} object(s), ${generated.spec.workflows.length} workflow(s), ${generated.spec.streams.length} stream(s)`);
      for (const l of generated.languages) {
        io.log(`  ${l.file}${l.untranslated ? `: ${l.untranslated} text(s) not translated` : ''}${l.labelsFallback ? ` (no labels for "${l.language}", headings in ${l.labelsLanguage})` : ''}`);
      }
      if (generated.scope) {
        io.log(`  scope: ${generated.scope.name}`);
        for (const w of generated.scope.warnings) io.log(`  warning: ${w.message}`);
      }
      io.log(`  ${errors} error(s), ${warnings} warning(s)${errors ? ': the spec says it is not ready' : ''}`);
      if (errors && flags.has('--strict')) exit = 1;
    } catch (error) {
      io.error(`${project.name}: ${error instanceof Error ? error.message : String(error)}`);
      exit = 2;
    }
  }
  return exit;
}

// Entry point when run as out/main/cli.js
if (process.argv[1] && /cli\.(c?js|ts)$/.test(process.argv[1])) {
  let version: string | undefined;
  try {
    // out/main/cli.js → the package.json of the app
    version = (JSON.parse(fs.readFileSync(path.resolve(path.dirname(process.argv[1]), '../../package.json'), 'utf8')) as { version?: string }).version;
  } catch {
    version = undefined;
  }
  void runCli(process.argv.slice(2), { log: (l) => console.log(l), error: (l) => console.error(l), cwd: process.env.INIT_CWD || process.cwd(), version }).then(
    // exit once stdout is flushed: a pipe cuts the output at 64 KB when the process exits at once (lint --json)
    (code) => process.stdout.write('', () => process.exit(code))
  );
}
