import * as fs from 'fs';
import * as path from 'path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { readProject, type ProjectModel } from '@pc/core/project/model';
import type { DocumentSettings } from '@pc/core/project/documents';
import { buildPrintJob, documentOf } from '@pc/core/spec/document/job';
import { hasBlockers } from '@pc/core/spec/document/check';
import { getStorage } from '@pc/core/storage';
import type { CatalogModel } from '@pc/core/validation/model';
import { IPC } from '../shared/ipc';
import type { DocumentExportResult, DocumentFacts, DocumentFormat, DocumentPreviewResult, DocumentProgress } from '../shared/documents';
import { DocumentExporter, ExportWriteError, exportFileName, writeFilesAtomically, type OutFile } from './documentExport';
import { sizedPath } from './pageGroups';
import { renderDocument, type RenderedDocument } from './documentPrint';

/**
 * Documents in the app (PRODUCTCREATOR-19, spec.document.preview and spec.document.export): the preview of a document and its export
 * to PDF (one file, or one file per page size where the document says files: by_size) or to one HTML file. Both work on a snapshot of the catalog and the settings taken when they start; later edits are not mixed in. One preview
 * and one export run at a time, each can be cancelled and stops after two minutes without progress.
 */
interface Snapshot {
  project: ProjectModel;
  model: CatalogModel;
  document: DocumentSettings;
}
/** What a run hands back besides its files: the render, kept here because the exporter only knows the files */
interface Slot {
  rendered?: RenderedDocument;
}

/** The run of the smoke checks may shorten the time without progress (PC_SMOKE_EXPORT_TIMEOUT_MS) and name the file (PC_SMOKE_EXPORT_PATH) */
const smoke = () => Boolean(process.env.PC_SMOKE_TEST);
/**
 * PC_SMOKE_EXPORT_FAULT=write-second: the second file of an export cannot be written (no space left), the smoke check of the all-or-nothing
 * replacement of the files of files: by_size (spec.document.export A6)
 */
const failingSecondWrite = () => {
  let writes = 0;
  return (file: string, data: Buffer | string) => {
    if (++writes === 2) throw Object.assign(new Error('no space left on the device'), { code: 'ENOSPC' });
    fs.writeFileSync(file, data);
  };
};
const smokeTimeout = () => (smoke() && process.env.PC_SMOKE_EXPORT_TIMEOUT_MS ? Number(process.env.PC_SMOKE_EXPORT_TIMEOUT_MS) : undefined);

/**
 * The files of an export. A PDF is one file; where the document says files: by_size and has pages of more than one size it is one file per
 * size, the size in the name (`Doc-en.pdf` gives `Doc-en-A4.pdf` and `Doc-en-A2.pdf`). The HTML is one file.
 */
function filesOf(target: string, format: DocumentFormat, rendered: RenderedDocument): OutFile[] {
  if (format === 'html') {
    if (rendered.html === undefined) throw new ExportWriteError(target, 'the HTML file was not made');
    return [{ path: target, data: rendered.html }];
  }
  if (rendered.files && rendered.files.length > 1) return rendered.files.map((f) => ({ path: sizedPath(target, f.size), data: f.pdf }));
  return [{ path: target, data: rendered.pdf }];
}

const factsOf = (r: RenderedDocument): DocumentFacts => ({
  issues: r.issues,
  sheets: r.sheets,
  split: r.parts.flatMap((p) => (p.part ? [{ number: p.number, title: p.title, index: p.part.index, total: p.part.total }] : [])),
  pages: r.pages,
  draft: r.watermark,
});

/**
 * What changed since a preview was built: every successful write of the app (an edit of the catalog or the settings, by a person or
 * by an agent) counts. The window reloads itself when the projects change, so the previews and this count live here, not in the page.
 */
let changes = 0;
export function noteDocumentsChanged() {
  changes++;
}
const kept = new Map<string, { pdf: Uint8Array; facts: DocumentFacts; changes: number }>();
const keyOf = (root: string, id: string) => `${root}\u0000${id}`;

