#!/usr/bin/env node
/**
 * Smoke checks of documents and scopes (PRODUCTCREATOR-19, -38) in the built desktop app:
 *
 *   node apps/desktop/scripts/smoke-document.mjs scope
 *
 * - scope: on the Doc page a filter by a ticket is shown, saved as a scope and, after a restart, picked and written
 *   to <spec.output>/scopes/<id> (spec.scope.select A5)
 *
 * - settings: on the documents page two parties are added and given roles in a document, saved, and seen again after a restart
 * - watermark: a document with a blocker has the watermark on every page of the PDF and the issue in the result; after the fix both are gone
 * - flow: a stress document (100-row table, a row taller than a page, long words and ids, headings near the end of a column) in
 *   1 and 2 columns, landscape and portrait, A4 and Letter: no overflow, no overlap, no heading left alone, table headers repeat
 * - diagrams: the PDF of this repository (ru, review, auto): overview at 10 pt or more, every detail whole at 6 pt or more on a sheet up to A1,
 *   the sizes of the pages are the chosen ones, every link between text, overview and details leads to the page of its target
 * - sheets: details fixed to A4 portrait; place: inline
 * - media: tall, wide and missing screens and a text in a third script
 * - pages: contents numbers equal the pages of their links; headers and footers on every page but the cover; unstable numbering; contrast
 *
 * These render real PDFs with the print window of the built app and read them with pdfjs. The checks of the export (pdf, html, failures,
 * by-size) and of the preview (print-settings, preview) belong to stage 2: they exit with 1 and say so, they never pass.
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
const IMPLEMENTED = ['scope', 'settings', 'watermark', 'flow', 'diagrams', 'sheets', 'media', 'pages'];
const NOT_IMPLEMENTED = ['pdf', 'html', 'failures', 'by-size', 'print-settings', 'preview'];
if (NOT_IMPLEMENTED.includes(check)) {
  console.error(`FAIL smoke-document ${check}: not implemented: this build has no print layout and no export window`);
  process.exit(1);
}
if (!IMPLEMENTED.includes(check)) {
  console.error(`usage: smoke-document.mjs ${[...IMPLEMENTED, ...NOT_IMPLEMENTED].join('|')}`);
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

import { inspectPdf, sizeName } from './pdfInspect.mjs';
import { deflateSync } from 'node:zlib';

/** Renders documents with the print window of the built app (PC_SMOKE_DOCUMENT): the PDFs and the layout result of each job */
function renderJobs(jobs, label = 'render') {
  const dir = fs.mkdtempSync(join(work, `${label}-`));
  const request = { jobs: jobs.map((j, i) => ({ ...j, out: join(dir, `${i}-${j.name}.pdf`) })) };
  fs.writeFileSync(join(dir, 'request.json'), JSON.stringify(request));
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', project], { env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: userData, PC_SMOKE_DOCUMENT: join(dir, 'request.json') }, encoding: 'utf-8', timeout: 600_000 });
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
  return Object.fromEntries(request.jobs.map((j) => [j.name, { ...results[j.name], pdf: j.out }]));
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


const HELPERS = `
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const type = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300); };
const select = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); await sleep(1500); };
const button = (label) => $$('button').find((b) => b.innerText.trim().startsWith(label));
`;
const script = (body) => `(async () => { ${HELPERS} ${body} })()`;

function run(env) {
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', project], {
    env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: userData, PC_SMOKE_EVAL_WAIT: '800', ...env },
    encoding: 'utf-8',
    timeout: 120_000,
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
        location.hash = '#/documents'; await sleep(4000);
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
        location.hash = '#/documents'; await sleep(4000);
        return { names: $$('[data-testid^=party-name-]').map((i) => i.value), ids: $$('[data-testid^=party-id-]').map((i) => i.value), parties: [0, 1].map((j) => $('[data-testid=doc-1-party-' + j + ']')?.value), roles: [0, 1].map((j) => $('[data-testid=doc-1-role-' + j + ']')?.value) };`),
    });
    expect('after a restart the two parties are the same', [second.eval.ids, second.eval.names], [['acme', 'globex'], ['Acme Ltd', 'Globex GmbH']]);
    expect('after a restart the roles in the document are the same', [second.eval.parties, second.eval.roles], [['acme', 'globex'], ['customer', 'contractor']]);
    // a refusal comes with the field and the file stays as it was
    const refused = run({
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        location.hash = '#/documents'; await sleep(4000);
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
  }

  if (check === 'flow') {
    writeDocuments(docYaml('  - { id: flow, name: Flow, profile: review, language: en }'));
    const variants = [];
    for (const size of ['A4', 'Letter']) for (const orientation of ['landscape', 'portrait']) for (const columns of [1, 2]) variants.push({ size, orientation, columns, bindingMm: 0 });
    const jobs = variants.map((page) => ({ name: `${page.size}-${page.orientation}-${page.columns}`, document: 'flow', patch: { page, document: { ...{ profile: 'review', language: 'en', title: 'Stress', fingerprint: 'x' }, blocks: stressBlocks() }, diagrams: { overview: 'none', details: [], place: 'appendix', overviewSheet: 'auto', detailSheet: 'auto', orientation: 'auto', maxSheet: 'A1', files: 'one' }, parts: { parts: [], warnings: [] }, watermark: false } }));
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
    }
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
    const shot = (file, exists) => block('screen', { screen: { id: file, title: file, file: `screens/media/${file}.png`, exists }, caption: file, missingText: 'no screenshot yet' });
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
  fs.rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`smoke-document ${check}: all checks passed`);
