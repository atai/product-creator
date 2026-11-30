/**
 * Error reporting to GlitchTip (Sentry protocol), PRODUCTCREATOR-26, feature app.error.report.
 * Pure part shared by the main process and the renderer: release, environment, what is collected and the
 * scrubber that runs on every event and breadcrumb before it leaves the machine (R4, C1).
 */
import type { Breadcrumb, BrowserOptions, ErrorEvent, Exception, StackFrame } from '@sentry/electron/renderer';

type DataCollection = NonNullable<BrowserOptions['dataCollection']>;

export const FILTERED = '[Filtered]';
/** GlitchTip of ecooz (decision D1); the DSN itself comes from the build (D3) */
export const SENTRY_RELEASE_PREFIX = 'product-creator@';

export function sentryRelease(version: string): string {
  return `${SENTRY_RELEASE_PREFIX}${version}`;
}

/** R2: `production`, or `prerelease` for a version with a pre-release tag (0.3.0-beta.1) */
export function sentryEnvironment(version: string): 'production' | 'prerelease' {
  return version.includes('-') ? 'prerelease' : 'production';
}

/**
 * Nothing about the user or the request is collected (C1): no IP or user, no headers, cookies, bodies or
 * query strings, no local variables of stack frames (they hold catalog data), no source lines.
 */
export const DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  stackFrameVariables: false,
  frameContextLines: 0,
  databaseQueryData: false,
  queues: false,
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
};

/**
 * Default integrations of the main process that are left out: native crash dumps (process memory can hold
 * catalog content), local variables, console breadcrumbs (logs name files and entries) and screenshots.
 */
export const EXCLUDED_MAIN_INTEGRATIONS: ReadonlySet<string> = new Set([
  'SentryMinidump',
  'ElectronMinidump',
  'LocalVariables',
  'LocalVariablesAsync',
  'Console',
  'Screenshots',
  'ContextLines',
]);

/** Renderer defaults that are left out: console breadcrumbs */
export const EXCLUDED_RENDERER_INTEGRATIONS: ReadonlySet<string> = new Set(['Console', 'ContextLines']);

const SECRETS: RegExp[] = [
  /\bpcmcp_[A-Za-z0-9_-]+/g, // MCP tokens
  /\brl[dy]_[A-Za-z0-9_-]+/g, // relay device and session keys
];
const BEARER = /\b(Bearer|Basic)\s+[^\s"',;]+/gi;
/** an absolute path inside a user's home folder, up to whitespace or a quote */
const USER_PATHS: RegExp[] = [
  /(?:file:\/\/)?\/(?:Users|home)\/[^\s"'`<>()]+/g,
  /(?:file:\/\/\/?)?[A-Za-z]:[\\/]+Users[\\/]+[^\s"'`<>()]+/gi,
];
const MAX_TEXT = 500;

/** R4: removes tokens, keys, Bearer values and user paths from a text */
export function scrubText(text: string): string {
  let out = text;
  for (const pattern of SECRETS) out = out.replace(pattern, FILTERED);
  out = out.replace(BEARER, `$1 ${FILTERED}`);
  for (const pattern of USER_PATHS) out = out.replace(pattern, '[path]');
  return out;
}

/** An error message keeps its first line only: parsers (YAML, JSON) quote the content after it */
export function scrubMessage(text: string): string {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  return scrubText(first.length > MAX_TEXT ? `${first.slice(0, MAX_TEXT)}…` : first);
}

/**
 * A URL keeps scheme, host and path without query; a hash route keeps its first segment only
 * (`#/features/<id>` → `#/features`), because the rest names catalog entries.
 */
export function scrubUrl(url: string): string {
  const hash = url.indexOf('#');
  const base = (hash >= 0 ? url.slice(0, hash) : url).split('?')[0] ?? '';
  const route = hash >= 0 ? url.slice(hash + 1).split('?')[0] ?? '' : null;
  const firstSegment = route === null ? '' : `#/${route.replace(/^\//, '').split('/')[0] ?? ''}`;
  return scrubText(base) + firstSegment;
}

function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = scrubDeep(item, depth + 1);
  return out;
}

/**
 * A file of the app itself becomes `app:///<path inside app.asar>` (`app:///out/renderer/assets/index-x.js`):
 * the install folder can be inside the user's home (Windows: C:\Users\<name>\AppData\Local\Programs), and
 * GlitchTip matches frames to source maps (debug ids) by this path, so it must not be scrubbed away.
 */
export function appPath(path: string): string {
  const match = /^(?:file:\/\/)?.*?[\\/]app\.asar(?:\.unpacked)?[\\/](.*)$/i.exec(path);
  return match ? `app:///${(match[1] ?? '').replace(/\\/g, '/')}` : path;
}

function scrubPath(path: string): string {
  return scrubText(appPath(path));
}

function scrubFrame(frame: StackFrame): StackFrame {
  const { vars: _vars, pre_context: _pre, context_line: _line, post_context: _post, ...rest } = frame;
  return {
    ...rest,
    ...(rest.filename ? { filename: scrubPath(rest.filename) } : {}),
    ...(rest.abs_path ? { abs_path: scrubPath(rest.abs_path) } : {}),
    ...(rest.module ? { module: scrubText(rest.module) } : {}),
  };
}

function scrubException(exception: Exception): Exception {
  return {
    ...exception,
    ...(exception.value ? { value: scrubMessage(exception.value) } : {}),
    ...(exception.stacktrace?.frames ? { stacktrace: { ...exception.stacktrace, frames: exception.stacktrace.frames.map(scrubFrame) } } : {}),
  };
}

/** Breadcrumb data keys that are kept (scrubbed); everything else in `data` is dropped */
const BREADCRUMB_DATA = new Set(['method', 'status_code', 'url', 'from', 'to']);
const DROPPED_CATEGORIES = new Set(['console', 'ui.input']);

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category && DROPPED_CATEGORIES.has(breadcrumb.category)) return null;
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(breadcrumb.data ?? {})) {
    if (!BREADCRUMB_DATA.has(key)) continue;
    data[key] = typeof value === 'string' ? (key === 'method' ? value : scrubUrl(value)) : typeof value === 'number' ? value : undefined;
  }
  const { data: _data, message, ...rest } = breadcrumb;
  return {
    ...rest,
    ...(message ? { message: scrubMessage(message) } : {}),
    ...(Object.keys(data).length ? { data } : {}),
  };
}

