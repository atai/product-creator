import { describe, expect, it } from 'vitest';
import { paramsOf, restoreSearch, stateFromUrl } from '@/screenState';

/** app.screen_state.restore R3: a screen opened without parameters gets its saved ones, a link wins */
const KEYS = ['app', 'q', 'context', 'sort'] as const;
const q = (s: string) => new URLSearchParams(s);

describe('screen state in the URL', () => {
  it('a screen opened without parameters gets the saved ones', () => {
    expect(restoreSearch(q(''), { context: 'app', sort: 'changed', viewport: { zoom: 1 } }, KEYS)?.toString()).toBe('context=app&sort=changed');
  });

  it('the component of the menu link (?app=) stays, the other saved parameters come back', () => {
    expect(restoreSearch(q('app=c1'), { app: 'c2', context: 'app' }, KEYS)?.toString()).toBe('app=c1&context=app');
    // "All apps" chosen explicitly: an empty app= keeps it so
    expect(restoreSearch(q('app='), { app: 'c2', q: 'x' }, KEYS)?.toString()).toBe('app=&q=x');
    expect(restoreSearch(q(''), { app: 'c2' }, KEYS)?.toString()).toBe('app=c2');
  });

  it('a link with parameters of its own wins', () => {
    expect(restoreSearch(q('context=core'), { context: 'app', sort: 'changed' }, KEYS)).toBeNull();
    expect(restoreSearch(q('id=order'), { q: 'x' }, KEYS)).toBeNull();
  });

  it('nothing saved, or nothing to change: the URL is kept', () => {
    expect(restoreSearch(q(''), undefined, KEYS)).toBeNull();
    expect(restoreSearch(q(''), { viewport: { zoom: 2 } }, KEYS)).toBeNull();
    expect(restoreSearch(q(''), { context: 7 }, KEYS)).toBeNull();
  });

  it('the URL becomes the saved state; fields that are not URL parameters stay', () => {
    expect(paramsOf(q('context=core&q=&other=1'), KEYS)).toEqual({ context: 'core' });
    expect(stateFromUrl({ context: 'app', sort: 'changed', viewport: { zoom: 2 } }, q('context=core'), KEYS)).toEqual({ context: 'core', viewport: { zoom: 2 } });
    expect(stateFromUrl(undefined, q(''), KEYS)).toEqual({});
  });
});
