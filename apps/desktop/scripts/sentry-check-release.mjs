#!/usr/bin/env node
/**
 * Acceptance of error reporting (PRODUCTCREATOR-26): app.error.report A3 (R1, R5).
 * Start the installed release once with PC_ERROR_REPORT_TEST=1: its main process and renderer each raise an
 * unhandled "Product Creator error reporting test" error. Then run `pnpm sentry:check-release [version]`.
 * Passes when GlitchTip has both test errors for release product-creator@<version> with an environment and a
 * stack that points to TypeScript sources (source maps applied).
 *
 * Env: SENTRY_URL, SENTRY_ORG, SENTRY_PROJECT, SENTRY_AUTH_TOKEN (read access; the same as the upload).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEST_ERROR_MESSAGE = 'Product Creator error reporting test';
export const PROCESSES = ['main', 'renderer'];

/** Frames of the exception entries of an event (Sentry API event JSON) */
export function eventFrames(event) {
  const frames = [];
  for (const entry of event?.entries ?? []) {
    if (entry?.type !== 'exception') continue;
    for (const value of entry.data?.values ?? []) frames.push(...(value?.stacktrace?.frames ?? []));
  }
  return frames;
}

export function eventTag(event, key) {
  return (event?.tags ?? []).find((tag) => tag?.key === key)?.value;
}

export function eventRelease(event) {
  const release = event?.release;
  if (typeof release === 'string') return release;
  return release?.version ?? eventTag(event, 'release');
}

/** A frame mapped back to a source file of the repository */
export function isSymbolicated(frame) {
  return /\.(ts|tsx)$/.test(String(frame?.filename ?? frame?.absPath ?? '')) && !/node_modules/.test(String(frame?.filename ?? ''));
}

/** The verdict for one process: found, release, environment, symbolicated */
export function checkEvent(event, release) {
  const frames = eventFrames(event);
  return {
    release: eventRelease(event) === release,
    environment: ['production', 'prerelease'].includes(eventTag(event, 'environment') ?? event?.environment),
    symbolicated: frames.some(isSymbolicated),
  };
}

async function main() {
  const env = process.env;
  const missing = ['SENTRY_URL', 'SENTRY_ORG', 'SENTRY_PROJECT', 'SENTRY_AUTH_TOKEN'].filter((name) => !env[name]?.trim());
  if (missing.length) {
    console.error(`sentry:check-release: missing ${missing.join(', ')}`);
    return 2;
  }
  const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const version = process.argv[2] ?? JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).version;
  const release = `product-creator@${version}`;
  const base = env.SENTRY_URL.replace(/\/+$/, '');
  const get = async (path) => {
    const response = await fetch(base + path, { headers: { Authorization: `Bearer ${env.SENTRY_AUTH_TOKEN}`, Accept: 'application/json' } });
    if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`);
    return response.json();
  };
  const issues = await get(`/api/0/projects/${env.SENTRY_ORG}/${env.SENTRY_PROJECT}/issues/?query=${encodeURIComponent(TEST_ERROR_MESSAGE)}`);
  let failed = false;
  for (const processName of PROCESSES) {
    const title = `${TEST_ERROR_MESSAGE} (${processName})`;
    let verdict = null;
    for (const issue of issues.filter((item) => String(item.title ?? '').includes(title))) {
      const events = await get(`/api/0/issues/${issue.id}/events/?full=true`);
      for (const listed of events) {
        const event = listed.entries ? listed : await get(`/api/0/issues/${issue.id}/events/${listed.eventID ?? listed.id}/`);
        if (eventRelease(event) !== release) continue;
        verdict = checkEvent(event, release);
        if (verdict.symbolicated) break;
      }
      if (verdict) break;
    }
    const ok = verdict && verdict.release && verdict.environment && verdict.symbolicated;
    if (!ok) failed = true;
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${processName}: ${verdict ? `release ${verdict.release ? 'yes' : 'no'}, environment ${verdict.environment ? 'yes' : 'no'}, symbolicated stack ${verdict.symbolicated ? 'yes' : 'no'}` : `no "${title}" event for ${release}`}`
    );
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`sentry:check-release: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(2);
    }
  );
}