/** R4/C1: the event as it may leave the machine */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const { user: _user, server_name: _server, request, extra: _extra, ...rest } = event;
  const out: ErrorEvent = { ...rest };
  if (request?.url) out.request = { url: scrubUrl(request.url) };
  if (out.message) out.message = scrubMessage(out.message);
  if (out.logentry) out.logentry = { message: out.logentry.message ? scrubMessage(out.logentry.message) : undefined };
  if (out.exception?.values) out.exception = { ...out.exception, values: out.exception.values.map(scrubException) };
  if (out.threads?.values) {
    out.threads = {
      ...out.threads,
      values: out.threads.values.map((thread) => (thread.stacktrace?.frames ? { ...thread, stacktrace: { ...thread.stacktrace, frames: thread.stacktrace.frames.map(scrubFrame) } } : thread)),
    };
  }
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  if (out.contexts) out.contexts = scrubDeep(out.contexts) as ErrorEvent['contexts'];
  if (out.tags) out.tags = scrubDeep(out.tags) as ErrorEvent['tags'];
  if (out.transaction) out.transaction = scrubUrl(out.transaction);
  if (out.debug_meta?.images) {
    out.debug_meta = {
      ...out.debug_meta,
      images: out.debug_meta.images.map((image) => ('code_file' in image && typeof image.code_file === 'string' ? { ...image, code_file: scrubPath(image.code_file) } : image)),
    };
  }
  return out;
}

export interface MainReportingOptions {
  dsn: string;
  release: string;
  environment: 'production' | 'prerelease';
  tracesSampleRate: 0;
  dataCollection: DataCollection;
  beforeSend: (event: ErrorEvent) => ErrorEvent;
  beforeBreadcrumb: (breadcrumb: Breadcrumb) => Breadcrumb | null;
}

/**
 * R3: options of the main process, or null when this build must not report: no DSN (local and dev builds)
 * or not a packaged app. C2: no tracing.
 */
export function mainReportingOptions(dsn: string, version: string, packaged: boolean): MainReportingOptions | null {
  if (!dsn.trim() || !packaged) return null;
  return {
    dsn: dsn.trim(),
    release: sentryRelease(version),
    environment: sentryEnvironment(version),
    tracesSampleRate: 0,
    dataCollection: DATA_COLLECTION,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

/** Command-line switch the main process gives the window (`--pc-error-reporting=on|test`); the preload reads it */
export const ERROR_REPORTING_SWITCH = '--pc-error-reporting';
export type ErrorReportingMode = 'off' | 'on' | 'test';

export function errorReportingMode(argv: readonly string[]): ErrorReportingMode {
  const value = argv.find((arg) => arg.startsWith(`${ERROR_REPORTING_SWITCH}=`))?.slice(ERROR_REPORTING_SWITCH.length + 1);
  return value === 'on' || value === 'test' ? value : 'off';
}
/** A packaged build started with this env var raises a test error in main and renderer (acceptance A3) */
export const ERROR_REPORTING_TEST_ENV = 'PC_ERROR_REPORT_TEST';
export const TEST_ERROR_MESSAGE = 'Product Creator error reporting test';

/** A problem the core reports (PRODUCTCREATOR-62): an agent spec chunk over its budget */
export interface CoreProblemLike {
  code: string;
  kind: string;
  bytes: number;
  budget: number;
  count: number;
}

export interface ProblemEvent {
  message: string;
  level: 'error';
  tags: Record<string, string>;
  fingerprint: string[];
}

/**
 * app.error.report R8: what is sent for a core problem — the kind of chunk, the size and the budget, never ids or
 * content; one event per code and kind per session (`send` gets nothing for a kind already reported).
 */
export function problemReporter(send: (event: ProblemEvent) => void): (problem: CoreProblemLike) => void {
  const seen = new Set<string>();
  return (problem) => {
    const key = `${problem.code}:${problem.kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    send({
      message: `Agent spec ${problem.kind} over budget: ${problem.bytes} > ${problem.budget} bytes (${problem.count} chunk(s))`,
      level: 'error',
      tags: { problem: problem.code, kind: problem.kind, bytes: String(problem.bytes), budget: String(problem.budget), count: String(problem.count) },
      // one issue per kind, whatever the size
      fingerprint: [problem.code, problem.kind],
    });
  };
}
