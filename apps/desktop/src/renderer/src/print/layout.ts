import type { Block, PartyView } from '@pc/core/spec/document/types';
import type { DiagramPart } from '@pc/core/diagram/parts';
import type { PrintJob } from '@pc/core/spec/document/job';
import { SHEETS, type Orientation, type SheetName } from './diagrams';
import type { LayoutFindings } from '../../../shared/print';
import { LITERAL_MARK } from '@pc/core/spec/document/escape';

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
  /** Headings and lines (labels, status, tickets) that must stay with what follows, in the order of the document */
  keeps: LayoutFindings['keeps'];
  /** How many blocks of the document ask to stay with the next one: the layout must have kept every one of them */
  keepsWanted: number;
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
  // a character that the composer marked as plain text (LITERAL_MARK before it) is hidden from the patterns below and shown as it is
  if (source.includes(LITERAL_MARK)) {
    const hidden = source.replace(new RegExp(`${LITERAL_MARK}(.)`, 'g'), (_, c: string) => String.fromCharCode(HIDDEN + HIDE.indexOf(c)));
    const holder = el('span');
    inlineOf(holder, hidden);
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) n.textContent = (n.textContent ?? '').replace(new RegExp(`[${String.fromCharCode(HIDDEN)}-${String.fromCharCode(HIDDEN + HIDE.length - 1)}]`, 'g'), (h) => (HIDE[h.charCodeAt(0) - HIDDEN] === LITERAL_MARK ? `${LITERAL_MARK}${LITERAL_MARK}` : HIDE[h.charCodeAt(0) - HIDDEN]));
    parent.append(...holder.childNodes);
    return;
  }
  inlineOf(parent, source);
}
/** The characters that a name can hide from the inline patterns, and the first of the noncharacters that stand for them */
// (the mark itself is one of them: a mark that an author wrote comes as two marks, `plainOf`, and goes back as two, `withoutLiteralMarks`)
const HIDE = `[]()*\`~${LITERAL_MARK}`;
/** The marks of literal characters are of no use to a text that is shown as it is: they are taken away, and two marks in a row (a mark the author wrote) become one */
export const withoutLiteralMarks = (text: string): string => text.replace(new RegExp(`${LITERAL_MARK}${LITERAL_MARK}?`, 'g'), (m) => (m.length === 2 ? LITERAL_MARK : ''));
const HIDDEN = 0xfde0;

