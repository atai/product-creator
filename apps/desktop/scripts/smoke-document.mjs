#!/usr/bin/env node
/**
 * Smoke checks of documents and scopes (PRODUCTCREATOR-19, -38) in the built desktop app:
 *
 *   node apps/desktop/scripts/smoke-document.mjs scope
 *
 * - scope: on the Doc page a filter by a ticket is shown, saved as a scope and, after a restart, picked and written
 *   to <spec.output>/scopes/<id> (spec.scope.select A5)
 *
 * - settings: on the Settings tab of the Documents page two parties are added and given roles in a document, saved, and seen again after a restart
 * - watermark: a document with a blocker has the watermark on every page of the PDF and the issue in the result; after the fix both are gone
 * - flow: a stress document (100-row table, a row taller than a page, long words and ids, headings near the end of a column) in
 *   1 and 2 columns, landscape and portrait, A4 and Letter: no overflow, no overlap, no heading left alone, table headers repeat
 * - diagrams: the PDF of this repository (ru, review, auto): overview at 10 pt or more, every detail whole at 6 pt or more on a sheet up to A1,
 *   the sizes of the pages are the chosen ones, every link between text, overview and details leads to the page of its target
 * - sheets: details fixed to A4 portrait; place: inline
 * - media: tall, wide and missing screens and a text in a third script
 * - pages: contents numbers equal the pages of their links; headers and footers on every page but the cover; unstable numbering; contrast
 *
 * - pdf: the PDFs of the three profiles: page sizes, selectable text, links, outline and tags; files: one is one PDF and no document gets a
 *   warning about files: by_size (spec.document.export A1)
 * - by-size: files: by_size gives one PDF per page size with the size in its name, the numbers of the whole document in every file, a link to a
 *   page of another file as the number in text; a second file that cannot be written leaves the earlier files of every size byte-identical and
 *   no temporary file (spec.document.export A6)
 * - html: the HTML file of a document with images and diagrams opens with no request but its own file and data URLs and has no script, its
 *   contents has links and no page numbers, and printed it has the page sizes of the PDF export (spec.document.export A7)
 * - failures: in the app, a cancel, a second export, a crash of the print window, a timeout (shortened), a read-only target and an edit
 *   during an export leave the earlier file byte-identical, no temporary file and no window (spec.document.export A3)
 * - print-settings: overviews on A1 and details on A3 in the settings change the previewed sheets and their list, are saved with the
 *   document and are in the PDF (spec.document.preview A1)
 * - preview: the preview of each profile has the pages of its PDF and its issues; after an edit it is out of date, is rebuilt on
 *   request, and a failed rebuild keeps it with the error (spec.document.preview A2)
 *
 * These render real PDFs with the print window of the built app and read them with pdfjs. The app is driven through its window; the file
 * a person would choose in the dialog is given by PC_SMOKE_EXPORT_PATH, and a fault of the print by PC_SMOKE_EXPORT_FAULT (slow, hang,
 * crash, write-second), which the app reads only under PC_SMOKE_TEST.
 *
 * Like smoke-screens.mjs the app runs with PC_SMOKE_TEST on a copy of this repository (`git clone --local`) and a
 * temporary app data folder; nothing of the repository or of the real app data is touched. It needs a build
 * (`pnpm desktop:build`); PC_SMOKE_APP_DIR=<folder with package.json and out/> runs another build.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(desktopDir, '../..');
const appDir = resolve(process.env.PC_SMOKE_APP_DIR || desktopDir);
const check = process.argv[2];
const IMPLEMENTED = ['scope', 'settings', 'watermark', 'flow', 'real', 'diagrams', 'sheets', 'media', 'pages', 'pdf', 'by-size', 'html', 'failures', 'print-settings', 'preview'];
if (!IMPLEMENTED.includes(check)) {
  console.error(`usage: smoke-document.mjs ${IMPLEMENTED.join('|')}`);
  process.exit(2);
}
if (!fs.existsSync(join(appDir, 'out/main/index.js'))) {
  console.error(`No build in ${appDir}/out: run pnpm desktop:build`);
  process.exit(2);
}

const work = fs.mkdtempSync(join(tmpdir(), 'pc-smoke-document-'));
const project = join(work, 'project');
const userData = join(work, 'user-data');
execFileSync('git', ['clone', '-q', '--local', repoDir, project]);


// the copy has what is committed; the catalog of the working tree (changes, drafts) is copied over it
for (const rel of execFileSync('git', ['ls-files', '-m', '-o', '--exclude-standard', 'docs/product', 'product-creator.yml', 'product-creator.documents.yml'], { cwd: repoDir, encoding: 'utf8' }).split('\n').filter(Boolean)) {
  fs.mkdirSync(dirname(join(project, rel)), { recursive: true });
  fs.copyFileSync(join(repoDir, rel), join(project, rel));
}

import { borderFindings, cutBorders, inspectPdf, openRenderer, sizeName, tablePartProblems, watermarkPixels } from './pdfInspect.mjs';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';

/** Renders documents with the print window of the built app (PC_SMOKE_DOCUMENT): the PDFs and the layout result of each job */
function renderJobs(jobs, label = 'render', projectDir = project) {
  const dir = fs.mkdtempSync(join(work, `${label}-`));
  const request = { jobs: jobs.map((j, i) => ({ ...j, out: join(dir, `${i}-${j.name}.${j.format === 'html' ? 'html' : 'pdf'}`) })) };
  fs.writeFileSync(join(dir, 'request.json'), JSON.stringify(request));
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', projectDir], { env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: projectDir === project ? userData : `${userData}-${projectDir.split('/').pop()}`, PC_SMOKE_DOCUMENT: join(dir, 'request.json') }, encoding: 'utf-8', timeout: 600_000, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024 });
  const out = `${result.stdout}\n${result.stderr}`;
  const at = out.indexOf('PC_SMOKE_RESULT ');
  if (at < 0) throw new Error(`${label}: no PC_SMOKE_RESULT\n${out.slice(-2500)}`);
  const text = out.slice(at + 'PC_SMOKE_RESULT '.length);
  let depth = 0;
  let end = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) {
      end = i + 1;
      break;
    }
  }
  const results = JSON.parse(text.slice(0, end));
  if (typeof results.error === 'string') throw new Error(`${label}: the render failed: ${results.error.slice(0, 1500)}`);
  return Object.fromEntries(request.jobs.map((j) => [j.name, { ...results[j.name], pdf: j.out, file: j.out }]));
}

const writeDocuments = (yamlText) => fs.writeFileSync(join(project, 'product-creator.documents.yml'), yamlText);
const png = (w, h) => {
  const crc = (buf) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 0;
  const rows = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows[y * (w + 1) + 1 + x] = (x * 255) / w;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};

/**
 * A small project of its own with one feature, a customer and a contractor and one ru contract, every text of them translated into ru
 * (with the fingerprints the catalog stamps on save), so that the real check of the contract has no blocker. `addUntranslated` adds
 * one requirement without its ru text: the same check then has exactly one blocker.
 */
function miniProject() {
  const dir = fs.mkdtempSync(join(work, 'mini-'));
  const fp = (s) => createHash('sha256').update(s).digest('hex').slice(0, 8);
  const write = (rel, value) => {
    fs.mkdirSync(dirname(join(dir, rel)), { recursive: true });
    fs.writeFileSync(join(dir, rel), JSON.stringify(value, null, 2));
  };
  // texts by path with their ru, and the entry with `i18n.ru` and the fingerprints of the primary texts
  const translated = (entry, pairs) => ({ ...entry, i18n: { ru: { ...Object.fromEntries(pairs.map(([p, , ru]) => [p, ru])), _source: Object.fromEntries(pairs.map(([p, en]) => [p, fp(en)])) } } });
  write('product-creator.yml', {
    version: 2, id: '6f1c2f0e-3c1b-4d55-9d0a-0a9a5a1b7c01', slug: 'mini', name: 'Mini', description: 'A small shop', docs: 'docs', catalogRoot: 'docs/product', vision: 'Sell things',
    goals: [{ id: 'G1', name: 'Checkout in a minute', description: 'From cart to order' }], languages: ['en', 'ru'],
    i18n: { ru: { description: 'Небольшой магазин', vision: 'Продавать', goals: { G1: { name: 'Оформление за минуту', description: 'От корзины до заказа' } } } },
  });
  write('docs/product/app/service.pc.yml', { id: '0b7f6d2a-52a4-4bfa-8d2e-5a2a1d9c3e02', slug: 'app', name: 'App', path: 'app', codeBasePath: 'app' });
  const feature = (extraRequirement) => ({
    id: 'shop.order.create', name: 'Create an order', bounded_context: 'shop', entity: 'order', action: 'create', owner: 'team', lifecycle: 'approved',
    requirements: [{ id: 'R1', text: 'A buyer creates an order', priority: 'must' }, ...(extraRequirement ? [{ id: 'R2', text: 'A buyer pays by card', priority: 'must' }] : [])],
    acceptance: [{ id: 'A1', covers: ['R1'], given: 'a cart', when: 'the buyer pays', then: 'an order exists' }],
    i18n: { ru: { name: 'Создать заказ', requirements: { R1: { text: 'Покупатель создаёт заказ' } }, acceptance: { A1: { given: 'корзина', when: 'покупатель платит', then: 'заказ есть' } } } },
  });
  write('docs/product/app/features/shop/order.create.yml', feature(false));
  const party = (id, name, ruName, tax, signatory) => translated({ id, name, details: [{ label: 'Tax', value: tax }], signatory: { name: signatory } }, [['name', name, ruName], ['details.0.label', 'Tax', 'ИНН'], ['details.0.value', tax, tax]]);
  const doc = translated({ id: 'mini', name: 'Mini contract', profile: 'contract', language: 'ru', number: '1', version: '1.0', date: '2026-11-30', parties: [{ party: 'acme', role: 'customer' }, { party: 'dev', role: 'contractor' }] }, [['name', 'Mini contract', 'Малый договор']]);
  write('product-creator.documents.yml', { version: 1, parties: [party('acme', 'Acme', 'Акме', '1', 'Ann'), party('dev', 'Globex', 'Глобекс', '2', 'Bob')], brands: [], documents: [doc] });
  return { dir, addUntranslated: () => write('docs/product/app/features/shop/order.create.yml', feature(true)) };
}

