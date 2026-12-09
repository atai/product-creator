import mermaid from 'mermaid';
import type { PrintJob } from '@pc/core/spec/document/job';
import { splitFurther, type DiagramPart, type DiagramSet } from '@pc/core/diagram/parts';
import { buildLayout, finishLayout, keepTableHeaders, pageWidths, textAccent, unlinkOtherFiles, type PlacedSheet } from './layout';
import { serializeHtml } from './htmlExport';
import { fitsInline, placeDiagram, shareSheets, SHEETS, textOn, type DiagramToPlace, type Measured, type Outcome, type PlaceOptions, type SheetName } from './diagrams';
import { mermaidOf } from './mermaidSource';
import noto_sans_400_latin from '../../../../resources/fonts/noto-sans-latin-400-normal.woff2?inline';
import noto_sans_400_latin_ext from '../../../../resources/fonts/noto-sans-latin-ext-400-normal.woff2?inline';
import noto_sans_400_cyrillic from '../../../../resources/fonts/noto-sans-cyrillic-400-normal.woff2?inline';
import noto_sans_700_latin from '../../../../resources/fonts/noto-sans-latin-700-normal.woff2?inline';
import noto_sans_700_latin_ext from '../../../../resources/fonts/noto-sans-latin-ext-700-normal.woff2?inline';
import noto_sans_700_cyrillic from '../../../../resources/fonts/noto-sans-cyrillic-700-normal.woff2?inline';
import noto_serif_400_latin from '../../../../resources/fonts/noto-serif-latin-400-normal.woff2?inline';
import noto_serif_400_latin_ext from '../../../../resources/fonts/noto-serif-latin-ext-400-normal.woff2?inline';
import noto_serif_400_cyrillic from '../../../../resources/fonts/noto-serif-cyrillic-400-normal.woff2?inline';
import noto_serif_700_latin from '../../../../resources/fonts/noto-serif-latin-700-normal.woff2?inline';
import noto_serif_700_latin_ext from '../../../../resources/fonts/noto-serif-latin-ext-700-normal.woff2?inline';
import noto_serif_700_cyrillic from '../../../../resources/fonts/noto-serif-cyrillic-700-normal.woff2?inline';
import type { LayoutFindings, PrintReady } from '../../../shared/print';
import printCss from './print.css?inline';

/** Fonts shipped with the app: Latin and Cyrillic, SIL Open Font License (apps/desktop/resources/fonts) */
const FONTS: [string, string, string, string][] = [
  ['PC Sans', '400', 'latin', noto_sans_400_latin],
  ['PC Sans', '400', 'latin-ext', noto_sans_400_latin_ext],
  ['PC Sans', '400', 'cyrillic', noto_sans_400_cyrillic],
  ['PC Sans', '700', 'latin', noto_sans_700_latin],
  ['PC Sans', '700', 'latin-ext', noto_sans_700_latin_ext],
  ['PC Sans', '700', 'cyrillic', noto_sans_700_cyrillic],
  ['PC Serif', '400', 'latin', noto_serif_400_latin],
  ['PC Serif', '400', 'latin-ext', noto_serif_400_latin_ext],
  ['PC Serif', '400', 'cyrillic', noto_serif_400_cyrillic],
  ['PC Serif', '700', 'latin', noto_serif_700_latin],
  ['PC Serif', '700', 'latin-ext', noto_serif_700_latin_ext],
  ['PC Serif', '700', 'cyrillic', noto_serif_700_cyrillic],
];

/**
 * The print window (PRODUCTCREATOR-19, spec.document.layout, spec.document.export): sandboxed, no Node, every network request
 * blocked by the host. It gets a job (blocks, diagram parts, fonts, images) from the preload, measures the diagrams with
 * Mermaid, places them on sheets, builds the pages and tells the host when Chromium can print them.
 */
export interface PrintBridge {
  job(): Promise<Omit<PrintJob, 'images'> & { images: Record<string, string> }>;
  ready(result: PrintReady): void;
}
export type { PrintReady };
declare global {
  interface Window {
    printBridge: PrintBridge;
    /** The page as one HTML file (spec.document.export R9); the host asks for it once the page is ready */
    pcHtml?: () => string;
  }
}

const PX_TO_PT = 0.75;
const PT_PER_MM = 72 / 25.4;
const BASE_FONT_PT = 16 * PX_TO_PT;

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');

