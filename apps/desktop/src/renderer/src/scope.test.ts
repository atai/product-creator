import { describe, expect, it } from 'vitest';
import { projectOfScope, scopeGroups, validScopes } from '@/scope';

/**
 * The scope of the screens (app.scope.choose A1, A4, A5, PRODUCTCREATOR-82): the groups of the header select,
 * what a scope value means, which scope values exist.
 */
const apps = [
  { id: 'app-desktop', name: 'desktop', projectId: 'p1' },
  { id: 'app-core', name: 'core (lib)', projectId: 'p1' },
  { id: 'app-serve', name: 'serve', projectId: 'p2' },
];
const projects = [
  { id: 'p1', name: 'Beta product' },
  { id: 'p2', name: 'Alpha product' },
  { id: 'p3', name: 'Without components' },
];

describe('the groups of the scope select', () => {
  it('per project a whole-project entry and its components, projects and components by name', () => {
    expect(scopeGroups(apps, projects)).toEqual([
      { project: { id: 'p2', name: 'Alpha product' }, apps: [{ id: 'app-serve', name: 'serve', projectId: 'p2' }] },
      {
        project: { id: 'p1', name: 'Beta product' },
        apps: [
          { id: 'app-core', name: 'core (lib)', projectId: 'p1' },
          { id: 'app-desktop', name: 'desktop', projectId: 'p1' },
        ],
      },
    ]);
  });

  it('a project without components has no group; components of unknown projects are left out', () => {
    expect(scopeGroups([], projects)).toEqual([]);
    expect(scopeGroups(apps, [{ id: 'p2', name: 'Alpha product' }])).toEqual([
      { project: { id: 'p2', name: 'Alpha product' }, apps: [{ id: 'app-serve', name: 'serve', projectId: 'p2' }] },
    ]);
    expect(scopeGroups([{ id: 'x', name: 'x', projectId: 'gone' }], projects)).toEqual([]);
  });
});

describe('the project of a scope', () => {
  it('a component stands for its project, a project for itself', () => {
    expect(projectOfScope(apps, 'app-desktop')).toBe('p1');
    expect(projectOfScope(apps, 'p2')).toBe('p2');
  });

  it('the empty scope (all projects) names no project; an unknown scope names a project that has none (no fallback)', () => {
    expect(projectOfScope(apps, '')).toBeNull();
    expect(projectOfScope(apps, 'gone')).toBe('gone');
  });
});

describe('the scope values that exist', () => {
  it('the component ids and the project ids; a stale scope is not among them (R5, A4)', () => {
    const ids = validScopes(apps, projects);
    expect([...ids].sort()).toEqual(['app-core', 'app-desktop', 'app-serve', 'p1', 'p2', 'p3']);
    expect(ids.has('gone')).toBe(false);
    expect(ids.has('')).toBe(false);
  });
});
