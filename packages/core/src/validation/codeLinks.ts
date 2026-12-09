import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { resolveCodeLink } from '../codePath';
import type { ComponentModel, ProjectModel } from '../project/model';
import { kindOf, type BusinessObject, type Feature } from '../types';
import type { CatalogModel, DesignContext, IssueKind, ModelEntry } from './model';
import type { DesignCode } from './design';

/**
 * Link check mode "auto" (PRODUCTCREATOR-66, validation.code_links.compare): the links of a feature or business
 * object are compared with the code.
 *
 *   feature         the calls of its code (the bodies of its symbols) against `calls`
 *   business object its Prisma model against `fields`
 *
 * The comparison parses code, so it is not part of validateModel (saves, plans and specs do not run it); the
 * problems of the catalog (GET /api/validation, validate_catalog, `product-creator lint`) add it with
 * validateWithCode. Files are parsed again only when their content changed.
 *
 * The reasons why "auto" cannot work (links_check_unavailable) that need no parsing are design checks
 * (linkReasons), so a save that sets such an auto adds an error.
 */

export interface CodeSource {
  /** Path relative to the project root, with the line of the call */
  file: string;
  line: number;
}

/** The reporter of design checks (design.ts) */
export type LinkReport = (
  code: DesignCode,
  entry: { kind: IssueKind; id: string; component?: string; file?: string; lifecycle?: Feature['lifecycle'] | null },
  field: string | undefined,
  message: string,
  source?: CodeSource
) => void;

// ------------------------------------------------------------------ parsing of code

/** What the parser keeps of one TypeScript file */
interface ParsedModule {
  /** exported name → a local declaration or a re-export of another module */
  exports: Map<string, { local: string } | { from: string; imported: string }>;
  /** `export * from '<module>'` */
  stars: string[];
  /** local name → the module and the name it is imported by ('*' namespace, 'default') */
  imports: Map<string, { from: string; imported: string }>;
  /** functions and classes of the top level of the file with the calls of their bodies */
  functions: Map<string, { line: number; calls: RawCall[]; http: RawHttpCall[]; returns: string[]; locals: Map<string, string[]> }>;
}

/** A call that gives a path of the API of the app (/api/…) */
interface RawHttpCall {
  /** The path without /api/ and the query; a placeholder of a template is \0 */
  path: string;
  /** The method the call gives; null when it gives none and the route's every handler counts */
  method: string | null;
  line: number;
  /** A call that gives the path: fetch(url()); the path is what the function returns (path is '' then) */
  via?: { ns?: string; name: string };
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const PLACEHOLDER = '\0';

interface RawCall {
  /** `foo()` → name foo; `ns.foo()` → ns and name */
  ns?: string;
  name: string;
  line: number;
}

/** Counts the files that were parsed (tests check that an unchanged file is not parsed again) */
export const codeLinkStats = { parsed: 0, prismaParsed: 0 };

const parsedFiles = new Map<string, { hash: string; module: ParsedModule }>();

/** Forgets what was parsed (tests) */
export function resetCodeLinkCache(): void {
  parsedFiles.clear();
  prismaFiles.clear();
  codeLinkStats.parsed = 0;
  codeLinkStats.prismaParsed = 0;
}

const TS_FILE = /\.(?:ts|tsx|mts|cts)$/;
const isTypeScript = (file: string) => TS_FILE.test(file) && !/\.d\.[cm]?ts$/.test(file);

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf-8');
  } catch {
    return null;
  }
}

const hashOf = (text: string) => crypto.createHash('sha1').update(text).digest('hex');

/** The paths /api/… a value can be: a string, a template up to its first placeholder, each branch of a conditional */
function pathsOf(node: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return pathsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...pathsOf(node.whenTrue), ...pathsOf(node.whenFalse)];
  let text: string | null = null;
  if (ts.isStringLiteralLike(node)) text = node.text;
  else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => PLACEHOLDER + s.literal.text).join('');
  if (text === null || !text.startsWith('/api/')) return [];
  let path = text.slice('/api/'.length).split(/[?#]/)[0];
  // a placeholder that follows the last segment directly is the query or a suffix: /api/orders${q} is /api/orders
  const glued = path.search(new RegExp(`[^/${PLACEHOLDER}]${PLACEHOLDER}`));
  if (glued >= 0 && !path.slice(glued + 2).includes('/')) path = path.slice(0, glued + 1);
  return [path];
}

const stringOf = (node: ts.Expression | undefined): string | null => (node && ts.isStringLiteralLike(node) ? node.text : null);

function propertyOf(obj: ts.ObjectLiteralExpression, key: string): ts.Expression | undefined {
  for (const p of obj.properties) if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === key) return p.initializer;
  return undefined;
}

