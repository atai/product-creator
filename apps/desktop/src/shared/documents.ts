/**
 * Documents in the app (PRODUCTCREATOR-19, spec.document.preview and spec.document.export): what the main process answers to the
 * Documents page. The PDF is rendered by the print window of the main process; the page shows its pages and its readiness.
 */
export interface DocumentIssueView {
  code: string;
  severity: 'blocker' | 'warning';
  target?: string;
  message: string;
}

export interface DocumentSheetView {
  sheet: string;
  count: number;
}

/** Facts about a rendered document that both the preview and the export report */
export interface DocumentFacts {
  /** Check issues and layout issues in one list */
  issues: DocumentIssueView[];
  /** Sheets of the diagrams per size */
  sheets: DocumentSheetView[];
  /** Diagrams that were split to fit their sheet: one entry per part */
  split: { number: number; title: string; index: number; total: number }[];
  /** Pages of the PDF */
  pages: number;
  /** Not ready: every page has the watermark Draft */
  draft: boolean;
}

export type DocumentFailure = 'busy' | 'cancelled' | 'timeout' | 'render_failed' | 'write_failed' | 'no_file' | 'no_document';

/** `stale`: the catalog or the settings changed after the snapshot the preview was built from */
export type DocumentPreviewResult = ({ ok: true; pdf: Uint8Array; stale: boolean } & DocumentFacts) | { ok: false; reason: DocumentFailure; message: string };

/** The outputs of a document: PDF (one file, or one per page size) and one HTML file */
export type DocumentFormat = 'pdf' | 'html';

/** `file`: the first of `files`; files: by_size writes one file per page size */
export type DocumentExportResult = ({ ok: true; file: string; files: string[] } & DocumentFacts) | { ok: false; reason: DocumentFailure; message: string };

/** Progress of a running preview or export */
export interface DocumentProgress {
  kind: 'preview' | 'export';
  /** What the print window is doing: layout, pdf */
  message: string;
}
