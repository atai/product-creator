import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { t } from '@/i18n';
import type { DocumentFacts, DocumentIssueView } from '../../../shared/documents';
import { sizeName } from '../../../shared/pageSize';

/**
 * A document tab of the Documents page (PRODUCTCREATOR-19, spec.document.preview and spec.document.export): the pages of the PDF as
 * it will be exported, its readiness, its issues, its sheets and the button Export PDF. The PDF comes from the print window of the main
 * process, so the pages are the ones of the export. After a change of the catalog or the settings the preview is marked out of date and
 * is rebuilt on request; a failed rebuild keeps the last preview with the error.
 */
interface Built extends DocumentFacts {
  pdf: Uint8Array;
  /** The catalog or the settings changed after the snapshot it was built from */
  stale: boolean;
}

// The main process keeps the last preview of every document and counts the writes since (the window reloads itself when the projects
// change, so the page cannot): a tab asks for it when it opens. The settings tab tells the open previews that the settings changed.
const listeners = new Set<() => void>();
export function markDocumentsChanged() {
  listeners.forEach((l) => l());
}

let pdfjs: Promise<typeof import('pdfjs-dist')> | null = null;
/** pdf.js with its worker in the page: the Content-Security-Policy of the app loads no worker file */
function loadPdfjs() {
  pdfjs ??= import('pdfjs-dist/build/pdf.worker.mjs').then((worker) => {
    Object.assign(globalThis, { pdfjsWorker: worker });
    return import('pdfjs-dist');
  });
  return pdfjs;
}

interface PageInfo {
  widthPt: number;
  heightPt: number;
}

function PdfPage({ doc, number, info }: { doc: PDFDocumentProxy; number: number; info: PageInfo }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const size = sizeName((info.widthPt * 25.4) / 72, (info.heightPt * 25.4) / 72);
  useEffect(() => {
    const el = box.current;
    if (!el || drawn) return;
    let cancelled = false;
    // a page is drawn when it comes near the screen
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || cancelled) return;
        observer.disconnect();
        void doc.getPage(number).then(async (page) => {
          const target = canvas.current;
          if (!target || cancelled) return;
          const scale = Math.max(0.2, (el.clientWidth * (window.devicePixelRatio || 1)) / info.widthPt);
          const viewport = page.getViewport({ scale });
          target.width = Math.ceil(viewport.width);
          target.height = Math.ceil(viewport.height);
          const ctx = target.getContext('2d');
          if (!ctx) return;
          await page.render({ canvasContext: ctx, canvas: target, viewport }).promise;
          if (!cancelled) setDrawn(true);
        });
      },
      { rootMargin: '800px' }
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [doc, number, info.widthPt, drawn]);
  return (
    <figure className="mb-4" data-testid="doc-page" data-number={number} data-size={size} data-drawn={drawn ? '1' : '0'}>
      <div ref={box} className="w-full border border-border bg-white shadow-sm" style={{ aspectRatio: `${info.widthPt} / ${info.heightPt}` }}>
        <canvas ref={canvas} className="block h-full w-full" role="img" aria-label={t('docPreview.pageAlt', { number })} />
      </div>
      <figcaption className="mt-1 text-xs text-meta">
        {number} · {size}
      </figcaption>
    </figure>
  );
}