export function registerDocumentIpc(host: { requireRoot(root: string): string; window(): BrowserWindow | null; send(channel: string, payload: unknown): void }) {
  /** Reads everything the render needs, now: the later edits of the catalog and the settings are not in it */
  async function snapshot(root: string, id: string): Promise<Snapshot | undefined> {
    const project = readProject(host.requireRoot(root));
    if (!project) return undefined;
    // the entries are copied; `context` is a function of the storage and is kept as it is
    const { context, ...entries } = (await getStorage()).modelSnapshot();
    const model: CatalogModel = { ...structuredClone(entries), context };
    const document = structuredClone(documentOf(project, id));
    return document ? { project, model, document } : undefined;
  }
  const progress = (kind: DocumentProgress['kind']) => (message: string) => host.send(IPC.documentsProgress, { kind, message } satisfies DocumentProgress);

    const previewer = new DocumentExporter<Snapshot & { slot: Slot }>({
    // the preview writes no file: the PDF stays in memory and goes to the page
    render: async (snap, control) => {
      snap.slot.rendered = await renderDocument(snap, control);
      return [];
    },
    timeoutMs: smokeTimeout(),
    onProgress: progress('preview'),
  });

    const exporter = new DocumentExporter<Snapshot & { target: string; format: DocumentFormat; slot: Slot }>({
    render: async (snap, control) => {
      const rendered = await renderDocument({ ...snap, format: snap.format, split: true }, control);
      snap.slot.rendered = rendered;
      return filesOf(snap.target, snap.format, rendered);
    },
    timeoutMs: smokeTimeout(),
    onProgress: progress('export'),
    write: smoke() && process.env.PC_SMOKE_EXPORT_FAULT === 'write-second' ? (files) => writeFilesAtomically(files, failingSecondWrite()) : undefined,
  });
  // between the click and the start of the run the person chooses the file: a second click is refused
  let choosing = false;

  ipcMain.handle(IPC.documentsPreview, async (_e, root: string, id: string): Promise<DocumentPreviewResult> => {
    if (previewer.busy) return { ok: false, reason: 'busy', message: 'Another preview is running: wait for it or cancel it' };
    const started = changes;
    const snap = await snapshot(root, id);
    if (!snap) return { ok: false, reason: 'no_document', message: `There is no document "${id}"` };
    const slot: Slot = {};
    const outcome = await previewer.run({ ...snap, slot });
    if (!outcome.ok || !slot.rendered) return { ok: false, reason: outcome.ok ? 'render_failed' : outcome.reason, message: outcome.ok ? 'Nothing was rendered' : outcome.message };
    // a failed rebuild above returned before this line: the last good preview stays
    const entry = { pdf: new Uint8Array(slot.rendered.pdf), facts: factsOf(slot.rendered), changes: started };
    kept.set(keyOf(root, id), entry);
    return { ok: true, pdf: entry.pdf, ...entry.facts, stale: started !== changes };
  });
  ipcMain.handle(IPC.documentsLast, (_e, root: string, id: string): DocumentPreviewResult | null => {
    const entry = kept.get(keyOf(root, id));
    return entry ? { ok: true, pdf: entry.pdf, ...entry.facts, stale: entry.changes !== changes } : null;
  });

  ipcMain.handle(IPC.documentsExport, async (_e, root: string, id: string, requested?: DocumentFormat): Promise<DocumentExportResult> => {
    const format: DocumentFormat = requested === 'html' ? 'html' : 'pdf';
    if (exporter.busy || choosing) return { ok: false, reason: 'busy', message: 'Another export is running: wait for it or cancel it' };
    choosing = true;
    let target: string | undefined;
    let snap: Snapshot | undefined;
    try {
      snap = await snapshot(root, id);
      if (!snap) return { ok: false, reason: 'no_document', message: `There is no document "${id}"` };
      // the name says "draft" when the check finds a blocker; the layout may find one more, the pages then have the watermark all the same
      const job = buildPrintJob(snap.project, snap.model, snap.document);
      const name = exportFileName({ name: job.name, number: job.number, version: job.version, language: job.language, draft: hasBlockers(job.issues), ext: format });
      if (smoke() && process.env.PC_SMOKE_EXPORT_PATH) target = process.env.PC_SMOKE_EXPORT_PATH;
      else {
        const options: Electron.SaveDialogOptions = { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: format === 'html' ? 'HTML' : 'PDF', extensions: [format] }] };
        const win = host.window();
        const chosen = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
        if (chosen.canceled || !chosen.filePath) return { ok: false, reason: 'no_file', message: 'No file was chosen' };
        target = chosen.filePath;
      }
    } finally {
      choosing = false;
    }
    const slot: Slot = {};
    // the run starts at once: `busy` is true from here to its end
    const running = exporter.run({ ...snap, target, format, slot });
    const outcome = await running;
    if (!outcome.ok || !slot.rendered) return { ok: false, reason: outcome.ok ? 'render_failed' : outcome.reason, message: outcome.ok ? 'Nothing was rendered' : outcome.message };
    return { ok: true, file: outcome.files[0] ?? target, files: outcome.files, ...factsOf(slot.rendered) };
  });

  ipcMain.handle(IPC.documentsCancel, (_e, kind: DocumentProgress['kind']) => (kind === 'preview' ? previewer : exporter).cancel());
}
