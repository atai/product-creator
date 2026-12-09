import { BrowserWindow, session } from 'electron';

/**
 * Smoke check of the HTML file of a document (PC_SMOKE_DOCUMENT, spec.document.export A7): opens the file in a window that records every
 * request and blocks everything but the file and data URLs, and says what the page contains. Then it prints the page to PDF with the page
 * rules of the file, so that the check can compare its page sizes with those of the PDF export.
 */
export interface HtmlOpened {
  /** Every request the window made (the file itself and data URLs are the only ones that are allowed) */
  requests: string[];
  /** Requests that were blocked */
  blocked: string[];
  scripts: number;
  images: { total: number; loaded: number };
  svgs: number;
  /** Links to anchors of the page, and how many of them have a target */
  anchors: { links: number; found: number };
  pdf: Buffer;
}

export async function openExportedHtml(file: string): Promise<HtmlOpened> {
  const ses = session.fromPartition(`pc-smoke-html-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const requests: string[] = [];
  const blocked: string[] = [];
  ses.webRequest.onBeforeRequest((details, callback) => {
    requests.push(details.url.slice(0, 120));
    const allowed = details.url.startsWith('file:') || details.url.startsWith('data:');
    if (!allowed) blocked.push(details.url.slice(0, 120));
    callback({ cancel: !allowed });
  });
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, session: ses, spellcheck: false } });
  try {
    await win.loadFile(file);
    const facts = (await win.webContents.executeJavaScript(`(() => {
      const images = [...document.images];
      const ids = new Set([...document.querySelectorAll('[id]')].map((e) => e.id));
      const links = [...document.querySelectorAll('a[href^="#"]')].map((a) => decodeURIComponent(a.getAttribute('href').slice(1))).filter(Boolean);
      return { scripts: document.scripts.length, images: { total: images.length, loaded: images.filter((i) => i.complete && i.naturalWidth > 0).length }, svgs: document.querySelectorAll('svg').length, anchors: { links: links.length, found: links.filter((id) => ids.has(id)).length } };
    })()`)) as Pick<HtmlOpened, 'scripts' | 'images' | 'svgs' | 'anchors'>;
    const pdf = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
    return { requests, blocked, ...facts, pdf };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}
