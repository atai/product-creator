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
/** The colour of the lines of boxes and tables (--line in print.css) and the thickest line: one pixel is 0.75 pt */
const BORDER_COLOR = '#d1d5db';
const BORDER_MAX_PT = 1.2;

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
      .map((i) => ({ str: i.str, x: i.transform[4] * PT_TO_MM, y: (y1 - i.transform[5]) * PT_TO_MM, w: i.width * PT_TO_MM, h: i.height * PT_TO_MM, size: Math.abs(i.transform[3]), matrix: i.transform, widthPt: i.width }));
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
    // the lines of boxes and tables: thin rectangles in the border colour, filled or (four sides at once) stroked, in pt from the top left
    const lines = [];
    let fillColor = '';
    let strokeColor = '';
    const mul = (m, t) => [m[0] * t[0] + m[1] * t[2], m[0] * t[1] + m[1] * t[3], m[2] * t[0] + m[3] * t[2], m[2] * t[1] + m[3] * t[3], m[4] * t[0] + m[5] * t[2] + t[4], m[4] * t[1] + m[5] * t[3] + t[5]];
    const addRect = (rx0, ry0, rx1, ry1) => {
      const pts = [[rx0, ry0], [rx1, ry1]].map(([px, py]) => [ctm[0] * px + ctm[2] * py + ctm[4] - x0, y1 - (ctm[1] * px + ctm[3] * py + ctm[5])]);
      const r = { x0: Math.min(pts[0][0], pts[1][0]), x1: Math.max(pts[0][0], pts[1][0]), y0: Math.min(pts[0][1], pts[1][1]), y1: Math.max(pts[0][1], pts[1][1]) };
      if (Math.min(r.x1 - r.x0, r.y1 - r.y0) <= BORDER_MAX_PT && Math.max(r.x1 - r.x0, r.y1 - r.y0) >= 1.5) lines.push(r);
    };
    ops.fnArray.forEach((fn, k) => {
      const a = ops.argsArray[k];
      if (fn === pdfjs.OPS.save) stack.push([ctm, fillColor, strokeColor]);
      else if (fn === pdfjs.OPS.restore) [ctm, fillColor, strokeColor] = stack.pop() ?? [ctm, fillColor, strokeColor];
      else if (fn === pdfjs.OPS.transform) ctm = mul(a, ctm);
      else if (fn === pdfjs.OPS.setFillRGBColor) fillColor = a[0];
      else if (fn === pdfjs.OPS.setStrokeRGBColor) strokeColor = a[0];
      else if (fn === pdfjs.OPS.constructPath && a[2]) {
        const [bx0, by0, bx1, by1] = [a[2][0], a[2][1], a[2][2], a[2][3]];
        if (a[0] === pdfjs.OPS.fill && fillColor === BORDER_COLOR) addRect(bx0, by0, bx1, by1);
        // a stroked rectangle with the width of one pixel: its four sides
        else if (a[0] === pdfjs.OPS.stroke && strokeColor === BORDER_COLOR) {
          const s = 0.5;
          addRect(bx0 - s, by0 - s, bx1 + s, by0 + s); addRect(bx0 - s, by1 - s, bx1 + s, by1 + s);
          addRect(bx0 - s, by0 - s, bx0 + s, by1 + s); addRect(bx1 - s, by0 - s, bx1 + s, by1 + s);
        }
      }
      else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) images.push({ widthMm: Math.hypot(ctm[0], ctm[1]) * PT_TO_MM, heightMm: Math.hypot(ctm[2], ctm[3]) * PT_TO_MM, xMm: (ctm[4] - x0) * PT_TO_MM, yMm: (y1 - (ctm[5] + Math.hypot(ctm[2], ctm[3]))) * PT_TO_MM });
    });
    // the tags of the page (the structure tree of a tagged PDF): the roles of its nodes, e.g. H1, P, Link, Table
    const roles = [];
    const tree = await page.getStructTree();
    const walkTree = (node) => {
      if (!node) return;
      if (node.role) roles.push(node.role);
      for (const child of node.children ?? []) walkTree(child);
    };
    walkTree(tree);
    pages.push({ number: n, roles, images, lines, widthMm: (x1 - x0) * PT_TO_MM, heightMm: (y1 - y0) * PT_TO_MM, items, links, text: items.map((i) => i.str).join(' ') });
  }
  const outline = await doc.getOutline();
  const numbers = {};
  for (const name of Object.keys(destinations)) numbers[name] = await pageOfDest(name);
  const result = { pageCount: doc.numPages, pages, destinations: numbers, outline: outline ?? [] };
  await task.destroy();
  return result;
}

/**
 * Renders pages of a PDF to pixels with pdfjs and the canvas module pdfjs itself uses in Node (an optional dependency of pdfjs-dist,
 * not one of ours). Returns `{ count, page(n, scale) -> { w, h, data (RGBA) }, close() }`.
 */