function inlineOf(parent: HTMLElement, source: string): void {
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
    } else {
      // struck-through text is inline text too (a superseded decision keeps its bold id and its code)
      const d = el('del');
      inline(d, m[7]);
      parent.append(d);
    }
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
  const { columnMm } = pageWidths(job);
  const pn = (anchor: string | undefined) => (anchor && input.pageNumbers?.[anchor] ? String(input.pageNumbers[anchor]) : '');

  // an inline diagram stands after the text it belongs to, never between a heading and its text (spec.document.layout R5)
  const blocks = job.document.blocks;
  const diagramsAfter = new Map<number, PlacedSheet['items']>();
  blocks.forEach((b, index) => {
    const here = b.anchor ? inlineBy.get(b.anchor) : undefined;
    if (!here?.length || b.type !== 'heading') return;
    const at = inlineEnd(blocks, index, job.profile === 'overview');
    diagramsAfter.set(at, [...(diagramsAfter.get(at) ?? []), ...here]);
  });

  // the blocks as nodes, with what the layout decides about each
  interface Item {
    block: Pick<Block, 'type' | 'keep'>;
    node: HTMLElement;
    wide: boolean;
  }
  let coverEl: HTMLElement | undefined;
  const items: Item[] = [];
  blocks.forEach((b, index) => {
    const node = renderBlock(b);
    if (node) {
      if (b.type === 'cover') coverEl = node;
      else {
        if (b.keep?.withNext) node.classList.add('keep-next');
        items.push({ block: b, node, wide: b.placement === 'wide' || (b.placement === 'auto' && wideAuto(b, node)) });
      }
    }
    for (const it of diagramsAfter.get(index) ?? []) {
      const figure = diagramFigure(it, job, input, anchorOf, issues, true);
      items.push({ block: { type: 'diagram' }, node: figure, wide: true });
      placedInline.add(it.part.number);
    }
  });

  // tables with only headings between them form a group: when one of them is wide, all of them are (R8)
  for (let i = 0; i < items.length; i++) {
    if (items[i].block.type !== 'table') continue;
    const run = [i];
    for (let k = i + 1; k < items.length && (items[k].block.type === 'heading' || items[k].block.type === 'table'); k++) if (items[k].block.type === 'table') run.push(k);
    if (run.some((k) => items[k].wide)) for (const k of run) items[k].wide = true;
    i = run[run.length - 1];
  }
  // a heading, a label and the lines under them stay with what follows: before a wide block they stand in its section (R9)
  for (let i = 1; i < items.length; i++) {
    if (!items[i].wide) continue;
    for (let k = i - 1; k >= 0 && !items[k].wide && items[k].block.keep?.withNext; k--) items[k].wide = true;
  }
  // the signatures are never split; the last paragraph, list item or table row before them stays with them (compose R4)
  const sigAt = items.findIndex((x) => x.block.type === 'signatures');
  const above = sigAt > 0 ? items[sigAt - 1] : undefined;
  if (above && above.node instanceof HTMLTableElement && splittable(above.node, 1) && above.node.tBodies.length) {
    // a table above the signatures is one table with the signatures as its last row: the last row of data asks to stay with it, the header stays
    // one header and repeats where the table goes on (the signatures are as wide as the table: a table before them is wide)
    const table = above.node;
    const body = table.tBodies[table.tBodies.length - 1];
    body.rows[body.rows.length - 1].classList.add('keep-last');
    const cell = el('td');
    cell.colSpan = table.tHead?.rows[0]?.cells.length || body.rows[0].cells.length;
    cell.append(items[sigAt].node);
    const row = el('tr', 'sig-row');
    row.append(cell);
    body.append(row);
    above.wide = true;
    items.splice(sigAt, 1);
  } else if (sigAt > 0) {
    const tail: HTMLElement[] = [];
    let at = sigAt - 1;
    for (;;) {
      const taken = takeLast(items[at].node);
      tail.unshift(taken.node);
      if (!taken.whole) break;
      items.splice(at, 1);
      at -= 1;
      // a heading or a label that stood before what was taken goes with it
      if (at < 0 || !items[at].block.keep?.withNext) break;
    }
    const index = items.findIndex((x) => x.block.type === 'signatures');
    const box = el('div', tail[0]?.classList.contains('tail') ? 'keep-together joins-list' : 'keep-together');
    box.append(...tail, items[index].node);
    items[index] = { block: items[index].block, node: box, wide: true };
  }
  // a heading, a label and the lines under them, with the start of their content, are one box that is never split: the browser
  // does not always keep a chain of "break-after: avoid" together, and a line under a heading must not be cut in two (R9)
  for (let i = 0; i < items.length; i++) {
    if (!items[i].block.keep?.withNext || (i > 0 && items[i - 1].block.keep?.withNext)) continue;
    let j = i;
    while (j + 1 < items.length && items[j + 1].block.keep?.withNext) j++;
    const next = items[j + 1];
    if (!next || next.block.type === 'signatures' || next.wide !== items[i].wide) continue;
    // a list or a table that can be split is not put into the box: the box (the chain) asks not to be separated from what follows,
    // so the break comes after the first item or row of it and the list or table stays one list or one table (one header, one numbering)
    const open = splittable(next.node, TABLE_TOGETHER);
    const box = el('div', open ? 'keep-together keep-chain open' : 'keep-together keep-chain');
    box.append(...items.slice(i, j + 1).map((x) => x.node), ...(open ? [] : [next.node]));
    items.splice(i, j - i + 1 + (open ? 0 : 1), { block: items[i].block, node: box, wide: items[i].wide });
  }

  const groups: { wide: boolean; nodes: HTMLElement[] }[] = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && last.wide === it.wide) last.nodes.push(it.node);
    else groups.push({ wide: it.wide, nodes: [it.node] });
  }

  function wideAuto(b: Block, node: HTMLElement): boolean {
    // four columns, a word that is long for a column (as in the release: more than 26 characters), or words that cannot all fit it (R8)
    if (b.type === 'table') return job.page.columns > 1 && (b.content.header.length >= 4 || b.content.rows.some((r) => r.some((c) => c.split(/\s+/).some((w) => w.length > 26))) || !fits(node, columnMm - 0.4 / job.page.columns));
    if (job.page.columns === 1) return false;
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
            for (const v of [r.version, r.date ?? '', r.summary ?? '']) tr.append(el('td', undefined, breakable(v)));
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
        b.content.items.forEach((it) => {
          const li = el('li');
          const a = el('a');
          a.href = `#${it.anchor}`;
          // the number of the heading itself (R11); a heading without a number has none
          a.append(el('span', 'num', it.number ? `${it.number}.` : ''), el('span', 'title', it.text.replace(/^\d+\.\s*/, '')), el('span', 'dots'), el('span', 'pn', pn(it.anchor)));
          li.append(a);
          ol.append(li);
        });
        // the appendix of diagrams
        if (input.sheets.length || input.inline.size) {
          const li = el('li');
          const a = el('a');
          a.href = '#appendix';
          a.append(el('span', 'num', ''), el('span', 'title', job.labels.diagrams), el('span', 'dots'), el('span', 'pn', pn('appendix')));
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
        // room for the numbers of a long list (100. is wider than 9.)
        if (b.content.ordered) list.style.paddingLeft = `${listPadding(b.content.items.length)}em`;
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
        // up to eight rows stay together wherever they fit on a page, not only under a heading (R8)
        if (b.content.rows.length <= TABLE_TOGETHER) t.classList.add('together');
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
    // a section that goes on with the last item of a list that was split before it (the signatures) has no space of its own above
    const sec = el('section', `${g.wide ? 'wide' : 'cols'}${g.nodes[0].classList.contains('joins-list') ? ' joined' : ''}`);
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
      // the page size of the sheet: the pages of one size are one file when the document is exported as one PDF per page size
      sec.dataset.file = `${s.sheet}|${s.orientation}`;
      sec.style.setProperty('page', `sheet-${s.sheet.replace(/\s/g, '')}-${s.orientation}`);
      // as high as the page area (10 mm margins), so that the mark of the sheet is in the middle of the page
      const size = SHEETS[s.sheet];
      const [w, h] = s.orientation === 'landscape' ? [size.h, size.w] : [size.w, size.h];
      sec.dataset.areaW = String(w - 20);
      sec.dataset.areaH = String(h - 20);
      sec.style.minHeight = `${h - 21}mm`;
      for (const it of s.items) sec.append(diagramFigure(it, job, input, anchorOf, issues, false));
      root.append(sec);
    }
  }
  // fonts: scripts the shipped fonts do not cover
  // a text that is shown without the inline patterns (a heading, a caption, a cell) has no use for the marks of literal characters
  const marked = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = marked.nextNode(); n; n = marked.nextNode()) if (n.textContent?.includes(LITERAL_MARK)) n.textContent = withoutLiteralMarks(n.textContent);
  const scripts = uncoveredScripts(root.textContent ?? '');
  if (scripts.length) issues.push({ code: 'font_fallback', severity: 'warning', message: `The text has ${scripts.join(', ')}: a system font is used (the fonts shipped with the app cover Latin and Cyrillic)` });
  // what must stay with what follows: the smoke checks look for each of them in the printed pages
  const keeps = [...root.querySelectorAll('.keep-next')].map((e) => ({ role: /^H[1-6]$/.test(e.tagName) || e.classList.contains('headwrap') ? ('heading' as const) : ('lead' as const), text: (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000) }));
  return { root, issues, sheetList: [...sheetList.entries()].sort((a, b) => SHEETS[a[0]].w - SHEETS[b[0]].w).map(([sheet, count]) => ({ sheet, count })), anchors, keeps, keepsWanted: blocks.filter((b) => b.type !== 'cover' && b.keep?.withNext).length };
}