/** The function a call expression names: `f()` or `ns.f()` */
function calleeOf(call: ts.CallExpression): { ns?: string; name: string } | null {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return { name: callee.text };
  if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && ts.isIdentifier(callee.name)) return { ns: callee.expression.text, name: callee.name.text };
  return null;
}

/** The HTTP calls of one call expression: its arguments that are paths of the API (also built by a function), with the method it gives */
export function httpCallsOf(call: ts.CallExpression, source: ts.SourceFile): RawHttpCall[] {
  const paths: string[] = [];
  const vias: { ns?: string; name: string }[] = [];
  let method: string | null = null;
  const take = (value: ts.Expression) => {
    paths.push(...pathsOf(value));
    let inner = value;
    while (ts.isParenthesizedExpression(inner) || ts.isAsExpression(inner) || ts.isNonNullExpression(inner)) inner = inner.expression;
    const via = ts.isCallExpression(inner) ? calleeOf(inner) : null;
    if (via) vias.push(via);
  };
  for (const arg of call.arguments) {
    if (ts.isObjectLiteralExpression(arg)) {
      const url = propertyOf(arg, 'url');
      if (url) take(url);
      const given = stringOf(propertyOf(arg, 'method'))?.toUpperCase();
      if (given && HTTP_METHODS.includes(given)) method = given;
    } else {
      take(arg);
      const given = stringOf(arg);
      if (given && HTTP_METHODS.includes(given)) method = given;
    }
  }
  if (!paths.length && !vias.length) return [];
  if (!method && ts.isIdentifier(call.expression) && call.expression.text === 'fetch') method = 'GET';
  const line = source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1;
  return [...paths.map((path) => ({ path, method, line })), ...vias.map((via) => ({ path: '', method, line, via }))];
}

/** The paths a function returns: its return statements, or the expression of an arrow function (nested functions are not looked into) */
function returnsOf(node: ts.Node | undefined): string[] {
  if (!node) return [];
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isReturnStatement(n) && n.expression) out.push(...pathsOf(n.expression));
    if (ts.isFunctionLike(n) || ts.isClassLike(n)) return;
    ts.forEachChild(n, visit);
  };
  let fn: ts.Node = node;
  while (ts.isParenthesizedExpression(fn)) fn = fn.expression;
  if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) return pathsOf(fn.body);
  if ((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn)) && fn.body) ts.forEachChild(fn.body, visit);
  return out;
}

/** The helpers declared inside a function (const f = () => …, function f() {…}) with the paths they return */
function localsOf(node: ts.Node | undefined): Map<string, string[]> {
  const locals = new Map<string, string[]>();
  if (!node) return locals;
  const visit = (n: ts.Node) => {
    if (ts.isFunctionDeclaration(n) && n.name) locals.set(n.name.text, returnsOf(n));
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const returns = returnsOf(n.initializer);
      if (returns.length) locals.set(n.name.text, returns);
    }
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(node, visit);
  return locals;
}

