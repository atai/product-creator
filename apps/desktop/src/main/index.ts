import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage, screen, shell } from 'electron';
import { mkdirSync } from 'fs';
import * as fs from 'fs';
import * as path from 'path';
import { deleteComponent, importNewComponents, readProject, saveComponent, updateProject, type ProjectModel } from '@pc/core/project/model';
import { loginShellPath, OpenApiGenerationManager } from '@pc/core/interfaces/generator';
import { setCommandEnv } from '@pc/core/process/command';
import { captureAppScreens } from './screens';
import { resolveUiLanguage, setMainLanguage, tm, type UiLanguageSetting } from './i18n';
import { cancelAllCaptures, captureStopBudgetMs } from '@pc/core/screens/runs';
import { migrateProject, summarizeMigration } from '@pc/core/catalog/migrate';
import { linkPolicy } from './linkPolicy';
import { IPC, type ApiRequest, type ApiResponse, type ComponentInput, type EditResult, type ProjectPatch, type ScreenStateValue, type UiLanguageInfo } from '../shared/ipc';
import { parseProjectArgs, defaultProjectFolder } from './args';
import { requestClose, requestOpen, type WorkspaceRequestDeps } from './workspaceRequest';
import { Workspace } from './workspace';
import { projectKey, ScreenStateStore } from './screenState';
import { checkForUpdatesInteractive, startAutoUpdates } from './updater';
import { resolveUserDataDir } from './userData';
import { setTrackerDataDir } from '@pc/core/tracker/dataDir';
import { DEFAULT_MCP_PORT, DEFAULT_MCP_PORT_DEV, SettingsStore } from './settings';
import { McpController } from './mcp';
import { RelayController } from './relay';
import { attachMacMultiDisplayResizeGuard } from './resizeGuard';
import { noteDocumentsChanged, registerDocumentIpc } from './documents';
import type { PrintJob } from '@pc/core/spec/document/job';
import { errorReportingArguments, initErrorReporting } from './sentry';

// Settings and data folder. Must run before anything reads userData and before the single-instance lock:
// a development run (not packaged) uses '<appData>/Product Creator Dev' and never touches the installed
// build's '<appData>/Product Creator' (PC_USER_DATA_DIR overrides, for tests).
const userDataDir = resolveUserDataDir({
  isPackaged: app.isPackaged,
  appData: app.getPath('appData'),
  hasUserDataSwitch: app.commandLine.hasSwitch('user-data-dir'),
});
if (userDataDir) app.setPath('userData', userDataDir);
mkdirSync(app.getPath('userData'), { recursive: true });
// the token file and the kept answers of the issue tracker (PRODUCTCREATOR-40) live in the app data folder
setTrackerDataDir(app.getPath('userData'));

// Error reporting to GlitchTip (PRODUCTCREATOR-26): release builds with a DSN only, before app.ready
initErrorReporting();

// File logs of @pc/core go to the user data dir, never into the opened project
process.env.PC_LOG_DIR ??= path.join(app.getPath('userData'), 'logs');

let mainWindow: BrowserWindow | null = null;
const workspace = new Workspace(path.join(app.getPath('userData'), 'workspace.json'));
// product-creator.yml or a component file changed outside the app: re-read the projects and tell the window
workspace.onExternalChange = () => notifyWorkspaceChanged();
// view settings of the screens per set of open projects (PRODUCTCREATOR-50): app data folder, never the project
const screenState = new ScreenStateStore(path.join(app.getPath('userData'), 'screen-state.json'));
const openProjectsKey = () => projectKey(workspace.info().projects);

/** BrowserWindow after `closed` is still a JS object; reading webContents throws. */
function liveWindow(): BrowserWindow | null {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  return mainWindow;
}

function send(channel: string, payload: unknown) {
  const win = liveWindow();
  if (!win) return;
  win.webContents.send(channel, payload);
}

// GUI-launched apps (Dock/Finder) miss the shell PATH (pnpm, node): resolve it once from the login shell
let shellPath: string | undefined;
const generation = new OpenApiGenerationManager({ env: () => (shellPath ? { PATH: shellPath } : undefined) });
generation.onEvent((event) => send(IPC.openapiEvent, event));