export async function openRenderer(file) {
  const pdfjs = await import(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const canvasModule = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas');
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: true });
  const doc = await task.promise;
  return {
    count: doc.numPages,
    async page(n, scale = 2) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const canvas = canvasModule.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      return { w: canvas.width, h: canvas.height, scale, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
    },
    close: () => task.destroy(),
  };
}

/**
 * Borders in rendered pixels: the light grey lines of boxes and tables. A horizontal line that has a vertical border at one end but
 * none at the other is a cut border (the printed area clipped it). Returns the places, in px of the image.
 */
export function cutBorders(img, edges) {
  const { w, h, data } = img;
  const grey = (i) => {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return r >= 185 && r <= 240 && Math.max(r, g, b) - Math.min(r, g, b) <= 12;
  };
  const minV = 12 * img.scale;
  const minH = 30 * img.scale;
  const vertical = [];
  for (let x = 0; x < w; x++) {
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const on = y < h && grey((y * w + x) * 4);
      if (on && start < 0) start = y;
      if (!on && start >= 0) {
        if (y - start >= minV) vertical.push({ x, y0: start, y1: y });
        start = -1;
      }
    }
  }
  const near = (x, y) => vertical.some((v) => Math.abs(v.x - x) <= 3 && y >= v.y0 - 3 && y <= v.y1 + 3);
  const cuts = [];
  for (let y = 0; y < h; y++) {
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && grey((y * w + x) * 4);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= minH) {
          const left = near(start, y);
          const right = near(x - 1, y);
          // a border is cut where the line runs to the edge of the printed area and has no vertical border there
          // (a rule under a heading has no vertical border at either end: it is not a box)
          const atRight = edges && left && x - 1 >= edges.right - 3 && !right;
          const atLeft = edges && right && start <= edges.left + 3 && !left;
          if (atRight || atLeft) cuts.push({ y, x0: start, x1: x - 1, missing: atRight ? 'right' : 'left' });
        }
        start = -1;
      }
    }
  }
  // lines of one table come in many rows: report each place once
  return cuts.filter((c, i) => i === 0 || Math.abs(c.y - cuts[i - 1].y) > 3 || c.x1 !== cuts[i - 1].x1);
}

/**
 * The lines of boxes and tables of one page (`page.lines`, the exact rectangles the PDF draws, in pt) against each other: every line must be
 * there once, on all four sides, also at a break.
 *  - `double`: two lines of one direction lie side by side and together are thicker than one line (the bottom of a cell and the top of the cell
 *    under it, both drawn);
 *  - `open`: a vertical line ends where no horizontal one meets it (a top or bottom line is missing), or a horizontal one that meets a vertical
 *    line at one end has none at the other (a side is cut). A horizontal line with a vertical one at neither end is a rule under a heading.
 * Lines inside `skip` (the boxes `{ x0, y0, x1, y1 }` in pt of images and diagrams) are left out. Returns `{ double, open }` with places
 * `{ x, y, ... }` in pt. It cannot see a line that is missing in the middle of a row between two others that are there.
 */
export function borderFindings(lines, skip = []) {
  const T = 1.2;
  const inside = (l) => skip.some((s) => l.x1 >= s.x0 - 1 && l.x0 <= s.x1 + 1 && l.y1 >= s.y0 - 1 && l.y0 <= s.y1 + 1);
  const all = lines.filter((l) => !inside(l));
  const horizontal = all.filter((l) => l.x1 - l.x0 > l.y1 - l.y0);
  const vertical = all.filter((l) => l.x1 - l.x0 <= l.y1 - l.y0);
  const double = [];
  const open = [];
  const twice = (list, across, along) => {
    const sorted = [...list].sort((p, q) => p[across[0]] - q[across[0]]);
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length; j++) {
      const p = sorted[i], q = sorted[j];
      if (q[across[0]] > p[across[1]] + 0.2) break;
      const same = Math.abs(p[across[0]] - q[across[0]]) < 0.2 && Math.abs(p[across[1]] - q[across[1]]) < 0.2;
      const overlap = Math.min(p[along[1]], q[along[1]]) - Math.max(p[along[0]], q[along[0]]);
      if (!same && overlap >= 3) double.push({ x: Math.max(p.x0, q.x0), y: Math.max(p.y0, q.y0), direction: across[0] === 'y0' ? 'horizontal' : 'vertical' });
    }
  };
  twice(horizontal, ['y0', 'y1'], ['x0', 'x1']);
  twice(vertical, ['x0', 'x1'], ['y0', 'y1']);
  const meetsVertical = (x, y) => vertical.some((v) => x >= v.x0 - T && x <= v.x1 + T && y >= v.y0 - T && y <= v.y1 + T);
  const meetsHorizontal = (x, y) => horizontal.some((h) => y >= h.y0 - T && y <= h.y1 + T && x >= h.x0 - T && x <= h.x1 + T);
  for (const v of vertical) {
    const x = (v.x0 + v.x1) / 2;
    if (!meetsHorizontal(x, v.y0)) open.push({ x, y: v.y0, side: 'top' });
    if (!meetsHorizontal(x, v.y1)) open.push({ x, y: v.y1, side: 'bottom' });
  }
  for (const h of horizontal) {
    const y = (h.y0 + h.y1) / 2;
    const left = meetsVertical(h.x0, y);
    const right = meetsVertical(h.x1, y);
    if (left && !right) open.push({ x: h.x1, y, side: 'right' });
    if (right && !left) open.push({ x: h.x0, y, side: 'left' });
  }
  // one place, once: the lines of a table come in many pieces
  const once = (list) => list.filter((c, i) => !list.slice(0, i).some((d) => Math.abs(d.x - c.x) < 3 && Math.abs(d.y - c.y) < 3 && d.side === c.side && d.direction === c.direction));
  return { double: once(double), open: once(open) };
}