const block = (type, content, extra = {}) => ({ type, placement: extra.placement ?? 'flow', ...extra, content });
const pad = (n) => String(n).padStart(3, '0');
/** Text of the stress document: a 100-row table, a row taller than a page, long words and ids, headings that fall near the end of a column */
function stressBlocks() {
  const blocks = [block('cover', { title: 'Stress', profile: 'review', draft: false }, { placement: 'wide', anchor: 'cover' })];
  const sentence = 'The buyer creates an order and the system keeps the order until it is paid, shipped or cancelled by the buyer. ';
  for (let k = 1; k <= 24; k++) {
    blocks.push(block('heading', { level: 2, text: `Stress heading ${pad(k)}` }, { anchor: `h${k}`, keep: { withNext: true } }));
    blocks.push(block('text', { text: sentence.repeat(1 + ((k * 7) % 6)) }));
    if (k === 3) blocks.push(block('text', { text: `Word ${'x'.repeat(160)} and ids catalog.dataflow.show.very_long_identifier_that_must_break/and-continue-here.more_parts_after_the_dot ${'y'.repeat(90)}` }));
    if (k === 5) blocks.push(block('table', { header: ['ColA', 'ColB'], rows: Array.from({ length: 100 }, (_, i) => [`row ${pad(i + 1)}`, `value ${i + 1} ${'word '.repeat(i % 5)}`]) }, { placement: 'auto' }));
    if (k === 9) blocks.push(block('table', { header: ['Wide1', 'Wide2', 'Wide3', 'Wide4', 'Wide5'], rows: Array.from({ length: 12 }, (_, i) => [`a${i}`, `b${i}`, `c${i}`, `d${i}`, `e${i}`]) }, { placement: 'auto' }));
    if (k === 12) blocks.push(block('table', { header: ['Tall', 'Cell'], rows: [['one', `${'A row that is much taller than a page of the document and has to be split. '.repeat(260)}`]] }, { placement: 'auto' }));
  }
  return blocks;
}
const keepNext = { keep: { withNext: true } };
/** What the stress document adds for the text side (spec.document.layout R8, R9): headings, labels and lines before lists, wide screens and tables at every height; table groups; words that fit and words that cannot */
function extraBlocks() {
  const blocks = [];
  const filler = (k) => block('text', { text: `Filler ${k}. ` + 'The system keeps the order until it is paid, shipped or cancelled by the buyer. '.repeat(1 + (k % 4)) });
  const label = (text) => block('text', { text }, keepNext);
  const list = (n, prefix) => block('items', { items: Array.from({ length: n }, (_, i) => `**${prefix}${i + 1}** An item of the list with some words so that it takes a line or two in a column of the page.`) });
  const shot = (id) => block('screen', { screen: { id, title: id, file: 'screens/media/wide.png', exists: true }, caption: id, missingText: 'none' }, { placement: 'auto' });
  for (let k = 1; k <= 36; k++) {
    blocks.push(filler(k), filler(k + 100));
    blocks.push(block('heading', { level: 3, text: `Keep heading ${pad(k)}` }, { anchor: `kh${k}`, keep: { withNext: true } }));
    // a status line of one line, and (every second one) of four or more lines: it is never split between columns or pages
    if (k % 3 === 0) blocks.push(block('meta', { parts: ['*implemented*', 'Component: web', `Tickets: T-${k}`, ...(k % 2 === 0 ? [`added 2026-11-30 06:03 UTC, changed 2026-11-30 07:39 UTC, tickets ${Array.from({ length: 12 }, (_, i) => `PRODUCT-${k}${i}`).join(', ')}, see also ${Array.from({ length: 8 }, (_, i) => `feature.part${i}`).join(' ')}`] : [])] }, keepNext));
    if (k % 3 === 1 && k % 2 === 0) blocks.push(block('meta', { parts: [`*draft* ${'a long status line with many words '.repeat(9)}`] }, keepNext));
    if (k % 3 === 1) blocks.push(label(`Label before a list ${pad(k)}`), list(2 + (k % 3), 'A'));
    if (k % 3 === 2) blocks.push(label(`Label before a wide screen ${pad(k)}`), shot(`shot${k}`));
    if (k % 3 === 0) blocks.push(block('table', { header: ['Name', 'Value'], rows: [['one', 'first'], ['two', 'second']] }, { placement: 'auto' }));
  }
  const table = (words, columns = 3) => block('table', { header: Array.from({ length: columns }, (_, i) => `H${i + 1}`), rows: [Array.from({ length: columns }, (_, i) => words[i % words.length]), Array.from({ length: columns }, (_, i) => `${words[(i + 1) % words.length]} and more words`)] }, { placement: 'auto' });
  const head = (level, text) => block('heading', { level, text }, { anchor: text.replace(/\s/g, '-'), keep: { withNext: true } });
  const narrow = (n) => block('table', { header: ['Term', 'Meaning'], rows: [[`t${n}`, 'short']] }, { placement: 'auto' });
  const wide = block('table', { header: ['W1', 'W2', 'W3', 'W4', 'W5'], rows: [['a', 'b', 'c', 'd', 'e']] }, { placement: 'auto' });
  // groups: only headings between the tables (all are wide when one is), a paragraph between, no wide table
  blocks.push(head(2, 'Group one'), head(3, 'G1 narrow A'), narrow(1), head(4, 'G1 narrow B'), narrow(2), head(3, 'G1 narrow C'), narrow(3), head(3, 'G1 wide'), wide);
  const gap = () => block('text', { text: 'A paragraph that ends the group of tables above.' });
  blocks.push(gap(), head(2, 'Group two'), head(3, 'G2 narrow A'), narrow(4), block('text', { text: 'A paragraph between the tables.' }), head(3, 'G2 narrow B'), narrow(5), gap(), head(3, 'G2 wide'), wide);
  blocks.push(gap(), head(2, 'Group three'), head(3, 'G3 narrow A'), narrow(6), head(3, 'G3 narrow B'), narrow(7));
  // column widths: words that fit a column, words that fit only the full width, words that fit nowhere
  blocks.push(gap(), head(3, 'W fits'), table(['documents', 'customers', 'suppliers'], 3));
  blocks.push(gap(), head(3, 'W full'), table(['a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24)], 3));
  blocks.push(gap(), head(3, 'W nowhere'), table(['x'.repeat(70), 'y'.repeat(70), 'z'.repeat(70)], 3));
  // a heading before a table of more than eight rows and before a paragraph of many lines, at every height of a column (R9, R8): only the start of the
  // content stays with the heading; the rest may go on in the next column or on the next page
  const longTable = (n) => block('table', { header: ['Long A', 'Long B'], rows: Array.from({ length: 14 }, (_, i) => [`cell ${n}.${i + 1}`, `value of the row ${i + 1} with some words`]) }, { placement: 'auto' });
  for (let k = 1; k <= 14; k++) {
    for (let f = 0; f < k % 7; f++) blocks.push(filler(300 + 10 * k + f));
    blocks.push(head(3, `Long table ${pad(k)}`), ...(k % 2 === 0 ? [block('meta', { parts: ['*implemented*', 'Component: web', `Tickets: L-${k}`] }, keepNext)] : []), longTable(k));
    blocks.push(head(3, `Long text ${pad(k)}`), block('text', { text: `Long ${k}. ` + 'A paragraph of many lines that goes on after its heading for more than a column. '.repeat(30) }));
  }
  // marks of plain text (spec.document.compose R12): a name with brackets and stars is shown as it is, emphasis around it still works,
  // and a mark that an author wrote (two in a row) is neither lost nor read as a mark
  const M = MARK;
  blocks.push(block('text', { text: `Marked name Link ${M}[EN${M}] and ${M}*plain${M}* is shown as it is, *emphasis* stays, and an author mark: q${M}${M}r.` }));
  return blocks;
}
const MARK = String.fromCharCode(0xfdd2);
/**
 * Tables of 16 rows after a wide table and a paragraph, so that the columns of their section start at many heights of a page (the room that is left
 * under a wide table), with a header of one line (`Hone`) and one of several lines (`Hmany`): Chromium repeats a header only when it is small next to
 * the column where the table starts, so a section that starts low on a page must move to the next one (spec.document.layout R8).
 */
const HEADER_CASES = 24;
function headerBlocks() {
  const blocks = [];
  const wide = (rows) => block('table', { header: ['V1', 'V2', 'V3', 'V4', 'V5'], rows: Array.from({ length: rows }, (_, i) => ['a', 'b', 'c', 'd', `e${i}`]) }, { placement: 'auto' });
  for (let n = 1; n <= HEADER_CASES; n++) {
    const many = n % 2 === 0;
    const header = many ? ['Hmany', 'A header of several lines in a narrow column: the words of the header that make its row as high as four or five lines of the text of the table, and more words to be sure. '.repeat(2)] : ['Hone', 'Value'];
    const key = many ? 'p' : 'q';
    blocks.push(block('heading', { level: 2, text: `Header case ${pad(n)}` }, { anchor: `hc${n}`, keep: { withNext: true } }), wide(1 + ((n * 7) % 31)));
    blocks.push(block('text', { text: `A paragraph between the wide table and the table of case ${n}.` }));
    blocks.push(block('heading', { level: 3, text: `Header table ${pad(n)}` }, { anchor: `ht${n}`, keep: { withNext: true } }));
    blocks.push(block('table', { header, rows: Array.from({ length: 16 }, (_, i) => [`${key}${n}x${i + 1}`, `value of the row ${i + 1} with some words`]) }, { placement: 'auto' }));
    // a paragraph ends the group of tables: without it the next wide table would make this one wide too
    blocks.push(block('text', { text: `End of case ${n}.` }));
  }
  return blocks;
}
/**
 * Tables of 4 to 8 rows after a paragraph (no heading before them) at many places of a column and a page: each stays whole in one column of one page
 * when it fits (spec.document.layout R8). A paragraph of a different length before each table moves it over the height of a column.
 */
const SMALL_TABLES = 24;
function smallTableBlocks() {
  const blocks = [];
  for (let n = 1; n <= SMALL_TABLES; n++) {
    blocks.push(block('text', { text: `Small table ${n}. ` + 'A paragraph that stands before a small table and moves it down the column. '.repeat(1 + ((n * 5) % 9)) }));
    blocks.push(block('table', { header: ['Sm', 'Meaning'], rows: Array.from({ length: 4 + (n % 5) }, (_, i) => [`s${n}r${i + 1}`, `short value ${i + 1}`]) }, { placement: 'auto' }));
  }
  return blocks;
}
/** The small tables (smallTableBlocks) whose rows are not all in one column of one page */
function smallTableProblems(pdf) {
  const problems = [];
  for (let n = 1; n <= SMALL_TABLES; n++) {
    const at = [];
    for (const page of pdf.pages) for (const i of page.items) if (new RegExp(`^s${n}r\\d+$`).test(i.str)) at.push({ page: page.number, right: i.x >= page.widthMm / 2 - 3 });
    const wanted = 4 + (n % 5);
    if (at.length !== wanted) problems.push(`table ${n}: ${at.length} of ${wanted} rows found`);
    else if (new Set(at.map((a) => `${a.page}${a.right}`)).size > 1) problems.push(`table ${n} is split`);
  }
  return problems;
}
/**
 * Every part of a table in every column of every page: its header is there once above its first row (found in the text of the PDF; `keyOf` gives
 * the number of the table from the text of the first cell of a row, or nothing). A table that goes on in another column or on another page,
 * also from column 2 of one page to column 1 of the next, has its header there; one that goes on with no break has no second header.
 * Returns `{ problems, parts }`; `parts` is the number of columns with a part of a table.
 */
function tableStarts(pdf, header, keyOf) {
  const problems = [];
  let parts = 0;
  for (const page of pdf.pages) {
    if (isSheet(page)) continue;
    const mid = page.widthMm / 2;
    for (const right of [false, true]) {
      const tokens = page.items
        .filter((i) => i.y > 20 && i.y < page.heightMm - 12 && (i.x >= mid - 3) === right)
        .map((i) => (i.str === header ? { t: 'H', y: i.y } : keyOf(i.str) !== undefined ? { t: 'R', k: keyOf(i.str), y: i.y } : undefined))
        .filter(Boolean)
        .sort((a, b) => a.y - b.y);
      if (tokens.length) parts++;
      for (const p of tablePartProblems(tokens)) problems.push(`${page.number}${right ? 'r' : 'l'}: ${p}`);
    }
  }
  return { problems, parts };
}
/** The headings before the tables of 14 rows (extraBlocks): the first row stands in the column of the heading, below it; `split`: tables that go on elsewhere */
function longTableFindings(pdf) {
  const apart = [];
  let count = 0;
  let split = 0;
  for (let k = 1; k <= 14; k++) {
    // the rows come in reading order; the first cell of a row is "cell k." (the id breaks after the dot) and its number
    const found = (text) => pdf.pages.flatMap((page) => page.items.filter((x) => x.str === text).map((i) => ({ page, i })));
    const head = found(`Long table ${pad(k)}`)[0];
    const rows = found(`cell ${k}.`);
    const first = rows[0];
    const last = rows[13];
    if (!head || rows.length !== 14) continue;
    count++;
    const column = (p) => Math.abs(p.i.x - head.i.x) < head.page.widthMm / 2 - 5;
    if (first.page !== head.page || !column(first) || first.i.y <= head.i.y) apart.push(`${head.page.number}:Long table ${pad(k)}`);
    if (last.page !== first.page || !column(last) || last.i.y < first.i.y) split++;
  }
  return { apart, count, split };
}
const items = (page) => page.items.filter((i) => i.y > 22 && i.y < page.heightMm - 20);

/** Findings of a flow PDF: text outside the page, text on text, a heading with nothing under it in its column */
function flowFindings(pdf) {
  const overflow = [];
  const overlap = [];
  const alone = [];
  for (const page of pdf.pages) {
    for (const i of page.items) if (i.x < -0.5 || i.x + i.w > page.widthMm + 0.5 || i.y < 0 || i.y > page.heightMm + 0.5) overflow.push(`${page.number}:${i.str.slice(0, 30)}`);
    const body = items(page);
    for (let a = 0; a < body.length; a++) {
      for (let b = a + 1; b < body.length; b++) {
        const p = body[a];
        const q = body[b];
        const w = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        const h = Math.min(p.y, q.y) - Math.max(p.y - p.h, q.y - q.h);
        if (w > 1 && h > p.h * 0.6 && Math.abs(p.y - q.y) < p.h * 0.4 && Math.abs(p.x - q.x) < 0.2 && p.str === q.str) continue;
        if (w > 1.5 && h > Math.min(p.h, q.h) * 0.5 && Math.abs(p.y - q.y) < Math.min(p.h, q.h) * 0.5) overlap.push(`${page.number}:${p.str.slice(0, 20)}|${q.str.slice(0, 20)}`);
      }
    }
    for (const h of body.filter((i) => /^Stress heading \d+$/.test(i.str))) {
      const column = body.filter((i) => Math.abs(i.x - h.x) < page.widthMm / 2 - 5 && i.y > h.y + 1);
      if (!column.length) alone.push(`${page.number}:${h.str}`);
    }
  }
  return { overflow, overlap, alone };
}


const clean = (s) => s.replace(/[\u{200b}\s]+/gu, '');
const isSheet = (page) => / · (A\d|Letter|Tabloid|ANSI [CD])\b/.test(page.text);
/**
 * What must stay with what follows (the layout lists the real headings, labels and lines under them, `keeps`): each is found in the
 * text of the PDF, in order, and the next text of the page body must be below it. A heading, a label or a line that is followed by
 * the top of the next column or page is left alone. What this cannot see: text that is not in the PDF text (images), and a
 * keep whose first words equal an earlier text (it reports it as not found, which fails too).
 */
function keepFindings(pdf, keeps) {
  const flat = [];
  // pages of sheets (their footer names the sheet) hold diagrams, not text
  for (const page of pdf.pages) if (!isSheet(page)) for (const i of page.items) if (i.y > 20 && i.y < page.heightMm - 18) flat.push({ page, i });
  let cursor = 0;
  const notFound = [];
  const alone = [];
  const split = [];
  for (const k of keeps) {
    const want = clean(k.text);
    if (!want) continue;
    // the first items, joined, are the beginning of the text of the keep
    let at = -1;
    let end = -1;
    for (let n = cursor; n < flat.length && at < 0; n++) {
      let joined = '';
      for (let m = n; m < flat.length && m < n + 8 && flat[m].page === flat[n].page; m++) {
        joined += clean(flat[m].i.str);
        if (!want.startsWith(joined)) break;
        // (24 characters: the same words in a cell of a table, such as a type name, are not the heading)
        if (joined.length >= Math.min(want.length, 24)) { at = n; end = m; break; }
      }
    }
    if (at < 0) { notFound.push(k.text.slice(0, 40)); continue; }
    // the rest of its text may take more items and lines
    // (found by its end: the last characters of the text, in the items from its start on, whatever page or column they are on)
    let got = clean(flat.slice(at, end + 1).map((x) => x.i.str).join(''));
    const tail = want.slice(-12);
    let complete = got.length >= want.length - 4 && got.endsWith(tail);
    for (let m = end + 1; !complete && m < flat.length && m < at + 150; m++) {
      got += clean(flat[m].i.str);
      if (got.length >= want.length - 4 && got.endsWith(tail)) { end = m; complete = true; }
    }
    if (!complete) { notFound.push(`end of ${k.text.slice(0, 30)}`); continue; }
    cursor = end + 1;
    // all of the text of the keep is together: on one page, in one column (its lines go down; a jump up is the next column)
    const parts = flat.slice(at, end + 1);
    if (parts.some((x, j) => j > 0 && (x.page !== parts[j - 1].page || x.i.y < parts[j - 1].i.y - 0.5))) split.push(`${flat[at].page.number}:${k.text.slice(0, 40)}`);
    const next = flat[end + 1];
    const last = flat[end];
    // an image below it is its content (its caption may stand in the footer zone, which is not read)
    const imageBelow = last.page.images.some((m) => m.yMm >= last.i.y - 1);
    if ((!next || next.page !== last.page || next.i.y < last.i.y - 0.5) && !(imageBelow && (!next || next.page !== last.page))) alone.push(`${last.page.number}:${k.text.slice(0, 40)}`);
  }
  return { notFound, alone, split, count: keeps.length };
}

/** Text outside the page, on other text (the flow checks), the cut borders of the rendered pages, and the layout's own findings */
async function borderProblems(file, pdf) {
  const r = await openRenderer(file);
  const cuts = [];
  try {
    for (const page of pdf.pages) {
      if (isSheet(page)) continue;
      const img = await r.page(page.number, 1.5);
      const pt = (mm) => (mm / 25.4) * 72 * img.scale;
      // only the edges of the printed area (14 mm margins; no binding in these documents) can clip a border
      const left = Math.min(...page.items.filter((i) => i.y > 20).map((i) => i.x), page.widthMm / 2);
      const found = cutBorders(img, { left: pt(left - 1), right: pt(page.widthMm - 14) });
      // lines inside an image (a screen) are the image's own
      for (const c of found) if (!page.images.some((m) => c.y >= pt(m.yMm) - 2 && c.y <= pt(m.yMm + m.heightMm) + 2)) cuts.push(`${page.number}@${Math.round(c.y / img.scale)}pt ${c.missing}`);
      // every line of every table and box once, on all four sides (the exact lines of the PDF; the places of images are left out)
      const skip = page.images.map((m) => ({ x0: (m.xMm / 25.4) * 72, y0: (m.yMm / 25.4) * 72, x1: ((m.xMm + m.widthMm) / 25.4) * 72, y1: ((m.yMm + m.heightMm) / 25.4) * 72 }));
      const lines = borderFindings(page.lines, skip);
      for (const o of lines.open) cuts.push(`${page.number}@${Math.round(o.y)}pt open ${o.side}`);
      for (const d of lines.double) cuts.push(`${page.number}@${Math.round(d.y)}pt double ${d.direction}`);
    }
  } finally {
    await r.close();
  }
  return cuts;
}

const HELPERS = `
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const type = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300); };
const select = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); await sleep(1500); };
const button = (label) => $$('button').find((b) => b.innerText.trim().startsWith(label));
`;
const script = (body) => `(async () => { ${HELPERS} ${body} })()`;

function run(env, projectDir = project, timeout = 120_000) {
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', projectDir], {
    env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: projectDir === project ? userData : `${userData}-${projectDir.split('/').pop()}`, PC_SMOKE_EVAL_WAIT: '800', ...env },
    encoding: 'utf-8',
    timeout,
    killSignal: 'SIGKILL',
  });
  const out = `${result.stdout}\n${result.stderr}`;
  const at = out.indexOf('PC_SMOKE_RESULT ');
  if (at < 0) throw new Error(`no PC_SMOKE_RESULT\n${out.slice(-2000)}`);
  const text = out.slice(at + 'PC_SMOKE_RESULT '.length);
  let depth = 0;
  let end = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}' && --depth === 0) {
      end = i + 1;
      break;
    }
  }
  return JSON.parse(text.slice(0, end));
}

