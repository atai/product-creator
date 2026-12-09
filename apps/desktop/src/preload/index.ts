import { contextBridge, ipcRenderer } from 'electron';
import { errorReportingMode } from '../shared/sentry';
import type { DocumentProgress } from '../shared/documents';
import { IPC, type GenerateEvent, type McpStatus, type PcBridge, type RelayView, type WorkspaceInfo } from '../shared/ipc';

const bridge: PcBridge = {
  api: (request) => ipcRenderer.invoke(IPC.api, request),
  errorReporting: errorReportingMode(process.argv),
  ui: {
    language: () => ipcRenderer.invoke(IPC.uiLanguageGet),
    setLanguage: (value) => ipcRenderer.invoke(IPC.uiLanguageSet, value),
  },
  workspace: {
    get: () => ipcRenderer.invoke(IPC.workspaceGet),
    openDialog: () => ipcRenderer.invoke(IPC.workspaceOpenDialog),
    add: (root) => ipcRenderer.invoke(IPC.workspaceAdd, root),
    close: (root) => ipcRenderer.invoke(IPC.workspaceClose, root),
  },
  editor: {
    updateProject: (root, patch) => ipcRenderer.invoke(IPC.editorUpdateProject, root, patch),
    saveComponent: (root, component) => ipcRenderer.invoke(IPC.editorSaveComponent, root, component),
    deleteComponent: (root, id) => ipcRenderer.invoke(IPC.editorDeleteComponent, root, id),
    importNew: (root) => ipcRenderer.invoke(IPC.editorImportNew, root),
    migrateCatalog: (root) => ipcRenderer.invoke(IPC.editorMigrateCatalog, root),
  },
  openapi: {
    info: (root) => ipcRenderer.invoke(IPC.openapiInfo, root),
    generate: (root, id) => ipcRenderer.invoke(IPC.openapiGenerate, root, id),
    generateAll: (root) => ipcRenderer.invoke(IPC.openapiGenerateAll, root),
    cancel: (id) => ipcRenderer.invoke(IPC.openapiCancel, id),
  },
  mcp: {
    status: () => ipcRenderer.invoke(IPC.mcpStatus),
    update: (patch) => ipcRenderer.invoke(IPC.mcpUpdate, patch),
    regenerateToken: () => ipcRenderer.invoke(IPC.mcpRegenerate),
    log: () => ipcRenderer.invoke(IPC.mcpLog),
  },
  onMcpChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, status: McpStatus) => callback(status);
    ipcRenderer.on(IPC.mcpChanged, listener);
    return () => ipcRenderer.removeListener(IPC.mcpChanged, listener);
  },
  relay: {
    status: () => ipcRenderer.invoke(IPC.relayStatus),
    update: (patch) => ipcRenderer.invoke(IPC.relayUpdate, patch),
    setKey: (key) => ipcRenderer.invoke(IPC.relaySetKey, key),
    clearKey: () => ipcRenderer.invoke(IPC.relayClearKey),
  },
  onRelayChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, status: RelayView) => callback(status);
    ipcRenderer.on(IPC.relayChanged, listener);
    return () => ipcRenderer.removeListener(IPC.relayChanged, listener);
  },
  onOpenApiEvent: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, event: GenerateEvent) => callback(event);
    ipcRenderer.on(IPC.openapiEvent, listener);
    return () => ipcRenderer.removeListener(IPC.openapiEvent, listener);
  },
  onWorkspaceChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, info: WorkspaceInfo) => callback(info);
    ipcRenderer.on(IPC.workspaceChanged, listener);
    return () => ipcRenderer.removeListener(IPC.workspaceChanged, listener);
  },
  screenState: {
    get: () => ipcRenderer.invoke(IPC.screenStateGet),
    set: (screen, state) => ipcRenderer.invoke(IPC.screenStateSet, screen, state),
    reset: (screen) => ipcRenderer.invoke(IPC.screenStateReset, screen),
  },
  documents: {
    preview: (root, id) => ipcRenderer.invoke(IPC.documentsPreview, root, id),
    last: (root, id) => ipcRenderer.invoke(IPC.documentsLast, root, id),
    export: (root, id, format) => ipcRenderer.invoke(IPC.documentsExport, root, id, format),
    cancel: (kind) => ipcRenderer.invoke(IPC.documentsCancel, kind),
  },
  onDocumentProgress: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, progress: DocumentProgress) => callback(progress);
    ipcRenderer.on(IPC.documentsProgress, listener);
    return () => ipcRenderer.removeListener(IPC.documentsProgress, listener);
  },
  onNavigate: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, direction: 'back' | 'forward') => callback(direction);
    ipcRenderer.on(IPC.navigate, listener);
    return () => ipcRenderer.removeListener(IPC.navigate, listener);
  },
};

contextBridge.exposeInMainWorld('pc', bridge);
