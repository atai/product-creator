import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMaps, missingUploadEnv, sourcemaps } from './sourcemaps.mjs';

function fakeApp() {
  const appDir = mkdtempSync(join(tmpdir(), 'pc-maps-'));
  writeFileSync(join(appDir, 'package.json'), JSON.stringify({ version: '0.3.0' }));
  for (const dir of ['out/main/chunks', 'out/preload', 'out/renderer/assets']) mkdirSync(join(appDir, dir), { recursive: true });
  for (const file of ['out/main/index.js', 'out/main/chunks/a.js', 'out/preload/index.js', 'out/renderer/assets/index.js']) {
    writeFileSync(join(appDir, file), '// js');
    writeFileSync(join(appDir, `${file}.map`), '{}');
  }
  return appDir;
}

const UPLOAD = { SENTRY_AUTH_TOKEN: 't', SENTRY_URL: 'https://error.y.ecooz.net', SENTRY_ORG: 'ecooz', SENTRY_PROJECT: 'product-creator' };

// app.error.report R5-R7 (source maps), acceptance A4, A5
describe('source maps of a release', () => {
  it('A4 (R6): after the step out/ has no .map files', () => {
    const appDir = fakeApp();
    expect(findMaps(join(appDir, 'out'))).toHaveLength(4);
    expect(sourcemaps({ appDir, env: {}, log: () => {} })).toBe(0);
    expect(findMaps(join(appDir, 'out'))).toEqual([]);
  });

  it('A5 (R7): without the upload token the step succeeds and says the maps were not uploaded', () => {
    const appDir = fakeApp();
    const lines = [];
    const calls = [];
    const code = sourcemaps({ appDir, env: { SENTRY_URL: 'https://error.y.ecooz.net' }, run: (args) => (calls.push(args), 0), log: (level, message) => lines.push(`${level}: ${message}`) });
    expect(code).toBe(0);
    expect(calls).toEqual([]);
    expect(lines.join('\n')).toMatch(/notice: source maps NOT uploaded for product-creator@0\.3\.0 \(missing SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT\)/);
    expect(missingUploadEnv(UPLOAD)).toEqual([]);
    const release = [];
    sourcemaps({ appDir: fakeApp(), env: { SENTRY_DSN: 'https://k@error.y.ecooz.net/1' }, log: (level) => release.push(level) });
    expect(release[0]).toBe('warning');
  });

  it('R5: injects debug ids and uploads for the release before removing the maps; a failed upload fails', () => {
    const appDir = fakeApp();
    const calls = [];
    expect(sourcemaps({ appDir, env: UPLOAD, run: (args) => (calls.push(args), 0), log: () => {} })).toBe(0);
    const out = join(appDir, 'out');
    expect(calls).toEqual([
      ['sourcemaps', 'inject', out],
      ['sourcemaps', 'upload', '--release', 'product-creator@0.3.0', out],
    ]);
    expect(findMaps(out)).toEqual([]);

    const failing = fakeApp();
    expect(sourcemaps({ appDir: failing, env: UPLOAD, run: (args) => (args[1] === 'upload' ? 1 : 0), log: () => {} })).toBe(1);
  });
});