async function render(source: string, id: string): Promise<{ svg: string; w: number; h: number } | { error: string }> {
  try {
    const { svg } = await mermaid.render(id, source);
    const m = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
    if (!m) return { error: 'the drawing has no size' };
    return { svg, w: Number(m[1]), h: Number(m[2]) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const SIZE_FONT = (size: string) => `${size}`;

async function run(): Promise<void> {
  const job = await window.printBridge.job();
  // the print styles are in the page as text, not as a file: the HTML file carries them as they are
  const base = document.createElement('style');
  base.textContent = printCss;
  document.head.append(base);
  const accent = textAccent(job.brand?.accent ?? '#1d4ed8');
  document.documentElement.style.setProperty('--accent', accent.color);
  document.documentElement.style.setProperty('--cols', String(job.page.columns));
  const serif = job.brand?.font === 'serif';
  document.documentElement.style.setProperty('--font', serif ? "'PC Serif', 'Noto Serif', serif" : "'PC Sans', 'Noto Sans', sans-serif");
  const faces = FONTS.map(([family, weight, subset, data]) => {
    const range = subset === 'cyrillic' ? 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116' : subset === 'latin-ext' ? 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' : 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
    return `@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url(${data}) format('woff2');unicode-range:${range}}`;
  });

  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', maxTextSize: 1_000_000, maxEdges: 5000, flowchart: { htmlLabels: false, useMaxWidth: false, wrappingWidth: 420 }, themeVariables: { fontSize: '16px' } });
  const paper = job.page.size === 'Letter' ? 'Letter' : 'A';
  const optionsOf = (kind: 'overview' | 'detail'): PlaceOptions => ({
    paper,
    sheet: (kind === 'overview' ? job.diagrams.overviewSheet : job.diagrams.detailSheet) as PlaceOptions['sheet'],
    orientation: job.diagrams.orientation,
    maxSheet: job.diagrams.maxSheet as SheetName,
  });
  const kindOf = (p: DiagramPart): 'overview' | 'detail' => (p.kind === 'overview_scopes' || p.kind === 'overview_goals' || p.kind === 'map' || p.kind === 'block' ? 'overview' : 'detail');

  // measure every part in both directions; a part that does not fit is split again (spec.diagram.split R7)
  type Drawn = { tb: { svg: string; w: number; h: number } | { error: string }; lr: { svg: string; w: number; h: number } | { error: string }; source: string };
  const cache = new Map<string, Drawn>();
  let counter = 0;
  const signature = (p: DiagramPart) => JSON.stringify([p.kind, p.title, p.part, p.nodes, p.edges]);
  const draw = async (p: DiagramPart): Promise<Drawn> => {
    const sig = signature(p);
    const hit = cache.get(sig);
    if (hit) return hit;
    const tb = mermaidOf(p, 'TB');
    const lr = mermaidOf(p, 'LR');
    const drawn: Drawn = { tb: await render(tb.source, `m${++counter}`), lr: await render(lr.source, `m${++counter}`), source: tb.source };
    cache.set(sig, drawn);
    return drawn;
  };
  const measureOf = (d: Drawn, dir: 'TB' | 'LR'): Measured => {
    const r = dir === 'TB' ? d.tb : d.lr;
    return 'error' in r ? { width: 1, height: 1, fontPt: BASE_FONT_PT } : { width: r.w * PX_TO_PT, height: r.h * PX_TO_PT, fontPt: BASE_FONT_PT };
  };
  const toPlace = (p: DiagramPart, d: Drawn): DiagramToPlace => ({
    id: String(p.number),
    kind: kindOf(p),
    ...(p.nodes.length === 0 ? { empty: true } : {}),
    ...('error' in d.tb ? { broken: d.tb.error } : {}),
    measure: (dir) => measureOf(d, dir),
  });

  let set: DiagramSet = job.parts;
  const unsplittable = new Set<string>();
  const goals = { goals: job.goals };
  const settings = { overview: job.diagrams.overview, details: job.diagrams.details };
  const drawnOf = new Map<number, Drawn>();
  let outcomes = new Map<number, Outcome>();
  for (let guard = 0; guard < 400; guard++) {
    drawnOf.clear();
    outcomes = new Map();
    let target: DiagramPart | undefined;
    for (const p of set.parts) {
      const d = await draw(p);
      drawnOf.set(p.number, d);
      const o = placeDiagram(toPlace(p, d), optionsOf(kindOf(p)), { canSplit: !unsplittable.has(signature(p)) });
      outcomes.set(p.number, o);
      if (o.kind === 'split' && !target) target = p;
    }
    if (!target) break;
    const next = splitFurther(set, goals, settings, target.key);
    if (!next) unsplittable.add(signature(target));
    else set = next;
  }

  // sheets: appendix, or inline where a detail can be read in the text
  const textWidthMm = (() => {
    const w = job.page.orientation === 'landscape' ? (job.page.size === 'A4' ? 297 : 279.4) : job.page.size === 'A4' ? 210 : 215.9;
    return w - 28 - job.page.bindingMm;
  })();
  const pageHeightMm = (job.page.orientation === 'landscape' ? (job.page.size === 'A4' ? 210 : 215.9) : job.page.size === 'A4' ? 297 : 279.4) - 34;
  const inline = new Map<number, PlacedSheet['items'][number]>();
  const placedItems = new Map<number, PlacedSheet['items'][number]>();
  const issues: PrintReady['issues'] = [];
  const outcomeList: Outcome[] = [];
  const partsInfo: PrintReady['parts'] = [];
  const toItem = (p: DiagramPart, o: Outcome & { kind: 'placed' | 'small' }, d: Drawn): PlacedSheet['items'][number] => {
    const r = (o.direction === 'TB' ? d.tb : d.lr) as { svg: string; w: number; h: number };
    const m = measureOf(d, o.direction);
    const t = textOn(m, o.sheet, o.orientation);
    const scale = t.rawPt / m.fontPt;
    return { part: p, svg: linkify(r.svg, p), widthMm: (m.width * scale) / PT_PER_MM, heightMm: (m.height * scale) / PT_PER_MM, textPt: t.textPt, ...(o.kind === 'small' ? { small: true } : {}) };
  };
  for (const p of set.parts) {
    const o = outcomes.get(p.number) as Outcome;
    const d = drawnOf.get(p.number) as Drawn;
    if (o.kind === 'empty') continue;
    if (o.kind === 'broken') {
      issues.push({ code: 'diagram_broken', severity: 'blocker', target: `diagram-${p.number}`, message: `Diagram ${p.number} (${p.title}) cannot be drawn: ${o.error}. Its source is shown in the appendix` });
      const holder = document.createElement('pre');
      holder.textContent = d.source;
      const svg = `<foreignObject></foreignObject>`;
      void svg;
      placedItems.set(p.number, { part: p, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 60"><text x="4" y="20" font-size="12">${p.title.replace(/[<&>]/g, '')}: ${o.error.replace(/[<&>]/g, ' ').slice(0, 80)}</text></svg>`, widthMm: 150, heightMm: 20, textPt: 9 });
      outcomeList.push({ id: String(p.number), kind: 'placed', sheet: 'A4', orientation: 'portrait', direction: 'TB', textPt: 9, heightMm: 20 });
      partsInfo.push({ number: p.number, key: p.key, title: p.title, sheet: 'A4', ...(p.part ? { part: p.part } : {}) });
      continue;
    }
    if (o.kind !== 'placed' && o.kind !== 'small') continue;
    const item = toItem(p, o, d);
    // place: inline — a detail stays in the text when it can be read there
    if (job.diagrams.place === 'inline' && kindOf(p) === 'detail' && o.kind === 'placed') {
      const m = measureOf(d, 'TB');
      const fit = fitsInline(m, textWidthMm, pageHeightMm);
      if (fit.fits) {
        const scale = (fit.textPt / BASE_FONT_PT) * 1;
        inline.set(p.number, { ...item, widthMm: textWidthMm, heightMm: fit.heightMm, textPt: fit.textPt });
        void scale;
        partsInfo.push({ number: p.number, key: p.key, title: p.title, textPt: fit.textPt, inline: true, ...(p.part ? { part: p.part } : {}) });
        continue;
      }
    }
    placedItems.set(p.number, item);
    outcomeList.push({ ...(o as Outcome & { kind: 'placed' | 'small' }), id: String(p.number) });
    partsInfo.push({ number: p.number, key: p.key, title: p.title, sheet: o.sheet, orientation: o.orientation, textPt: item.textPt, ...(p.part ? { part: p.part } : {}) });
  }
  const sheets: PlacedSheet[] = shareSheets(outcomeList).map((s) => ({ sheet: s.sheet, orientation: s.orientation, items: s.ids.map((id) => placedItems.get(Number(id)) as PlacedSheet['items'][number]) }));
  const used = { ...job, images: Object.keys(job.images), parts: set } as PrintJob;

  // images: sizes for the layout
  const imageSizes: Record<string, { w: number; h: number }> = {};
  await Promise.all(
    Object.entries(job.images).map(
      ([path, src]) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            imageSizes[path] = { w: img.naturalWidth, h: img.naturalHeight };
            resolve();
          };
          img.onerror = () => resolve();
          img.src = src;
        })
    )
  );


  // page rules: text pages, the cover and one page per sheet size and orientation
  const dim = (size: string, orientation: string) => `${size === 'Letter' ? 'letter' : size} ${orientation}`.replace('A4 ', 'A4 ');
  const footer = `${esc(job.name)}${job.version ? ` · v${esc(job.version)}` : ''}${job.number ? ` · №${esc(job.number)}` : ''}`;
  const fp = job.profile === 'contract' ? ` · ${esc(job.document.fingerprint)}` : '';
  const boxes = (extra: string) => `@top-left{content:"${esc(job.name)}";font-size:8pt;color:#4b5563}@top-right{content:"${job.brand?.footer ? esc(job.brand.footer) : ''}";font-size:8pt;color:#4b5563}@bottom-left{content:"${footer}${fp}${extra}";font-size:8pt;color:#4b5563}@bottom-right{content:"${esc(job.doc.page)} " counter(page) " ${esc(job.doc.of)} " counter(pages);font-size:8pt;color:#4b5563}`;
  const css: string[] = [...faces];
  const p = job.page;
  const textSize = `${p.size === 'Letter' ? 'letter' : p.size} ${p.orientation}`;
  // the cover has the margins of the text pages: the fixed mark of the watermark is then in the middle of both
  css.push(`@page cover{size:${textSize};margin:17mm 14mm 17mm ${14 + p.bindingMm}mm;@top-left{content:none}@top-right{content:none}@bottom-left{content:none}@bottom-right{content:none}}`);
  // while the pages are measured in the window it is as wide as the text of a page; in print the page decides
  css.push(`@media screen{body{width:${pageWidths(job).textMm}mm}}`);
  css.push(`@page text{size:${textSize};margin:17mm 14mm 17mm ${14 + p.bindingMm}mm;${boxes('')}}`);
  css.push(`@page{size:${textSize};margin:17mm 14mm 17mm ${14 + p.bindingMm}mm;${boxes('')}}`);
  for (const s of new Set(sheets.map((x) => `${x.sheet}|${x.orientation}`))) {
    const [name, orientation] = s.split('|');
    const size = SHEETS[name as SheetName];
    css.push(`@page sheet-${name.replace(/\s/g, '')}-${orientation}{size:${size.w}mm ${size.h}mm;margin:10mm;${orientation === 'landscape' ? '' : ''}${boxes(` · ${esc(name)}`)}}`);
  }
  for (const s of sheets) {
    const size = SHEETS[s.sheet];
    const [w, h] = s.orientation === 'landscape' ? [size.h, size.w] : [size.w, size.h];
    css.push(`@page sheet-${s.sheet.replace(/\s/g, '')}-${s.orientation}{size:${w}mm ${h}mm}`);
  }
  void SIZE_FONT;
  void dim;
  const style = document.createElement('style');
  style.textContent = css.join('\n');
  document.head.append(style);
  // the window is as wide as the text of a page, so that tables and columns are measured as they are printed; fonts are loaded before anything is measured
  const widths = pageWidths(job);
  await Promise.all(['400', '700'].flatMap((weight) => [`${weight} 10pt "PC Sans"`, `${weight} 10pt "PC Serif"`].map((font) => document.fonts.load(font, 'Aa Яя'))));
  const layout = buildLayout({ job: used, images: job.images, sheets, inline, accent: accent.color, pageNumbers: job.pageNumbers, imageSizes });
  issues.push(...layout.issues);
  for (const it of sheets.flatMap((s) => s.items)) if (it.small) issues.push({ code: 'diagram_small', severity: 'warning', target: `diagram-${it.part.number}`, message: `Diagram ${it.part.number} (${it.part.title}) has text of ${it.textPt.toFixed(1)} pt on the largest allowed sheet: it needs a larger size` });
  document.body.append(layout.root);
  await document.fonts.ready;
  const marks: LayoutFindings['marks'] = [];
  if (job.watermark) {
    // the whole word, once, in the middle of the page and scaled to the page area: the fixed mark serves every page of the text
    // (and the cover, which has the same margins), a sheet has a mark of its own above its white background
    const text = job.labels.draft;
    const ratio = wordRatio(text);
    const place = (areaW: number, areaH: number, host: HTMLElement, cls: string, kind: 'pages' | 'sheet') => {
      const fontMm = markSize(ratio, areaW, areaH);
      const w = document.createElement('div');
      w.className = cls;
      const word = document.createElement('span');
      word.textContent = text;
      word.style.fontSize = `${fontMm}mm`;
      w.append(word);
      host.append(w);
      marks.push({ kind, areaMm: [areaW, areaH], fontMm, word: text });
    };
    const text0 = { w: widths.pageMm, h: job.page.orientation === 'landscape' ? (job.page.size === 'A4' ? 210 : 215.9) : job.page.size === 'A4' ? 297 : 279.4 };
    place(text0.w - 28 - job.page.bindingMm, text0.h - 34, document.body, 'watermark', 'pages');
    document.querySelectorAll<HTMLElement>('section.sheet').forEach((sheet) => place(Number(sheet.dataset.areaW), Number(sheet.dataset.areaH), sheet, 'watermark on-sheet', 'sheet'));
  }
  const findings: LayoutFindings = { ...finishLayout(layout.root, job), keeps: layout.keeps, keepsWanted: layout.keepsWanted, marks };
  // description links: a feature's own heading
  const ids = new Set(layout.anchors);
  document.querySelectorAll('a[data-feature]').forEach((a) => {
    const id = a.getAttribute('data-feature') as string;
    const target = ids.has(id) ? id : ids.has(`feature-${id}`) ? `feature-${id}` : '';
    if (target) a.setAttribute('href', `#${target}`);
    else a.replaceWith(...Array.from(a.childNodes)); // no description in this document: no link
  });
  // files: by_size: a link to a page of another file is its number as text
  if (job.diagrams.files === 'by_size') unlinkOtherFiles(layout.root, job, job.pageNumbers);
  await document.fonts.ready;
  await Promise.all(Array.from(document.images).map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = () => r(null); }))));
  keepTableHeaders(layout.root, job);
  window.pcHtml = () => serializeHtml(document, { title: job.name, language: job.language });
  window.printBridge.ready({ issues, sheets: layout.sheetList, anchors: layout.anchors, parts: partsInfo, accent, findings });
}