function parseModule(file: string, text: string): ParsedModule {
  codeLinkStats.parsed++;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const mod: ParsedModule = { exports: new Map(), stars: [], imports: new Map(), functions: new Map() };
  const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) => ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some((m) => m.kind === kind));

  const callsIn = (node: ts.Node, http: RawHttpCall[] = []): RawCall[] => {
    const calls: RawCall[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        http.push(...httpCallsOf(n, source));
        const callee = n.expression;
        if (ts.isIdentifier(callee)) calls.push({ name: callee.text, line: lineOf(n) });
        else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && ts.isIdentifier(callee.name)) calls.push({ ns: callee.expression.text, name: callee.name.text, line: lineOf(n) });
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return calls;
  };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause && !statement.importClause.isTypeOnly) {
      const from = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (clause.name) mod.imports.set(clause.name.text, { from, imported: 'default' });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) mod.imports.set(bindings.name.text, { from, imported: '*' });
      else if (bindings) for (const el of bindings.elements) mod.imports.set(el.name.text, { from, imported: (el.propertyName ?? el.name).text });
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      const from = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause) {
        if (from) mod.stars.push(from);
      } else if (ts.isNamedExports(statement.exportClause)) {
        for (const el of statement.exportClause.elements) {
          if (el.isTypeOnly) continue;
          const local = (el.propertyName ?? el.name).text;
          mod.exports.set(el.name.text, from ? { from, imported: local } : { local });
        }
      }
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      if (ts.isIdentifier(statement.expression)) mod.exports.set('default', { local: statement.expression.text });
      continue;
    }
    const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && (statement.name || isDefault)) {
      const name = statement.name?.text ?? 'default';
      if (!ts.isFunctionDeclaration(statement) || statement.body) {
        const http: RawHttpCall[] = [];
        mod.functions.set(name, { line: lineOf(statement), calls: callsIn(ts.isFunctionDeclaration(statement) ? (statement.body as ts.Node) : statement, http), http, returns: returnsOf(statement), locals: localsOf(statement) });
      }
      if (exported) {
        if (isDefault) mod.exports.set('default', { local: name });
        if (!isDefault || statement.name) mod.exports.set(name, { local: name });
      }
      continue;
    }
    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const name = decl.name.text;
        const init = decl.initializer;
        // the body of a constant is its whole initializer: export const POST = factory((x) => helper(x))
        if (init) {
          const http: RawHttpCall[] = [];
          mod.functions.set(name, { line: lineOf(decl), calls: callsIn(init, http), http, returns: returnsOf(init), locals: localsOf(init) });
        }
        if (exported) mod.exports.set(name, { local: name });
      }
      continue;
    }
    if (exported && (ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) && statement.name && ts.isIdentifier(statement.name)) mod.exports.set(statement.name.text, { local: statement.name.text });
  }
  return mod;
}

function loadModule(file: string): ParsedModule | null {
  const text = readText(file);
  if (text === null) return null;
  const hash = hashOf(text);
  const cached = parsedFiles.get(file);
  if (cached && cached.hash === hash) return cached.module;
  const module = parseModule(file, text);
  parsedFiles.set(file, { hash, module });
  return module;
}

// ------------------------------------------------------------------ module resolution

/** Options of the nearest tsconfig.json up to the project root (paths, baseUrl, extends); no file of the project is scanned */
class Resolver {
  private options = new Map<string, ts.CompilerOptions>();
  private resolved = new Map<string, string | null>();

  constructor(private root: string) {}

  private optionsFor(dir: string): ts.CompilerOptions {
    let current = dir;
    for (;;) {
      const config = path.join(current, 'tsconfig.json');
      const known = this.options.get(config);
      if (known) return known;
      if (fs.existsSync(config)) {
        let options: ts.CompilerOptions = {};
        try {
          const read = ts.readConfigFile(config, ts.sys.readFile);
          if (!read.error) options = ts.parseJsonConfigFileContent({ ...read.config, include: [], files: [] }, ts.sys, current, undefined, config).options;
        } catch {
          /* a broken tsconfig: resolve without it */
        }
        options = { ...options, moduleResolution: options.moduleResolution ?? ts.ModuleResolutionKind.Bundler, module: options.moduleResolution ? options.module : ts.ModuleKind.ESNext, noEmit: true };
        this.options.set(config, options);
        return options;
      }
      const parent = path.dirname(current);
      if (parent === current || path.relative(this.root, current) === '' || current === this.root) break;
      current = parent;
    }
    return { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext };
  }

  /** The TypeScript file of the project a module specifier of `from` leads to, or null */
  resolve(from: string, spec: string): string | null {
    const dir = path.dirname(from);
    const key = `${dir}\0${spec}`;
    if (this.resolved.has(key)) return this.resolved.get(key) ?? null;
    let found: string | null = null;
    try {
      const hit = ts.resolveModuleName(spec, from, this.optionsFor(dir), ts.sys).resolvedModule;
      const file = hit?.resolvedFileName;
      const inside = file ? path.relative(this.root, file) : '..';
      if (file && isTypeScript(file) && !file.split(path.sep).includes('node_modules') && !inside.startsWith('..') && !path.isAbsolute(inside)) found = file;
    } catch {
      found = null;
    }
    this.resolved.set(key, found);
    return found;
  }
}

