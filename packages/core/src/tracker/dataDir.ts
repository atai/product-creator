import * as os from 'os';
import * as path from 'path';

/**
 * The app data folder of the tracker files: the token of a project and the answers of the tracker (PRODUCTCREATOR-40).
 * The desktop app sets its userData folder at start; the command line has no Electron and uses PC_USER_DATA_DIR or the folder of the app.
 */
let configured: string | undefined;

export const setTrackerDataDir = (dir: string | undefined): void => {
  configured = dir ? path.resolve(dir) : undefined;
};

export function appDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (configured) return configured;
  const override = env.PC_USER_DATA_DIR?.trim();
  if (override) return path.resolve(override);
  const name = 'Product Creator';
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', name);
  if (process.platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), name);
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), name);
}

const safe = (id: string) => id.replace(/[^A-Za-z0-9_.-]/g, '_');
const folder = (dir: string) => path.join(dir, 'tracker');

/** The token file of a project (mode 0600) */
export const tokenFile = (projectId: string, dir = appDataDir()): string => path.join(folder(dir), `${safe(projectId)}.token`);
/** The kept answers of the tracker for a project */
export const cacheFile = (projectId: string, dir = appDataDir()): string => path.join(folder(dir), `${safe(projectId)}.cache.json`);