/**
 * files: by_size (PRODUCTCREATOR-69, spec.document.export R8): the pages of one size are one file. A link whose target is on a page of another
 * size leads nowhere in its file: it stops being a link and shows the number of the page of the whole document as text (a contents line, a
 * list of diagrams and the references under a heading already have the number; the others get ` (p. N)` after them). Chromium makes the
 * named destinations of the links that are in the document, so every target of such a link stays the target of a link without a box, and
 * the page numbers of the next pass can still be read. Returns the number of links that were taken apart.
 */
export function unlinkOtherFiles(root: HTMLElement, job: Pick<PrintJob, 'page' | 'doc'>, pageNumbers: Record<string, number> | undefined): number {
  const textFile = `${job.page.size}|${job.page.orientation}`;
  const fileOf = (e: Element) => e.closest<HTMLElement>('section.sheet')?.dataset.file ?? textFile;
  const kept = new Set<string>();
  let count = 0;
  for (const a of [...root.querySelectorAll('a[href^="#"]')]) {
    const id = decodeURIComponent((a.getAttribute('href') as string).slice(1));
    const target = id ? document.getElementById(id) : null;
    if (!target || fileOf(target) === fileOf(a)) continue;
    count++;
    kept.add(id);
    a.removeAttribute('href');
    const page = pageNumbers?.[id];
    if (page && a instanceof HTMLAnchorElement && !a.closest('nav.contents, .diagram-refs, .diagram-list')) a.append(` (${job.doc.pageShort} ${page})`);
  }
  if (kept.size) {
    const holder = el('div', 'dest-keepers');
    holder.setAttribute('aria-hidden', 'true');
    for (const id of kept) {
      const a = el('a');
      a.setAttribute('href', `#${id}`);
      holder.append(a);
    }
    document.body.prepend(holder);
  }
  return count;
}