/** The declaration an exported name of a file leads to, following re-exports */
function lookupExport(resolver: Resolver, file: string, name: string, seen = new Set<string>()): { file: string; local: string } | null {
  const key = `${file}#${name}`;
  if (seen.has(key)) return null;
  seen.add(key);
  const mod = loadModule(file);
  if (!mod) return null;
  const hit = mod.exports.get(name);
  if (hit) {
    if ('local' in hit) {
      const imported = !mod.functions.has(hit.local) ? mod.imports.get(hit.local) : undefined;
      if (imported) {
        const target = resolver.resolve(file, imported.from);
        return target && imported.imported !== '*' ? lookupExport(resolver, target, imported.imported, seen) : { file, local: hit.local };
      }
      return { file, local: hit.local };
    }
    const target = resolver.resolve(file, hit.from);
    return target ? lookupExport(resolver, target, hit.imported, seen) : null;
  }
  if (name === 'default') return null;
  for (const star of mod.stars) {
    const target = resolver.resolve(file, star);
    const found = target ? lookupExport(resolver, target, name, seen) : null;
    if (found) return found;
  }
  return null;
}

// ------------------------------------------------------------------ the code of a feature

const ROUTE_SKIP = new Set(['out', 'dist', 'build', 'coverage']);

const SOURCE_EXTENSIONS_NOTE = '.ts, .tsx';

interface CodeSymbol {
  /** Absolute file */
  file: string;
  name: string;
}

interface FeatureCode {
  entry: ModelEntry<Feature>;
  project: ProjectModel;
  /** Symbols named in code_refs */
  symbols: CodeSymbol[];
  /** source_file whose exported functions are the code of the feature, when no other feature has it */
  wholeFile?: string;
  /** Files of the code that are not TypeScript */
  notTypeScript: string[];
}

class Index {
  readonly owners = new Map<string, { project: ProjectModel; component: ComponentModel }>();
  private resolvers = new Map<string, Resolver>();
  private sourceFiles = new Map<string, string[]>();
  private codes = new Map<string, FeatureCode>();
  private routes = new Map<string, { file: string; segments: string[] }[]>();

  constructor(readonly model: CatalogModel, readonly context: DesignContext) {
    for (const project of context.projects) for (const component of project.components) this.owners.set(component.id, { project, component });
    for (const e of model.features) {
      if (e.data.lifecycle === 'removed') continue;
      const file = this.sourceFileOf(e);
      if (file) this.sourceFiles.set(file, [...(this.sourceFiles.get(file) ?? []), e.data.id]);
    }
  }

  resolverOf(project: ProjectModel): Resolver {
    let resolver = this.resolvers.get(project.root);
    if (!resolver) {
      resolver = new Resolver(project.root);
      this.resolvers.set(project.root, resolver);
    }
    return resolver;
  }

