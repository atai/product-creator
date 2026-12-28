/**
 * One HTML file (PRODUCTCREATOR-69, spec.document.export R9): the page of the print window as it is after the layout, made into a file that
 * needs nothing else. Styles, fonts (data URLs in the styles), images (data URLs) and drawn diagrams (inline SVG) are in it; there are no
 * scripts, no links to other files and no outside resources, and a policy of the page forbids them as well. The page rules of the print
 * (`@page`, the sizes of the sheets) are in its styles, so printing it gives the layout of the PDF.
 */
export interface HtmlOptions {
  title: string;
  language: string;
}

/** Elements that load or run something */
const DROPPED = 'script, link, base, iframe, frame, object, embed, applet, audio, video, source, track, meta[http-equiv]';
/** What a page of the file may load: data URLs and its own styles, nothing else (no script, no network) */
export const POLICY = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'";

/** Screen only (print has its own pages): grey page column; sheets and text tables scroll sideways instead of spilling */
const SCREEN =
  '@media screen{html{background:#e5e7eb}body{margin:10mm auto;padding:14mm;background:#fff;box-sizing:content-box;overflow-x:auto}section.sheet{overflow-x:auto}main.text{overflow-x:auto}table{max-width:100%}}';

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;');

/** True for a value that points at nothing outside the file: an anchor of the page or a data URL */
const inside = (value: string) => /^\s*(#|data:)/i.test(value);

export function serializeHtml(doc: Document, options: HtmlOptions): string {
  const root = doc.documentElement.cloneNode(true) as HTMLElement;
  const head = root.querySelector('head') as HTMLElement;
  const styles = [...head.querySelectorAll('style')].map((s) => s.textContent ?? '');
  for (const e of root.querySelectorAll(DROPPED)) e.remove();
  for (const e of root.querySelectorAll('*')) {
    for (const attr of [...e.attributes]) {
      const name = attr.name.toLowerCase();
      // no handler, nothing that is loaded or opened from outside the file
      if (name.startsWith('on')) e.removeAttribute(attr.name);
      else if ((name === 'src' || name === 'href' || name === 'xlink:href' || name === 'srcset' || name === 'poster' || name === 'action') && !inside(attr.value)) e.removeAttribute(attr.name);
    }
  }
  const body = root.querySelector('body') as HTMLElement;
  const rootAttrs = [...root.attributes].filter((a) => a.name !== 'lang').map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  const bodyAttrs = [...body.attributes].map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  return [
    '<!DOCTYPE html>',
    `<html lang="${escapeAttr(options.language)}"${rootAttrs}>`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(options.title)}</title>`,
    ...styles.map((css) => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`),
    `<style>${SCREEN}</style>`,
    '</head>',
    `<body${bodyAttrs}>${body.innerHTML}</body>`,
    '</html>',
    '',
  ].join('\n');
}