/**
 * Once the pages are in a window as wide as the text of a page (spec.document.layout R8, R9): a table whose words cannot all fit
 * is `tight`; words that break in the other tables, boxes whose border is too close to the edge and the tables with their place
 * are reported. A table split before the signatures gets the columns of its other part.
 */
export function finishLayout(root: HTMLElement, job: Pick<PrintJob, 'page'>): Omit<LayoutFindings, 'keeps' | 'keepsWanted' | 'marks'> {
  const mm = (px: number) => (px * 25.4) / 96;
  const { textMm, columnMm } = pageWidths(job);
  // the text has a right padding of 0.4 mm (print.css): a column is that much narrower in all
  const limit = (t: HTMLElement) => (((t.closest('section.cols') ? columnMm - 0.4 / job.page.columns : textMm - 0.4) * 96) / 25.4);
  const tables = [...root.querySelectorAll('table')] as HTMLTableElement[];
  const label = (t: HTMLElement) => (t.querySelector('th')?.textContent ?? t.textContent ?? '').trim().slice(0, 40);
  const tight: string[] = [];
  for (const t of tables) {
    if (t.offsetWidth > limit(t) + 0.5) {
      t.classList.add('tight');
      tight.push(label(t));
    }
  }
  const brokenWords: string[] = [];
  const range = document.createRange();
  for (const t of tables) {
    if (t.classList.contains('tight')) continue;
    const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (const m of node.data.matchAll(/[^\s\u{200b}]+/gu)) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 3)));
        if (tops.size > 1) brokenWords.push(m[0]);
      }
    }
  }
  const edge = (textMm * 96) / 25.4 - 1;
  const cutBorders = [...root.querySelectorAll('table, th, td, .party, .sign, blockquote')].filter((e) => e.getBoundingClientRect().right > edge).map((e) => (e.textContent ?? '').trim().slice(0, 30));
  const info: LayoutFindings['tables'] = [];
  let heading = '';
  for (const e of root.querySelectorAll('h1, h2, h3, h4, h5, h6, table')) {
    if (e.tagName !== 'TABLE') heading = (e.textContent ?? '').trim();
    else {
      const t = e as HTMLTableElement;
      // words per line of the longer texts of the table: a column that another one squeezes keeps one or two words on a line
      const per: number[] = [];
      for (const cell of t.querySelectorAll('tbody td')) {
        const words = (cell.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
        if (words < 6) continue;
        range.selectNodeContents(cell);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 3))).size;
        if (lines) per.push(words / lines);
      }
      per.sort((a, b) => a - b);
      const wordsPerLine = per.length ? Math.round(per[Math.floor(per.length / 2)] * 10) / 10 : 0;
      info.push({ header: label(t), heading, wide: !t.closest('section.cols'), widthMm: Math.round(mm(t.offsetWidth) * 10) / 10, columns: t.tHead?.rows[0]?.cells.length ?? 0, rows: t.tBodies[0]?.rows.length ?? 0, tight: t.classList.contains('tight'), wordsPerLine });
    }
  }
  return { tight, brokenWords, cutBorders, tables: info };
}