// MCP server for agents (PRODUCTCREATOR-18): off unless enabled in the settings; reachable projects = open workspace
const settings = new SettingsStore(
  path.join(app.getPath('userData'), 'settings.json'),
  { mcpPort: app.isPackaged ? DEFAULT_MCP_PORT : DEFAULT_MCP_PORT_DEV },
  // the relay device key is encrypted with the OS keychain (safeStorage); never stored in plain text
  {
    available: () => app.isReady() && safeStorage.isEncryptionAvailable(),
    encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
    decrypt: (encrypted) => safeStorage.decryptString(Buffer.from(encrypted, 'base64')),
  }
);
const workspaceRequestDeps = (): WorkspaceRequestDeps => ({
  workspace,
  changed: () => notifyWorkspaceChanged(),
  confirm: async (d, signal) => {
    const options: Electron.MessageBoxOptions = { type: 'question', title: d.title, message: d.message, detail: d.detail, buttons: [d.confirm, d.cancel], defaultId: 1, cancelId: 1, signal };
    const win = liveWindow();
    const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return result.response === 0;
  },
});
let workspaceChangedTimer: NodeJS.Timeout | undefined;
const mcp = new McpController(
  settings,
  {
    // a fresh read of the YAML model (McpHost contract): an agent sees its own writes at once, not after the UI reload
    projects: () =>
      workspace.info().projects.flatMap((p) => {
        if (!p.project) return [];
        try {
          return [readProject(p.root) ?? p.project];
        } catch {
          return [p.project];
        }
      }),
    api: (request) => handleApi({ method: request.method, url: request.url, body: request.body, headers: { 'content-type': 'application/json' } }),
    generation,
    // an agent asks to open or close a project: the owner answers in the app's own dialog (PRODUCTCREATOR-70)
    workspace: {
      open: (folder, seconds) => requestOpen(workspaceRequestDeps(), folder, seconds),
      close: (project, seconds) => requestClose(workspaceRequestDeps(), project.root, project.name, seconds),
    },
    // data was written by an agent: let the UI re-read (debounced, a sync may report several writes)
    changed: () => {
      clearTimeout(workspaceChangedTimer);
      workspaceChangedTimer = setTimeout(() => void notifyWorkspaceChanged(), 400);
    },
  },
  app.getVersion(),
  path.join(app.getPath('userData'), 'mcp-actions.log')
);
mcp.onChange(() => send(IPC.mcpChanged, mcp.status()));
// "Expose remotely": tunnel to the Emperor MCP relay (PRODUCTCREATOR-20)
const relay = new RelayController(settings, mcp, app.getVersion(), (message) => console.log(message));
relay.onChange(() => send(IPC.relayChanged, relay.status()));

/** Interface language now: PC_UI_LANGUAGE, the setting, the OS languages, English */
function currentUiLanguage() {
  return resolveUiLanguage(settings.get().uiLanguage, app.getPreferredSystemLanguages());
}

function uiLanguageInfo(): UiLanguageInfo {
  const system = resolveUiLanguage('system', app.getPreferredSystemLanguages(), {});
  const language = currentUiLanguage();
  return { setting: settings.get().uiLanguage, language, system, forced: language !== resolveUiLanguage(settings.get().uiLanguage, app.getPreferredSystemLanguages(), {}) };
}

async function shutdown() {
  workspace.dispose();
  clearTimeout(workspaceChangedTimer);
  generation.cancelAll();
  // a running screenshot capture is cancelled; shutdown waits for its services and teardown (PRODUCTCREATOR-36)
  await cancelAllCaptures();
  relay.stop();
  await mcp.stop();
}

function projectAt(root: string): ProjectModel {
  const project = readProject(workspace.requireRoot(root));
  if (!project) throw new Error(`No project model in ${root}`);
  return project;
}

async function handleApi(request: ApiRequest): Promise<ApiResponse> {
  // Imported lazily so that storage is configured before first use
  const { dispatch } = await import('@pc/core/http/router');
  const hasBody = request.body !== undefined && !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const response = await dispatch(
    new Request(new URL(request.url, 'http://product-creator.local'), {
      method: request.method,
      headers: request.headers,
      body: hasBody ? request.body : undefined,
    })
  );
  // a write of the catalog or the settings makes the previews of documents out of date
  if (response.ok && !['GET', 'HEAD'].includes(request.method.toUpperCase())) noteDocumentsChanged();
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => (headers[key] = value));
  return { status: response.status, headers, body: await response.text() };
}