/**
 * The parts of tables in one column of one page, top to bottom: `{ t: 'H' }` is the header of a table, `{ t: 'R', k }` the first cell of a row of
 * the table `k`. A table that starts or goes on in the column has its header once, above its first row here: a part with no header (the table
 * goes on after a break without it) and a header again in the middle of a table (no break between the rows) are found, and a header with no row.
 * Returns the problems as texts.
 */
export function tablePartProblems(tokens) {
  const problems = [];
  let lastRow;
  tokens.forEach((token, i) => {
    if (token.t === 'H') {
      const next = tokens[i + 1];
      if (!next || next.t === 'H') problems.push('a header with no row under it');
      else if (lastRow !== undefined && next.k === lastRow) problems.push(`the header of table ${next.k} again in the middle of it`);
      return;
    }
    if (i === 0) problems.push(`rows of table ${token.k} with no header above them`);
    else if (tokens[i - 1].t === 'R' && tokens[i - 1].k !== token.k) problems.push(`table ${token.k} starts without a header`);
    lastRow = token.k;
  });
  return problems;
}

/**
 * The watermark in rendered pixels: the pale red of the mark (14% of a dark red on white). `box` is where it is as a share of the
 * page, `blobs` how many separate places it has and `double` how much of it is darker where two marks lie on each other.
 * `over` counts tinted pixels inside the given boxes (images) in px: a mark behind an image leaves none.
 */
export function watermarkPixels(img, boxes = []) {
  const { w, h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, single = 0, double = 0;
  const cell = 40;
  const cells = new Set();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (Math.abs(g - b) > 6) continue;
      const one = r >= 238 && r <= 252 && g >= 212 && g <= 236 && r - g >= 8;
      const two = r >= 226 && r < 238 && g >= 180 && g <= 208 && r - g >= 20;
      if (!one && !two) continue;
      if (one) single++;
      else double++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      cells.add(`${Math.floor(x / cell)},${Math.floor(y / cell)}`);
    }
  }
  // places: connected groups of cells
  const seen = new Set();
  let blobs = 0;
  for (const c of cells) {
    if (seen.has(c)) continue;
    blobs++;
    const stack = [c];
    seen.add(c);
    while (stack.length) {
      const [cx, cy] = stack.pop().split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const k = `${cx + dx},${cy + dy}`;
        if (cells.has(k) && !seen.has(k)) { seen.add(k); stack.push(k); }
      }
    }
  }
  // over images (grey ramps): a pixel tinted red where the image is grey
  const over = boxes.map((bx) => {
    let n = 0;
    for (let y = Math.max(0, Math.floor(bx.y0)); y < Math.min(h, Math.ceil(bx.y1)); y += 2) for (let x = Math.max(0, Math.floor(bx.x0)); x < Math.min(w, Math.ceil(bx.x1)); x += 2) {
      const i = (y * w + x) * 4;
      if (data[i] - data[i + 1] >= 6 && Math.abs(data[i + 1] - data[i + 2]) <= 3) n++;
    }
    return n;
  });
  const box = x1 < 0 ? null : { cx: (x0 + x1) / 2 / w, cy: (y0 + y1) / 2 / h, w: (x1 - x0) / w, h: (y1 - y0) / h, left: x0 / w, right: (x1 + 1) / w, top: y0 / h, bottom: (y1 + 1) / h };
  return { box, blobs, single, double, over };
}

/** Page size name from millimetres (portrait or landscape) */
export function sizeName(widthMm, heightMm) {
  const sizes = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], Letter: [215.9, 279.4], Tabloid: [279.4, 431.8], 'ANSI C': [431.8, 558.8], 'ANSI D': [558.8, 863.6] };
  const [a, b] = [Math.min(widthMm, heightMm), Math.max(widthMm, heightMm)];
  for (const [name, [w, h]] of Object.entries(sizes)) if (Math.abs(a - w) < 1.5 && Math.abs(b - h) < 1.5) return `${name} ${widthMm > heightMm ? 'landscape' : 'portrait'}`;
  return `${widthMm.toFixed(0)}x${heightMm.toFixed(0)}`;
}