  /** The route files of the project: routes/<pattern>/route.ts, found once per run */
  routesOf(project: ProjectModel): { file: string; segments: string[] }[] {
    let routes = this.routes.get(project.root);
    if (routes) return routes;
    routes = [];
    const walk = (dir: string, inRoutes: string[] | null) => {
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (e.name === 'node_modules' || e.name.startsWith('.') || ROUTE_SKIP.has(e.name)) continue;
          walk(path.join(dir, e.name), inRoutes ? [...inRoutes, e.name] : e.name === 'routes' ? [] : null);
        } else if (inRoutes && e.name === 'route.ts') routes?.push({ file: path.join(dir, e.name), segments: inRoutes });
      }
    };
    walk(project.root, null);
    this.routes.set(project.root, routes);
    return routes;
  }

  rel(project: ProjectModel, file: string): string {
    return path.relative(project.root, file).split(path.sep).join('/');
  }

  private sourceFileOf(e: ModelEntry<Feature>): string | null {
    const owner = e.component ? this.owners.get(e.component) : undefined;
    if (!owner || !e.data.source_file) return null;
    return resolveCodeLink(owner.project.root, owner.component.codeBasePath ?? owner.component.path, e.data.source_file);
  }

  /** The code of a feature: its symbols and, without other features in the same source_file, all of its exported functions */
  codeOf(e: ModelEntry<Feature>): FeatureCode | null {
    const known = this.codes.get(e.data.id);
    if (known) return known;
    const owner = e.component ? this.owners.get(e.component) : undefined;
    if (!owner) return null;
    const symbols: CodeSymbol[] = [];
    for (const ref of e.data.code_refs ?? []) {
      if (!ref.symbol) continue;
      const target = owner.project.components.find((c) => c.slug === ref.component || c.id === ref.component);
      const file = target ? resolveCodeLink(owner.project.root, target.codeBasePath ?? target.path, ref.file) : null;
      if (file) symbols.push({ file, name: ref.symbol });
    }
    const source = this.sourceFileOf(e);
    const wholeFile = source && (this.sourceFiles.get(source) ?? []).every((id) => id === e.data.id) ? source : undefined;
    const notTypeScript = [...new Set([...symbols.map((s) => s.file), ...(wholeFile ? [wholeFile] : [])])].filter((f) => !isTypeScript(f));
    const code: FeatureCode = { entry: e, project: owner.project, symbols, ...(wholeFile ? { wholeFile } : {}), notTypeScript };
    this.codes.set(e.data.id, code);
    return code;
  }

  /** Features whose code is the function: by a symbol of code_refs, or by the source_file nobody else has */
  ownersOf(file: string, names: string[], exportedNames: string[]): string[] {
    const ids = new Set<string>();
    for (const e of this.model.features) {
      if (e.data.lifecycle === 'removed') continue;
      const code = this.codeOf(e);
      if (!code) continue;
      if (code.symbols.some((s) => s.file === file && names.includes(s.name))) ids.add(e.data.id);
      if (code.wholeFile === file && exportedNames.length) ids.add(e.data.id);
    }
    return [...ids];
  }
}

// ------------------------------------------------------------------ reasons without parsing

/** One reason why "auto" cannot work, for an entry; the check reports it as links_check_unavailable */
export interface LinkReason {
  kind: 'feature' | 'business_object';
  id: string;
  component?: string;
  file?: string;
  lifecycle: Feature['lifecycle'];
  message: string;
}

/** The Prisma schema of a component: dbSchemaPath, else prisma/schema.prisma or schema.prisma of its path */
export function prismaSchemaOf(project: ProjectModel, component: ComponentModel): string | null {
  const candidates = [component.dbSchemaPath, path.join(component.path, 'prisma/schema.prisma'), path.join(component.path, 'schema.prisma')].filter((c): c is string => Boolean(c));
  for (const candidate of candidates) {
    const file = resolveCodeLink(project.root, '.', candidate);
    if (file && fs.existsSync(file)) return file;
  }
  return null;
}

interface PrismaModelFields {
  name: string;
  table?: string;
  /** field name and the @map name */
  fields: { name: string; map?: string }[];
}

const prismaFiles = new Map<string, { hash: string; models: PrismaModelFields[] }>();

/** The models of a Prisma schema with their fields, @map and @@map (a light reader: names only) */
export function prismaModels(file: string): PrismaModelFields[] | null {
  const text = readText(file);
  if (text === null) return null;
  const hash = hashOf(text);
  const cached = prismaFiles.get(file);
  if (cached && cached.hash === hash) return cached.models;
  codeLinkStats.prismaParsed++;
  const models: PrismaModelFields[] = [];
  let current: PrismaModelFields | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!current) {
      const start = /^model\s+(\w+)\s*\{\s*(.*)$/.exec(line);
      if (start) {
        current = { name: start[1], fields: [] };
        if (start[2].trim() === '}') {
          models.push(current);
          current = null;
        }
      }
      continue;
    }
    if (line.startsWith('}')) {
      models.push(current);
      current = null;
    } else if (line.startsWith('@@')) {
      const table = /^@@map\(\s*(?:name\s*:\s*)?"([^"]+)"/.exec(line);
      if (table) current.table = table[1];
    } else if (line) {
      const field = /^(\w+)\s+\S+/.exec(line);
      if (field) current.fields.push({ name: field[1], ...(/@map\(\s*(?:name\s*:\s*)?"([^"]+)"/.exec(line) ? { map: (/@map\(\s*(?:name\s*:\s*)?"([^"]+)"/.exec(line) as RegExpExecArray)[1] } : {}) });
    }
  }
  prismaFiles.set(file, { hash, models });
  return models;
}