/** Words per line (the median of the longer cells of a table) under which a column of the table is squeezed by another one */
const MIN_WORDS_PER_LINE = 2.2;
const failures = [];
function expect(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (expected ${JSON.stringify(expected)})`}`);
  if (!ok) failures.push(label);
}

try {
  if (check === 'scope') {
    const ticket = 'PRODUCTCREATOR-46';
    // 1. a filter by a ticket is shown and saved as a scope
    const first = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/doc'; await sleep(4000);
        const out = { whole: $('article')?.innerText.includes('This spec covers a part of the product') ?? false };
        await select($('[data-testid=doc-scope-pick]'), 'filter');
        await type($('[data-testid=doc-scope-tickets]'), ${JSON.stringify(ticket)});
        await sleep(3000);
        out.note = $('[data-testid=doc-scope-note]')?.innerText ?? null;
        out.part = $('article')?.innerText.includes('This spec covers a part of the product') ?? false;
        await type($('[data-testid=doc-scope-id]'), 'release-46');
        await type($('[data-testid=doc-scope-name]'), 'Release 46');
        // saving changes the project: the window reloads itself, so the script ends with the click
        $('[data-testid=doc-scope-save]').click();
        return out;`),
      PC_SMOKE_EVAL_WAIT: '4000',
    });
    expect('the whole spec is not a part', first.eval.whole, false);
    expect('the filter by a ticket is shown as a part of the product', [first.eval.part, Boolean(first.eval.note)], [true, true]);
    expect('the scope is in product-creator.yml', /release-46/.test(fs.readFileSync(join(project, 'product-creator.yml'), 'utf8')), true);
    // 2. after a restart the saved scope is picked and written
    const second = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/doc'; await sleep(4000);
        const options = $$('[data-testid=doc-scope-pick] option').map((o) => o.value);
        await select($('[data-testid=doc-scope-pick]'), 'scope:release-46');
        await sleep(2500);
        const out = { options, name: $('[data-testid=doc-scope-note]')?.innerText ?? null };
        button('Write files').click(); await sleep(4000);
        return out;`),
    });
    expect('after a restart the saved scope is offered', second.eval.options.includes('scope:release-46'), true);
    expect('the scope is shown with its name', (second.eval.name ?? '').includes('Release 46'), true);
    const manifest = join(project, 'docs/spec/scopes/release-46/agent/manifest.json');
    expect('the scope is written to <output>/scopes/<id>', fs.existsSync(manifest), true);
    expect('its spec for people is there', fs.existsSync(join(project, 'docs/spec/scopes/release-46/en/spec.md')), true);
    if (fs.existsSync(manifest)) expect('its manifest says it is a part, with the ticket', JSON.parse(fs.readFileSync(manifest, 'utf8')).scope?.filter, { tickets: [ticket] });
  }


  if (check === 'settings') {
    const first = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/doc?tab=settings'; await sleep(4000);
        const out = { builtin: $$('[data-testid^=document-]').length };
        $('[data-testid=party-add]').click(); await sleep(300);
        $('[data-testid=party-add]').click(); await sleep(300);
        await type($('[data-testid=party-id-0]'), 'acme'); await type($('[data-testid=party-name-0]'), 'Acme Ltd');
        await type($('[data-testid=party-id-1]'), 'globex'); await type($('[data-testid=party-name-1]'), 'Globex GmbH');
        // the second built-in document is the contract: the two parties get roles in it
        $('[data-testid=doc-1-party-add]').click(); await sleep(300);
        $('[data-testid=doc-1-party-add]').click(); await sleep(300);
        await select($('[data-testid=doc-1-party-0]'), 'acme'); await select($('[data-testid=doc-1-role-0]'), 'customer');
        await select($('[data-testid=doc-1-party-1]'), 'globex'); await select($('[data-testid=doc-1-role-1]'), 'contractor');
        $('[data-testid=documents-save]').click(); await sleep(2500);
        out.errors = $('[data-testid=documents-errors]')?.innerText ?? null;
        return out;`),
    });
    expect('the page shows the three built-in documents', first.eval.builtin, 3);
    expect('saving is accepted', first.eval.errors, null);
    const file = fs.readFileSync(join(project, 'product-creator.documents.yml'), 'utf8');
    expect('the file has both parties and their roles in the contract', [/id: acme/.test(file), /id: globex/.test(file), /role: customer/.test(file), /role: contractor/.test(file)], [true, true, true, true]);
    const second = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/doc?tab=settings'; await sleep(4000);
        return { names: $$('[data-testid^=party-name-]').map((i) => i.value), ids: $$('[data-testid^=party-id-]').map((i) => i.value), parties: [0, 1].map((j) => $('[data-testid=doc-1-party-' + j + ']')?.value), roles: [0, 1].map((j) => $('[data-testid=doc-1-role-' + j + ']')?.value) };`),
    });
    expect('after a restart the two parties are the same', [second.eval.ids, second.eval.names], [['acme', 'globex'], ['Acme Ltd', 'Globex GmbH']]);
    expect('after a restart the roles in the document are the same', [second.eval.parties, second.eval.roles], [['acme', 'globex'], ['customer', 'contractor']]);
    // a refusal comes with the field and the file stays as it was
    const refused = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/doc?tab=settings'; await sleep(4000);
        // two columns on A4 portrait with the binding of the contract are narrower than 80 mm after margins
        await select($('[data-testid=doc-1-columns]'), '2');
        const binding = $$('[data-testid=document-1] input[type=number]')[0]; await type(binding, '30');
        $('[data-testid=documents-save]').click(); await sleep(2000);
        return { errors: $('[data-testid=documents-errors]')?.innerText ?? null };`),
    });
    expect('a refusal names the field and the reason', /documents\[1\]\.page\.columns/.test(refused.eval.errors ?? ''), true);
    expect('the file is as it was', fs.readFileSync(join(project, 'product-creator.documents.yml'), 'utf8'), file);
  }

  // ---------------------------------------------------------------------------------------------------------------
  const docYaml = (docs, extra = '') => `version: 1\nparties:\n  - { id: acme, name: Acme, details: [{ label: Tax, value: "1" }], signatory: { name: Ann } }\n  - { id: globex, name: Globex, details: [{ label: Tax, value: "2" }], signatory: { name: Bob } }\nbrands:\n  - { id: pale, accent: "#ffff99" }\n  - { id: plain, accent: "#224488" }\n${extra}documents:\n${docs}\n`;
  const draftWords = (pdf) => pdf.pages.map((p) => p.items.some((i) => i.str === 'Draft' && i.size >= 50));
  const isTextPage = (p) => sizeName(p.widthMm, p.heightMm) === 'A4 landscape' && !/Diagram \d+:/.test(p.text);

  if (check === 'watermark') {
    // a logo that is missing is a blocker for every profile
    writeDocuments(docYaml('  - { id: wm, name: Watermark, profile: overview, language: en, diagrams: { overview: none, details: [] }, parties: [{ party: acme, role: customer }] }', ''));
    const broken = fs.readFileSync(join(project, 'product-creator.documents.yml'), 'utf8').replace('{ id: acme, name: Acme,', '{ id: acme, logo: missing.png, name: Acme,');
    fs.writeFileSync(join(project, 'product-creator.documents.yml'), broken);
    // a file with a missing logo is broken: the built-in documents are used and the check reports it
    const small = { diagrams: { overview: 'none', details: [], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' }, parts: { parts: [], warnings: [] } };
    const first = renderJobs([{ name: 'with-blocker', document: 'overview', patch: small }], 'watermark-1');
    const a = await inspectPdf(first['with-blocker'].pdf);
    expect('the issue is in the result', first['with-blocker'].issues.some((i) => i.code === 'settings_broken' || i.code === 'logo_missing'), true);
    expect('the watermark "Draft" is on every page', draftWords(a).filter(Boolean).length, a.pageCount);
    // the fix: no logo
    writeDocuments(docYaml('  - { id: wm, name: Watermark, profile: overview, language: en, diagrams: { overview: none, details: [] }, parties: [{ party: acme, role: customer }] }', ''));
    const second = renderJobs([{ name: 'fixed', document: 'wm', patch: small }], 'watermark-2');
    const b = await inspectPdf(second.fixed.pdf);
    expect('after the fix there is no blocker', second.fixed.issues.filter((i) => i.severity === 'blocker'), []);
    expect('after the fix no page has the watermark', draftWords(b).filter(Boolean).length, 0);

    // every page of every kind of sheet shows the mark once, whole, in the middle, larger on larger sheets, in every language (R4, A3)
    const WORDS = { ru: 'Черновик', en: 'Draft', de: 'Entwurf' };
    const dg = (o) => `diagrams: { ${o} }`;
    // contracts: the ru ones have the blockers of the real catalog (untranslated texts); the en ones have exactly one, a missing date
    const who = 'number: "1", version: "1", parties: [{ party: acme, role: customer }, { party: globex, role: contractor }]';
    const docs = [
      ['wm-ru-a4', `profile: contract, language: ru, date: "2026-01-01", ${who}, ${dg('overviewSheet: A1, detailSheet: A4, orientation: landscape')}`],
      ['wm-ru-a2', `profile: contract, language: ru, date: "2026-01-01", ${who}, ${dg('overviewSheet: A1, detailSheet: A2, orientation: portrait')}`],
      ['wm-en-l', `profile: contract, language: en, ${who}, page: { size: Letter, orientation: landscape }, ${dg('overviewSheet: ANSI D, detailSheet: Tabloid, orientation: landscape, maxSheet: ANSI D')}`],
      ['wm-en-p', `profile: contract, language: en, ${who}, page: { size: Letter, orientation: portrait }, ${dg('overviewSheet: ANSI D, detailSheet: ANSI C, orientation: portrait, maxSheet: ANSI D')}`],
      // German is not a language of this project: its word is set on the job, as the German catalog of the app has it
      ['wm-de', `profile: contract, language: en, ${who}`],
    ];
    const german = { draft: 'Entwurf', page: 'Seite', of: 'von', diagrams: 'Diagramme', sheet: 'Seite', contents: 'Inhalt', seeDiagram: 'Diagramm {n}', overview: 'Übersichten', tags: 'Tags' };
    writeDocuments(docYaml(docs.map(([id, body]) => `  - { id: ${id}, name: ${id}, ${body} }`).join('\n')));
    const wm = renderJobs(docs.map(([id]) => ({ name: id, document: id, patch: id === 'wm-de' ? { labels: german } : undefined })), 'watermark-matrix');
    // the blockers come from the real check: the issue is in the result and the mark follows from it, nothing is patched
    for (const [id] of docs) expect(`${id}: the issue is in the result (${id.includes('-ru') ? 'untranslated texts' : 'date_missing'}) and the mark follows`, [wm[id].issues.filter((i) => i.severity === 'blocker').map((i) => i.code).includes(id.includes('-ru') ? 'untranslated_text' : 'date_missing'), wm[id].watermark], [true, true]);
    for (const id of ['wm-en-l', 'wm-en-p', 'wm-de']) expect(`${id}: its one blocker is the missing date`, wm[id].issues.filter((i) => i.severity === 'blocker').map((i) => i.code), ['date_missing']);
    const renderer = {};
    const mm2pt = 72 / 25.4;
    const markOf = (page, word) => {
      const W = page.widthMm * mm2pt;
      const H = page.heightMm * mm2pt;
      let best;
      for (const i of page.items) {
        if (i.str.trim() !== word || i.size < 30) continue;
        const [a, b, c, d, e, f] = i.matrix;
        const ul = Math.hypot(a, b) || 1;
        const vl = Math.hypot(c, d) || 1;
        const w = i.widthPt;
        const fs = vl * 0.75;
        const corners = [[e, f], [e + (w * a) / ul, f + (w * b) / ul], [e + (w * a) / ul + (fs * c) / vl, f + (w * b) / ul + (fs * d) / vl], [e + (fs * c) / vl, f + (fs * d) / vl]];
        const xs = corners.map((p) => p[0]);
        const ys = corners.map((p) => p[1]);
        const whole = Math.min(...xs) >= -1 && Math.max(...xs) <= W + 1 && Math.min(...ys) >= -1 && Math.max(...ys) <= H + 1;
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const central = Math.abs(cx - W / 2) <= 0.1 * W && Math.abs(cy - H / 2) <= 0.1 * H;
        const cand = { whole, central, size: i.size, cx: cx / W, cy: cy / H };
        if (!best || (cand.whole && cand.central && !(best.whole && best.central))) best = cand;
      }
      return best;
    };
    const sizesBy = {};
    for (const [id] of docs) {
      const word = WORDS[id.includes('-ru') ? 'ru' : id.includes('-de') ? 'de' : 'en'];
      const pdf = await inspectPdf(wm[id].pdf);
      const marks = pdf.pages.map((p) => markOf(p, word));
      expect(`${id}: every page (${pdf.pageCount}) has the whole word "${word}", in the middle`, pdf.pages.filter((p, n) => !(marks[n]?.whole && marks[n]?.central)).map((p) => `${p.number} ${sizeName(p.widthMm, p.heightMm)}`).slice(0, 4), []);
      pdf.pages.forEach((p, n) => {
        const key = `${id.slice(0, 5)} ${sizeName(p.widthMm, p.heightMm).replace(/ (landscape|portrait)$/, '')}`;
        if (marks[n] && isSheet(p)) sizesBy[key] = Math.max(sizesBy[key] ?? 0, marks[n].size);
      });
      // in pixels: once (one place, no darker double), whole and in the middle; over images the word tints the picture
      const r = (renderer[id] = await openRenderer(wm[id].pdf));
      try {
        const sample = [...new Set([...pdf.pages.filter(isSheet).slice(0, 14).map((p) => p.number), ...pdf.pages.slice(0, 6).map((p) => p.number), ...pdf.pages.filter((p) => p.images.length).slice(0, 6).map((p) => p.number)])];
        const bad = [];
        for (const number of sample) {
          const page = pdf.pages[number - 1];
          const img = await r.page(number, 0.6);
          const px = (mmv) => mmv * mm2pt * img.scale;
          const boxes = page.images.map((m) => ({ x0: px(m.xMm), y0: px(m.yMm), x1: px(m.xMm + m.widthMm), y1: px(m.yMm + m.heightMm) }));
          const w = watermarkPixels(img, boxes);
          const inside = w.box && w.box.left > 0.002 && w.box.right < 0.998 && w.box.top > 0.002 && w.box.bottom < 0.998 && Math.abs(w.box.cx - 0.5) <= 0.1 && Math.abs(w.box.cy - 0.5) <= 0.1;
          // a second mark on the first is darker where they meet: a share of the word's area; the shadows of a drawing are not that much
          // (stacked marks are darker nearly everywhere; marks side by side are two places or move the middle; over a picture the word is seen as a tint there)
          const once = (w.blobs === 1 || (!isSheet(page) && boxes.length > 0)) && w.double < w.single * 0.6;
          // images of a sheet are parts of the drawing: only the pictures of the text pages are looked into
          const onImage = isSheet(page) || boxes.length === 0 || w.over.every((n) => n > 30);
          if (!(inside && once && onImage)) bad.push(`${number} ${sizeName(page.widthMm, page.heightMm)} inside=${Boolean(inside)} blobs=${w.blobs} single=${w.single} double=${w.double} over=${w.over.slice(0, 4).join(',')}`);
        }
        expect(`${id}: in pixels the word is whole, once and in the middle (${sample.length} pages looked at), also over images`, bad.slice(0, 3), []);
      } finally {
        await r.close();
      }
    }
    const grow = (names) => names.map((n) => sizesBy[n]).every((s, k, all) => k === 0 || s > all[k - 1]);
    expect('the word is larger on larger sheets (A4, A3, A2, A1 in ru; Letter, Tabloid, ANSI C, ANSI D in en)', [grow(['wm-ru A4', 'wm-ru A3', 'wm-ru A2', 'wm-ru A1'].filter((n) => n in sizesBy)), grow(['wm-en Letter', 'wm-en Tabloid', 'wm-en ANSI', 'wm-en ANSI'].filter((n) => n in sizesBy))], [true, true]);
    // a small, fully translated ru contract: the REAL check runs on a catalog made for it (nothing is patched into the job)
    const mini = miniProject();
    const markShown = (pdf) => pdf.pages.some((p) => p.items.some((i) => i.size >= 30 && /Черновик|Draft|Entwurf/.test(i.str)));
    const cleanRun = renderJobs([{ name: 'clean', document: 'mini' }], 'watermark-clean', mini.dir).clean;
    expect('a small, fully translated ru contract has no issue at all and no mark in its result', [cleanRun.issues, cleanRun.watermark], [[], false]);
    expect('and no page of its PDF has the mark', markShown(await inspectPdf(cleanRun.pdf)), false);
    // one blocker added to the same catalog (a new requirement without its ru text) brings the issue and the mark on every page
    mini.addUntranslated();
    const dirty = renderJobs([{ name: 'dirty', document: 'mini' }], 'watermark-dirty', mini.dir).dirty;
    const dpdf = await inspectPdf(dirty.pdf);
    expect('one added blocker is in the result and puts the mark on the result', [dirty.issues.filter((i) => i.severity === 'blocker').map((i) => i.code), dirty.watermark], [['untranslated_text'], true]);
    expect('and every page of its PDF has the mark', dpdf.pages.filter((p) => !p.items.some((i) => i.size >= 30 && /Черновик/.test(i.str))).map((p) => p.number), []);
  }

  if (check === 'flow') {
    writeDocuments(docYaml('  - { id: flow, name: Flow, profile: review, language: en }'));
    fs.mkdirSync(join(project, 'docs/spec/screens/media'), { recursive: true });
    fs.writeFileSync(join(project, 'docs/spec/screens/media/wide.png'), png(1800, 300));
    const variants = [];
    for (const size of ['A4', 'Letter']) for (const orientation of ['landscape', 'portrait']) for (const columns of [1, 2]) variants.push({ size, orientation, columns, bindingMm: 0 });
    const jobs = variants.map((page) => ({ name: `${page.size}-${page.orientation}-${page.columns}`, document: 'flow', patch: { page, document: { ...{ profile: 'review', language: 'en', title: 'Stress', fingerprint: 'x' }, blocks: [...stressBlocks(), ...extraBlocks(), ...headerBlocks(), ...smallTableBlocks()] }, images: ['screens/media/wide.png'], diagrams: { overview: 'none', details: [], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' }, parts: { parts: [], warnings: [] }, watermark: false } }));
    const keepsInJob = [...stressBlocks(), ...extraBlocks(), ...headerBlocks(), ...smallTableBlocks()].filter((b) => b.type !== 'cover' && b.keep?.withNext).length;
    const rendered = renderJobs(jobs, 'flow');
    for (const v of variants) {
      const name = `${v.size}-${v.orientation}-${v.columns}`;
      const pdf = await inspectPdf(rendered[name].pdf);
      const f = flowFindings(pdf);
      expect(`${name}: no text outside the page`, f.overflow.slice(0, 3), []);
      expect(`${name}: no text on text`, f.overlap.slice(0, 3), []);
      expect(`${name}: no heading left alone at the end of a column`, f.alone, []);
      const pagesWithTable = pdf.pages.filter((p) => /row \d{3}/.test(p.text));
      expect(`${name}: the header of the long table repeats on every page of the table`, pagesWithTable.every((p) => p.items.some((i) => i.str === 'ColA')), true);
      expect(`${name}: the table spans several pages`, pagesWithTable.length > 1, true);
      expect(`${name}: the row taller than a page is split over pages`, pdf.pages.filter((p) => p.text.includes('A row that is much taller')).length > 1, true);
      expect(`${name}: the page size is ${v.size} ${v.orientation}`, [...new Set(pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm)))], [`${v.size} ${v.orientation}`]);
      // the real blocks: headings, labels and the lines under them (from the layout), found in the pages
      const f2 = rendered[name].findings;
      const k = keepFindings(pdf, f2.keeps);
      expect(`${name}: no heading, label or line under them ends a column or a page (${f2.keeps.length} of them)`, k.alone, []);
      expect(`${name}: they are all found in the pages`, k.notFound.slice(0, 3), []);
      expect(`${name}: none of them is split between two columns or two pages (all of its lines are together)`, k.split.slice(0, 3), []);
      // every block that asks to stay with the next one (counted in the blocks of the job) was kept by the layout, status lines too
      expect(`${name}: the layout kept every block that asks to stay with the next one`, f2.keeps.length, f2.keepsWanted);
      expect(`${name}: the blocks of the job ask for ${keepsInJob} keeps`, f2.keepsWanted, keepsInJob);
      expect(`${name}: nothing overflows (no word broken where there is room, no border at the edge)`, [f2.brokenWords.slice(0, 3), f2.cutBorders.slice(0, 3)], [[], []]);
      expect(`${name}: no border is cut in the rendered pages`, (await borderProblems(rendered[name].pdf, pdf)).slice(0, 3), []);
      // a heading before a table of more than eight rows stays with the header and the first row of it (R9); the rest may go on elsewhere (R8)
      const rowsWithHeading = longTableFindings(pdf);
      expect(`${name}: a heading before a long table has the first row of it in its column`, rowsWithHeading.apart, []);
      expect(`${name}: the long tables were found (${rowsWithHeading.count} of 14) and some of them are split`, [rowsWithHeading.count, rowsWithHeading.split > 0], [14, true]);
      // every part of a table has its header once: the long table of 100 rows (also from column 2 of a page to column 1 of the next) and the 14 of 14 rows
      const longParts = tableStarts(pdf, 'ColA', (s) => (/^row \d{3}$/.test(s) ? 0 : undefined));
      expect(`${name}: every part of the table of 100 rows has its header once (${longParts.parts} parts)`, [longParts.problems.slice(0, 3), longParts.parts >= 2], [[], true]);
      const shortParts = tableStarts(pdf, 'Long A', (s) => { const m = /^cell (\d+)\.$/.exec(s); return m ? Number(m[1]) : undefined; });
      expect(`${name}: every part of the tables of 14 rows has its header once (${shortParts.parts} parts)`, [shortParts.problems.slice(0, 3), shortParts.parts > 14], [[], true]);
      // tables that start where a section of columns has little room left: the header is there in every part (a short header and a header of several lines)
      for (const [header, prefix, label] of [['Hone', 'q', 'one line'], ['Hmany', 'p', 'several lines']]) {
        const parts = tableStarts(pdf, header, (s) => { const m = new RegExp(`^${prefix}(\\d+)x\\d+$`).exec(s); return m ? Number(m[1]) : undefined; });
        expect(`${name}: every part of the tables with a header of ${label} has its header once (${parts.parts} parts)`, [parts.problems.slice(0, 3), parts.parts >= HEADER_CASES / 2], [[], true]);
      }
      // a table of up to eight rows stays whole wherever it fits, also after a paragraph (R8)
      expect(`${name}: tables of 4 to 8 rows after a paragraph stay whole (${SMALL_TABLES} of them)`, smallTableProblems(pdf).slice(0, 3), []);
      // marks of plain text: the names are shown as they are; a mark of an author is not lost
      const flat = clean(pdf.pages.filter((p) => !isSheet(p)).map((p) => p.text).join(' '));
      expect(`${name}: a name with brackets and stars is shown as it is, and a mark of an author stays`, [flat.includes('Link[EN]and*plain*isshownasitis,emphasisstays'), [0, 0xfdd2].includes(flat.match(/q(.)r\./)?.[1].charCodeAt(0) ?? -1)], [true, true]);
      const t = (h) => f2.tables.find((x) => x.heading === h);
      if (v.columns === 2) {
        expect(`${name}: three narrow tables and a wide one with only headings between them are all wide`, ['G1 narrow A', 'G1 narrow B', 'G1 narrow C', 'G1 wide'].map((h) => t(h)?.wide), [true, true, true, true]);
        expect(`${name}: with a paragraph between them the narrow ones stay in the column; without a wide one too`, ['G2 narrow A', 'G2 narrow B', 'G3 narrow A', 'G3 narrow B'].map((h) => t(h)?.wide), [false, false, false, false]);
        expect(`${name}: words that fit a column keep it; words that fit the full width take it; words that fit nowhere break and nothing overflows`, [t('W fits')?.wide, t('W fits')?.tight, t('W full')?.wide, t('W full')?.tight, t('W nowhere')?.tight], [false, false, true, false, true]);
      }
      // the first lines of neighbouring columns start at the same height
      if (v.columns === 2) {
        const uneven = pdf.pages.filter((p) => {
          const body = p.items.filter((i) => i.y > 16 && i.y < p.heightMm - 18);
          const half = p.widthMm / 2;
          // the top of the first line (a heading is larger than a paragraph, its baseline is lower)
          // lines of text (and headings) in a column, not cells of tables, which may be wide
          const textual = body;
          // only what starts at the left edge of its column: the text of a table cell starts further in
          const rightEdge = Math.min(...body.filter((i) => i.x > half + 1 && i.x < half + 12).map((i) => i.x), Infinity);
          const top = (i) => i.y - i.size * 0.3528 * 0.75;
          // the first line of each column: whatever starts in it (a cell of a table starts further in than a paragraph); the tolerance of
          // 1.5 mm is for the difference between the top of a heading and of a paragraph (the size of the font is estimated), a margin is 3 mm
          const left = textual.filter((i) => i.x < half - 2).map(top);
          const right = textual.filter((i) => i.x >= half - 2 && Number.isFinite(rightEdge)).map(top);
          // a page that starts with a full-width block (a wide table with its heading): its cells in the right half start above the first line of the right
          // column, which starts under the block, as the left one does; nothing to compare
          const edgeTop = Math.min(...textual.filter((i) => i.x >= half - 2 && i.x < half + 12).map(top));
          const fullWidthAbove = textual.some((i) => i.x >= half + 12 && top(i) < edgeTop - 1.5);
          return !fullWidthAbove && left.length > 3 && right.length > 3 && Math.min(...right) < 40 && Math.min(...left) < 40 && Math.abs(Math.min(...left) - Math.min(...right)) > 1.5;
        });
        expect(`${name}: the first lines of neighbouring columns start at the same height`, uneven.map((p) => p.number).slice(0, 5), []);
      }
    }
    // signatures: a short block, a list taller than a page and a table before them leave something on their page (spec.document.compose R4)
    const places = ['Customer', 'Contractor'].map((role) => ({ party: { role: role.toLowerCase(), roleLabel: role, name: `${role} Ltd`, details: [] }, labels: { position: 'Position', name: 'Name', basis: 'Basis', signature: 'Signature', date: 'Date', stamp: 'Stamp' } }));
    const signatures = block('signatures', { heading: 'Signatures', places }, { placement: 'wide', anchor: 'signatures', keep: { whole: true, withPrevious: true } });
    const lead = (n) => Array.from({ length: n }, (_, i) => block('text', { text: `Lead paragraph ${i + 1}. ` + 'The system keeps the order until it is paid. '.repeat(4) }));
    const before = {
      short: [...lead(3), block('text', { text: 'MARK-LAST the last paragraph before the signatures' })],
      list: [...lead(1), block('text', { text: 'Links: [to the last](#f#A130), [to the one before](#f#A129).' }), block('items', { ordered: true, items: Array.from({ length: 130 }, (_, i) => `Criterion ${i + 1} ${i === 129 ? 'MARK-LAST' : ''} with words that make the item take a line or two in the column of the page`), anchors: Array.from({ length: 130 }, (_, i) => `f#A${i + 1}`) })],
      table: [...lead(1), block('table', { header: ['Row', 'Text'], rows: Array.from({ length: 70 }, (_, i) => [`row ${i + 1}`, i === 69 ? 'MARK-LAST text' : `text ${i + 1} ` + 'words '.repeat(i % 6)]) }, { placement: 'auto' })],
    };
    const sigJobs = [];
    // `shift` one-line paragraphs in front move the end of the text over the whole height of a page, so that the signatures start at every place of it,
    // also where they would not fit what is left of a page (then the block before them has to go with them)
    for (const kind of Object.keys(before)) for (const columns of [1, 2]) for (let shift = 0; shift < 12; shift++) sigJobs.push({ kind, columns, shift, name: `sig-${kind}-${columns}-${shift}` });
    const sigRendered = renderJobs(sigJobs.map((j) => ({ name: j.name, document: 'flow', patch: { page: { size: 'A4', orientation: 'portrait', columns: j.columns, bindingMm: 0 }, document: { profile: 'contract', language: 'en', title: 'Sig', fingerprint: 'x', blocks: [block('cover', { title: 'Sig', profile: 'contract', draft: false }, { placement: 'wide', anchor: 'cover' }), ...Array.from({ length: j.shift }, (_, i) => block('text', { text: `Pad ${i + 1}.` })), ...before[j.kind], signatures] }, diagrams: { overview: 'none', details: [], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' }, parts: { parts: [], warnings: [] }, watermark: false } })), 'signatures');
    for (const j of sigJobs) {
      const pdf = await inspectPdf(sigRendered[j.name].pdf);
      const page = pdf.pages.find((p) => p.items.some((i) => i.str === 'Signatures' && i.size > 11));
      const stamp = page?.items.filter((i) => i.str.startsWith('Stamp')).length;
      const mark = page?.items.some((i) => clean(i.str).includes('MARK'));
      const all = pdf.pages.flatMap((p) => p.items).filter((i) => clean(i.str).includes('MARK')).length;
      const head = page?.items.find((i) => i.str === 'Signatures' && i.size > 11);
      expect(`${j.name}: the signatures are whole on one page, with the last paragraph, item or row before them, and nothing is printed twice`, [Boolean(page), stamp, Boolean(mark && head && page.items.some((i) => clean(i.str).includes('MARK') && i.y < head.y)), all], [true, 2, true, 1]);
      if (j.kind === 'table') {
        const parts = tableStarts(pdf, 'Row', (s) => (/^row \d+$/.test(s) ? 0 : undefined));
        expect(`${j.name}: every part of the table before the signatures has its header once (${parts.parts} parts)`, [parts.problems.slice(0, 3), parts.parts >= 1], [[], true]);
      }
      if (j.kind === 'list') {
        // the last item, which went to the signatures, looks like part of its list: where it stands under the item before it, the step is the step of the list
        const at = (n) => pdf.pages.flatMap((p) => p.items.filter((i) => i.str === `${n}.`).map((i) => ({ page: p.number, y: i.y })))[0];
        const [a, b, c] = [at(128), at(129), at(130)];
        const together = a && b && c && a.page === b.page && b.page === c.page;
        expect(`${j.name}: the last item of the list is as far from the item before it as the others are (${together ? 'same page' : 'a break between them'})`, !together || c.y - b.y <= b.y - a.y + 0.6, true);
      }
      if (j.kind === 'list') expect(`${j.name}: the list keeps its numbers`, Boolean(page?.items.some((i) => i.str === '130.')), true);
      if (j.kind === 'list') expect(`${j.name}: the anchors stay`, Object.keys(pdf.destinations).filter((d) => d === 'f#A130' || d === 'f#A129').length, 2);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The export and the preview of the app (PRODUCTCREATOR-19, documents-ui). The app is driven through its window (the bridge
  // `window.pc.documents` and the Documents page); the file the person would choose is given by PC_SMOKE_EXPORT_PATH.
  const FLOW = `
    const waitFor = async (f, n = 240) => { for (let i = 0; i < n; i++) { const v = f(); if (v) return v; await sleep(500); } return null; };
    const tab = () => $$('[role=tab]').find((b) => b.getAttribute('aria-selected') === 'true')?.innerText;
    const info = async () => { const w = (await window.pc.workspace.get()).projects[0]; return { root: w.root, id: w.project.id }; };
  `;
  const flowScript = (body) => script(`${FLOW} ${body}`);
  const flatOutline = (items) => items.flatMap((i) => [i.title, ...flatOutline(i.items ?? [])]);
  const exportDir = (name) => {
    const dir = join(work, `export-${name}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  if (check === 'pdf') {
    // the three built-in documents of this repository's catalog (no documents file in the copy): review, contract, overview
    const ids = ['review', 'contract', 'overview'];
    const out = renderJobs(ids.map((id) => ({ name: id, document: id })), 'pdf');
    const TEXT = { review: 'A4 landscape', contract: 'A4 portrait', overview: 'A4 landscape' };
    const NAME = { review: 'Review', contract: 'Contract', overview: 'Overview' };
    for (const id of ids) {
      const pdf = await inspectPdf(out[id].pdf);
      const names = pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm));
      console.log(`${id}: ${pdf.pageCount} pages, ${flatOutline(pdf.outline).length} outline entries, ${out[id].sheets.map((s) => `${s.count} x ${s.sheet}`).join(', ') || 'no sheets'}`);
      expect(`${id}: the pages of the text have the page of the profile`, [...new Set(pdf.pages.filter((p) => !isSheet(p)).map((p) => sizeName(p.widthMm, p.heightMm)))], [TEXT[id]]);
      expect(`${id}: every page has a standard size, none larger than A1`, names.filter((n) => !/^(A4|A3|A2|A1) (landscape|portrait)$/.test(n)), []);
      expect(`${id}: the sheets of the result are the sheets of the PDF`, out[id].sheets.reduce((n, s) => n + s.count, 0), pdf.pages.filter(isSheet).length);
      expect(`${id}: the text can be selected: every page has text`, pdf.pages.filter((p) => p.items.length === 0).map((p) => p.number), []);
      expect(`${id}: the cover has the name of the document`, clean(pdf.pages[0].text).includes(NAME[id]), true);
      const links = pdf.pages.flatMap((p) => p.links);
      expect(`${id}: it has links, and every one leads to a page of the document or to an address`, [links.length >= 5, links.filter((l) => !l.target || !((l.target.page >= 1 && l.target.page <= pdf.pageCount) || l.target.url)).length], [true, 0]);
      const outline = flatOutline(pdf.outline);
      const allText = clean(pdf.pages.map((p) => p.text).join(' '));
      expect(`${id}: it has an outline of its headings (every title is there in the text)`, [outline.length >= 5, outline.filter((t) => !t.trim() || !allText.includes(clean(t))).slice(0, 3)], [true, []]);
      const roles = new Set(pdf.pages.flatMap((p) => p.roles));
      const textPages = pdf.pages.filter((p) => !isSheet(p));
      expect(`${id}: it is tagged for screen readers: paragraphs, links and headings`, [roles.has('P'), roles.has('Link'), [...roles].some((r) => /^H[1-6]?$/.test(r))], [true, true, true]);
      expect(`${id}: its pages of text carry the tags`, textPages.filter((p) => p.roles.length === 0).length <= Math.floor(textPages.length * 0.1), true);
    }
    // files: one is one PDF; no document gets a warning about files: by_size (the preview shows the whole document, so by_size has every page here)
    const mini = miniProject();
    fs.writeFileSync(join(mini.dir, 'product-creator.documents.yml'), docYaml('  - { id: one, name: One file, profile: review, language: en }\n  - { id: by, name: By size, profile: review, language: en, diagrams: { files: by_size } }'));
    const bs = renderJobs([{ name: 'one', document: 'one' }, { name: 'by', document: 'by' }], 'pdf-by-size', mini.dir);
    const pages = async (r) => (await inspectPdf(r.pdf)).pages.map((p) => sizeName(p.widthMm, p.heightMm));
    const warning = (r) => r.issues.filter((i) => i.code === 'files_by_size');
    expect('files: one: no warning about by_size', warning(bs.one), []);
    expect('files: by_size: no warning about by_size', warning(bs.by), []);
    expect('the three profiles of this repository: no warning about by_size', ids.flatMap((id) => warning(out[id])), []);
    expect('files: one is one PDF', [bs.one.files, (await pages(bs.one)).length > 0], [undefined, true]);
    expect('files: by_size adds no issue (as files: one)', bs.by.issues.map((i) => i.code).sort(), bs.one.issues.map((i) => i.code).sort());
  }

  // ---------------------------------------------------------------------------------------------------------------
  // One PDF per page size and one HTML file (PRODUCTCREATOR-69). The overview of this repository with its overviews on A3 sheets and its
  // streams on A2 sheets: the text is A4, so there are three page sizes.
  const SIZE_DOC = '  - { id: bs, name: By size, profile: overview, language: en, diagrams: { overview: goals, details: [stream], place: appendix, overviewSheet: A3, detailSheet: A2, orientation: landscape, files: by_size } }';
  /** `Page 4 of 12` in the footer of a page: the number of the page in the whole document and the pages of the whole document */
  const footer = (page) => {
    const m = /Page (\d+) of (\d+)/.exec(page.text);
    return m ? { n: Number(m[1]), m: Number(m[2]) } : null;
  };

  if (check === 'by-size') {
    writeDocuments(docYaml(SIZE_DOC));
    const exportInto = (folder, env = {}) =>
      run(
        {
          PC_SMOKE_ROUTE: '/',
          PC_SMOKE_EXPORT_PATH: join(folder, 'Doc.pdf'),
          PC_SMOKE_EVAL: flowScript(`const { root } = await info(); const r = await window.pc.documents.export(root, 'bs'); return { ok: r.ok, reason: r.reason ?? null, message: r.message ?? '', files: r.files ?? [], pages: r.pages ?? 0, issues: (r.issues ?? []).map((i) => i.code) };`),
          ...env,
        },
        project,
        900_000
      );
    const hashes = (folder) => Object.fromEntries(fs.readdirSync(folder).sort().map((n) => [n, fs.statSync(join(folder, n)).isDirectory() ? 'folder' : createHash('sha256').update(fs.readFileSync(join(folder, n))).digest('hex')]));
    const earlier = Buffer.from('EARLIER FILE: a failed export leaves it as it is\n');

    // the export replaces the earlier files of every size
    const folder = exportDir('by-size');
    for (const n of ['A4', 'A3', 'A2']) fs.writeFileSync(join(folder, `Doc-${n}.pdf`), earlier);
    const done = exportInto(folder);
    const names = done.eval.files.map((f) => f.split('/').pop());
    expect('the export is done and gives one file per size, the size in its name', [done.eval.ok, [...names].sort()], [true, ['Doc-A2.pdf', 'Doc-A3.pdf', 'Doc-A4.pdf']]);
    expect('the files replaced the earlier ones and nothing else is in the folder', [fs.readdirSync(folder).sort(), names.every((n) => fs.readFileSync(join(folder, n)).subarray(0, 5).toString() === '%PDF-')], [['Doc-A2.pdf', 'Doc-A3.pdf', 'Doc-A4.pdf'], true]);
    expect('no issue says that by_size is not available', done.eval.issues.includes('files_by_size'), false);
    const pdfs = {};
    for (const f of done.eval.files) pdfs[f.split('/').pop()] = await inspectPdf(f);
    for (const [name, pdf] of Object.entries(pdfs)) {
      const sizes = [...new Set(pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm)))];
      expect(`${name}: every page has the size that is in its name`, sizes.map((x) => `Doc-${x.split(' ')[0]}.pdf`), [name]);
    }
    expect('the sizes are the text (A4) and the sheets of the document (A3, A2)', Object.values(pdfs).map((p) => sizeName(p.pages[0].widthMm, p.pages[0].heightMm)).sort(), ['A2 landscape', 'A3 landscape', 'A4 landscape']);
    // the page numbers continue across the files
    const marks = Object.entries(pdfs).flatMap(([name, pdf]) => pdf.pages.map((p) => ({ name, page: p.number, ...footer(p) })));
    const total = Object.values(pdfs).reduce((n, p) => n + p.pageCount, 0);
    const numbers = marks.filter((m) => m.n).map((m) => m.n).sort((a, b) => a - b);
    expect('every file says that the document has the pages of all the files', [...new Set(marks.filter((m) => m.m).map((m) => m.m))], [total]);
    expect('the numbers of the pages of all the files are 2 to the last, once each (the cover is page 1 and has none)', numbers, Array.from({ length: total - 1 }, (_, i) => i + 2));
    expect('the numbers go up in every file', Object.entries(pdfs).filter(([, pdf]) => pdf.pages.map((p) => footer(p)?.n).filter(Boolean).some((n, i, all) => i && n <= all[i - 1])).map(([n]) => n), []);
    expect('the files have the pages of the preview of the whole document', [total, done.eval.pages], [total, total]);
    // links: none leads out of its file; a link to a page of another file is its number as text
    const text = pdfs['Doc-A4.pdf'];
    const dangling = Object.entries(pdfs).flatMap(([name, pdf]) => pdf.pages.flatMap((p) => p.links.filter((l) => l.target?.name && !(l.target.page >= 1 && l.target.page <= pdf.pageCount)).map((l) => `${name}:${p.number}:${l.target.name}`)));
    expect('no link of any file leads to a page that is not in the file', dangling, []);
    expect('the text has links to its own pages and none to the diagrams on the sheets', [text.pages.flatMap((p) => p.links).filter((l) => l.target?.name).length > 3, text.pages.flatMap((p) => p.links).filter((l) => l.target?.name?.startsWith('diagram-')).length], [true, 0]);
    const truth = {};
    for (const [name, pdf] of Object.entries(pdfs)) if (name !== 'Doc-A4.pdf') for (const p of pdf.pages) for (const m of p.text.matchAll(/Diagram (\d+):/g)) truth[m[1]] = footer(p)?.n;
    const listed = [...text.pages.map((p) => p.text).join(' ').matchAll(/Diagram (\d+): (?:(?!Diagram \d+:).)*? p\. (\d+)/g)].map((m) => [m[1], Number(m[2])]);
    expect('the text names the page of every diagram that is in another file, and it is the page of the whole document', [listed.length >= 2, listed.filter(([n, page]) => truth[n] !== page).map(([n, page]) => `${n}: ${page} is not ${truth[n]}`)], [true, []]);

    // a second file that cannot be written: the earlier files of every size are as they were, no temporary file
    const failed = exportDir('by-size-fault');
    for (const n of names) fs.writeFileSync(join(failed, n), earlier);
    const before = hashes(failed);
    const faulty = exportInto(failed, { PC_SMOKE_EXPORT_FAULT: 'write-second' });
    expect('the second file could not be written, and the export says so', [faulty.eval.ok, faulty.eval.reason, /no space left/.test(faulty.eval.message)], [false, 'write_failed', true]);
    expect('the earlier files of every size are byte-identical and no temporary file is left', hashes(failed), before);
    // the last file cannot be put in place (a folder is in its way) after the others were: they come back
    const blocked = exportDir('by-size-blocked');
    const last = names[names.length - 1];
    for (const n of names.slice(0, -1)) fs.writeFileSync(join(blocked, n), earlier);
    fs.mkdirSync(join(blocked, last));
    fs.writeFileSync(join(blocked, last, 'keep.txt'), 'x');
    const kept = hashes(blocked);
    const refused = exportInto(blocked);
    expect('a file that cannot be put in place is reported', [refused.eval.ok, refused.eval.reason, new RegExp(last).test(refused.eval.message)], [false, 'write_failed', true]);
    expect('the files that were put in place before it are restored, byte-identical, and no temporary file is left', [hashes(blocked), fs.readdirSync(join(blocked, last))], [kept, ['keep.txt']]);
  }

  if (check === 'html') {
    fs.mkdirSync(join(project, 'docs/spec/screens/media'), { recursive: true });
    fs.writeFileSync(join(project, 'docs/spec/screens/media/tall.png'), png(300, 1800));
    fs.writeFileSync(join(project, 'docs/spec/screens/media/wide.png'), png(1800, 300));
    writeDocuments(docYaml(SIZE_DOC));
    const shot = (file) => block('screen', { screen: { id: file, title: file, file: `screens/media/${file}.png`, exists: true }, caption: file, missingText: 'none' }, { placement: 'auto' });
    const more = { appendBlocks: [block('heading', { level: 2, text: 'Screens' }, { anchor: 'html-screens' }), shot('tall'), shot('wide')], appendImages: ['screens/media/tall.png', 'screens/media/wide.png'] };
    const out = renderJobs([{ name: 'html', document: 'bs', format: 'html', ...more }, { name: 'pdf', document: 'bs', ...more }], 'html');
    const html = fs.readFileSync(out.html.file, 'utf8');
    const opened = out.html.opened;
    console.log(`html: ${(html.length / 1024).toFixed(0)} KiB, ${opened.svgs} drawings, ${opened.images.total} images`);
    expect('the file is HTML with its own page policy', [html.startsWith('<!DOCTYPE html>'), /Content-Security-Policy/.test(html)], [true, true]);
    expect('it has no script, no handler, no link to another file or address, no import', [/<script/i.test(html), /<[a-z][^>]*\son[a-z]+\s*=/i.test(html), /<link\b/i.test(html), /(?:src|href)\s*=\s*["']\s*(?!#|data:)/i.test(html), /url\(\s*["']?(?!data:|#)/i.test(html), /@import/i.test(html)], [false, false, false, false, false, false]);
    expect('fonts, images and drawn diagrams are in it', [(html.match(/@font-face/g) ?? []).length >= 12, (html.match(/<img [^>]*src="data:image\/png/g) ?? []).length >= 2, (html.match(/<svg\b/g) ?? []).length > 0], [true, true, true]);
    expect('opened offline it asks for nothing but its file and data URLs', [opened.blocked, opened.requests.filter((r) => !/^(file|data):/.test(r))], [[], []]);
    expect('it has no script in its page, every image and drawing is shown, and every link to a section has its target', [opened.scripts, opened.images.loaded === opened.images.total && opened.images.total >= 2, opened.svgs > 0, opened.anchors.found === opened.anchors.links], [0, true, true, true]);
    const contents = /<nav class="contents"[^>]*>[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
    const numbers = [...contents.matchAll(/<span class="pn">([^<]*)<\/span>/g)].map((m) => m[1]);
    expect('its contents has links to the sections and no page numbers', [(contents.match(/<a href="#[^"]+"/g) ?? []).length >= 3, numbers.length >= 3, numbers.filter(Boolean)], [true, true, []]);
    expect('it has no page numbers in the references to diagrams either', /\(p\. \d+\)/.test(html), false);
    const printed = await inspectPdf(`${out.html.file}.pdf`);
    const whole = await inspectPdf(out.pdf.pdf);
    const sizes = (pdf) => pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm));
    console.log(`html printed: ${printed.pageCount} pages, PDF export: ${whole.pageCount} pages`);
    expect('printed to PDF it has the page sizes of the PDF export', sizes(printed), sizes(whole));
    // the file of the app: the button writes the same kind of file where it was chosen
    const file = join(exportDir('html'), 'Doc.html');
    const app = run({ PC_SMOKE_ROUTE: '/', PC_SMOKE_EXPORT_PATH: file, PC_SMOKE_EVAL: flowScript("const { root } = await info(); const r = await window.pc.documents.export(root, 'bs', 'html'); return { ok: r.ok, files: r.files ?? [], reason: r.reason ?? null };") }, project, 600_000);
    expect('the app writes the HTML file where it was chosen, and only that file', [app.eval.ok, app.eval.files, fs.readdirSync(dirname(file)), fs.readFileSync(file, 'utf8').startsWith('<!DOCTYPE html>')], [true, [file], ['Doc.html'], true]);
  }

  /** A small project of its own with the documents file of the failure and preview checks: one document of each profile, in en */
  const exportProject = () => {
    const mini = miniProject();
    fs.writeFileSync(
      join(mini.dir, 'product-creator.documents.yml'),
      docYaml(
        [
          '  - { id: fx, name: Failure Test Alpha, profile: review, language: en, diagrams: { overview: none, details: [] } }',
          '  - { id: rv, name: Mini Review, profile: review, language: en }',
          '  - { id: ct, name: Mini Contract, profile: contract, language: en, number: "1", version: "1.0", date: "2026-11-30", parties: [{ party: acme, role: customer }, { party: globex, role: contractor }] }',
          '  - { id: ov, name: Mini Overview, profile: overview, language: en }',
          // a contract without parties, number, version and date: blockers, so it is not ready
          '  - { id: bk, name: Mini Blocked, profile: contract, language: en }',
        ].join('\n')
      )
    );
    return mini.dir;
  };

  if (check === 'failures') {
    const dir = exportProject();
    const EARLIER = Buffer.from('EARLIER FILE: a failed export leaves it as it is\n');
    /** A folder with the earlier file in it, and the file's path */
    const target = (name) => {
      const folder = exportDir(name);
      const file = join(folder, 'document.pdf');
      fs.writeFileSync(file, EARLIER);
      return { folder, file };
    };
    const unchanged = (t) => [Buffer.compare(fs.readFileSync(t.file), EARLIER), fs.readdirSync(t.folder)];
    const launch = (t, env, body) => run({ PC_SMOKE_ROUTE: '/', PC_SMOKE_EXPORT_PATH: t.file, PC_SMOKE_EVAL: flowScript(body), ...env }, dir);
    const exportCall = "const { root } = await info(); const exp = () => window.pc.documents.export(root, 'fx');";

    // cancel, and a second export while one runs
    const c = target('cancel');
    const cancelled = launch(c, { PC_SMOKE_EXPORT_FAULT: 'slow', PC_SMOKE_EXPORT_SLOW_MS: '30000' }, `${exportCall}
      const first = exp(); await sleep(1500);
      const second = await exp();
      await window.pc.documents.cancel('export');
      const done = await first;
      return { first: done.reason ?? 'ok', second: second.reason ?? 'ok' };`);
    expect('a second export is refused while one runs', cancelled.eval.second, 'busy');
    expect('a cancelled export says so', cancelled.eval.first, 'cancelled');
    expect('after the cancel the earlier file is byte-identical and no temporary file is left', unchanged(c), [0, ['document.pdf']]);
    expect('after the cancel no print window is left', cancelled.windows, 1);

    // the window of the print crashes
    const k = target('crash');
    const crashed = launch(k, { PC_SMOKE_EXPORT_FAULT: 'crash' }, `${exportCall} const r = await exp(); return { reason: r.reason ?? 'ok', message: r.message ?? '' };`);
    expect('a crash of the print window is reported', crashed.eval.reason, 'render_failed');
    expect('after the crash the earlier file is byte-identical and no temporary file is left', unchanged(k), [0, ['document.pdf']]);
    expect('after the crash no print window is left', crashed.windows, 1);

    // no progress: the time is shortened for the test
    const h = target('timeout');
    const hung = launch(h, { PC_SMOKE_EXPORT_FAULT: 'hang', PC_SMOKE_EXPORT_TIMEOUT_MS: '1500' }, `${exportCall} const r = await exp(); return { reason: r.reason ?? 'ok', message: r.message ?? '' };`);
    expect('an export without progress stops with the timeout', hung.eval.reason, 'timeout');
    expect('the timeout says why', /made no progress/.test(hung.eval.message), true);
    expect('after the timeout the earlier file is byte-identical and no temporary file is left', unchanged(h), [0, ['document.pdf']]);
    expect('after the timeout no print window is left', hung.windows, 1);

    // a target that cannot be written: a folder that is read-only
    const ro = target('readonly');
    fs.chmodSync(ro.folder, 0o555);
    let writable = true;
    try {
      fs.writeFileSync(join(ro.folder, 'probe'), 'x');
    } catch {
      writable = false;
    }
    if (writable) {
      console.log('NOT VERIFIED the read-only target: this account can write into a read-only folder (root?)');
      fs.rmSync(join(ro.folder, 'probe'), { force: true });
    } else {
      const refused = launch(ro, {}, `${exportCall} const r = await exp(); return { reason: r.reason ?? 'ok', message: r.message ?? '' };`);
      expect('a read-only target is reported with its reason', [refused.eval.reason, /cannot be written|read-only/.test(refused.eval.message)], ['write_failed', true]);
      expect('the earlier file is byte-identical and no temporary file is left', unchanged(ro), [0, ['document.pdf']]);
      expect('no print window is left', refused.windows, 1);
    }
    fs.chmodSync(ro.folder, 0o755);

    // an edit during an export is not in the file
    const e = exportDir('edit');
    const edited = run(
      {
        PC_SMOKE_ROUTE: '/',
        PC_SMOKE_EXPORT_PATH: join(e, 'first.pdf'),
        PC_SMOKE_EXPORT_FAULT: 'slow',
        PC_SMOKE_EXPORT_SLOW_MS: '5000',
        PC_SMOKE_EVAL: flowScript(`${exportCall}
          const { id } = await info();
          const first = exp(); await sleep(1500);
          const got = await (await fetch('/api/documents?project=' + id)).json();
          const file = got.settings;
          file.documents = file.documents.map((d) => (d.id === 'fx' ? { ...d, name: 'Failure Test Beta' } : d));
          const put = await (await fetch('/api/documents', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: id, settings: file }) })).json();
          const done = await first;
          return { edited: put.ok, first: done.ok };`),
      },
      dir
    );
    expect('the edit was saved while the export ran, and the export finished', [edited.eval.edited, edited.eval.first], [true, true]);
    const alpha = await inspectPdf(join(e, 'first.pdf'));
    const textOf = (pdf) => clean(pdf.pages.map((p) => p.text).join(' '));
    expect('the file has the name the document had when the export started', [textOf(alpha).includes('FailureTestAlpha'), textOf(alpha).includes('FailureTestBeta')], [true, false]);
    // the edit is real: the next export has the new name
    const after = run({ PC_SMOKE_ROUTE: '/', PC_SMOKE_EXPORT_PATH: join(e, 'second.pdf'), PC_SMOKE_EVAL: flowScript(`${exportCall} const r = await exp(); return { ok: r.ok };`) }, dir);
    const beta = await inspectPdf(join(e, 'second.pdf'));
    expect('the next export has the edit', [after.eval.ok, textOf(beta).includes('FailureTestBeta')], [true, true]);
    expect('no temporary file is left in the folder of the exports', fs.readdirSync(e).sort(), ['first.pdf', 'second.pdf']);
  }

  if (check === 'preview') {
    const dir = exportProject();
    const waitPages = "await waitFor(() => $('[data-testid=doc-pages]')); await waitFor(() => $$('[data-testid=doc-page][data-drawn=\"1\"]').length); await sleep(500);";
    const facts = "({ sizes: $$('[data-testid=doc-page]').map((p) => p.dataset.size), codes: $$('[data-testid=doc-issues] li').map((l) => l.dataset.code).sort(), ready: $('[data-testid=doc-readiness]')?.dataset.ready ?? null })";
    // each profile: the preview has the pages of its PDF and its issues
    for (const [id, name] of [['rv', 'review'], ['ct', 'contract'], ['ov', 'overview'], ['bk', 'blocked contract']]) {
      const file = join(exportDir(id), `${id}.pdf`);
      const r = run({ PC_SMOKE_ROUTE: `/doc?tab=d:${id}`, PC_SMOKE_EXPORT_PATH: file, PC_SMOKE_EVAL: flowScript(`${waitPages} const shown = ${facts}; $('[data-testid=doc-export]').click(); await waitFor(() => $('[data-testid=doc-note]')); return { ...shown, note: $('[data-testid=doc-note]').innerText };`) }, dir, 180_000);
      const pdf = await inspectPdf(file);
      const sizes = pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm));
      const direct = renderJobs([{ name: id, document: id }], `preview-${id}`, dir)[id];
      expect(`${name}: the preview has the number and the sizes of the pages of its PDF`, r.eval.sizes, sizes);
      expect(`${name}: the preview shows the issues of the check`, r.eval.codes, direct.issues.map((i) => i.code).sort());
      if (id === 'bk') expect(`${name}: it has blockers, so the check found something to show`, direct.issues.some((i) => i.severity === 'blocker'), true);
      expect(`${name}: it says whether the document is ready (not ready when it has a blocker)`, r.eval.ready, direct.issues.some((i) => i.severity === 'blocker') ? '0' : '1');
      expect(`${name}: the PDF was written where the file was chosen`, r.eval.note, `Saved to ${file}`);
    }
    // an edit makes the preview out of date, it is rebuilt on request, and a rebuild that fails keeps it with the error
    const first = run(
      {
        PC_SMOKE_ROUTE: '/doc?tab=d:rv',
        PC_SMOKE_EVAL: flowScript(`${waitPages}
          const before = { count: Number($('[data-testid=doc-pages]').dataset.count), stale: Boolean($('[data-testid=doc-stale]')) };
          const { root } = await info();
          // the window reloads itself when the project changes: the script does not wait for the answer
          void window.pc.editor.updateProject(root, { description: 'Changed after the preview was built' });
          return before;`),
        PC_SMOKE_EVAL_AFTER_RELOAD: flowScript(`
          await waitFor(() => $('[data-testid=doc-document]')?.dataset.asked === '1'); await waitFor(() => $('[data-testid=doc-pages]')); await sleep(500);
          const out = { count: Number($('[data-testid=doc-pages]')?.dataset.count ?? 0), stale: Boolean($('[data-testid=doc-stale]')), staleText: $('[data-testid=doc-stale]')?.innerText ?? null };
          // rebuilt on request
          $('[data-testid=doc-rebuild]').click(); await sleep(800);
          await waitFor(() => !$('[data-testid=doc-cancel]') && $('[data-testid=doc-pages]'), 240);
          await sleep(500);
          out.rebuilt = { stale: Boolean($('[data-testid=doc-stale]')), count: Number($('[data-testid=doc-pages]')?.dataset.count ?? 0), error: $('[data-testid=doc-error]')?.innerText ?? null };
          // the document is gone: the rebuild fails and the last preview stays, with the error
          const { id } = await info();
          const got = await (await fetch('/api/documents?project=' + id)).json();
          const file = got.settings; file.documents = file.documents.filter((d) => d.id !== 'rv');
          out.put = (await (await fetch('/api/documents', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: id, settings: file }) })).json()).ok;
          $('[data-testid=doc-rebuild]').click();
          await waitFor(() => $('[data-testid=doc-error]'), 120);
          out.failed = { count: Number($('[data-testid=doc-pages]')?.dataset.count ?? 0), error: $('[data-testid=doc-error]')?.innerText ?? null, drawn: $$('[data-testid=doc-page][data-drawn="1"]').length > 0 };
          return out;`),
      },
      dir,
      240_000
    );
    expect('a preview that was just built is not out of date', first.eval.stale, false);
    const a = first.evalAfterReload;
    expect('after an edit the same preview is shown, marked out of date', [a.count, a.stale], [first.eval.count, true]);
    expect('the mark says the catalog or the settings changed', /out of date/.test(a.staleText ?? ''), true);
    expect('it is rebuilt on request: the mark is gone and the pages are there', [a.rebuilt.stale, a.rebuilt.count > 0, a.rebuilt.error], [false, true, null]);
    expect('the settings were changed to make the rebuild fail', a.put, true);
    expect('a failed rebuild keeps the preview (pages, drawn) and shows the error', [a.failed.count, a.failed.drawn, /The rebuild failed, so this preview is old/.test(a.failed.error ?? ''), /There is no document/.test(a.failed.error ?? '')], [a.rebuilt.count, true, true, true]);
  }

  if (check === 'print-settings') {
    // this repository's catalog, the built-in review: overviews on A1 and details on A3 in the settings of the document
    const base = renderJobs([{ name: 'base', document: 'review' }], 'print-base').base;
    const file = join(exportDir('print-settings'), 'review.pdf');
    const r = run(
      {
        PC_SMOKE_ROUTE: '/doc?tab=settings',
        PC_SMOKE_EXPORT_PATH: file,
        PC_SMOKE_EVAL: flowScript(`
          await waitFor(() => $('[data-testid=doc-0-overviewSheet]'));
          await select($('[data-testid=doc-0-overviewSheet]'), 'A1');
          await select($('[data-testid=doc-0-detailSheet]'), 'A3');
          $('[data-testid=documents-save]').click(); await sleep(2500);
          const errors = $('[data-testid=documents-errors]')?.innerText ?? null;
          $$('[role=tab]').find((b) => b.innerText.trim() === 'Review').click();
          await waitFor(() => $('[data-testid=doc-pages]'), 480); await waitFor(() => $$('[data-testid=doc-page][data-drawn="1"]').length); await sleep(500);
          const shown = { errors, sheets: $$('[data-testid=doc-sheets] li').map((l) => l.dataset.sheet + ':' + l.innerText.trim()), sizes: $$('[data-testid=doc-page]').map((p) => p.dataset.size) };
          $('[data-testid=doc-export]').click(); await waitFor(() => $('[data-testid=doc-note]'), 480);
          return { ...shown, note: $('[data-testid=doc-note]').innerText };`),
      },
      project,
      900_000
    );
    expect('the settings were saved without errors', r.eval.errors, null);
    const saved = fs.readFileSync(join(project, 'product-creator.documents.yml'), 'utf8');
    expect('they are saved with the document', [/overviewSheet: A1/.test(saved), /detailSheet: A3/.test(saved)], [true, true]);
    const sheetsOf = (list) => list.map((s) => s.sheet);
    const shown = r.eval.sheets.map((s) => s.split(':')[0]);
    expect('the sheets of the preview are A1 and A3 now', [shown.includes('A1'), shown.includes('A3')], [true, true]);
    expect('they differ from the sheets before the change', sheetsOf(base.sheets).join() !== shown.join(), true);
    const pdf = await inspectPdf(file);
    const sizes = pdf.pages.map((p) => sizeName(p.widthMm, p.heightMm));
    expect('the previewed pages have the sizes of the PDF', r.eval.sizes, sizes);
    expect('the PDF has sheets of A1 and of A3', [sizes.some((s) => s.startsWith('A1 ')), sizes.some((s) => s.startsWith('A3 '))], [true, true]);
    for (const size of ['A1', 'A3']) {
      const listed = Number((r.eval.sheets.find((s) => s.startsWith(`${size}:`)) ?? ':0').split(':')[1].match(/^(\d+)/)?.[1] ?? 0);
      expect(`the list says how many ${size} sheets the PDF has`, listed, pdf.pages.filter((p) => isSheet(p) && sizeName(p.widthMm, p.heightMm).startsWith(`${size} `)).length);
    }
    expect('the PDF was written where the file was chosen', r.eval.note, `Saved to ${file}`);
  }

  if (check === 'real') {
    // this repository's catalog (on the temporary copy) in the three profiles, in ru, with fictional parties
    writeDocuments(`version: 1
parties:
  - { id: acme, name: "ООО «Тестовый заказчик»", shortName: Заказчик, details: [{ label: ИНН, value: "0000000000" }, { label: Адрес, value: "г. Пример, ул. Тестовая, 1" }], signatory: { name: И. И. Примеров, position: Директор, basis: Устав } }
  - { id: dev, name: "ООО «Тестовый исполнитель»", shortName: Исполнитель, details: [{ label: ИНН, value: "1111111111" }, { label: Адрес, value: "г. Образец, пр. Проверки, 2" }], signatory: { name: П. П. Образцов, position: Генеральный директор, basis: "Доверенность № 1" } }
brands: [{ id: main, accent: "#1f5fa8", font: sans }]
documents:
  - { id: rev, name: Рабочее ТЗ, profile: review, language: ru, version: "0.5", brand: main, parties: [{ party: acme, role: customer }, { party: dev, role: contractor }] }
  - { id: con, name: Техническое задание, profile: contract, language: ru, number: "19-38", version: "1.0", date: "2026-11-30", basis: "Договор № 1", brand: main, parties: [{ party: acme, role: customer }, { party: dev, role: contractor }] }
  - { id: ovr, name: Обзор продукта, profile: overview, language: ru, version: "0.5", brand: main }
`);
    // everything the authors wrote: the text of the catalog files of the project, without spaces
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.ya?ml$/.test(e.name) ? [join(d, e.name)] : []));
    const authorText = [join(project, 'product-creator.yml'), ...walk(join(project, 'docs/product'))].map((f) => fs.readFileSync(f, 'utf8')).join('\n').replace(/[\u{200b}\s]+/gu, '');
    /** Marks of Markdown in the text of the pages that are not in the author's texts */
    const rawMarkdown = (pdf, authorTexts) => {
      const found = [];
      for (const p of pdf.pages) {
        const text = p.text;
        for (const m of text.matchAll(/\*\*[^*]{1,200}\*\*|\[(?:[^[\]]|\[[^[\]]*\]){1,200}\]\(#[^)]{1,200}\)|`[^`]{1,200}`|~~[^~]{1,200}~~/g)) {
          if (!authorTexts.includes(m[0].replace(/[\u{200b}\s]+/gu, ''))) found.push(`${p.number}:${m[0].slice(0, 50)}`);
        }
        // an unpaired mark at the start of a bold or struck-through text (the part of the text that was not read)
        for (const m of text.matchAll(/(\*\*|~~)[A-Za-zА-Яа-я]/g)) if (!authorTexts.includes(m[0].replace(/\s+/g, ''))) found.push(`${p.number}:${m[0]}`);
      }
      return found;
    };
    const out = renderJobs([{ name: 'rev', document: 'rev' }, { name: 'con', document: 'con' }, { name: 'ovr', document: 'ovr' }], 'real');
    const pdfs = {};
    for (const id of ['rev', 'con', 'ovr']) {
      const r = out[id];
      const pdf = (pdfs[id] = await inspectPdf(r.pdf));
      console.log(`${id}: ${pdf.pageCount} pages, ${r.findings.tables.length} tables, ${r.findings.keeps.length} headings, labels and lines to keep, ${r.findings.tight.length} tables with words that cannot all fit`);
      const k = keepFindings(pdf, r.findings.keeps);
      expect(`${id}: no heading, label or line under them ends a column or a page`, k.alone, []);
      expect(`${id}: none of them is split between two columns or two pages (all of its lines are together)`, k.split.slice(0, 5), []);
      expect(`${id}: the layout kept every block of the document that asks to stay with the next one`, r.findings.keeps.length, r.findings.keepsWanted);
      expect(`${id}: every heading, label and line to keep is found in the pages`, k.notFound.length <= Math.floor(k.count * 0.02) ? [] : k.notFound.slice(0, 5), []);
      expect(`${id}: no word is broken in a table that has room for it`, r.findings.brokenWords.slice(0, 5), []);
      expect(`${id}: no table has a squeezed column (its longer texts keep ${MIN_WORDS_PER_LINE} words on a line or more)`, r.findings.tables.filter((t) => t.wordsPerLine > 0 && t.wordsPerLine < MIN_WORDS_PER_LINE).map((t) => `${t.heading}: ${t.header} ${t.wordsPerLine}`).slice(0, 5), []);
      expect(`${id}: no box or table reaches the edge of the printed area (layout)`, r.findings.cutBorders.slice(0, 5), []);
      expect(`${id}: no border is cut in the rendered pages`, (await borderProblems(r.pdf, pdf)).slice(0, 5), []);
      // the escapes of the release: `enum<draft\|approved>` and `read \| write` (a text may talk about the escape itself, so the places are named)
      expect(`${id}: no Markdown escape is shown`, pdf.pages.filter((p) => /enum<[^>]*\\\||(read|write|чтение|запись)\s*\\\|\s*(read|write|чтение|запись)|`\\\|/i.test(p.text)).map((p) => p.number), []);
      // raw Markdown in the printed text (a link, bold, code, strike-through that was not turned into what it means); a mark that the author
      // wrote is in the author's texts (the catalog files of the project), so it is not reported; no list of places
      expect(`${id}: no raw Markdown (link, bold, code, strike-through) is shown that the author did not write`, rawMarkdown(pdf, authorText).slice(0, 5), []);
      // `Name → Name` of the release, and a name that is simply there twice in a row
      expect(`${id}: no feature told elsewhere has its name twice in a row`, pdf.pages.filter((p) => /(\S.{5,60}?) → \1(?!\S)/.test(p.text) || (id === 'ovr' && p.items.some((i, n, all) => n > 0 && i.str.length > 8 && i.str === all[n - 1].str))).map((p) => p.number), []);
    }
    // review: participants, external systems, components and glossary are full-width tables, in this order, one under another
    const rev = out.rev.findings.tables;
    const four = ['Участники', 'Внешние системы', 'Компоненты', 'Глоссарий'].map((h) => rev.find((t) => t.heading === h));
    expect('rev: participants, external systems, components and glossary are tables', four.every(Boolean), true);
    const textWidth = 182;
    expect('rev: all four are full width', four.map((t) => Boolean(t?.wide) && (t?.widthMm ?? 0) >= textWidth - 2), [true, true, true, true]);
    const where = four.map((t, n) => {
      // the first word of the heading, in the size of a heading (the words are separate items)
      const heading = ['Участники', 'Внешние', 'Компоненты', 'Глоссарий'][n];
      for (const p of pdfs.rev.pages) { const i = p.items.find((x) => x.str === heading && x.size > 11); if (i) return { page: p.number, y: i.y, x: i.x }; }
      return undefined;
    });
    expect('rev: in this order, one under another, from the same left edge', where.every(Boolean) && where.every((w, n) => n === 0 || (w.page > where[n - 1].page || (w.page === where[n - 1].page && w.y > where[n - 1].y)) && Math.abs(w.x - where[0].x) < 1), true);
    expect('rev: the kinds of constraints are in Russian', pdfs.rev.pages.filter((p) => /\bC\d+\s+(performance|security|reliability|compatibility|usability|compliance|other)\b/.test(p.text)).map((p) => p.number), []);
    expect('rev: a pipe is shown as a pipe', pdfs.rev.pages.some((p) => /draft\|approved|read\s*\|\s*write/.test(p.text)), true);
    // contract: acceptance by feature, signatures, contents numbers
    const con = pdfs.con;
    const sigPage = con.destinations.signatures;
    const sigPageItems = con.pages[sigPage - 1].items;
    const sigHeading = sigPageItems.find((i) => i.str === 'Подписи');
    const above = sigPageItems.filter((i) => i.y > 20 && i.y < sigHeading.y - 1);
    expect('con: the signatures are whole on one page, with the last criterion before them', [Boolean(sigHeading), ['Заказчик', 'Исполнитель'].every((w) => sigPageItems.some((i) => i.str === w && i.y > sigHeading.y)), sigPageItems.some((i) => i.str.startsWith('Печать')), above.some((i) => /#A\d+$/.test(i.str) || /spec\./.test(i.str))], [true, true, true, true]);
    const accPage = con.destinations.acceptance;
    const accItems = con.pages[accPage - 1].items.filter((i) => i.y > 20 && i.y < con.pages[accPage - 1].heightMm - 18);
    const accHead = accItems.find((i) => i.str === 'Приёмка' && i.size > 12);
    expect('con: the page with the heading of acceptance has criteria too', [Boolean(accHead), clean(accItems.filter((i) => accHead && i.y > accHead.y + 1).map((i) => i.str).join('')).includes('#A')], [true, true]);
    // the numbers of the contents (small, at the left edge of the contents) are the numbers of the headings, and only chapters have one
    const contentsPage = con.pages.find((p) => p.items.some((i) => i.str === 'Содержание' && i.size > 12));
    const contents = contentsPage.items;
    const left = Math.min(...contents.filter((i) => i.size > 12).map((i) => i.x));
    const numbered = contents.filter((i) => /^\d+\.$/.test(i.str) && i.size > 9 && i.size < 10 && Math.abs(i.x - left) < 1).map((i) => i.str);
    const headings = con.pages.flatMap((p) => p.items).filter((i) => i.size > 12 && i.size < 20 && /^\d+\.$/.test(i.str)).map((i) => i.str);
    expect('con: the contents numbers are the numbers of the headings', [numbered.length >= 6, numbered.every((s) => headings.includes(s)), numbered.join(' ') === ['1.', '2.', '3.', '4.', '5.', '6.'].join(' ')], [true, true, true]);
    expect('con: the lines of signatures and diagrams in the contents have no number', contents.some((i) => i.str === 'Подписи') && contents.some((i) => i.str === 'Диаграммы') && numbered.length === 6, true);
    // overview: no diagram between a chapter heading and its value
    const ovrItems = pdfs.ovr.pages.flatMap((p) => p.items.filter((i) => i.y > 20 && i.y < p.heightMm - 18));
    const between = [];
    // the caption of a diagram: the word, then its number and a colon ("Диаграмма" "4: Title"); the link back is "Диаграмма" "1" without a colon
    const isCaption = (k) => ovrItems[k].str === 'Диаграмма' && /^\d+:/.test(ovrItems[k + 1]?.str ?? '');
    let chapters = 0;
    let valued = 0;
    ovrItems.forEach((h, n) => {
      // the number of a chapter heading is an item of its own ("1.") or the start of its text ("1. Title")
      if (!(h.size > 12 && h.size < 20 && /^\d+\.(\s|$)/.test(h.str))) return;
      chapters++;
      for (let k = n + 1; k < ovrItems.length; k++) {
        if (ovrItems[k].str === 'Ценность' && ovrItems[k + 1]?.str === '.') { valued++; break; }
        if (ovrItems[k].size > 12 && ovrItems[k].size < 20 && /^\d+\.(\s|$)/.test(ovrItems[k].str)) break;
        if (isCaption(k)) { between.push(`${h.str} ${ovrItems[n + 1]?.str}`); break; }
      }
    });
    expect('ovr: no diagram stands between a chapter heading and its value', between, []);
    // the check looks at something: chapters with a value are found, and diagrams are in the text
    expect('ovr: the chapters with a value were found, and the diagrams stand in the text', [chapters >= 3, valued >= 3, ovrItems.filter((_, k) => isCaption(k)).length >= 3], [true, true, true]);
    expect('con: the watermark is there (the real catalog has untranslated texts)', out.con.watermark, true);
  }

  if (check === 'diagrams' || check === 'sheets' || check === 'pages') {
    writeDocuments(docYaml([
      '  - { id: ru-review, name: "Review ru", profile: review, language: ru, number: "1", version: "1.0", brand: plain }',
      '  - { id: a4-details, name: "A4 details", profile: review, language: ru, diagrams: { detailSheet: A4, orientation: portrait, place: appendix } }',
      '  - { id: a3-details, name: "A3 details", profile: review, language: ru, diagrams: { detailSheet: A3, orientation: landscape } }',
      '  - { id: inline, name: "Inline", profile: overview, language: ru, diagrams: { overview: none, details: [stream, workflow], place: inline } }',
      '  - { id: pale, name: "Pale", profile: review, language: en, brand: pale }',
    ].join('\n')));
  }

  const linkReport = (pdf, parts) => {
    const diagramPage = (n) => pdf.destinations[`diagram-${n}`];
    const dead = [];
    let diagramLinks = 0;
    for (const page of pdf.pages) for (const l of page.links) {
      if (!l.target?.name) continue;
      if (l.target.page === undefined) dead.push(`${page.number}:${l.target.name}`);
      if (l.target.name.startsWith('diagram-')) diagramLinks++;
    }
    const back = parts.filter((p) => p.backTo !== undefined).every((p) => pdf.pages[diagramPage(p.number) - 1]?.links.some((l) => l.target?.name === `diagram-${p.backTo}`));
    return { dead, diagramLinks, back, pages: parts.map((p) => diagramPage(p.number)) };
  };

  if (check === 'diagrams') {
    const out = renderJobs([{ name: 'ru', document: 'ru-review' }], 'diagrams');
    const r = out.ru;
    const pdf = await inspectPdf(r.pdf);
    const overviews = r.parts.filter((p) => /overview|map|block/.test(p.key));
    const details = r.parts.filter((p) => !/overview|map|block/.test(p.key));
    expect('there are overviews and details', [overviews.length > 0, details.length > 20], [true, true]);
    expect('the overview has all its features at 10 pt or more', overviews.filter((p) => !(p.textPt >= 10)).map((p) => `${p.number} ${p.textPt}`), []);
    expect('every detail diagram is whole at 6 pt or more on a sheet up to A1', details.filter((p) => !(p.textPt >= 6) || !['A4', 'A3', 'A2', 'A1'].includes(p.sheet)).map((p) => `${p.number} ${p.textPt} ${p.sheet}`), []);
    expect('no diagram is too small', r.issues.filter((i) => i.code === 'diagram_small' || i.code === 'diagram_broken').map((i) => i.target), []);
    const chosen = {};
    for (const p of r.parts) chosen[`${p.sheet} ${p.orientation}`] = (chosen[`${p.sheet} ${p.orientation}`] ?? 0) + 1;
    const pdfSheets = {};
    for (const p of pdf.pages) if (!/^A4 landscape$/.test(sizeName(p.widthMm, p.heightMm)) || /Diagram \d+/.test(p.text)) pdfSheets[sizeName(p.widthMm, p.heightMm)] = (pdfSheets[sizeName(p.widthMm, p.heightMm)] ?? 0) + 1;
    const wanted = Object.keys(chosen).filter((k) => k !== 'undefined undefined');
    expect('every size and orientation chosen for a sheet is the size of a page of the PDF', wanted.filter((k) => !pdf.pages.some((p) => sizeName(p.widthMm, p.heightMm) === k)), []);
    const l = linkReport(pdf, r.parts.map((p) => ({ ...p, backTo: details.includes(p) && overviews.length ? overviews[0].number : undefined })));
    expect('no link of the PDF leads nowhere', l.dead, []);
    expect('every diagram is on a page', l.pages.filter((x) => x === undefined), []);
    expect('overview links lead to details and every detail links back to the overview', [l.diagramLinks > details.length, l.back], [true, true]);
    // from the text to the diagrams and back: a text page links to a diagram, and that diagram page links to a text anchor
    const textToDiagram = pdf.pages.filter((p) => isTextPage(p) && p.links.some((x) => x.target?.name?.startsWith('diagram-'))).length;
    expect('the text links to diagrams', textToDiagram > 0, true);
    const toText = pdf.pages.filter((p) => !isTextPage(p) || /Diagram \d+/.test(p.text)).filter((p) => p.links.some((x) => x.target?.name && !x.target.name.startsWith('diagram-') && x.target.page !== undefined)).length;
    expect('diagrams link back to the description of a feature', toText > 0, true);
  }

  if (check === 'sheets') {
    const out = renderJobs([{ name: 'a4', document: 'a4-details' }, { name: 'a3', document: 'a3-details' }, { name: 'inline', document: 'inline' }], 'sheets');
    const a4 = out.a4;
    const pdf = await inspectPdf(a4.pdf);
    const details = a4.parts.filter((p) => !/overview|map|block/.test(p.key));
    expect('every detail sheet is A4 portrait', [...new Set(details.map((p) => `${p.sheet} ${p.orientation}`))], ['A4 portrait']);
    const diagramPages = details.map((p) => pdf.destinations[`diagram-${p.number}`]);
    expect('and so are the pages of the PDF', [...new Set(diagramPages.map((n) => sizeName(pdf.pages[n - 1].widthMm, pdf.pages[n - 1].heightMm)))], ['A4 portrait']);
    // a fixed sheet size is always kept: details fixed to A3 landscape are all on A3 landscape sheets, in the PDF too
    const a3 = out.a3;
    const a3pdf = await inspectPdf(a3.pdf);
    const a3details = a3.parts.filter((p) => !/overview|map|block/.test(p.key));
    expect('details fixed to A3 landscape are all on A3 landscape sheets', [...new Set(a3details.map((p) => `${p.sheet} ${p.orientation}`))], ['A3 landscape']);
    expect('and so are their pages in the PDF', [...new Set(a3details.map((p) => { const pg = a3pdf.pages[a3pdf.destinations[`diagram-${p.number}`] - 1]; return sizeName(pg.widthMm, pg.heightMm); }))], ['A3 landscape']);
    expect('what cannot be split is reported with diagram_small and kept whole', a4.issues.filter((i) => i.code === 'diagram_small').every((i) => details.some((p) => `diagram-${p.number}` === i.target)), true);
    const inline = out.inline;
    const inl = inline.parts.filter((p) => p.inline);
    const ipdf = await inspectPdf(inline.pdf);
    expect('place: inline puts diagrams that can be read there into the text', inl.length > 0 && inl.every((p) => p.textPt >= 6), true);
    expect('the inline diagrams are on text pages, not on sheets', inl.every((p) => isTextPage(ipdf.pages[ipdf.destinations[`diagram-${p.number}`] - 1]) && sizeName(ipdf.pages[ipdf.destinations[`diagram-${p.number}`] - 1].widthMm, ipdf.pages[ipdf.destinations[`diagram-${p.number}`] - 1].heightMm) === 'A4 landscape'), true);
    expect('the others go to the appendix on sheets', inline.parts.filter((p) => !p.inline && p.sheet).every((p) => ipdf.destinations[`diagram-${p.number}`] !== undefined), true);
  }

  if (check === 'media') {
    fs.mkdirSync(join(project, 'docs/spec/screens/media'), { recursive: true });
    fs.writeFileSync(join(project, 'docs/spec/screens/media/tall.png'), png(300, 1800));
    fs.writeFileSync(join(project, 'docs/spec/screens/media/wide.png'), png(1800, 300));
    writeDocuments(docYaml(['  - { id: m-review, name: Media, profile: review, language: en, page: { columns: 2 } }', '  - { id: m-contract, name: MediaC, profile: contract, language: en }'].join('\n')));
    const shot = (file, exists) => block('screen', { screen: { id: file, title: file, file: `screens/media/${file}.png`, exists }, caption: file, missingText: 'no screenshot yet' }, { placement: 'auto' });
    const blocks = [block('cover', { title: 'Media', profile: 'review', draft: false }, { placement: 'wide', anchor: 'cover' }), block('heading', { level: 2, text: 'Screens' }, { anchor: 's' }), block('text', { text: 'Latin and Кириллица are covered.' }), shot('tall', true), shot('wide', true), shot('gone', false), block('text', { text: 'Greek: Ελληνικά, and Japanese: 日本語.' })];
    const patch = (profile) => ({ document: { profile, language: 'en', title: 'Media', fingerprint: 'x', blocks }, diagrams: { overview: 'none', details: [], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' }, parts: { parts: [], warnings: [] }, watermark: false, images: ['screens/media/tall.png', 'screens/media/wide.png'] });
    const latinOnly = { ...patch('review'), document: { profile: 'review', language: 'en', title: 'Media', fingerprint: 'x', blocks: blocks.filter((b) => !(b.type === 'text' && /Greek/.test(b.content.text))) } };
    const out = renderJobs([{ name: 'review', document: 'm-review', patch: patch('review') }, { name: 'contract', document: 'm-contract', patch: patch('contract') }, { name: 'latin', document: 'm-review', patch: latinOnly }], 'media');
    const pdf = await inspectPdf(out.review.pdf);
    const imgs = pdf.pages.flatMap((p) => p.images.map((i) => ({ ...i, page: p })));
    const tall = imgs.find((i) => i.heightMm > i.widthMm);
    const wide = imgs.find((i) => i.widthMm > i.heightMm);
    expect('a tall screen keeps its proportions and takes at most 60% of the page height', [Boolean(tall) && tall.heightMm <= tall.page.heightMm * 0.6 + 0.5, Boolean(tall) && Math.abs(tall.widthMm / tall.heightMm - 300 / 1800) < 0.02], [true, true]);
    const colMm = (pdf.pages[0].widthMm - 28) / 2;
    expect('a wide screen that would be unreadable in a column takes the full width', Boolean(wide) && wide.widthMm > colMm * 1.5, true);
    expect('a missing screen is a marked place with a warning in review', [out.review.issues.some((i) => i.code === 'image_missing'), pdf.pages.some((p) => p.text.includes('no screenshot yet'))], [true, true]);
    const cpdf = await inspectPdf(out.contract.pdf);
    expect('in contract it is left out, with a warning', [out.contract.issues.some((i) => i.code === 'image_missing'), cpdf.pages.some((p) => p.text.includes('no screenshot yet'))], [true, false]);
    const fb = out.review.issues.filter((i) => i.code === 'font_fallback');
    expect('a text in a third script gives font_fallback naming the scripts', [fb.length, /Greek/.test(fb[0]?.message ?? ''), /Han|Hiragana|Katakana/.test(fb[0]?.message ?? '')], [1, true, true]);
    expect('Latin and Cyrillic give none', out.latin.issues.filter((i) => i.code === 'font_fallback').length, 0);
  }

  if (check === 'pages') {
    const out = renderJobs([{ name: 'ru', document: 'ru-review' }, { name: 'unstable', document: 'ru-review', forceUnstable: true }, { name: 'pale', document: 'pale' }], 'pages');
    const pdf = await inspectPdf(out.ru.pdf);
    // contents: the number printed next to a link equals the page its link leads to
    const contents = pdf.pages.find((p) => p.links.filter((l) => l.target?.name?.startsWith('section-')).length > 3);
    const pairs = contents.links.filter((l) => l.target?.page !== undefined).map((l) => {
      const top = (contents.heightMm / 25.4) * 72 - l.rect[3];
      const mm = (top * 25.4) / 72;
      const num = contents.items.filter((i) => /^\d+$/.test(i.str) && Math.abs(i.y - (mm + 3)) < 4 && i.x > contents.widthMm * 0.6).map((i) => Number(i.str));
      return { name: l.target.name, page: l.target.page, printed: num[num.length - 1] };
    });
    expect('the contents has numbers', pairs.filter((x) => x.printed !== undefined).length >= 5, true);
    expect('every page number in the contents equals the page its link leads to', pairs.filter((x) => x.printed !== undefined && x.printed !== x.page).map((x) => `${x.name} ${x.printed}≠${x.page}`), []);
    expect('the numbers settled in at most three passes', out.ru.passes <= 3 && !out.ru.issues.some((i) => i.code === 'page_numbers_unstable'), true);
    expect('the cover has no header and no footer', /Page 1 of/.test(pdf.pages[0].text), false);
    expect('every other page has the document name, the version and the page number', pdf.pages.slice(1).filter((p) => !(/(Страница|Page) \d+ (из|of) \d+/.test(p.text) && p.text.includes('Review ru') && p.text.includes('v1.0'))).map((p) => p.number), []);
    const un = out.unstable;
    const upd = await inspectPdf(un.pdf);
    const ucontents = upd.pages.find((p) => p.links.filter((l) => l.target?.name?.startsWith('section-')).length > 3);
    expect('a forced unstable numbering leaves the numbers out, with the warning', [un.issues.some((i) => i.code === 'page_numbers_unstable'), ucontents.items.filter((i) => /^\d+$/.test(i.str) && i.x > ucontents.widthMm * 0.6 && i.y < ucontents.heightMm - 22).length], [true, 0]);
    const pale = out.pale;
    const ratio = (hex) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05);
    };
    expect('a pale accent is darkened for text to a contrast of 4.5:1', [pale.accent.darkened, ratio(pale.accent.color) >= 4.5], [true, true]);
    expect('a dark enough accent is kept', (await (async () => out.ru.accent)()).darkened, false);
  }
} finally {
  if (process.env.PC_SMOKE_KEEP) console.log(`kept: ${work}`);
  else fs.rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`smoke-document ${check}: all checks passed`);