async function notifyWorkspaceChanged() {
  noteDocumentsChanged();
  await workspace.reload();
  send(IPC.workspaceChanged, workspace.info());
  updateTitle();
}

function updateTitle() {
  const win = liveWindow();
  if (!win) return;
  const names = workspace.info().projects.map((p) => p.project?.name ?? path.basename(p.root));
  win.setTitle(`Product Creator — ${names.join(', ') || 'no project'}`);
}

async function openFolderDialog() {
  const options: Electron.OpenDialogOptions = {
    title: tm('openProjectTitle'),
    properties: ['openDirectory', 'multiSelections'],
  };
  const win = liveWindow();
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  if (!result.canceled && workspace.add(...result.filePaths)) await notifyWorkspaceChanged();
}

function registerIpc() {
  ipcMain.handle(IPC.api, (_e, request: ApiRequest) => handleApi(request));
  ipcMain.handle(IPC.workspaceGet, () => workspace.info());
  ipcMain.handle(IPC.workspaceOpenDialog, async () => {
    await openFolderDialog();
    return workspace.info();
  });
  ipcMain.handle(IPC.workspaceAdd, async (_e, root: string) => {
    if (workspace.add(root)) await notifyWorkspaceChanged();
    return workspace.info();
  });
  ipcMain.handle(IPC.workspaceClose, async (_e, root: string) => {
    if (workspace.remove(root)) await notifyWorkspaceChanged();
    return workspace.info();
  });

  ipcMain.handle(IPC.screenStateGet, () => screenState.get(openProjectsKey()));
  ipcMain.handle(IPC.screenStateSet, (_e, key: string, state: ScreenStateValue | null) => screenState.set(openProjectsKey(), String(key), state));
  ipcMain.handle(IPC.screenStateReset, (_e, key?: string) => screenState.reset(openProjectsKey(), key ? String(key) : undefined));

  // documents: preview and PDF export (PRODUCTCREATOR-19)
  registerDocumentIpc({ requireRoot: (root) => workspace.requireRoot(root), window: liveWindow, send });

  // MCP server settings
  ipcMain.handle(IPC.mcpStatus, () => mcp.status());
  // interface language (PRODUCTCREATOR-37): a change rebuilds the menu and reloads the windows
  ipcMain.handle(IPC.uiLanguageGet, () => uiLanguageInfo());
  ipcMain.handle(IPC.uiLanguageSet, (_e, value: UiLanguageSetting) => {
    settings.setUiLanguage(value);
    setMainLanguage(currentUiLanguage());
    buildMenu();
    for (const w of BrowserWindow.getAllWindows()) w.webContents.reload();
    return uiLanguageInfo();
  });
  ipcMain.handle(IPC.mcpUpdate, async (_e, patch: { enabled?: boolean; scope?: 'read' | 'write'; port?: number }) => {
    settings.updateMcp(patch);
    await mcp.apply();
    return mcp.status();
  });
  ipcMain.handle(IPC.mcpRegenerate, async () => {
    settings.regenerateMcpToken();
    await mcp.apply();
    return mcp.status();
  });
  ipcMain.handle(IPC.mcpLog, () => mcp.audit.recent(100));

  // Remote access through the relay
  ipcMain.handle(IPC.relayStatus, () => relay.status());
  ipcMain.handle(IPC.relayUpdate, (_e, patch: { enabled?: boolean; url?: string }) => {
    settings.updateRelay(patch);
    relay.apply();
    return relay.status();
  });
  ipcMain.handle(IPC.relaySetKey, (_e, key: string) => {
    settings.setRelayKey(key);
    relay.apply();
    return relay.status();
  });
  ipcMain.handle(IPC.relayClearKey, () => {
    settings.clearRelayKey();
    relay.apply();
    return relay.status();
  });

  // OpenAPI generation (runs the commands configured in *.pc.yml)
  ipcMain.handle(IPC.openapiInfo, (_e, root: string) => generation.info(projectAt(root)));
  ipcMain.handle(IPC.openapiGenerate, (_e, root: string, id: string) => {
    const project = projectAt(root);
    const component = project.components.find((c) => c.id === id);
    if (!component) throw new Error(`Component ${id} not found`);
    return generation.generate(project, component);
  });
  ipcMain.handle(IPC.openapiGenerateAll, (_e, root: string) => generation.generateAll(projectAt(root)));
  ipcMain.handle(IPC.openapiCancel, (_e, id: string) => generation.cancel(id));

  // Editor: every change is written to the YAML database first, then the workspace is re-read
  const edit = (fn: () => void) => async (): Promise<EditResult> => {
    try {
      fn();
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), info: workspace.info() };
    }
    await notifyWorkspaceChanged();
    return { ok: true, info: workspace.info() };
  };
  ipcMain.handle(IPC.editorUpdateProject, (_e, root: string, patch: ProjectPatch) =>
    edit(() => updateProject(workspace.requireRoot(root), patch))()
  );
  ipcMain.handle(IPC.editorSaveComponent, (_e, root: string, component: ComponentInput) =>
    edit(() => saveComponent(workspace.requireRoot(root), component))()
  );
  ipcMain.handle(IPC.editorDeleteComponent, (_e, root: string, id: string) =>
    edit(() => deleteComponent(workspace.requireRoot(root), id))()
  );
  ipcMain.handle(IPC.editorImportNew, (_e, root: string) => edit(() => importNewComponents(workspace.requireRoot(root)))());
  ipcMain.handle(IPC.editorMigrateCatalog, async (_e, root: string): Promise<EditResult> => {
    let message = '';
    const result = await edit(() => {
      const project = readProject(workspace.requireRoot(root));
      if (!project) throw new Error('No product-creator.yml in this folder');
      message = summarizeMigration(migrateProject(project));
    })();
    return { ...result, message };
  });
}