/** The models of the schema whose name or @@map is one of the tables of the object */
function modelsOfObject(o: BusinessObject, models: PrismaModelFields[]): PrismaModelFields[] {
  const names = new Set((o.tables ?? []).map((t) => t.name));
  return models.filter((m) => names.has(m.name) || (m.table !== undefined && names.has(m.table)));
}

/** The reasons why auto cannot work for the entries that ask for it, found without parsing code */
export function linkReasons(model: CatalogModel, context: DesignContext): LinkReason[] {
  const wanted = (model.features.some((e) => e.data.links_check === 'auto' && e.data.lifecycle !== 'removed')) || model.objects.some((e) => e.data.links_check === 'auto' && e.data.lifecycle !== 'removed');
  if (!wanted) return [];
  const index = new Index(model, context);
  const reasons: LinkReason[] = [];
  for (const e of model.features) {
    if (e.data.links_check !== 'auto' || e.data.lifecycle === 'removed') continue;
    const at = { kind: 'feature' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle };
    const code = index.codeOf(e);
    if (!code) {
      reasons.push({ ...at, message: 'auto needs the component of the feature, and it has none.' });
      continue;
    }
    if (!code.symbols.length && !code.wholeFile) {
      reasons.push({ ...at, message: 'auto cannot work: the feature has no symbols. Name a symbol in code_refs, or give it a source_file that no other feature has. Or set links_check: agent.' });
      continue;
    }
    for (const file of code.notTypeScript) reasons.push({ ...at, message: `auto cannot work: ${index.rel(code.project, file)} is not a TypeScript file (${SOURCE_EXTENSIONS_NOTE}). Set links_check: agent.` });
  }
  for (const e of model.objects) {
    if (e.data.links_check !== 'auto' || e.data.lifecycle === 'removed') continue;
    const at = { kind: 'business_object' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle };
    const kind = kindOf(e.data);
    if (kind !== 'entity') {
      reasons.push({ ...at, message: `auto cannot work: an object of kind ${kind} is not stored, so it has no model. Set links_check: agent.` });
      continue;
    }
    if (!e.data.tables?.length) {
      reasons.push({ ...at, message: 'auto cannot work: the object has no table, so no model is known. Add the table (code sync from the Prisma schema does), or set links_check: agent.' });
      continue;
    }
    const owner = e.component ? index.owners.get(e.component) : undefined;
    const schema = owner ? prismaSchemaOf(owner.project, owner.component) : null;
    if (!owner || !schema) {
      reasons.push({ ...at, message: 'auto cannot work: the component has no Prisma schema (dbSchemaPath, prisma/schema.prisma or schema.prisma). Set links_check: agent.' });
      continue;
    }
    const models = prismaModels(schema) ?? [];
    if (!modelsOfObject(e.data, models).length) {
      reasons.push({ ...at, message: `auto cannot work: no model of ${index.rel(owner.project, schema)} has the name or @@map of a table of the object (${e.data.tables.map((t) => t.name).join(', ')}). Fix the tables, or set links_check: agent.` });
    }
  }
  return reasons;
}

// ------------------------------------------------------------------ the comparison

/** The routes whose pattern the path matches: [name] matches any segment (also a placeholder), a literal only itself; the most literal ones win */
export function matchRoutes(routes: { file: string; segments: string[] }[], path: string[]): { file: string; segments: string[] }[] {
  const wanted = path.length === 1 && path[0] === '' ? [] : path;
  const scored = routes
    .filter((r) => r.segments.length === wanted.length || (r.segments.length === 1 && r.segments[0] === 'index' && wanted.length === 0))
    .map((r) => {
      let literal = 0;
      for (let i = 0; i < wanted.length; i++) {
        const own = r.segments[i];
        if (/^\[.+\]$/.test(own)) continue;
        if (own !== wanted[i]) return null;
        literal++;
      }
      return { r, literal };
    })
    .filter((x): x is { r: { file: string; segments: string[] }; literal: number } => x !== null);
  const best = Math.max(-1, ...scored.map((x) => x.literal));
  return scored.filter((x) => x.literal === best).map((x) => x.r);
}