function PdfPages({ pdf }: { pdf: Uint8Array }) {
  const [state, setState] = useState<{ doc: PDFDocumentProxy; pages: PageInfo[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | undefined;
    void loadPdfjs().then(async (lib) => {
      // pdf.js takes the bytes over: it gets a copy, the preview keeps its own
      task = lib.getDocument({ data: pdf.slice() });
      const doc = await task.promise;
      if (cancelled) return void task.destroy();
      const pages: PageInfo[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const [x0, y0, x1, y1] = (await doc.getPage(n)).view;
        pages.push({ widthPt: x1 - x0, heightPt: y1 - y0 });
      }
      if (!cancelled) setState({ doc, pages });
    });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [pdf]);
  if (!state) return <div className="text-sm text-meta">{t('docPreview.working')}</div>;
  return (
    <div data-testid="doc-pages" data-count={state.pages.length}>
      {state.pages.map((info, i) => (
        <PdfPage key={i} doc={state.doc} number={i + 1} info={info} />
      ))}
    </div>
  );
}

const byBlocker = (a: DocumentIssueView, b: DocumentIssueView) => Number(b.severity === 'blocker') - Number(a.severity === 'blocker');

export default function DocumentPreview({ root, document }: { root: string; document: { id: string; name: string } }) {
  const [built, setBuilt] = useState<Built | null>(null);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState('');
  const [building, setBuilding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [step, setStep] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const requested = useRef(false);

  useEffect(() => {
    const changed = () => setBuilt((b) => (b ? { ...b, stale: true } : b));
    listeners.add(changed);
    return () => void listeners.delete(changed);
  }, []);
  useEffect(() => window.pc.onDocumentProgress((p) => p.message && setStep(p.message)), []);

  const build = useCallback(async () => {
    setBuilding(true);
    setError('');
    setStep('layout');
    const result = await window.pc.documents.preview(root, document.id);
    setBuilding(false);
    if (result.ok) setBuilt(result);
    else if (result.reason !== 'cancelled') setError(result.message);
  }, [root, document.id]);

  // a document that has a preview shows it again (out of date or not); the first time its tab is opened the preview is built
  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    void window.pc.documents.last(root, document.id).then((last) => {
      if (last?.ok) setBuilt(last);
      else void build();
      setAsked(true);
    });
  }, [root, document.id, build]);

  const exportFile = async (format: 'pdf' | 'html') => {
    setExporting(true);
    setNote(null);
    setStep('layout');
    const result = await window.pc.documents.export(root, document.id, format);
    setExporting(false);
    if (result.ok) setNote({ ok: true, text: t('docPreview.exported', { file: result.files.join(', ') }) });
    else if (result.reason !== 'no_file' && result.reason !== 'cancelled') setNote({ ok: false, text: t('docPreview.exportFailed', { message: result.message }) });
  };

  const stale = built?.stale === true;
  const issues = built ? [...built.issues].sort(byBlocker) : [];
  const diagramIssues = issues.filter((i) => i.code.startsWith('diagram_'));
  const btn = 'px-3 py-2 rounded text-sm';
  return (
    <div data-testid="doc-document" data-document={document.id} data-asked={asked ? '1' : '0'}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" data-testid="doc-export" onClick={() => void exportFile('pdf')} disabled={exporting} className={`${btn} bg-accent text-on hover:bg-accent-hover disabled:bg-surface-disabled`}>
          {t('docPreview.exportPdf')}
        </button>
        <button type="button" data-testid="doc-export-html" onClick={() => void exportFile('html')} disabled={exporting} className={`${btn} bg-surface-strong text-fg-2 hover:bg-surface-stronger disabled:bg-surface-disabled`}>
          {t('docPreview.exportHtml')}
        </button>
        <button type="button" data-testid="doc-rebuild" onClick={() => void build()} disabled={building} className={`${btn} bg-surface-strong text-fg-2 hover:bg-surface-stronger disabled:bg-surface-disabled`}>
          {built ? t('docPreview.rebuild') : t('docPreview.build')}
        </button>
        {(building || exporting) && (
          <>
            <span className="text-sm text-meta" data-testid="doc-progress">
              {step === 'pdf' ? t('docPreview.step.pdf') : step === 'html' ? t('docPreview.step.html') : t('docPreview.step.layout')}
            </span>
            <button type="button" data-testid="doc-cancel" onClick={() => void window.pc.documents.cancel(exporting ? 'export' : 'preview')} className={`${btn} bg-surface-strong text-fg-2 hover:bg-surface-stronger`}>
              {t('docPreview.cancel')}
            </button>
          </>
        )}
      </div>
      {note && (
        <div data-testid="doc-note" className={`mb-4 rounded px-4 py-2 text-sm ${note.ok ? 'bg-success-muted text-success-fg' : 'bg-danger-soft text-danger-fg-strong'}`}>
          {note.text}
        </div>
      )}
      {stale && (
        <div data-testid="doc-stale" className="mb-4 rounded bg-warn-soft px-4 py-2 text-sm text-warn-fg">
          {t('docPreview.stale')}
        </div>
      )}
      {error && (
        <div data-testid="doc-error" className="mb-4 rounded bg-danger-soft px-4 py-2 text-sm text-danger-fg-strong">
          {t(built ? 'docPreview.failedKept' : 'docPreview.failed', { message: error })}
        </div>
      )}
      {built ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3 text-sm" data-testid="doc-facts">
            <span data-testid="doc-readiness" data-ready={built.draft ? '0' : '1'} className={`rounded px-2 py-1 ${built.draft ? 'bg-warn-soft text-warn-fg' : 'bg-success-muted text-success-fg'}`}>
              {built.draft ? t('docPreview.draft') : t('docPreview.ready')}
            </span>
            <span className="text-meta">{t('docPreview.pages', { count: built.pages })}</span>
          </div>
          <div className="mb-4 grid gap-4 sm:grid-cols-2">
            <section data-testid="doc-issues">
              <h2 className="mb-1 text-lg font-semibold">{t('docPreview.issues')}</h2>
              {issues.length === 0 ? (
                <p className="text-sm text-meta">{t('docPreview.noIssues')}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {issues.map((i, n) => (
                    <li key={n} data-severity={i.severity} data-code={i.code} className={i.severity === 'blocker' ? 'text-danger-fg-strong' : 'text-warn-fg'}>
                      <code>{i.code}</code> ({i.severity === 'blocker' ? t('docPreview.blocker') : t('docPreview.warning')}): {i.message}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section data-testid="doc-sheets">
              <h2 className="mb-1 text-lg font-semibold">{t('docPreview.sheets')}</h2>
              {built.sheets.length === 0 ? (
                <p className="text-sm text-meta">{t('docPreview.noSheets')}</p>
              ) : (
                <ul className="text-sm">
                  {built.sheets.map((s) => (
                    <li key={s.sheet} data-sheet={s.sheet}>
                      {t('docPreview.sheet', { count: s.count, sheet: s.sheet })}
                    </li>
                  ))}
                </ul>
              )}
              {(built.split.length > 0 || diagramIssues.length > 0) && (
                <div className="mt-3" data-testid="doc-diagram-notes">
                  <h3 className="font-medium">{t('docPreview.diagramIssues')}</h3>
                  <ul className="text-sm">
                    {built.split.map((p) => (
                      <li key={p.number}>
                        {p.number}: {p.title} ({p.index}/{p.total})
                      </li>
                    ))}
                    {diagramIssues.map((i, n) => (
                      <li key={`i${n}`}>
                        <code>{i.code}</code>: {i.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
          <PdfPages pdf={built.pdf} />
        </>
      ) : (
        building && <div className="text-sm text-meta">{t('docPreview.working')}</div>
      )}
    </div>
  );
}
