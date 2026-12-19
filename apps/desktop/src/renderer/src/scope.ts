/**
 * The scope of the screens (app.scope.choose, PRODUCTCREATOR-82): what the header select offers and what a
 * scope value means. A scope value is a component id (as before, PRODUCTCREATOR-45) or a project id — the whole
 * project, all its components. The empty scope is «All projects». The same value goes into `?app=` of the
 * address and into the saved view of a screen (app.screen_state.restore).
 */
import { compareEn } from '@pc/core/utils/sort';

export interface ScopeApp {
  id: string;
  name: string;
  projectId: string;
}

export interface ScopeProject {
  id: string;
  name: string;
}

/** One group of the scope select: a project, its whole-project entry and its components */
export interface ScopeGroup {
  project: ScopeProject;
  apps: ScopeApp[];
}

/**
 * The groups of the select (R1): per project — one with components — the project and its components, projects
 * first by name (compareEn), then the components by name. Projects without components have no entries to show
 * and no group.
 */
export function scopeGroups(apps: readonly ScopeApp[], projects: readonly ScopeProject[]): ScopeGroup[] {
  const byProject = new Map<string, ScopeApp[]>();
  for (const app of apps) {
    if (!app.projectId) continue;
    byProject.set(app.projectId, [...(byProject.get(app.projectId) ?? []), app]);
  }
  return projects
    .filter((p) => byProject.has(p.id))
    .sort((a, b) => compareEn(a.name, b.name))
    .map((project) => ({ project, apps: (byProject.get(project.id) ?? []).sort((a, b) => compareEn(a.name, b.name)) }));
}

/** The project of a scope: the project itself, or the project of the component; `null` for the empty or unknown scope */
export function projectOfScope(apps: readonly ScopeApp[], scope: string): string | null {
  if (!scope) return null;
  return apps.find((a) => a.id === scope)?.projectId ?? scope;
}

/** The scope values that exist: the component ids and the project ids (R5: a scope that no longer exists is dropped) */
export function validScopes(apps: readonly { id: string }[], projects: readonly { id: string }[]): Set<string> {
  return new Set([...apps.map((a) => a.id), ...projects.map((p) => p.id)]);
}
