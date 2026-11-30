import type { Block, PartyView } from '@pc/core/spec/document/types';
import type { DiagramPart } from '@pc/core/diagram/parts';
import type { PrintJob } from '@pc/core/spec/document/job';
import { SHEETS, type Orientation, type SheetName } from './diagrams';

/**
 * Print layout (PRODUCTCREATOR-19, spec.document.layout): blocks become DOM. Consecutive flow blocks form a section in
 * columns; a wide block stands between sections at full width; diagrams are on appendix sheets, one `@page` per sheet size.
 * Text is always set with textContent: HTML in the catalog or in own texts is shown as text. Chromium paginates and
 * prints the result (printToPDF with CSS page sizes).
 */
export interface PlacedSheet {
  sheet: SheetName;
  orientation: Orientation;
  /** Parts on it, in order, with the scale that gives their text size */
  items: { part: DiagramPart; svg: string; widthMm: number; heightMm: number; textPt: number; small?: boolean }[];
}

export interface LayoutInput {
  job: PrintJob;
  images: Record<string, string>;
  sheets: PlacedSheet[];
  /** Detail diagrams that stay in the text (place: inline), by part number */
  inline: Map<number, PlacedSheet['items'][number]>;
  accent: string;
  pageNumbers?: Record<string, number>;
  /** Natural sizes of images by path */
  imageSizes: Record<string, { w: number; h: number }>;
}
export interface LayoutResult {
  root: HTMLElement;
  issues: { code: string; severity: 'blocker' | 'warning'; target?: string; message: string }[];
  /** Sheets per size, for the list before export */
  sheetList: { sheet: SheetName; count: number }[];
  anchors: string[];
}

/** `Diagram 3` in the language of the document */
const see = (job: PrintJob, n: number) => job.doc.seeDiagramText.replace('{n}', String(n));

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Ids break only after . _ / and -: a zero-width break there; other long words break anywhere (CSS overflow-wrap) */
const breakable = (s: string) => s.replace(/([._/-])(?=[^\s])/g, '$1​');

/** Inline Markdown (bold, italic, code, links to #anchors) into nodes; everything else is text */
export function inline(parent: HTMLElement, source: string): void {
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|~~([^~]+)~~)/g;
  let last = 0;
  for (const m of source.matchAll(re)) {
    if (m.index! > last) parent.append(breakable(source.slice(last, m.index)));
    if (m[2] !== undefined) {
      const b = el('strong');
      inline(b, m[2]);
      parent.append(b);
    } else if (m[3] !== undefined) {
      const i = el('em');
      inline(i, m[3]);
      parent.append(i);
    } else if (m[4] !== undefined) parent.append(el('code', undefined, breakable(m[4])));
    else if (m[5] !== undefined) {
      const href = m[6];
      if (href.startsWith('#')) {
        const a = el('a');
        a.href = href;
        inline(a, m[5]);
        parent.append(a);
      } else parent.append(m[5]);
    } else parent.append(el('del', undefined, m[7]));
    last = m.index! + m[0].length;
  }
  if (last < source.length) parent.append(breakable(source.slice(last)));
}

/** Contrast ratio of two #rrggbb colours */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** A pale accent is darkened for text to a contrast of 4.5:1 against white; the result and whether it changed */
export function textAccent(hex: string): { color: string; darkened: boolean } {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return { color: '#1d4ed8', darkened: false };
  let color = hex.toLowerCase();
  let darkened = false;
  for (let i = 0; i < 40 && contrast(color, '#ffffff') < 4.5; i++) {
    color = '#' + [1, 3, 5].map((k) => Math.max(0, Math.round(parseInt(color.slice(k, k + 2), 16) * 0.92)).toString(16).padStart(2, '0')).join('');
    darkened = true;
  }
  return { color, darkened };
}