/** Width of a word in em, as the page's font sets it (bold) */
function wordRatio(word: string): number {
  const probe = document.createElement('span');
  probe.className = 'probe';
  probe.style.cssText = 'font-size:100px;font-weight:700;white-space:nowrap;line-height:1';
  probe.textContent = word;
  document.body.append(probe);
  const ratio = probe.getBoundingClientRect().width / 100;
  probe.remove();
  return ratio;
}

/** Font size in mm that puts the whole word, turned by 30 degrees, in 90% of a page area `w` × `h` mm */
export function markSize(ratio: number, w: number, h: number): number {
  const cos = Math.cos(Math.PI / 6);
  const sin = Math.sin(Math.PI / 6);
  // the turned box of a word of `ratio` em by 1 em
  return Math.round(Math.min((0.9 * w) / (ratio * cos + sin), (0.9 * h) / (ratio * sin + cos)) * 100) / 100;
}

/** Links on the drawn nodes: to the diagram that covers a feature, to its own diagram, or to its description */
function linkify(svg: string, part: DiagramPart): string {
  const holder = document.createElement('div');
  holder.innerHTML = svg;
  const ns = 'http://www.w3.org/2000/svg';
  const nodes = mermaidOf(part, 'TB').ids;
  holder.querySelectorAll('g.node').forEach((g) => {
    const m = /-(n\d+)-/.exec(g.id);
    const node = m ? nodes.get(m[1]) : undefined;
    if (!node || node.link === undefined) return;
    const a = document.createElementNS(ns, 'a');
    if (typeof node.link === 'number') a.setAttribute('href', `#diagram-${node.link}`);
    else if (node.link === 'outside') a.setAttribute('href', '#outside');
    else {
      a.setAttribute('href', '#');
      a.setAttribute('data-feature', node.feature ?? node.id);
    }
    g.replaceWith(a);
    a.append(g);
  });
  return holder.innerHTML;
}

void run().catch((error) => {
  window.printBridge.ready({ issues: [{ code: 'layout_failed', severity: 'blocker', message: error instanceof Error ? error.message : String(error) }], sheets: [], anchors: [], parts: [], accent: { color: '#000000', darkened: false } });
});
