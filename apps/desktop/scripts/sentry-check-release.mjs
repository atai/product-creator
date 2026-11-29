#!/usr/bin/env node
/**
 * Acceptance of error reporting (PRODUCTCREATOR-26): app.error.report A3 (R1, R5).
 * Start the installed release once with PC_ERROR_REPORT_TEST=1: its main process and renderer each raise an
 * unhandled "Product Creator error reporting test" error. Then run `pnpm sentry:check-release [version]`.
 * Passes when GlitchTip has both test errors for release product-creator@<version> with an environment and a
 * stack that points to TypeScript sources (source maps applied).
 *
 * Env: SENTRY_AUTH_TOKEN (or GLITCHTIP_AUTH_TOKEN) with read access; SENTRY_URL, SENTRY_ORG, SENTRY_PROJECT default
 * to the GlitchTip project of the app (as in release.yml).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEST_ERROR_MESSAGE = 'Product Creator error reporting test';
export const PROCESSES = ['main', 'renderer'];
export const DEFAULTS = { url: 'https://error.y.ecooz.net', org: 'ecooz', project: 'product-creator' };

/** Where to look and with which token; the token is the only setting without a default */
export function checkSettings(env) {
  const pick = (...names) => names.map((name) => env[name]?.trim()).find(Boolean);
  return {
    url: (pick('SENTRY_URL', 'GLITCHTIP_URL') ?? DEFAULTS.url).replace(/\/+$/, ''),
    org: pick('SENTRY_ORG', 'GLITCHTIP_ORG') ?? DEFAULTS.org,
    project: pick('SENTRY_PROJECT') ?? DEFAULTS.project,
    token: pick('SENTRY_AUTH_TOKEN', 'GLITCHTIP_AUTH_TOKEN'),
  };
}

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
  const settings = checkSettings(process.env);
  if (!settings.token) {
    console.error('sentry:check-release: set SENTRY_AUTH_TOKEN (or GLITCHTIP_AUTH_TOKEN): a GlitchTip token with project:read');
    return 2;
  }
  const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const version = process.argv[2] ?? JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).version;
  const release = `product-creator@${version}`;
  console.log(`Looking for the test errors of ${release} in ${settings.url} (${settings.org}/${settings.project})`);
  const get = async (path) => {
    const response = await fetch(settings.url + path, { headers: { Authorization: `Bearer ${settings.token}`, Accept: 'application/json' } });
    if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`);
    return response.json();
  };
  const issues = await get(`/api/0/projects/${settings.org}/${settings.project}/issues/?query=${encodeURIComponent(TEST_ERROR_MESSAGE)}`);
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
  if (failed) console.log(`Start the installed ${version} once with PC_ERROR_REPORT_TEST=1, wait ~10 s, and run this again.`);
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
