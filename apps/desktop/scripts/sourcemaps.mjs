#!/usr/bin/env node
/**
 * Source maps of a release (PRODUCTCREATOR-26, feature app.error.report R5-R7). Runs after `electron-vite build`
 * and before electron-builder (scripts/dist.mjs):
 *   1. with SENTRY_AUTH_TOKEN, SENTRY_URL, SENTRY_ORG and SENTRY_PROJECT: `sentry-cli sourcemaps inject` adds
 *      debug ids to the bundles in out/, `sentry-cli sourcemaps upload` sends the maps for release
 *      product-creator@<version> (R5); a failed upload fails the step;
 *   2. without them the release still builds and the step says that the maps were not uploaded (R7);
 *   3. every .map file under out/ is removed, so the packaged app has none (R6).
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UPLOAD_ENV = ['SENTRY_AUTH_TOKEN', 'SENTRY_URL', 'SENTRY_ORG', 'SENTRY_PROJECT'];

/** All .map files under a folder */
export function findMaps(dir) {
  const found = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.map')) found.push(path);
    }
  };
  walk(dir);
  return found;
}

/** Missing upload settings; empty when the maps can be uploaded */
export function missingUploadEnv(env) {
  return UPLOAD_ENV.filter((name) => !env[name]?.trim());
}

/**
 * @param {{ appDir: string, env: Record<string, string | undefined>, run?: (args: string[]) => number, log?: (level: string, message: string) => void }} options
 * @returns {number} exit code
 */
export function sourcemaps({ appDir, env, run, log = console.log }) {
  const outDir = join(appDir, 'out');
  const maps = findMaps(outDir);
  const version = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')).version;
  const release = `product-creator@${version}`;
  if (!maps.length) {
    log('notice', 'source maps: out/ has no .map files, nothing to upload');
    return 0;
  }
  const missing = missingUploadEnv(env);
  if (missing.length) {
    // a build that reports errors (has a DSN) but has no maps is a real problem; a check build without both is not
    log(env.SENTRY_DSN?.trim() ? 'warning' : 'notice', `source maps NOT uploaded for ${release} (missing ${missing.join(', ')}); stacks of this build stay minified`);
  } else {
    const cli = run ?? ((args) => spawnSync(join(appDir, 'node_modules', '.bin', process.platform === 'win32' ? 'sentry-cli.cmd' : 'sentry-cli'), args, { stdio: 'inherit', env, shell: process.platform === 'win32' }).status ?? 1);
    for (const args of [['sourcemaps', 'inject', outDir], ['sourcemaps', 'upload', '--release', release, outDir]]) {
      if (cli(args) !== 0) {
        log('error', `source maps: sentry-cli ${args.slice(0, 2).join(' ')} failed`);
        return 1;
      }
    }
    log('notice', `source maps: ${maps.length} uploaded for ${release}`);
  }
  for (const file of maps) rmSync(file);
  log('notice', `source maps: ${maps.length} removed from out/`);
  return 0;
}

/** Console line + GitHub Actions annotation and job summary */
function note(level, message) {
  console.log(`[sourcemaps] ${level}: ${message}`);
  if (process.env.GITHUB_ACTIONS) {
    console.log(`::${level === 'error' ? 'error' : level === 'warning' ? 'warning' : 'notice'}::${message}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- **${level}**: ${message}\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(sourcemaps({ appDir: join(dirname(fileURLToPath(import.meta.url)), '..'), env: process.env, log: note }));
}