/** How many times as high as its header the column must be where a table starts: Chromium does not repeat a header taller than a quarter of it */
const HEADER_ROOM = 4.4;

/**
 * Chromium repeats the header of a table that goes on in another column or on another page only when the header is at most about a quarter of the height
 * of the column where the table starts (spec.document.layout R8). The columns of a section that starts low on a page are short there, so a section
 * with such a table gets an empty box before it that is `HEADER_ROOM` times as high as the real header (a header of several lines too). The box does not
 * fit the room that is left, so it goes to the next page and the section with it; its negative bottom margin gives the room back where it does fit.
 * Only a table near the start of its section matters: the stream of the section is measured in one column, and a table that starts further in begins
 * after the first break, in a column of full height. Wide tables are not in columns: they have the height of a page. Returns the number of boxes.
 */
export function keepTableHeaders(root: HTMLElement, job: Pick<PrintJob, 'page'>): number {
  const { textMm } = pageWidths(job);
  const columns = job.page.columns;
  let boxes = 0;
  for (const sec of root.querySelectorAll<HTMLElement>('section.cols')) {
    const tables = ([...sec.querySelectorAll('table')] as HTMLTableElement[]).filter((t) => t.tHead);
    if (!tables.length) continue;
    // the real heights of the headers in the columns, then the places in one column as wide as a column of the section
    const heights = tables.map((t) => (t.tHead as HTMLElement).getBoundingClientRect().height);
    sec.style.columnCount = '1';
    sec.style.width = `${(textMm - 0.4 - (columns - 1) * 8) / columns}mm`;
    const top = sec.getBoundingClientRect().top;
    const tops = tables.map((t) => t.getBoundingClientRect().top - top);
    sec.style.removeProperty('column-count');
    sec.style.removeProperty('width');
    // the columns start under the padding of the section
    const padding = Number.parseFloat(getComputedStyle(sec).paddingTop) || 0;
    let need = 0;
    tables.forEach((t, i) => {
      const room = HEADER_ROOM * heights[i];
      if (tops[i] < columns * room) need = Math.max(need, room + padding);
    });
    if (!need) continue;
    const box = el('div', 'header-room');
    box.style.height = `${Math.ceil(need)}px`;
    box.style.marginBottom = `${-Math.ceil(need)}px`;
    box.setAttribute('aria-hidden', 'true');
    sec.before(box);
    boxes++;
  }
  return boxes;
}

