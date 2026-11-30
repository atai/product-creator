import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectKey, ScreenStateStore } from './screenState';

/** app.screen_state.restore A1: per project, broken file, 90 days, reset one screen and all */
describe('ScreenStateStore', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-screen-state-'));
    file = path.join(dir, 'screen-state.json');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('keeps the state of every screen per project and survives a restart', () => {
    const store = new ScreenStateStore(file);
    store.set('p1', '/features', { context: 'app', lifecycle: 'draft' });
    store.set('p1', '/graph', { mode: 'data', viewport: { key: 'data', zoom: 1.5, pan: { x: 10, y: -4 } } });
    store.set('p2', '/features', { owner: 'atai' });
    const again = new ScreenStateStore(file);
    expect(again.get('p1')).toEqual({
      '/features': { context: 'app', lifecycle: 'draft' },
      '/graph': { mode: 'data', viewport: { key: 'data', zoom: 1.5, pan: { x: 10, y: -4 } } },
    });
    expect(again.get('p2')).toEqual({ '/features': { owner: 'atai' } });
    expect(again.get('p3')).toEqual({});
  });

  it('an empty state removes the screen', () => {
    const store = new ScreenStateStore(file);
    store.set('p1', '/features', { context: 'app' });
    store.set('p1', '/features', {});
    expect(store.get('p1')).toEqual({});
  });

  it('a broken file or broken entries mean defaults', () => {
    fs.writeFileSync(file, '{ not json');
    const store = new ScreenStateStore(file);
    expect(store.get('p1')).toEqual({});
    store.set('p1', '/features', { context: 'app' });
    expect(new ScreenStateStore(file).get('p1')).toEqual({ '/features': { context: 'app' } });

    const now = new Date().toISOString();
    fs.writeFileSync(file, JSON.stringify({ version: 1, projects: { p1: { usedAt: now, screens: { '/features': 'oops', '/graph': { mode: 'calls' } } }, p2: { usedAt: 'never', screens: {} }, p3: 7 } }));
    const mixed = new ScreenStateStore(file);
    expect(mixed.get('p1')).toEqual({ '/graph': { mode: 'calls' } });
    expect(mixed.get('p2')).toEqual({});
  });

  it('drops projects not opened for 90 days', () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const store = new ScreenStateStore(file, () => now);
    store.set('old', '/features', { context: 'a' });
    now = new Date('2026-02-01T00:00:00Z');
    store.set('recent', '/features', { context: 'b' });
    now = new Date('2026-04-15T00:00:00Z'); // 104 days after `old`, 73 after `recent`
    const later = new ScreenStateStore(file, () => now);
    expect(later.get('old')).toEqual({});
    expect(later.get('recent')).toEqual({ '/features': { context: 'b' } });
    const saved = JSON.parse(fs.readFileSync(file, 'utf-8')) as { projects: Record<string, unknown> };
    expect(Object.keys(saved.projects).sort()).toEqual(['old', 'recent']); // `old` was asked for again: it is a new, empty entry
    expect(saved.projects.old).toMatchObject({ screens: {} });
  });

  it('opening a project marks it used, so it is kept', () => {
    let now = new Date('2026-01-01T00:00:00Z');
    const store = new ScreenStateStore(file, () => now);
    store.set('p1', '/features', { context: 'a' });
    now = new Date('2026-03-15T00:00:00Z');
    store.get('p1');
    now = new Date('2026-05-01T00:00:00Z'); // 120 days after the save, 47 after the last open
    expect(new ScreenStateStore(file, () => now).get('p1')).toEqual({ '/features': { context: 'a' } });
  });

  it('resets one screen or all screens of a project, other projects are kept', () => {
    const store = new ScreenStateStore(file);
    store.set('p1', '/features', { context: 'a' });
    store.set('p1', '/graph', { mode: 'data' });
    store.set('p2', '/graph', { mode: 'calls' });
    store.reset('p1', '/graph');
    expect(store.get('p1')).toEqual({ '/features': { context: 'a' } });
    store.reset('p1');
    expect(store.get('p1')).toEqual({});
    expect(new ScreenStateStore(file).get('p2')).toEqual({ '/graph': { mode: 'calls' } });
  });

  it('a returned state is a copy', () => {
    const store = new ScreenStateStore(file);
    store.set('p1', '/features', { context: 'a' });
    store.get('p1')['/features'].context = 'changed';
    expect(store.get('p1')).toEqual({ '/features': { context: 'a' } });
  });
});

describe('projectKey', () => {
  it('is the project id, or the sorted ids of several open projects', () => {
    expect(projectKey([{ root: '/a', project: { id: 'id-a' } }])).toBe('id-a');
    expect(projectKey([{ root: '/b', project: { id: 'id-b' } }, { root: '/a', project: { id: 'id-a' } }])).toBe('id-a+id-b');
    expect(projectKey([{ root: '/broken' }])).toBe('/broken');
    expect(projectKey([])).toBe('');
  });
});
