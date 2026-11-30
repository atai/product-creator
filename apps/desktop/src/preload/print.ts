import { contextBridge, ipcRenderer } from 'electron';

/** Preload of the print window: only the job in and the result out, no other access (PRODUCTCREATOR-19, spec.document.export C1) */
contextBridge.exposeInMainWorld('printBridge', {
  job: () => ipcRenderer.invoke('print:job'),
  ready: (result: unknown) => ipcRenderer.send('print:ready', result),
});