const COPYRIGHT_START_YEAR = 2022;
const SITE_URL = 'https://ecooz.net';
const REPO_URL = 'https://github.com/atai/product-creator';

function copyrightNotice(): string {
  return `Copyright © ${COPYRIGHT_START_YEAR}-${new Date().getFullYear()} Rustam Atai`;
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: tm('file'),
      submenu: [
        { label: tm('openProject'), accelerator: 'CmdOrCtrl+O', click: () => void openFolderDialog() },
        { type: 'separator' },
        { label: tm('checkUpdates'), click: () => void checkForUpdatesInteractive() },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'ecooz.net', click: () => void shell.openExternal(SITE_URL) },
        { label: tm('github'), click: () => void shell.openExternal(REPO_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    backgroundColor: '#f9fafb',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      // the preload tells the renderer whether to start its error reporting
      additionalArguments: errorReportingArguments(),
    },
  });
  mainWindow = win;
  attachMacMultiDisplayResizeGuard(win, screen);
  win.on('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  // mouse Back / Forward buttons on Windows and Linux arrive as app commands (PRODUCTCREATOR-50)
  win.on('app-command', (_e, command) => {
    if (command === 'browser-backward' || command === 'browser-forward') win.webContents.send(IPC.navigate, command === 'browser-backward' ? 'back' : 'forward');
  });
  // links out of the app open in the browser; the app's own page, files and other schemes do nothing, and the window
  // never navigates away from the app (moving inside it is the router's job, PRODUCTCREATOR-50)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (linkPolicy(url, win.webContents.getURL()) === 'external') void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const decision = linkPolicy(url, win.webContents.getURL());
    if (decision === 'app') return; // the app reloads itself (open projects or language changed)
    event.preventDefault();
    if (decision === 'external') void shell.openExternal(url);
  });
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
  updateTitle();
}

/**
 * PC_SMOKE_TEST=1: load the workspace, call a few API routes through the same dispatcher as the UI,
 * render the window, save a screenshot (PC_SMOKE_SCREENSHOT) and exit. Used for local/CI verification.
 */
/**
 * PC_SMOKE_DOCUMENT=<request.json>: renders a document to PDF with the print window and writes the result (PDF, issues, parts) next to
 * the PDF. The request: { jobs: [{ name, document: id or settings, out: path of the PDF, patch?: replacements of the job, forceUnstable?,
 * format?: html (the file is `out`, opened in a window that records its requests, and printed to `out`.pdf), split?: one PDF per page size
 * (files: by_size) as `out` without its extension, `-<size>.pdf`, appendBlocks and appendImages: blocks and images added to the job }] }.
 */
