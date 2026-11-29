import { describe, expect, it } from 'vitest';
import { TEST_ERROR_MESSAGE as APP_MESSAGE } from '../src/shared/sentry';
import { checkEvent, checkSettings, eventFrames, isSymbolicated, TEST_ERROR_MESSAGE } from './sentry-check-release.mjs';

const event = (filename, release = 'product-creator@0.3.0', environment = 'production') => ({
  release: { version: release },
  tags: [{ key: 'environment', value: environment }],
  entries: [{ type: 'exception', data: { values: [{ stacktrace: { frames: [{ filename: 'app:///out/main/index.js' }, { filename }] } }] } }],
});

describe('sentry:check-release', () => {
  it('looks for the message the app raises', () => {
    expect(TEST_ERROR_MESSAGE).toBe(APP_MESSAGE);
  });

  it('defaults to the GlitchTip project of the app; the token comes from SENTRY_ or GLITCHTIP_AUTH_TOKEN', () => {
    expect(checkSettings({})).toEqual({ url: 'https://error.y.ecooz.net', org: 'ecooz', project: 'product-creator', token: undefined });
    expect(checkSettings({ GLITCHTIP_AUTH_TOKEN: 'g', GLITCHTIP_URL: 'https://x/' }).token).toBe('g');
    expect(checkSettings({ GLITCHTIP_URL: 'https://x/' }).url).toBe('https://x');
    expect(checkSettings({ SENTRY_AUTH_TOKEN: 's', GLITCHTIP_AUTH_TOKEN: 'g' }).token).toBe('s');
  });

  it('accepts an event of the release with an environment and a mapped stack', () => {
    expect(eventFrames(event('src/main/sentry.ts'))).toHaveLength(2);
    expect(checkEvent(event('src/main/sentry.ts'), 'product-creator@0.3.0')).toEqual({ release: true, environment: true, symbolicated: true });
    expect(checkEvent(event('app:///out/renderer/assets/index-x.js'), 'product-creator@0.3.0').symbolicated).toBe(false);
    expect(checkEvent(event('src/main/sentry.ts', 'product-creator@0.2.2'), 'product-creator@0.3.0').release).toBe(false);
    expect(isSymbolicated({ filename: '../../node_modules/@sentry/core/src/x.ts' })).toBe(false);
  });
});
