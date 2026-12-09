import * as fs from 'fs';
import * as path from 'path';
import { app, BrowserWindow, ipcMain, session, type WebContents } from 'electron';
import type { ProjectModel } from '@pc/core/project/model';
import type { DocumentSettings } from '@pc/core/project/documents';
import { specOutputDir } from '@pc/core/spec/output';
import { buildPrintJob, type PrintJob } from '@pc/core/spec/document/job';
import { hasBlockers, type DocumentIssue } from '@pc/core/spec/document/check';
import type { CatalogModel } from '@pc/core/validation/model';
import type { LayoutFindings, PrintReady } from '../shared/print';
import type { RenderControl } from './documentExport';
import { groupPages, rangesOf, sizeLabels } from './pageGroups';

/**
 * The print window and the PDF (PRODUCTCREATOR-19, spec.document.export R1, R5, C1): a hidden window that is sandboxed, has
 * no Node and has every network request blocked; it gets the job and nothing else. Chromium lays the pages out and prints
 * them (printToPDF with CSS page sizes). Page numbers of the contents come from the PDF of the previous pass (at most three
 * passes); when they do not settle they are left out, with the warning page_numbers_unstable. The window is closed in every
 * case. The app (documents.ts) uses `renderDocument` for the preview and the export. files: by_size (PRODUCTCREATOR-69): the pages of the
 * last pass are printed again by ranges, one file per page size, each page keeping its number of the whole document; one HTML file is the
 * page of the window after its layout (`format: 'html'`), without page numbers.
 */
/** One file of files: by_size */
export interface PdfFile {
  /** What the file name carries: A2, or A2-landscape when the size is on landscape and portrait pages */
  size: string;
  pdf: Buffer;
  /** Its pages, numbered as in the whole document */
  pages: number[];
}

export interface RenderedDocument {
  /** The whole document as one PDF: the preview shows it, files: one writes it */
  pdf: Buffer;
  /** files: by_size: one PDF per page size, in the order the sizes first appear (the whole document keeps its numbers in each) */
  files?: PdfFile[];
  /** format: html: the file */
  html?: string;
  /** Check issues and layout issues: one list */
  issues: DocumentIssue[];
  /** Sheets per size */
  sheets: { sheet: string; count: number }[];
  parts: PrintReady['parts'];
  /** Anchor → page, from the final PDF */
  pageNumbers: Record<string, number>;
  passes: number;
  pages: number;
  watermark: boolean;
  /** The accent used for text: a pale accent is darkened to a contrast of 4.5:1 */
  accent: { color: string; darkened: boolean };
  /** What the layout found in its own pages: tables, broken words, borders, what must stay together, the marks (smoke checks) */
  findings?: LayoutFindings;
}

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' };

/** Images the document names, as data URLs: the window cannot read files */
function imagesOf(project: ProjectModel, job: PrintJob): Record<string, string> {
  const out: Record<string, string> = {};
  let outputDir: string | undefined;
  try {
    outputDir = specOutputDir(project);
  } catch {
    outputDir = undefined;
  }
  const inside = (file: string, dir: string) => file === dir || file.startsWith(dir + path.sep);
  for (const rel of job.images) {
    const clean = rel.replace(/^(\.\.\/)+/, '');
    for (const base of [outputDir, project.root]) {
      if (!base) continue;
      const file = path.resolve(base, clean);
      try {
        const real = fs.realpathSync(file);
        if (!inside(real, fs.realpathSync(base)) || !MIME[path.extname(real).toLowerCase()]) continue;
        out[rel] = `data:${MIME[path.extname(real).toLowerCase()]};base64,${fs.readFileSync(real).toString('base64')}`;
        break;
      } catch {
        /* next base */
      }
    }
  }
  return out;
}

type WindowJob = Omit<PrintJob, 'images'> & { images: Record<string, string> };
const jobs = new Map<number, WindowJob>();
const readies = new Map<number, (r: PrintReady) => void>();
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  ipcMain.handle('print:job', (e) => jobs.get(e.sender.id));
  ipcMain.on('print:ready', (e, result: PrintReady) => readies.get(e.sender.id)?.(result));
}

/**
 * Smoke checks of the failures of an export (smoke-document failures): PC_SMOKE_EXPORT_FAULT, read only when PC_SMOKE_TEST is set.
 * slow: the print waits PC_SMOKE_EXPORT_SLOW_MS (4 s) before it starts, showing progress; hang: it waits without progress until it is
 * stopped; crash: the print window crashes once its page is loaded.
 */
const smokeFault = () => (process.env.PC_SMOKE_TEST ? process.env.PC_SMOKE_EXPORT_FAULT : undefined);
async function waitUnlessStopped(control: RenderControl, ms: number, progress: boolean) {
  for (let waited = 0; waited < ms && !control.stopped; waited += 100) {
    if (progress && waited % 1000 === 0) control.progress('layout');
    await new Promise((r) => setTimeout(r, 100));
  }
  if (control.stopped) throw new Error('stopped');
}

