import { describe, expect, it } from 'vitest';
import { linkPolicy } from './linkPolicy';

describe('links of the window (PRODUCTCREATOR-50)', () => {
  it('opens links out of the app in the browser, lets the app reload itself and refuses the rest', () => {
    const dev = 'http://localhost:5173/#/doc';
    const file = 'file:///Users/x/app/out/renderer/index.html#/doc';
    expect(linkPolicy('https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-50', dev)).toBe('external');
    expect(linkPolicy('mailto:team@example.com', dev)).toBe('external');
    expect(linkPolicy('http://localhost:5173/#/features', dev)).toBe('app'); // the app itself (reload, in-app address)
    expect(linkPolicy('file:///Users/x/app/out/renderer/index.html#/features', file)).toBe('app');
    expect(linkPolicy('http://localhost:5173/other.html', dev)).toBe('deny');
    expect(linkPolicy('file:///etc/passwd', file)).toBe('deny');
    expect(linkPolicy('https://example.com/', file)).toBe('external');
    expect(linkPolicy('javascript:alert(1)', dev)).toBe('deny');
    expect(linkPolicy('not a url', dev)).toBe('deny');
  });
});