/** Width of a page of the document and of one column of its text, in mm */
export function pageWidths(job: Pick<PrintJob, 'page'>): { pageMm: number; textMm: number; columnMm: number } {
  const { size, orientation, bindingMm, columns } = job.page;
  const pageMm = orientation === 'landscape' ? (size === 'A4' ? 297 : 279.4) : size === 'A4' ? 210 : 215.9;
  const textMm = pageMm - 28 - bindingMm;
  return { pageMm, textMm, columnMm: (textMm - (columns - 1) * 8) / columns };
}

/** Does the node fit a box `mm` wide without any word being broken? Measured with the real fonts and styles. */
function fits(node: HTMLElement, mm: number): boolean {
  const probe = el('div', 'probe');
  probe.style.width = `${mm}mm`;
  probe.append(node);
  document.body.append(probe);
  const ok = node.offsetWidth <= probe.clientWidth + 0.5;
  probe.remove();
  return ok;
}

/** Index of the block after which the inline diagrams of the heading at `index` stand (spec.document.layout R5) */
export function inlineEnd(blocks: Pick<Block, 'type' | 'keep' | 'anchor' | 'content'>[], index: number, overview: boolean): number {
  const at = (i: number) => blocks[i];
  let j = index + 1;
  // the lines right under the heading belong to the heading
  while (at(j) && at(j).type !== 'heading' && (at(j).type === 'meta' || at(j).keep?.withNext)) j++;
  if (overview) {
    // after the value and the streams of the goal
    const value = at(j)?.type === 'text' && !at(j).anchor;
    if (value) return at(j + 1)?.type === 'items' && !at(j + 1).anchor ? j + 1 : j;
    if (at(j)?.type === 'items' && !at(j).anchor) return j;
    return at(j) && at(j).type !== 'heading' ? j : j - 1;
  }
  // otherwise at the end of its section: before the next heading of the same level or above
  const level = (at(index).content as { level: number }).level;
  let end = index;
  for (let k = index + 1; k < blocks.length; k++) {
    const b = at(k);
    if (b.type === 'heading' && (b.content as { level: number }).level <= level) break;
    end = k;
  }
  return end;
}

/** Left padding in em of an ordered list of `n` items: the widest number and its dot fit */
const listPadding = (n: number): number => Math.max(1.4, 0.9 + 0.55 * String(n).length);

/** The number of rows that stay together on a page (R8) */
const TABLE_TOGETHER = 8;

/**
 * Takes the last item out of a list into a list of its own that goes on with the numbers of the first (it stays with the signatures; the two
 * lists look like one: the margin between them is gone, see `ul.tail` in print.css); `whole`: nothing is left of the node.
 * A table is not cut into two tables (the header would be printed twice): the signatures become its last row, see `buildLayout`.
 */
function takeLast(node: HTMLElement): { node: HTMLElement; whole: boolean } {
  if (node.tagName === 'UL' || node.tagName === 'OL') {
    const lis = [...node.children].filter((c) => c.tagName === 'LI');
    if (lis.length > 1) {
      const list = el(node.tagName === 'OL' ? 'ol' : 'ul', 'tail');
      node.classList.add('split');
      if (list instanceof HTMLOListElement) {
        list.start = ((node as HTMLOListElement).start || 1) + lis.length - 1;
        list.style.paddingLeft = (node as HTMLElement).style.paddingLeft;
      }
      list.append(lis[lis.length - 1]);
      return { node: list, whole: false };
    }
  }
  return { node, whole: true };
}

/**
 * A list of more than one item or a table that can be split by a break: it is never cut into two lists or two tables (that would number the
 * items again, print the header twice and leave a gap); the layout asks the browser for a break between its first or last rows instead.
 * `tableRows`: a table has to have more rows than that (after a heading: more than eight, up to eight stay together, R8; before signatures: more than one).
 */
function splittable(node: HTMLElement, tableRows: number): boolean {
  if (node.tagName === 'UL' || node.tagName === 'OL') return [...node.children].filter((c) => c.tagName === 'LI').length > 1;
  if (node.tagName === 'TABLE') return [...(node as HTMLTableElement).tBodies].flatMap((b) => [...b.rows]).length > tableRows;
  return false;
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
