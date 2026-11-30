import * as fs from 'fs';
import * as path from 'path';
import type { ScreenStates, ScreenStateValue } from '../shared/ipc';

/** State of projects not opened for this long is dropped (app.screen_state.restore R5) */
export const SCREEN_STATE_TTL_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

interface ProjectScreens {
  /** Last time this set of projects was opened (ISO) */
  usedAt: string;
  screens: ScreenStates;
}

interface ScreenStateFile {
  version: 1;
  projects: Record<string, ProjectScreens>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Key of the open projects (PRODUCTCREATOR-50): the project id, or the sorted ids of several open projects joined
 * with `+`. A folder without a project model counts by its path. No open project: `''`.
 */
export function projectKey(projects: { root: string; project?: { id: string } }[]): string {
  return [...new Set(projects.map((p) => p.project?.id ?? p.root))].sort().join('+');
}

/**
 * `screen-state.json` in the app data folder (app.screen_state.restore): the view settings of every screen
 * (filters, search, sorting, tabs, diagram mode and viewport) per set of open projects. Never written into a
 * project folder. A missing or broken file, or a broken entry, means defaults; projects not opened for 90 days
 * are dropped when the file is read.
 */
export class ScreenStateStore {
  private data: ScreenStateFile;

  constructor(
    private file: string,
    private now: () => Date = () => new Date()
  ) {
    this.data = this.read();
  }

  private read(): ScreenStateFile {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
    } catch {
      return { version: 1, projects: {} };
    }
    const projects: Record<string, ProjectScreens> = {};
    const oldest = this.now().getTime() - SCREEN_STATE_TTL_DAYS * DAY_MS;
    const source = isRecord(raw) && isRecord(raw.projects) ? raw.projects : {};
    let dropped = false;
    for (const [key, value] of Object.entries(source)) {
      const usedAt = isRecord(value) && typeof value.usedAt === 'string' ? Date.parse(value.usedAt) : NaN;
      if (!isRecord(value) || !isRecord(value.screens) || Number.isNaN(usedAt) || usedAt < oldest) {
        dropped = true;
        continue;
      }
      const screens: ScreenStates = {};
      for (const [screen, state] of Object.entries(value.screens)) if (isRecord(state)) screens[screen] = state as ScreenStateValue;
      projects[key] = { usedAt: value.usedAt as string, screens };
    }
    const data: ScreenStateFile = { version: 1, projects };
    if (dropped) this.write(data);
    return data;
  }

  private write(data: ScreenStateFile = this.data) {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (error) {
      // the view settings are a convenience: a failed write never breaks the app
      console.warn('screen-state.json not written', error);
    }
  }

  /** Saved screens of the open projects; marks them used now */
  get(project: string): ScreenStates {
    const entry = this.data.projects[project];
    const usedAt = this.now().toISOString();
    this.data.projects[project] = { usedAt, screens: entry?.screens ?? {} };
    this.write();
    return structuredClone(this.data.projects[project].screens);
  }

  /** Save the state of one screen; `null` or an empty state removes it (the screen shows its defaults) */
  set(project: string, screen: string, state: ScreenStateValue | null): void {
    const entry = this.data.projects[project] ?? { usedAt: this.now().toISOString(), screens: {} };
    const screens = { ...entry.screens };
    if (state && Object.keys(state).length) screens[screen] = structuredClone(state);
    else delete screens[screen];
    this.data.projects[project] = { usedAt: this.now().toISOString(), screens };
    this.write();
  }

  /** Reset one screen of the open projects, or all of them */
  reset(project: string, screen?: string): void {
    if (screen) return this.set(project, screen, null);
    if (!this.data.projects[project]) return;
    this.data.projects[project] = { usedAt: this.now().toISOString(), screens: {} };
    this.write();
  }
}