/** The calls of other features found in the code of a feature: feature id → the first call */
function callsOfCode(index: Index, code: FeatureCode, report: (message: string) => void): Map<string, CodeSource> {
  const found = new Map<string, CodeSource>();
  const resolver = index.resolverOf(code.project);
  const self = code.entry.data.id;
  const visited = new Set<string>();

  const follow = (file: string, local: string) => {
    const key = `${file}#${local}`;
    if (visited.has(key)) return;
    visited.add(key);
    const mod = loadModule(file);
    const fn = mod?.functions.get(local);
    if (!mod || !fn) return;
    const reach = (target: { file: string; local: string }, exportName: string, line: number) => {
      const exported = [...(loadModule(target.file)?.exports.entries() ?? [])].filter(([, v]) => 'local' in v && v.local === target.local).map(([name]) => name);
      const all = index.ownersOf(target.file, [target.local, exportName], exported);
      const owners = all.filter((id) => id !== self);
      if (owners.length) {
        for (const id of owners) if (!found.has(id)) found.set(id, { file: index.rel(code.project, file), line });
      } else if (!all.includes(self)) follow(target.file, target.local);
    };
    for (const call of fn.calls) {
      let target: { file: string; local: string } | null = null;
      let exportName = call.name;
      if (call.ns) {
        const imp = mod.imports.get(call.ns);
        const from = imp?.imported === '*' ? resolver.resolve(file, imp.from) : null;
        target = from ? lookupExport(resolver, from, call.name) : null;
      } else if (mod.imports.has(call.name)) {
        const imp = mod.imports.get(call.name) as { from: string; imported: string };
        const from = imp.imported === '*' ? null : resolver.resolve(file, imp.from);
        exportName = imp.imported;
        target = from ? lookupExport(resolver, from, imp.imported) : null;
      } else if (mod.functions.has(call.name)) {
        target = { file, local: call.name };
      }
      if (target) reach(target, exportName, call.line);
    }
    // HTTP calls of the API of the app lead to the handlers of the route they match
    for (const http of fn.http) {
      const paths = http.via ? pathsOfHelper(file, mod, http.via, fn.locals) : [http.path];
      for (const path of paths) {
        const segments = path.split('/').filter((s, i, all) => s || i < all.length - 1);
        for (const route of matchRoutes(index.routesOf(code.project), segments)) {
          const routeModule = loadModule(route.file);
          const methods = http.method ? [http.method] : HTTP_METHODS.filter((m) => routeModule?.exports.has(m));
          for (const method of methods) {
            const handler = routeModule?.exports.has(method) ? lookupExport(resolver, route.file, method) : null;
            if (handler) reach(handler, method, http.line);
          }
        }
      }
    }
  };

  /** The paths a function of no feature returns (fetch(url())) */
  const pathsOfHelper = (file: string, mod: ParsedModule, via: { ns?: string; name: string }, locals: Map<string, string[]>): string[] => {
    if (!via.ns && locals.has(via.name)) return locals.get(via.name) ?? [];
    let target: { file: string; local: string } | null = null;
    if (via.ns) {
      const imp = mod.imports.get(via.ns);
      const from = imp?.imported === '*' ? resolver.resolve(file, imp.from) : null;
      target = from ? lookupExport(resolver, from, via.name) : null;
    } else if (mod.imports.has(via.name)) {
      const imp = mod.imports.get(via.name) as { from: string; imported: string };
      const from = imp.imported === '*' ? null : resolver.resolve(file, imp.from);
      target = from ? lookupExport(resolver, from, imp.imported) : null;
    } else if (mod.functions.has(via.name)) {
      target = { file, local: via.name };
    }
    if (!target) return [];
    const exported = [...(loadModule(target.file)?.exports.entries() ?? [])].filter(([, v]) => 'local' in v && v.local === target?.local).map(([name]) => name);
    if (index.ownersOf(target.file, [target.local, via.name], exported).length) return [];
    return loadModule(target.file)?.functions.get(target.local)?.returns ?? [];
  };

  const starts: CodeSymbol[] = [...code.symbols];
  if (code.wholeFile) {
    const mod = loadModule(code.wholeFile);
    for (const name of mod?.exports.keys() ?? []) starts.push({ file: code.wholeFile, name });
  }
  for (const symbol of starts) {
    const def = lookupExport(resolver, symbol.file, symbol.name);
    if (!def) {
      if (code.symbols.includes(symbol)) report(`auto cannot work: ${symbol.name} is not exported by ${index.rel(code.project, symbol.file)}. Name an exported symbol, or set links_check: agent.`);
      continue;
    }
    follow(def.file, def.local);
  }
  return found;
}