const SCRIPTS: [string, RegExp][] = [['Greek', /\p{Script=Greek}/u], ['Arabic', /\p{Script=Arabic}/u], ['Hebrew', /\p{Script=Hebrew}/u], ['Han', /\p{Script=Han}/u], ['Hiragana', /\p{Script=Hiragana}/u], ['Katakana', /\p{Script=Katakana}/u], ['Hangul', /\p{Script=Hangul}/u], ['Devanagari', /\p{Script=Devanagari}/u], ['Thai', /\p{Script=Thai}/u]];
/** Scripts in a text that the fonts shipped with the app (Latin, Cyrillic) do not cover */
export function uncoveredScripts(text: string): string[] {
  return SCRIPTS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

const partyBox = (p: PartyView, full: boolean, images: Record<string, string>): HTMLElement => {
  const box = el('div', `party${p.missing ? ' missing' : ''}`);
  box.append(el('div', 'role', p.roleLabel));
  if (p.logo && images[p.logo]) {
    const img = el('img', 'logo');
    img.src = images[p.logo];
    img.alt = '';
    box.append(img);
  }
  box.append(el('div', 'name', p.name));
  if (full) for (const d of p.details) {
    const row = el('div', 'detail');
    row.append(el('span', 'label', `${d.label}: `), el('span', undefined, breakable(d.value)));
    box.append(row);
  }
  return box;
};

/** Builds the document. Layout issues (missing images, fonts, small diagrams) come back with it */
export function buildLayout(input: LayoutInput): LayoutResult {
  const { job, images } = input;
  const issues: LayoutResult['issues'] = [];
  const anchors: string[] = [];
  const root = el('div', 'doc');
  const contract = job.profile === 'contract';
  const used = new Set<string>();
  const anchorOf = (a: string | undefined, fallback: string) => {
    let id = a ?? fallback;
    while (used.has(id)) id += '_';
    used.add(id);
    anchors.push(id);
    return id;
  };
  const diagramNumber = new Map<number, number>();
  void diagramNumber;
  // in the text, after the heading of a feature: the diagrams that cover it
  const coversOf = new Map<string, number[]>();
  for (const p of job.parts.parts) for (const n of p.nodes) if (n.feature && n.covers?.length) coversOf.set(n.feature, n.covers);

  // where an inline diagram belongs: a stream or workflow at its own heading, in an overview in the chapter of its goal
  const inlineBy = new Map<string, PlacedSheet['items']>();
  const placedInline = new Set<number>();
  const goalOrder = job.goals.map((g) => g.id);
  const targetOf = (part: DiagramPart): string => {
    const id = part.key.replace(/^[a-z]+:/, '').replace(/#\d+$/, '');
    if (part.kind === 'stream') {
      const g = goalOrder.find((x) => part.goals?.includes(x));
      return job.profile === 'overview' ? (g ? `goal-${g}` : 'no-goal') : `stream-${id}`;
    }
    if (part.kind === 'workflow') {
      const g = goalOrder.find((x) => (part.features ?? []).some((f) => job.featureGoals[f]?.includes(x)));
      return job.profile === 'overview' ? (g ? `goal-${g}` : 'no-goal') : `workflow-${id}`;
    }
    return job.profile === 'review' ? `context-${id}` : '';
  };
  for (const it of input.inline.values()) {
    const t = targetOf(it.part);
    inlineBy.set(t, [...(inlineBy.get(t) ?? []), it]);
  }
  const groups: { wide: boolean; nodes: HTMLElement[] }[] = [];
  const push = (node: HTMLElement, wide: boolean) => {
    const last = groups[groups.length - 1];
    if (last && !wide && !last.wide) last.nodes.push(node);
    else groups.push({ wide, nodes: [node] });
  };
  const columnMm = () => {
    const w = job.page.orientation === 'landscape' ? (job.page.size === 'A4' ? 297 : 279.4) : job.page.size === 'A4' ? 210 : 215.9;
    return (w - 28 - job.page.bindingMm - (job.page.columns - 1) * 8) / job.page.columns;
  };
  void columnMm;

  const pn = (anchor: string | undefined) => (anchor && input.pageNumbers?.[anchor] ? String(input.pageNumbers[anchor]) : '');
  let coverEl: HTMLElement | undefined;
  for (const b of job.document.blocks) {
    const node = renderBlock(b);
    if (!node) continue;
    if (b.type === 'cover') coverEl = node;
    else if (b.type === 'signatures' && groups.length) {
      // the signatures are never split and keep at least the previous block with them
      const prev = groups[groups.length - 1];
      const before = prev.nodes.pop();
      const keep = el('div', 'keep-together');
      if (before) keep.append(before);
      keep.append(node);
      if (!prev.nodes.length) groups.pop();
      push(keep, true);
    } else push(node, b.placement === 'wide' || (b.placement === 'auto' && wideAuto(b)));
    // diagrams that stand in the text next to the block they belong to (place: inline)
    const here = b.anchor ? inlineBy.get(b.anchor) : undefined;
    for (const it of here ?? []) {
      push(diagramFigure(it, job, input, anchorOf, issues, true), true);
      placedInline.add(it.part.number);
    }
  }

  function wideAuto(b: Block): boolean {
    if (job.page.columns === 1) return false;
    if (b.type === 'table') return b.content.header.length >= 4 || b.content.rows.some((r) => r.some((c) => c.split(/\s+/).some((w) => w.length > 26)));
    if (b.type === 'screen') {
      const s = input.imageSizes[b.content.screen.file];
      return Boolean(s && s.w / s.h > 1.5);
    }
    return b.type === 'diagram';
  }

  function renderBlock(b: Block): HTMLElement | null {
    const id = b.anchor ? anchorOf(b.anchor, b.anchor) : undefined;
    const withId = <T extends HTMLElement>(e: T): T => {
      if (id) e.id = id;
      if (b.keep?.whole) e.classList.add('whole');
      return e;
    };
    switch (b.type) {
      case 'cover': {
        const c = el('section', 'cover');
        c.id = anchorOf('cover', 'cover');
        c.append(el('h1', undefined, b.content.title));
        if (b.content.subtitle) c.append(el('p', 'subtitle', b.content.subtitle));
        if (b.content.scope) c.append(el('p', 'scope', b.content.scope));
        const meta = [b.content.number && `№ ${b.content.number}`, b.content.version && `v${b.content.version}`, b.content.date, b.content.basis].filter(Boolean).join(' · ');
        if (meta) c.append(el('p', 'meta', meta));
        if (job.brand?.logo && images[job.brand.logo]) {
          const img = el('img', 'brand-logo');
          img.src = images[job.brand.logo];
          img.alt = '';
          c.append(img);
        }
        return c;
      }
      case 'parties': {
        const s = withId(el('section', 'parties'));
        s.append(el('h2', undefined, b.content.heading));
        const row = el('div', 'party-row');
        for (const p of b.content.parties) row.append(partyBox(p, contract, images));
        s.append(row);
        return s;
      }
      case 'control': {
        const s = withId(el('section', 'control'));
        s.append(el('h2', undefined, b.content.heading));
        const t = el('table');
        for (const r of b.content.rows) {
          const tr = el('tr');
          tr.append(el('th', undefined, r.label), el('td', undefined, breakable(r.value)));
          t.append(tr);
        }
        s.append(t);
        if (b.content.revisions.length) {
          const rev = el('table', 'revisions');
          const head = el('tr');
          for (const h of [b.content.revisionLabels.version, b.content.revisionLabels.date, b.content.revisionLabels.summary]) head.append(el('th', undefined, h));
          rev.append(head);
          for (const r of b.content.revisions) {
            const tr = el('tr');
            for (const v of [r.version, r.date ?? '', r.summary ?? '']) tr.append(el('td', undefined, v));
            rev.append(tr);
          }
          s.append(rev);
        }
        return s;
      }
      case 'contents': {
        const s = withId(el('nav', 'contents'));
        s.append(el('h2', undefined, b.content.heading));
        const ol = el('ol');
        b.content.items.forEach((it, index) => {
          const li = el('li');
          const a = el('a');
          a.href = `#${it.anchor}`;
          a.append(el('span', 'num', `${index + 1}.`), el('span', 'title', it.text.replace(/^\d+\.\s*/, '')), el('span', 'dots'), el('span', 'pn', pn(it.anchor)));
          li.append(a);
          ol.append(li);
        });
        // the appendix of diagrams
        if (input.sheets.length || input.inline.size) {
          const li = el('li');
          const a = el('a');
          a.href = '#appendix';
          a.append(el('span', 'num', `${b.content.items.length + 1}.`), el('span', 'title', job.labels.diagrams), el('span', 'dots'), el('span', 'pn', pn('appendix')));
          li.append(a);
          ol.append(li);
        }
        s.append(ol);
        return s;
      }
      case 'heading': {
        const h = withId(el(`h${Math.min(6, b.content.level)}` as 'h2'));
        inline(h, b.content.text);
        const covers = b.anchor ? coversOf.get(b.anchor.replace(/^feature-/, '')) : undefined;
        if (covers?.length) {
          const wrap = el('div', 'headwrap');
          wrap.append(h);
          const refs = el('p', 'diagram-refs');
          covers.forEach((n, i) => {
            if (i) refs.append(', ');
            const a = el('a');
            a.href = `#diagram-${n}`;
            a.textContent = see(job, n);
            const num = pn(`diagram-${n}`);
            if (num) a.textContent += ` (${job.doc.pageShort} ${num})`;
            refs.append(a);
          });
          wrap.append(refs);
          wrap.classList.add('keep-next');
          return wrap;
        }
        return h;
      }
      case 'text': {
        const p = withId(el('p'));
        inline(p, b.content.text);
        return p;
      }
      case 'meta': {
        const p = el('p', 'meta');
        inline(p, b.content.parts.join(' · '));
        return p;
      }
      case 'items': {
        const list = el(b.content.ordered ? 'ol' : 'ul');
        b.content.items.forEach((item, i) => {
          const li = el('li');
          if (b.content.anchors?.[i]) li.id = anchorOf(b.content.anchors[i], `item-${i}`);
          inline(li, item.replace(/\n\s*/g, ' '));
          list.append(li);
        });
        return list;
      }
      case 'table': {
        const t = withId(el('table'));
        const head = el('thead');
        const hr = el('tr');
        for (const h of b.content.header) hr.append(el('th', undefined, h));
        head.append(hr);
        t.append(head);
        const body = el('tbody');
        for (const row of b.content.rows) {
          const tr = el('tr');
          for (const c of row) {
            const td = el('td');
            inline(td, c);
            tr.append(td);
          }
          body.append(tr);
        }
        t.append(body);
        return t;
      }
      case 'callout': {
        const q = el('blockquote');
        if (b.content.title) q.append(el('strong', undefined, `${b.content.title}:`));
        for (const l of b.content.lines) {
          const p = el('p');
          inline(p, l);
          q.append(p);
        }
        if (b.content.items?.length) {
          const ul = el('ul');
          for (const i of b.content.items) {
            const li = el('li');
            inline(li, i);
            ul.append(li);
          }
          q.append(ul);
        }
        return q;
      }
      case 'screen': {
        const { screen, caption } = b.content;
        const src = images[screen.file];
        const fig = el('figure');
        if (src) {
          const img = el('img');
          img.src = src;
          img.alt = caption;
          fig.append(img);
        } else if (job.profile === 'review') {
          fig.append(el('div', 'missing-image', b.content.missingText));
          issues.push({ code: 'image_missing', severity: 'warning', target: screen.file, message: `The image ${screen.file} is missing: a marked place is shown` });
        } else {
          issues.push({ code: 'image_missing', severity: 'warning', target: screen.file, message: `The image ${screen.file} is missing: it is left out` });
          return null;
        }
        fig.append(el('figcaption', undefined, caption));
        return fig;
      }
      case 'diagram':
        return null;
      case 'signatures': {
        const s = withId(el('section', 'signatures whole'));
        s.append(el('h2', undefined, b.content.heading));
        const row = el('div', 'party-row');
        for (const pl of b.content.places) {
          const box = el('div', 'sign');
          box.append(el('div', 'role', pl.party.roleLabel), el('div', 'name', pl.party.name));
          const lines: [string, string | undefined][] = [[pl.labels.position, pl.party.signatory?.position], [pl.labels.name, pl.party.signatory?.name], [pl.labels.basis, pl.party.signatory?.basis], [pl.labels.signature, ''], [pl.labels.date, ''], [pl.labels.stamp, '']];
          for (const [label, value] of lines) {
            const r = el('div', 'sig-line');
            r.append(el('span', 'label', `${label}: `), el('span', 'value', value ?? ''));
            box.append(r);
          }
          row.append(box);
        }
        s.append(row);
        return s;
      }
    }
  }

  // text sections: flow blocks in columns, wide blocks at full width
  const main = el('main', 'text');
  for (const g of groups) {
    const sec = el('section', g.wide ? 'wide' : 'cols');
    for (const n of g.nodes) sec.append(n);
    main.append(sec);
  }
  // inline diagrams whose place was not found stand at the end of the text
  for (const item of input.inline.values()) if (!placedInline.has(item.part.number)) main.append(diagramFigure(item, job, input, anchorOf, issues, true));
  if (coverEl) root.append(coverEl);
  root.append(main);

  // appendix: one `@page` per sheet size; neighbours share a sheet
  const sheetList = new Map<SheetName, number>();
  const listed = [...input.sheets.flatMap((s) => s.items), ...input.inline.values()].sort((a, b) => a.part.number - b.part.number);
  if (listed.length) {
    const first = el('section', 'appendix-intro');
    first.style.pageBreakBefore = 'always';
    first.id = anchorOf('appendix', 'appendix');
    first.append(el('h2', undefined, job.labels.diagrams));
    const ol = el('ul', 'diagram-list');
    for (const it of listed) {
      const li = el('li');
      const a = el('a');
      a.href = `#diagram-${it.part.number}`;
      a.textContent = `${see(job, it.part.number)}: ${it.part.title}${it.part.part ? ` (${it.part.part.index}/${it.part.part.total})` : ''}`;
      const num = pn(`diagram-${it.part.number}`);
      li.append(a, el('span', 'pn', num ? `${job.doc.pageShort} ${num}` : ''));
      ol.append(li);
    }
    first.append(ol);
    root.append(first);
    for (const s of input.sheets) {
      sheetList.set(s.sheet, (sheetList.get(s.sheet) ?? 0) + 1);
      const sec = el('section', 'sheet');
      sec.dataset.sheet = s.sheet;
      sec.style.setProperty('page', `sheet-${s.sheet.replace(/\s/g, '')}-${s.orientation}`);
      for (const it of s.items) sec.append(diagramFigure(it, job, input, anchorOf, issues, false));
      root.append(sec);
    }
  }
  // fonts: scripts the shipped fonts do not cover
  const scripts = uncoveredScripts(root.textContent ?? '');
  if (scripts.length) issues.push({ code: 'font_fallback', severity: 'warning', message: `The text has ${scripts.join(', ')}: a system font is used (the fonts shipped with the app cover Latin and Cyrillic)` });
  return { root, issues, sheetList: [...sheetList.entries()].sort((a, b) => SHEETS[a[0]].w - SHEETS[b[0]].w).map(([sheet, count]) => ({ sheet, count })), anchors };
}

function diagramFigure(item: PlacedSheet['items'][number], job: PrintJob, input: LayoutInput, anchorOf: (a: string | undefined, f: string) => string, issues: LayoutResult['issues'], inlineFigure: boolean): HTMLElement {
  const fig = el('figure', `diagram${inlineFigure ? ' inline-diagram' : ''}`);
  fig.id = anchorOf(`diagram-${item.part.number}`, 'diagram');
  const title = el('figcaption', 'diagram-title');
  title.append(el('strong', undefined, `${see(job, item.part.number)}: ${item.part.title}${item.part.part ? ` (${item.part.part.index}/${item.part.part.total})` : ''}`));
  if (item.part.backTo !== undefined) {
    const a = el('a', 'back');
    a.href = `#diagram-${item.part.backTo}`;
    a.textContent = ` ← ${see(job, item.part.backTo)}`;
    title.append(a);
  }
  fig.append(title);
  if (item.small) issues.push({ code: 'diagram_small', severity: 'warning', target: `diagram-${item.part.number}`, message: `${see(job, item.part.number)} has text of ${item.textPt.toFixed(1)} pt on the largest allowed sheet: it needs a larger size` });
  const holder = el('div', 'svg');
  holder.style.width = `${item.widthMm}mm`;
  holder.style.height = `${item.heightMm}mm`;
  holder.innerHTML = item.svg; // the SVG is drawn by Mermaid from escaped text in this window; no scripts run (strict level)
  fig.append(holder);
  void input;
  return fig;
}