/** Prints one pass; the window is gone when this returns */
async function printPass(job: WindowJob, control: RenderControl, options: { timeoutMs?: number; html?: boolean; split?: boolean } = {}): Promise<{ pdf: Buffer; ready: PrintReady; files?: PdfFile[]; html?: string }> {
  if (control.stopped) throw new Error('stopped');
  wire();
  const ses = session.fromPartition(`pc-print-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const dev = process.env.ELECTRON_RENDERER_URL;
  // every network request is blocked; only the page of the app itself, its data URLs and (in development) its own server load
  ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !(details.url.startsWith('file:') || details.url.startsWith('data:') || details.url.startsWith('devtools:') || (dev && details.url.startsWith(dev))) }));
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 900,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, session: ses, preload: path.join(app.getAppPath(), 'out/preload/print.js'), spellcheck: false },
  });
  const id = win.webContents.id;
  const contents: WebContents = win.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
  jobs.set(id, job);
  let poll: NodeJS.Timeout | undefined;
  try {
    const fault = smokeFault();
    if (fault === 'slow') await waitUnlessStopped(control, Number(process.env.PC_SMOKE_EXPORT_SLOW_MS || 4000), true);
    if (fault === 'hang') await waitUnlessStopped(control, 600_000, false);
    const ready = new Promise<PrintReady>((resolve, reject) => {
      readies.set(id, resolve);
      // a cancelled or timed out export does not wait for the page: the window is closed at once
      poll = setInterval(() => {
        if (control.stopped) reject(new Error('stopped'));
      }, 200);
      contents.once('render-process-gone', (_e, details) => reject(new Error(`the print window crashed (${details.reason})`)));
      win.once('closed', () => reject(new Error('the print window was closed')));
      setTimeout(() => reject(new Error('the print window did not get ready')), options.timeoutMs ?? 110_000).unref?.();
    });
    ready.catch(() => undefined);
    control.progress('layout');
    if (dev) await win.loadURL(`${dev}/print.html`);
    else await win.loadFile(path.join(app.getAppPath(), 'out/renderer/print.html'));
    if (fault === 'crash') contents.forcefullyCrashRenderer();
    const result = await ready;
    if (control.stopped) throw new Error('stopped');
    if (options.html) {
      control.progress('html');
      const html = (await contents.executeJavaScript('window.pcHtml ? window.pcHtml() : ""')) as string;
      if (!html) throw new Error('the page could not be made into an HTML file');
      return { pdf: Buffer.alloc(0), ready: result, html };
    }
    control.progress('pdf');
    const print = (pageRanges?: string) => contents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true, generateDocumentOutline: true, ...(pageRanges ? { pageRanges } : {}) });
    const pdf = await print();
    if (job.diagrams.files !== 'by_size' || !options.split) return { pdf, ready: result };
    // one file per page size: the pages that are of one size, by ranges; Chromium numbers them as the whole document
    const groups = groupPages((await readPageNumbers(pdf)).sizes);
    const labels = sizeLabels(groups);
    const files: PdfFile[] = [];
    for (const [i, g] of groups.entries()) {
      if (control.stopped) throw new Error('stopped');
      files.push({ size: labels[i], pdf: groups.length === 1 ? pdf : await print(rangesOf(g.pages)), pages: g.pages });
    }
    return { pdf, ready: result, files };
  } finally {
    clearInterval(poll);
    jobs.delete(id);
    readies.delete(id);
    if (!win.isDestroyed()) win.destroy();
  }
}

/** Anchor → page number of a PDF: the named destinations of its links */
export async function readPageNumbers(pdf: Buffer): Promise<{ pages: number; numbers: Record<string, number>; sizes: { widthMm: number; heightMm: number }[] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(pdf), useSystemFonts: true });
  const doc = await task.promise;
  try {
    const raw = (await doc.getDestinations()) as unknown;
    const dests: Record<string, unknown[]> = raw instanceof Map ? Object.fromEntries(raw as Map<string, unknown[]>) : (raw as Record<string, unknown[]>);
    const numbers: Record<string, number> = {};
    for (const [name, dest] of Object.entries(dests)) {
      const ref = dest?.[0];
      if (ref && typeof ref === 'object') numbers[name] = (await doc.getPageIndex(ref as never)) + 1;
    }
    const sizes: { widthMm: number; heightMm: number }[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const [x0, y0, x1, y1] = (await doc.getPage(n)).view;
      sizes.push({ widthMm: ((x1 - x0) / 72) * 25.4, heightMm: ((y1 - y0) / 72) * 25.4 });
    }
    return { pages: doc.numPages, numbers, sizes };
  } finally {
    await task.destroy();
  }
}

export interface RenderRequest {
  project: ProjectModel;
  model: CatalogModel;
  document: DocumentSettings;
  /** Smoke checks: fields of the job replaced after it is built (content and settings; never sizes) */
  patch?: (job: PrintJob) => PrintJob;
  /** Smoke checks: pretend the numbering never settles */
  forceUnstable?: boolean;
  /** pdf (default; one file per page size when the document says files: by_size) or html: one file that works offline, with no page numbers */
  format?: 'pdf' | 'html';
  /** The export wants one file per page size where the document says files: by_size (the preview shows the whole document and does not) */
  split?: boolean;
}

/**
 * Renders a document to PDF from a snapshot of the catalog and the settings. Blockers (from the check or from the layout)
 * give every page the watermark "Draft": when the layout finds one the page is printed again with it.
 */
export async function renderDocument(request: RenderRequest, control: RenderControl): Promise<RenderedDocument> {
  let job = buildPrintJob(request.project, request.model, request.document);
  if (request.patch) job = request.patch(job);
  const images = imagesOf(request.project, job);
  if (request.format === 'html') return renderHtml(job, images, control);
  let numbers: Record<string, number> | undefined;
  let watermark = job.watermark;
  let last: { pdf: Buffer; ready: PrintReady; files?: PdfFile[] } | undefined;
  let passes = 0;
  let unstable = false;
  let pages = 0;
  for (let pass = 1; pass <= 4; pass++) {
    passes = pass;
    last = await printPass({ ...job, watermark, images, ...(numbers && !unstable ? { pageNumbers: numbers } : {}) }, control, { split: request.split });
    const layoutBlocker = last.ready.issues.some((i) => i.severity === 'blocker');
    const read = await readPageNumbers(last.pdf);
    pages = read.pages;
    if (layoutBlocker && !watermark) {
      watermark = true;
      numbers = read.numbers;
      continue;
    }
    if (request.forceUnstable) {
      // the numbers never settle: a number that changes with every pass
      if (pass >= 3) {
        unstable = true;
        last = await printPass({ ...job, watermark, images }, control, { split: request.split });
        pages = (await readPageNumbers(last.pdf)).pages;
        break;
      }
      numbers = Object.fromEntries(Object.entries(read.numbers).map(([k, v]) => [k, v + pass]));
      continue;
    }
    if (numbers && JSON.stringify(numbers) === JSON.stringify(read.numbers)) break;
    numbers = read.numbers;
    if (pass === 4) {
      unstable = true;
      last = await printPass({ ...job, watermark, images }, control, { split: request.split });
      pages = (await readPageNumbers(last.pdf)).pages;
    }
  }
  if (!last) throw new Error('nothing was printed');
  const final = await readPageNumbers(last.pdf);
  const layoutIssues: DocumentIssue[] = last.ready.issues.map((i) => ({ code: i.code, severity: i.severity, ...(i.target ? { target: i.target } : {}), message: i.message }));
  const issues = [...job.issues, ...layoutIssues];
  if (unstable) issues.push({ code: 'page_numbers_unstable', severity: 'warning', message: 'The page numbers did not settle in three passes: they are left out of the contents' });
  return { pdf: last.pdf, ...(last.files ? { files: last.files } : {}), issues, sheets: last.ready.sheets, parts: last.ready.parts, pageNumbers: final.numbers, passes, pages, watermark: watermark || hasBlockers(issues), accent: last.ready.accent, ...(last.ready.findings ? { findings: last.ready.findings } : {}) };
}

/**
 * The HTML file: the page of the window after its layout. It has no page numbers (the contents lines and the references have none) and
 * one file whatever files says; the window is laid out once, and once more with the watermark when the layout finds a blocker.
 */
async function renderHtml(source: PrintJob, images: Record<string, string>, control: RenderControl): Promise<RenderedDocument> {
  const job: PrintJob = { ...source, diagrams: { ...source.diagrams, files: 'one' } };
  let watermark = job.watermark;
  let last = await printPass({ ...job, watermark, images }, control, { html: true });
  if (last.ready.issues.some((i) => i.severity === 'blocker') && !watermark) {
    watermark = true;
    last = await printPass({ ...job, watermark, images }, control, { html: true });
  }
  const layoutIssues: DocumentIssue[] = last.ready.issues.map((i) => ({ code: i.code, severity: i.severity, ...(i.target ? { target: i.target } : {}), message: i.message }));
  const issues = [...job.issues, ...layoutIssues];
  return { pdf: last.pdf, html: last.html, issues, sheets: last.ready.sheets, parts: last.ready.parts, pageNumbers: {}, passes: watermark === source.watermark ? 1 : 2, pages: 0, watermark: watermark || hasBlockers(issues), accent: last.ready.accent, ...(last.ready.findings ? { findings: last.ready.findings } : {}) };
}
