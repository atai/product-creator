/**
 * Reads a PDF the way the smoke checks of documents need it (PRODUCTCREATOR-19): page sizes in mm, the text of each page with the
 * position of every item (to find overflow, overlap and a heading left alone), the link annotations with their targets (page of a
 * named destination, or an address), the named destinations and the outline.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(desktopDir, 'package.json'));
const PT_TO_MM = 25.4 / 72;

export async function inspectPdf(file) {
  const pdfjs = await import(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: true });
  const doc = await task.promise;
  const raw = await doc.getDestinations();
  const destinations = raw instanceof Map ? Object.fromEntries(raw) : raw;
  const pageOfDest = async (name) => {
    const d = destinations[name];
    return d && typeof d[0] === 'object' ? (await doc.getPageIndex(d[0])) + 1 : undefined;
  };
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const [x0, y0, x1, y1] = page.view;
    const content = await page.getTextContent();
    const items = content.items
      .filter((i) => i.str && i.str.trim())
      .map((i) => ({ str: i.str, x: i.transform[4] * PT_TO_MM, y: (y1 - i.transform[5]) * PT_TO_MM, w: i.width * PT_TO_MM, h: i.height * PT_TO_MM, size: Math.abs(i.transform[3]) }));
    const annotations = await page.getAnnotations();
    const links = [];
    for (const a of annotations) {
      if (a.subtype !== 'Link') continue;
      let target;
      if (a.url) target = { url: a.url };
      else if (typeof a.dest === 'string') target = { name: a.dest, page: await pageOfDest(a.dest) };
      else if (Array.isArray(a.dest)) target = { page: typeof a.dest[0] === 'object' ? (await doc.getPageIndex(a.dest[0])) + 1 : a.dest[0] + 1 };
      links.push({ rect: a.rect, target });
    }
    // images: the unit square of every image operator, through the current transformation
    const ops = await page.getOperatorList();
    const images = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const mul = (m, t) => [m[0] * t[0] + m[1] * t[2], m[0] * t[1] + m[1] * t[3], m[2] * t[0] + m[3] * t[2], m[2] * t[1] + m[3] * t[3], m[4] * t[0] + m[5] * t[2] + t[4], m[4] * t[1] + m[5] * t[3] + t[5]];
    ops.fnArray.forEach((fn, k) => {
      const a = ops.argsArray[k];
      if (fn === pdfjs.OPS.save) stack.push(ctm);
      else if (fn === pdfjs.OPS.restore) ctm = stack.pop() ?? ctm;
      else if (fn === pdfjs.OPS.transform) ctm = mul(a, ctm);
      else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) images.push({ widthMm: Math.hypot(ctm[0], ctm[1]) * PT_TO_MM, heightMm: Math.hypot(ctm[2], ctm[3]) * PT_TO_MM });
    });
    pages.push({ number: n, images, widthMm: (x1 - x0) * PT_TO_MM, heightMm: (y1 - y0) * PT_TO_MM, items, links, text: items.map((i) => i.str).join(' ') });
  }
  const outline = await doc.getOutline();
  const numbers = {};
  for (const name of Object.keys(destinations)) numbers[name] = await pageOfDest(name);
  const result = { pageCount: doc.numPages, pages, destinations: numbers, outline: outline ?? [] };
  await task.destroy();
  return result;
}

/** Page size name from millimetres (portrait or landscape) */
export function sizeName(widthMm, heightMm) {
  const sizes = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], Letter: [215.9, 279.4], Tabloid: [279.4, 431.8], 'ANSI C': [431.8, 558.8], 'ANSI D': [558.8, 863.6] };
  const [a, b] = [Math.min(widthMm, heightMm), Math.max(widthMm, heightMm)];
  for (const [name, [w, h]] of Object.entries(sizes)) if (Math.abs(a - w) < 1.5 && Math.abs(b - h) < 1.5) return `${name} ${widthMm > heightMm ? 'landscape' : 'portrait'}`;
  return `${widthMm.toFixed(0)}x${heightMm.toFixed(0)}`;
}