/**
 * The comparison of the entries in auto with the code (R4, R5). `report` is the reporter of design checks, which
 * gives each problem its severity from the settings of the project. Entries in agent are not looked at.
 */
export function codeLinkIssues(model: CatalogModel, context: DesignContext, report: LinkReport): void {
  const auto = model.features.filter((e) => e.data.links_check === 'auto' && e.data.lifecycle !== 'removed');
  const autoObjects = model.objects.filter((e) => e.data.links_check === 'auto' && e.data.lifecycle !== 'removed');
  if (!auto.length && !autoObjects.length) return;
  const index = new Index(model, context);
  const featureIds = new Set(model.features.map((e) => e.data.id));

  for (const e of auto) {
    const code = index.codeOf(e);
    // the reasons without parsing are reported by the design checks; a file that is missing is reported by its own check
    if (!code || (!code.symbols.length && !code.wholeFile) || code.notTypeScript.length) continue;
    if ([...code.symbols.map((s) => s.file), ...(code.wholeFile ? [code.wholeFile] : [])].some((f) => !fs.existsSync(f))) continue;
    const at = { kind: 'feature' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle };
    let unavailable = false;
    const found = callsOfCode(index, code, (message) => {
      unavailable = true;
      report('links_check_unavailable', at, 'code_refs', message);
    });
    if (unavailable) continue;
    const listed = new Set(e.data.calls ?? []);
    for (const [id, source] of found) {
      if (!featureIds.has(id) || listed.has(id)) continue;
      report('code_call_missing', at, 'calls', `The code calls ${id} (${source.file}:${source.line}), but calls does not list it. Add it to calls, or remove the call.`, source);
    }
    (e.data.calls ?? []).forEach((id, i) => {
      if (!found.has(id)) report('code_call_extra', at, `calls[${i}]`, `calls lists ${id}, but the code of ${e.data.id} does not call it. Remove it from calls, or add the call.`);
    });
  }

  for (const e of autoObjects) {
    const owner = e.component ? index.owners.get(e.component) : undefined;
    // objects that cannot be compared are reported by the design checks
    if (!owner || kindOf(e.data) !== 'entity' || !e.data.tables?.length) continue;
    const schema = prismaSchemaOf(owner.project, owner.component);
    const models = schema ? modelsOfObject(e.data, prismaModels(schema) ?? []) : [];
    if (!schema || !models.length) continue;
    const at = { kind: 'business_object' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle };
    const where = index.rel(owner.project, schema);
    const names = new Set((e.data.fields ?? []).map((f) => f.name));
    const modelNames = new Set(models.flatMap((m) => m.fields.flatMap((f) => (f.map ? [f.name, f.map] : [f.name]))));
    for (const m of models) {
      for (const f of m.fields) {
        if (names.has(f.name) || (f.map && names.has(f.map))) continue;
        report('code_field_missing', at, 'fields', `The model ${m.name} (${where}) has the field "${f.name}", but fields does not list it. Add it, or remove it from the model.`);
      }
    }
    (e.data.fields ?? []).forEach((f) => {
      if (!modelNames.has(f.name)) report('code_field_extra', at, `fields.${f.name}`, `fields lists "${f.name}", but the model ${models.map((m) => m.name).join(', ')} (${where}) does not have it. Remove it, or add it to the model.`);
    });
  }
}