async function runSmokeDocument(requestFile: string) {
  type Job = { name: string; document: string | Record<string, unknown>; out: string; patch?: Record<string, unknown>; forceUnstable?: boolean; format?: 'pdf' | 'html'; split?: boolean; appendBlocks?: unknown[]; appendImages?: string[] };
  const results: Record<string, unknown> = {};
  // the run always ends by itself: after a time limit, and after an error, which is reported in the result
  const limit = setTimeout(() => {
    console.log('PC_SMOKE_RESULT ' + JSON.stringify({ error: 'the smoke render did not finish in time' }));
    app.exit(1);
  }, Number(process.env.PC_SMOKE_DOCUMENT_LIMIT_MS || 540_000));
  try {
    const { renderDocument } = await import('./documentPrint');
    const { documentOf } = await import('@pc/core/spec/document/job');
    const { getStorage } = await import('@pc/core/storage');
    const request = JSON.parse(fs.readFileSync(requestFile, 'utf8')) as { jobs: Job[] };
    const info = workspace.info().projects.find((p) => p.project);
    const project = info?.project as ProjectModel;
    const model = (await getStorage()).modelSnapshot();
    for (const j of request.jobs) {
      const settings = typeof j.document === 'string' ? documentOf(project, j.document) : (j.document as never);
      if (!settings) throw new Error(`no document ${String(j.document)}`);
      const started = Date.now();
      const patch = j.patch || j.appendBlocks || j.appendImages ? (job: PrintJob): PrintJob => ({ ...job, ...(j.patch as object), ...(j.appendBlocks ? { document: { ...job.document, blocks: [...job.document.blocks, ...(j.appendBlocks as PrintJob['document']['blocks'])] } } : {}), ...(j.appendImages ? { images: [...job.images, ...j.appendImages] } : {}) }) : undefined;
      const rendered = await renderDocument({ project, model, document: settings, forceUnstable: j.forceUnstable, patch, format: j.format, split: j.split }, { progress: () => undefined, stopped: false });
      const { pdf, files, html, ...rest } = rendered;
      const extra: Record<string, unknown> = {};
      if (html !== undefined) {
        fs.writeFileSync(j.out, html);
        const { pdf: printed, ...opened } = await (await import('./smokeHtml')).openExportedHtml(j.out);
        fs.writeFileSync(`${j.out}.pdf`, printed);
        extra.opened = opened;
      } else fs.writeFileSync(j.out, pdf);
      if (files) {
        extra.files = files.map((f) => {
          const file = `${j.out.replace(/\.pdf$/, '')}-${f.size}.pdf`;
          fs.writeFileSync(file, f.pdf);
          return { size: f.size, pages: f.pages, file };
        });
      }
      results[j.name] = { ...rest, ...extra, ms: Date.now() - started };
    }
    console.log('PC_SMOKE_RESULT ' + JSON.stringify(results, null, 2));
    clearTimeout(limit);
    await shutdown();
    app.exit(0);
  } catch (error) {
    clearTimeout(limit);
    console.log('PC_SMOKE_RESULT ' + JSON.stringify({ error: error instanceof Error ? error.stack ?? error.message : String(error) }));
    app.exit(1);
  }
}

