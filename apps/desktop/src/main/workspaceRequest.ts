import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_FILE } from '@pc/core/project/model';
import type { WorkspaceOutcome } from '@pc/mcp/host';
import { tm } from './i18n';
import type { Workspace } from './workspace';

export interface ConfirmDialog {
  title: string;
  message: string;
  detail: string;
  confirm: string;
  cancel: string;
}

export interface WorkspaceRequestDeps {
  workspace: Workspace;
  /** The app's own dialog: true = the owner agreed. Tests stub it. */
  confirm: (dialog: ConfirmDialog, signal: AbortSignal) => Promise<boolean>;
  /** Called after the workspace changed (the UI re-reads) */
  changed: () => Promise<void>;
}

type Answer = 'agreed' | 'declined' | 'timeout';

/** The owner has `timeoutSeconds` to answer the dialog of an agent's request; then the dialog closes */
async function ask(deps: WorkspaceRequestDeps, dialog: ConfirmDialog, timeoutSeconds: number): Promise<Answer> {
  let timer: NodeJS.Timeout | undefined;
  const controller = new AbortController();
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      // the dialog closes: a late click must not look like an answer
      controller.abort();
      resolve('timeout');
    }, timeoutSeconds * 1000);
  });
  try {
    return await Promise.race([deps.confirm(dialog, controller.signal).then((yes): Answer => (yes ? 'agreed' : 'declined')), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The owner is asked to open `folder`; only an agreement adds it to the workspace */
export async function requestOpen(deps: WorkspaceRequestDeps, folder: string, timeoutSeconds: number): Promise<WorkspaceOutcome> {
  const root = path.resolve(folder);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) return { outcome: 'error', message: `${root} is not a folder` };
  if (deps.workspace.getRoots().includes(root)) return { outcome: 'unchanged', root, message: 'The folder is already open' };
  const writes = !fs.existsSync(path.join(root, PROJECT_FILE));
  const answer = await ask(deps, {
    title: tm('agentOpenTitle'),
    message: tm('agentOpenMessage', { folder: root }),
    detail: tm(writes ? 'agentOpenWrites' : 'agentOpenNoWrites', { file: PROJECT_FILE }),
    confirm: tm('agentOpenConfirm'),
    cancel: tm('agentCancel'),
  }, timeoutSeconds);
  if (answer !== 'agreed') return { outcome: answer, root };
  if (deps.workspace.add(root)) await deps.changed();
  return { outcome: 'opened', root };
}

/** The owner is asked to close the project at `root`; its files stay on disk */
export async function requestClose(deps: WorkspaceRequestDeps, root: string, name: string, timeoutSeconds: number): Promise<WorkspaceOutcome> {
  const resolved = path.resolve(root);
  if (!deps.workspace.getRoots().includes(resolved)) return { outcome: 'unchanged', root: resolved, message: 'The project is not open' };
  const answer = await ask(deps, {
    title: tm('agentCloseTitle'),
    message: tm('agentCloseMessage', { name, folder: resolved }),
    detail: tm('agentCloseDetail'),
    confirm: tm('agentCloseConfirm'),
    cancel: tm('agentCancel'),
  }, timeoutSeconds);
  if (answer !== 'agreed') return { outcome: answer, root: resolved };
  if (deps.workspace.remove(resolved)) await deps.changed();
  return { outcome: 'closed', root: resolved };
}