async function runSmokeTest() {
  if (process.env.PC_SMOKE_DOCUMENT) return runSmokeDocument(process.env.PC_SMOKE_DOCUMENT);
  const report: Record<string, unknown> = { projects: workspace.info().projects.map((p) => ({ root: p.root, origin: p.origin, notes: p.notes, components: p.project?.components.length, error: p.error })) };
  for (const url of ['/api/workspace', '/api/apps', '/api/features', '/api/business-objects', '/api/interfaces', '/api/validation']) {
    const res = await handleApi({ method: 'GET', url });
    let size: unknown = res.body.length;
    try {
      const json = JSON.parse(res.body);
      size = Array.isArray(json) ? json.length : Array.isArray(json.apps) ? json.apps.length : Object.keys(json).length;
    } catch {
      /* not JSON */
    }
    report[url] = { status: res.status, size };
  }
  // PC_SMOKE_GENERATE=<component slug>: run its OpenAPI generate command, then list interfaces
  const genSlug = process.env.PC_SMOKE_GENERATE;
  if (genSlug) {
    const root = workspace.getRoots()[0];
    const project = projectAt(root);
    const component = project.components.find((c) => c.slug === genSlug);
    if (!component) {
      report.generate = { error: `no component with slug ${genSlug}` };
    } else {
      const result = await generation.generate(project, component);
      const res = await handleApi({ method: 'GET', url: `/api/interfaces?app=${component.id}` });
      const specs = (JSON.parse(res.body) as { specs: { file: string; operations: unknown[]; error?: string }[] }[])[0]?.specs ?? [];
      report.generate = {
        state: result.state,
        exitCode: result.exitCode,
        message: result.message,
        operations: result.operations,
        interfaces: specs.map((s) => ({ file: s.file, operations: s.operations.length, error: s.error })),
        logTail: result.log.slice(-300),
      };
    }
  }
  // PC_SMOKE_SYNC_APP=<appId>: run code + schema sync up to the matching stage (nothing is written)
  const syncApp = process.env.PC_SMOKE_SYNC_APP;
  if (syncApp) {
    for (const kind of ['sync-code', 'sync-schema']) {
      const start = JSON.parse((await handleApi({ method: 'POST', url: `/api/apps/${syncApp}/${kind}/start`, body: '{}' })).body);
      let state: { stage?: string; matchedFunctions?: unknown[]; matchedObjects?: unknown[]; progress?: { error?: string } } = {};
      for (let i = 0; i < 120 && start.syncId; i++) {
        await new Promise((r) => setTimeout(r, 500));
        state = JSON.parse((await handleApi({ method: 'GET', url: `/api/apps/${syncApp}/${kind}/status/${start.syncId}` })).body);
        if (state.stage === 'matching' || state.stage === 'error') break;
      }
      report[kind] = { start: start.error ?? 'ok', stage: state.stage, matched: (state.matchedFunctions ?? state.matchedObjects)?.length, error: state.progress?.error };
    }
  }
  const win = liveWindow();
  if (win) {
    if (win.webContents.isLoading()) await new Promise<void>((r) => win.webContents.once('did-finish-load', () => r()));
    // PC_SMOKE_SCREENS=<screens.request.json>: capture this app's screens for the spec (PRODUCTCREATOR-36)
    if (process.env.PC_SMOKE_SCREENS) {
      await new Promise((r) => setTimeout(r, 1500));
      report.screens = await captureAppScreens(win, process.env.PC_SMOKE_SCREENS);
    }
    // PC_SMOKE_EDIT=<new name>: rename the first component through the renderer bridge (editor IPC → YAML)
    if (process.env.PC_SMOKE_EDIT) {
      report.edit = await win.webContents.executeJavaScript(`(async () => {
        const info = await window.pc.workspace.get();
        const c = info.projects[0].project.components[0];
        const res = await window.pc.editor.saveComponent(info.projects[0].root, { ...c, name: ${JSON.stringify(process.env.PC_SMOKE_EDIT)} });
        const after = res.info.projects[0].project.components.find((x) => x.id === c.id);
        return { ok: res.ok, error: res.error, id: c.id, idKept: Boolean(after), name: after && after.name };
      })()`);
    }
    if (process.env.PC_SMOKE_ROUTE) {
      await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify('#' + process.env.PC_SMOKE_ROUTE)}`);
    }
    // PC_SMOKE_EVAL=<js>: run a script in the renderer (e.g. click buttons), then wait for the result
    if (process.env.PC_SMOKE_EVAL) {
      await new Promise((r) => setTimeout(r, 1500));
      report.eval = await win.webContents.executeJavaScript(process.env.PC_SMOKE_EVAL);
      await new Promise((r) => setTimeout(r, Number(process.env.PC_SMOKE_EVAL_WAIT ?? 4000)));
    }
    // PC_SMOKE_EVAL_AFTER_RELOAD=<js>: reload the window (like a change of the open projects), then run a script
    if (process.env.PC_SMOKE_EVAL_AFTER_RELOAD) {
      await new Promise<void>((r) => {
        win.webContents.once('did-finish-load', () => r());
        // the way the app reloads itself (main.tsx: open projects or language changed)
        void win.webContents.executeJavaScript('location.reload()');
      });
      await new Promise((r) => setTimeout(r, 1500));
      report.evalAfterReload = await win.webContents.executeJavaScript(process.env.PC_SMOKE_EVAL_AFTER_RELOAD);
    }
    await new Promise((r) => setTimeout(r, 2500));
    // windows still open at the end: only the app's own (a print window of an export is closed in every case)
    report.windows = BrowserWindow.getAllWindows().length;
    report.rendererText = String(await win.webContents.executeJavaScript('document.body.innerText')).slice(0, 300);
    if (process.env.PC_SMOKE_TEXT_FILTER) {
      report.matches = String(await win.webContents.executeJavaScript('document.body.innerText'))
        .split('\n')
        .filter((l) => l.includes(process.env.PC_SMOKE_TEXT_FILTER as string))
        .slice(0, 20);
    }
    if (process.env.PC_SMOKE_SCREENSHOT) {
      const image = await win.webContents.capturePage();
      (await import('fs')).writeFileSync(process.env.PC_SMOKE_SCREENSHOT, image.toPNG());
    }
  }
  console.log('PC_SMOKE_RESULT ' + JSON.stringify(report, null, 2));
  // PC_SMOKE_QUIT=1: leave through the normal path (app.quit → will-quit → shutdown), like Cmd+Q
  if (process.env.PC_SMOKE_QUIT) {
    console.log('PC_SMOKE_QUIT app.quit()');
    app.quit();
    return;
  }
  // app.exit skips before-quit / will-quit
  await shutdown();
  app.exit(0);
}

// A second `product-creator <folder>` adds the folder to the running instance
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', async (_e, argv, workingDirectory) => {
    const folders = parseProjectArgs(argv, { ...process.env, INIT_CWD: workingDirectory }, workingDirectory, { packaged: app.isPackaged });
    if (folders.length && workspace.add(...folders)) await notifyWorkspaceChanged();
    const win = liveWindow();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    } else if (app.isReady()) {
      createWindow();
    }
  });

  app.whenReady().then(async () => {
    const folders = parseProjectArgs(process.argv, process.env, process.cwd(), { packaged: app.isPackaged });
    if (folders.length) workspace.add(...folders);
    // dev: open the folder `pnpm desktop` ran in; packaged app starts with the saved workspace or empty
    else if (workspace.getRoots().length === 0 && !app.isPackaged) workspace.add(defaultProjectFolder());
    await workspace.reload();
    setMainLanguage(currentUiLanguage());
    registerIpc();
    await mcp.apply();
    void loginShellPath().then((p) => {
      shellPath = p;
      // every project command (screenshots, …) gets the PATH of the login shell, like OpenAPI generation
      setCommandEnv(p ? { PATH: p } : undefined);
    });
    app.setAboutPanelOptions({
      copyright: copyrightNotice(),
      credits: `${REPO_URL}\n${SITE_URL}`,
      website: SITE_URL,
    });
    buildMenu();
    createWindow();
    if (process.env.PC_SMOKE_TEST) void runSmokeTest();
    else startAutoUpdates();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  // Cmd+Q / menu Quit / last window on Windows and Linux: stop MCP, relay and generations, then exit.
  // The quit is cancelled once to await the cleanup, then the process ends with app.exit: a second app.quit()
  // from inside will-quit is not reliable on macOS (the app stayed alive). A cleanup that hangs does not keep the
  // app open either: after SHUTDOWN_TIMEOUT_MS it exits anyway.
  // A running screenshot capture extends the wait by what its teardown may take (its configured timeouts), so a
  // `docker compose down` is not cut off; the user is told why the app is still running.
  const SHUTDOWN_TIMEOUT_MS = 3000;
  let shutdownStarted = false;
  app.on('will-quit', (event) => {
    if (shutdownStarted) return;
    event.preventDefault();
    shutdownStarted = true;
    void (async () => {
      try {
        const captureMs = captureStopBudgetMs();
        if (captureMs > 0 && Notification.isSupported()) {
          new Notification({ title: 'Product Creator', body: tm('stoppingScreenshots') }).show();
        }
        const timeout = new Promise<void>((resolve) => setTimeout(resolve, Math.max(SHUTDOWN_TIMEOUT_MS, captureMs)).unref());
        await Promise.race([shutdown(), timeout]);
      } catch (error) {
        console.error('Shutdown failed', error);
      } finally {
        app.exit(0);
      }
    })();
  });

  // macOS keeps an app running without windows (Dock). A dev run quits with its last window, like on Windows/Linux.
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || !app.isPackaged) app.quit();
  });
}
