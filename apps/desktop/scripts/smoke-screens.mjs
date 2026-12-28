#!/usr/bin/env node
/**
 * Smoke checks of navigation and saved screen state (PRODUCTCREATOR-50) in the built desktop app:
 *
 *   node apps/desktop/scripts/smoke-screens.mjs navigation|diagram|doc|documents|restore|reset|stale|scope|change-diff|limits|links-check|goals|goal-view|usage|usage-views|approval-gaps|matrix|spec-refs|translations|acceptance|graph-diagram|graph-flow|graph-dataflow|graph-unlinked|doc-diagrams|services-table|feature-review|feature-claim|change-review|spec-tables|list-tables
 *
 * - navigation: crumbs of the features list and of a feature; Back / Forward by the buttons, Cmd/Ctrl+[ ],
 *   the mouse buttons; after a reload of the window Back still works (app.page.navigate A2)
 * - diagram: a feature opened from the diagram (a tap on its node) is a step of the history: Back returns to the
 *   diagram in the same mode, Forward to the feature (app.page.navigate A2)
 * - doc: a link of the spec to one of its headings (#anchor) scrolls to the heading and leaves the route alone
 * - documents: the menu has one entry Documents (ru «Документы») and no other for documents; /doc opens the spec tab; a project without
 *   the documents file has a tab for each of the three built-in documents; a document tab shows its pages (the sizes of the pages of the
 *   exported PDF), readiness, issues, sheets and Export PDF, and Export PDF writes the PDF to the chosen file (spec.document.preview A3,
 *   PRODUCTCREATOR-19); the chosen file is given by PC_SMOKE_EXPORT_PATH, as a dialog cannot be driven
 * - restore: filters of Features and the mode of the diagram survive a restart; a link with ?mode= opens that
 *   mode and keeps it (app.screen_state.restore A2)
 * - reset: Reset view returns the Features filters to the defaults; Settings → Reset all screens (A3)
 * - stale: a saved filter for a component that no longer exists, a saved scope of a project that no longer exists
 *   and a diagram position outside the diagram reset that screen to its defaults (A4, app.scope.choose R5)
 * - scope: the header scope select (a workspace of two copies of this repository, app.scope.choose A1-A3,
 *   project.goals.edit A5): one select with «All projects» and, per project, a group with the whole-project entry
 *   and its components; with the project chosen the Features list shows only that project's entries (a probe
 *   feature of the second copy is not there) and the Goals page only its goals (a goal of the second copy is not
 *   there); with a component chosen the Goals page keeps the goals of that component's project and each card lists
 *   only that component's entries, a goal without entries of the component stays with dashes; the scope survives
 *   another menu page, a reload and a restart (restored with the screen)
 * - change-diff: the page of a change shows a 5000-character description (folded with the hidden count, then open
 *   in place, complete), a nested stage and reordered steps in full (catalog.change.review A6, PRODUCTCREATOR-19);
 *   an added item of a plain list (a ticket) is shown once, not twice (catalog.change.review R7);
 *   a new entry proposed as draft shows approved with the note that approving the change approves it, an implemented
 *   entry has no note, in en, ru and de (catalog.change.review A7);
 *   PC_SMOKE_SHOT_DIR=<folder> keeps the screenshots of the folded and of the open page and of the note
 * - limits: the change page shows the report of the sizes next to Approve, with warn and with no-go (also in ru and
 *   de); the project form saves a limit, refuses a value that cannot be saved, shows invalid values with what is
 *   wrong in each case (unknown limit name, not a whole number, ...) in en and ru, and a person corrects them there;
 *   saving other settings keeps the limits exactly as they were (spec.size.check A3, A4);
 *   PC_SMOKE_SHOT_DIR=<folder> keeps the screenshots
 * - links-check: the feature form and the business object form show the link check mode (agent for an entry without the
 *   field); choosing auto and saving writes links_check: auto, choosing agent again removes the field; in en and ru
 *   (catalog.feature.edit A6, catalog.object.edit A3, PRODUCTCREATOR-66)
 *
 * - goals: the Goals page adds a goal, renames it and deletes it and product-creator.yml follows; deleting a goal that entries
 *   name shows them and asks first; the project form of the Workspace page has no goals field; a goal links to the features
 *   and business objects lists filtered by it, and the filter survives a reload (project.goals.edit A2, PRODUCTCREATOR-71)
 * - goal-view: on the Goals page the features, streams and business objects of a goal (G4, which has a stream) are links that open
 *   their pages; the goal opens its goal page with the crumbs Goals › name, the counts of the Goals page, a feature card per feature,
 *   the stream with the features of its stages, links to the pages of the entries; an unknown goal says so (project.goals.edit A4,
 *   PRODUCTCREATOR-78)
 * - usage: with usage records of two changes in the copy, the Token spent mode of the Graph page shows the totals of each
 *   grouping (feature with exact and shared tokens apart, change with a change without data, ticket, role, model), the
 *   grouping survives a reload, and an entry of the report opens its page (catalog.usage.show A1, PRODUCTCREATOR-64)
 * - usage-views: with usage records of three changes, the largest row of the Token spent table has a 100% bar and another row its
 *   share; a click on a column header sorts by it and a second click reverses; the bubbles show one bubble per row with data, their
 *   areas in the ratio of the totals, follow the grouping switch, and a bubble opens its page; view, grouping and sort survive a
 *   reload and are in the saved view of the screen (catalog.usage.show A2, PRODUCTCREATOR-64)
 * - approval-gaps: with a draft feature in the copy that has an uncovered requirement and an open question, the Problems page marks both
 *   as approval gaps and its filter shows only them; the page of the feature lists both, and a link opens the form at the field
 *   (catalog.problems.show A3, PRODUCTCREATOR-53)
 * - matrix: with a draft change in the copy that adds a feature, the Matrix page shows the cells of /api/matrix for the chosen context, and
 *   the planned feature is marked new with its change (catalog.matrix.show A2, PRODUCTCREATOR-65)
 * - tracker: with a local fake YouTrack server (a child process) and a copy of this repository: Settings → Issue tracker saves the settings to
 *   product-creator.yml, a typed token goes only to the token file of the app data folder (mode 0600, not to the repository), the source of the token is
 *   named, and Check connection shows success and, with the server down, the reason; Check tickets on the Problems page shows unknown_ticket for a key
 *   the fake tracker does not have (tracker.connection.edit A1, catalog.problems.show A4, PRODUCTCREATOR-40)
 * - spec-refs: with a requirement in the copy that refines a requirement of another feature (and a reference in its text), the page of the
 *   feature shows the references as links that open the other feature at the item, the target item lists the referring one, and
 *   refines saved through the feature form is in the file (catalog.spec_refs.show A1, PRODUCTCREATOR-41)
 * - translations: in a copy of this repository (languages en and ru) with a feature that has an untranslated requirement and a translation
 *   into a language the project does not have (fr), the Problems page with ru chosen shows the missing ru texts, their count equal to the
 *   untranslated of the ru spec, and no translation issue of another language; a link of a text opens the form of the feature in ru at the field
 *   (catalog.problems.show A5, PRODUCTCREATOR-57)
 * - acceptance: on the page of a feature in a copy of this repository every criterion is not accepted; a manual pass with an evidence link
 *   recorded through the form shows accepted with the date, version and link (the result is in the acceptance file next to the catalog,
 *   the feature file untouched); a fail shows failed; an empty version is refused with the reason at the field and nothing is saved
 *   (catalog.acceptance.edit A1, PRODUCTCREATOR-55)
 * - streams-list: the Streams list of this repository in a window 1280 px wide (en and ru): the table is not wider than its container, every
 *   column header is inside the visible area, a row is at most twice the height of the header row (catalog.stream.edit A6, PRODUCTCREATOR-48)
 * - project-form: the external systems of the project form have a header row (id, name, description, emits, consumes) in en, ru and de, and its
 *   Save button has the class and background of the Save button of the service form (project.context.edit A10, PRODUCTCREATOR-48)
 * - services-table: the services and libraries tables of the Workspace page of this repository in a window 1280 px wide (en and ru):
 *   each table is not wider than its container, every column header and the actions of every row are inside the visible area, and no
 *   cell has content wider than the cell (project.component.edit A5, PRODUCTCREATOR-80)
 * - spec-tables: with a feature with long dotted ids and two problems in the copy, in windows 1280 and 1000 px wide: no table of the Spec tab
 *   (found by its headers: the Problems table) goes past the inner edge of the article or is cut, no plain word is broken in the middle (PRODUCTCREATOR-80)
 * - list-tables: with long ids in the copy, the lists of changes, workflows and business objects in the same windows: the table stays in its
 *   card, nothing is cut, no cell has content wider than the cell, no plain word is broken in the middle (PRODUCTCREATOR-80)
 * - graph-diagram: the Graph page on a copy of this repository: each mode opens from its URL with its own content, a click opens the entry
 *   and focus keeps the entry and its neighbours, filters change the nodes and the legend matches the styles drawn, a feature with a design
 *   issue (added to the copy) is marked and the hover names the issue, the exported SVG and PNG show the current view
 *   (catalog.diagram.show A1-A5, PRODUCTCREATOR-75)
 * - graph-flow: the Events and streams mode: the error stream of this repository, the five stages of app.error_lifecycle in order with their work
 *   and events, a consumed event without an emitter (added to the copy) drawn dangling and marked (catalog.flow.show A1-A3, PRODUCTCREATOR-75)
 * - graph-dataflow: the Data mode: mcp_settings with its writer and readers, a folded object that expands on a click or on focus, objects
 *   never read or never written (added to the copy) with their issue named (catalog.dataflow.show A1-A3, PRODUCTCREATOR-75)
 * - graph-unlinked: the Unlinked mode lists the isolated features with their reason and a click opens one; the other modes do not draw them and
 *   show the count with a link to this mode (catalog.unlinked.show A1, A2, PRODUCTCREATOR-75)
 * - doc-diagrams: the Doc page draws every ```mermaid block of the spec as SVG (spec.diagram.render A4, PRODUCTCREATOR-75)
 *   The five graph and doc checks keep one screenshot per criterion with PC_SMOKE_SHOT_DIR=<folder>, named <feature>.<criterion>.png
 * - feature-review: the page of spec.document.layout shows the sticky header with tabs and counts, three columns at 1280px
 *   (outline, reading column ≤72ch, metadata rail), no property grid above the description; requirement rows show ID, coverage
 *   chips and SpecText; acceptance cards show covers, VerifyChip and the acceptance badge; Edit and Approve stay reachable;
 *   ?item=R1 scrolls to the requirement (catalog.feature.review A1, A2, A4, PRODUCTCREATOR-89)
 * - feature-claim: opening claim mode on a feature shows the experiment badge, highlighted source spans, Correct/Question
 *   actions and a feedback summary with the feature id, R id and claim index; the hypothesis rail is visible; toggling writes
 *   no catalog YAML (catalog.feature.claim A2, A3, PRODUCTCREATOR-89)
 * - change-review: a change with new and modified features shows the summary strip, sidebar with status, delta and checklist;
 *   a new feature shows Description / Properties / Requirements / Acceptance without empty tags or emits chips; a modified
 *   description shows Before/After with changed words highlighted; Reviewed updates the sticky bar; Next unreviewed, Drop and
 *   Approve stay available (catalog.change.review A8–A10, PRODUCTCREATOR-89)
 *
 * The app is run with PC_SMOKE_TEST on a copy of this repository (`git clone --local`) and a temporary app data
 * folder; nothing of the repository or of the real app data is touched. It needs a build (`pnpm desktop:build`);
 * PC_SMOKE_APP_DIR=<folder with package.json and out/> runs another build. Exit code 0: every check passed.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectPdf } from './pdfInspect.mjs';

const require = createRequire(import.meta.url);
const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(desktopDir, '../..');
const appDir = resolve(process.env.PC_SMOKE_APP_DIR || desktopDir);
const check = process.argv[2];
const CHECKS = ['navigation', 'diagram', 'doc', 'documents', 'restore', 'reset', 'stale', 'scope', 'change-diff', 'limits', 'links-check', 'goals', 'usage', 'usage-views', 'approval-gaps', 'matrix', 'spec-refs', 'tracker', 'translations', 'acceptance', 'graph-diagram', 'graph-flow', 'graph-dataflow', 'graph-unlinked', 'doc-diagrams', 'streams-list', 'services-table', 'project-form', 'goal-view', 'feature-review', 'feature-claim', 'change-review', 'spec-tables', 'list-tables'];
if (!CHECKS.includes(check)) {
  console.error(`usage: smoke-screens.mjs ${CHECKS.join('|')}`);
  process.exit(2);
}
if (!existsSync(join(appDir, 'out/main/index.js'))) {
  console.error(`No build in ${appDir}/out: run pnpm desktop:build`);
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), 'pc-smoke-screens-'));
const project = join(work, 'project');
const userData = join(work, 'user-data');
execFileSync('git', ['clone', '-q', '--local', repoDir, project]);

/** Helpers defined in the renderer before every script */
const HELPERS = `
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const crumbs = () => $$('[data-testid=breadcrumbs] li').map((l) => l.innerText.replace('›', '').trim());
const nav = () => ({ hash: decodeURIComponent(location.hash), back: !$('[data-testid=nav-back]').disabled, forward: !$('[data-testid=nav-forward]').disabled });
const menu = async (path) => { $$('header nav a').find((a) => a.getAttribute('href').startsWith('#' + path)).click(); await sleep(1500); };
const presentation = async (index) => { $$('header nav button')[0].click(); await sleep(300); $$('.app-nav-menu button')[index].click(); await sleep(2500); };
const select = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); await sleep(500); };
const featureSelects = () => $$('main select');
const cy = () => $('[data-testid=diagram-canvas]')?._cyreg?.cy;
const tab = () => $$('[role=tab]').find((b) => b.getAttribute('aria-selected') === 'true')?.innerText;
`;
const script = (body) => `(async () => { ${HELPERS} ${body} })()`;

function run(name, env, timeout = 120_000, extraProjects = []) {
  const electron = require(join(appDir, 'node_modules/electron'));
  const projectArgs = ['--project', project, ...extraProjects.flatMap((p) => ['--project', p])];
  const result = spawnSync(electron, [appDir, ...projectArgs], {
    env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: userData, PC_SMOKE_EVAL_WAIT: '800', ...env },
    encoding: 'utf-8',
    timeout,
    killSignal: 'SIGKILL',
  });
  const out = `${result.stdout}\n${result.stderr}`;
  const at = out.indexOf('PC_SMOKE_RESULT ');
  if (at < 0) throw new Error(`${name}: no PC_SMOKE_RESULT\n${out.slice(-2000)}`);
  // the report is pretty-printed JSON: take the balanced object after the marker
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

const saved = () => JSON.parse(readFileSync(join(userData, 'screen-state.json'), 'utf-8'));
/** The language of the interface of the app under test (settings.json of its data folder) */
const uiLanguage = (language) => {
  mkdirSync(userData, { recursive: true });
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ uiLanguage: language }));
};

/** Graph page and Doc page checks (PRODUCTCREATOR-75): helpers defined in the renderer before their scripts */
const GRAPH_HELPERS = `
const nodes = () => cy().nodes().filter((n) => !n.data('lane') && !n.data('laneTitle'));
const ids = () => nodes().map((n) => n.id()).sort();
const ready = async () => { for (let i = 0; i < 80 && !(cy() && cy().nodes().length); i++) await sleep(250); await sleep(700); };
const rgb = (c) => { c = String(c).trim(); return c[0] === '#' ? 'rgb(' + [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',') + ')' : c.replace(/\\s+/g, ''); };
const hoverText = () => ($('[aria-live=polite]')?.innerText ?? '').replace(/\\s+/g, ' ').trim();
const legendOf = () => $$('h3').find((h) => h.nextElementSibling?.classList.contains('flex-wrap'))?.nextElementSibling;
const edgesOf = (kind) => cy().edges().filter((e) => e.data('kind') === kind).map((e) => e.data('source') + ' > ' + e.data('target') + ' | ' + e.data('label')).sort();
const hasEdge = (kind, source, target, label) => cy().edges().some((e) => e.data('kind') === kind && e.data('source') === source && e.data('target') === target && (label === undefined || e.data('label') === label));
const style = (n) => ({ problem: n.data('problem'), border: rgb(n.style('border-color')), width: n.style('border-width'), shape: n.style('shape') });
`;
const gscript = (body) => script(`${GRAPH_HELPERS} ${body}`);
const PROBLEM_RGB = 'rgb(198,40,40)';

/** One screenshot per criterion with PC_SMOKE_SHOT_DIR: <feature>.<criterion>.png */
function graphShot(feature, criterion) {
  const dir = process.env.PC_SMOKE_SHOT_DIR;
  if (!dir) return {};
  mkdirSync(dir, { recursive: true });
  return { PC_SMOKE_SCREENSHOT: join(dir, `${feature}.${criterion}.png`) };
}

/** A run of the Graph or Doc page on its URL; a window that reloads itself while a script runs loses that run: it is run once again */
function graphRun(name, route, body, shot) {
  rmSync(join(userData, 'screen-state.json'), { force: true });
  const env = { PC_SMOKE_ROUTE: route, PC_SMOKE_EVAL: gscript(body), ...(shot ? graphShot(...shot) : {}) };
  try {
    return run(name, env, 180_000).eval;
  } catch (error) {
    if (!String(error).includes('no PC_SMOKE_RESULT')) throw error;
    console.log(`again: ${name}`);
    return run(name, env, 180_000).eval;
  }
}

/** A feature added to the copy: its file under docs/product/desktop/features/app */
function probeFeature(id, extra) {
  writeFileSync(
    join(project, `docs/product/desktop/features/app/${id.replace(/^app\./, '')}.yml`),
    [`id: ${id}`, `name: Probe ${id}`, 'bounded_context: app', 'entity: probe', `action: ${id.split('.').pop()}`, 'owner: atai', 'lifecycle: implemented', 'description: A probe of the smoke check.', ...extra, ''].join('\n')
  );
}
function probeObject(id) {
  writeFileSync(join(project, `docs/product/desktop/business-objects/${id}.yml`), [`id: ${id}`, `name: Probe ${id}`, 'owner: atai', 'lifecycle: implemented', 'fields:', '  - name: value', '    type: string', ''].join('\n'));
}

try {
  if (check === 'navigation') {
    const r = run('navigation', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        const out = { home: { crumbs: crumbs(), ...nav() } };
        await menu('/features');
        out.features = { crumbs: crumbs(), ...nav() };
        $('a[href*="/features/app.page.navigate"]').click(); await sleep(2000);
        out.feature = { crumbs: crumbs(), links: $$('[data-testid=breadcrumbs] a').map((a) => a.getAttribute('href')), ...nav() };
        $('[data-testid=nav-back]').click(); await sleep(1000);
        out.back = nav();
        $('[data-testid=nav-forward]').click(); await sleep(1000);
        out.forward = nav();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'BracketLeft', key: '[', metaKey: navigator.platform.includes('Mac'), ctrlKey: !navigator.platform.includes('Mac'), bubbles: true })); await sleep(1000);
        out.keyBack = nav();
        window.dispatchEvent(new MouseEvent('mouseup', { button: 4, bubbles: true })); await sleep(1000);
        out.mouseForward = nav();
        return out;`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`
        const out = { reloaded: nav() };
        $('[data-testid=nav-back]').click(); await sleep(1500);
        out.backAfterReload = nav();
        return out;`),
    });
    const e = r.eval;
    expect('home crumbs', e.home.crumbs, ['Home']);
    expect('home: nowhere to go back', e.home.back, false);
    expect('features crumbs', e.features.crumbs, ['Features']);
    expect('feature crumbs: Features › context › name', e.feature.crumbs, ['Features', 'app', 'Navigate between pages']);
    expect('feature crumb links', e.feature.links, ['#/features', '#/features?context=app']);
    expect('Back button returns to Features', [e.back.hash.split('?')[0], e.back.forward], ['#/features', true]);
    expect('Forward button returns to the feature', [e.forward.hash, e.forward.forward], ['#/features/app.page.navigate', false]);
    expect('Cmd/Ctrl+[ goes back', e.keyBack.hash.split('?')[0], '#/features');
    expect('mouse forward button goes forward', e.mouseForward.hash, '#/features/app.page.navigate');
    const after = r.evalAfterReload;
    expect('after a reload: same page, Back enabled', [after.reloaded.hash, after.reloaded.back], ['#/features/app.page.navigate', true]);
    expect('after a reload: Back works', after.backAfterReload.hash.split('?')[0], '#/features');
  }

  if (check === 'diagram') {
    const r = run('diagram', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await presentation(0);
        const out = { diagram: nav() };
        const node = cy().nodes().filter((n) => n.id().startsWith('feature:'))[0];
        out.node = node.id();
        node.emit('tap'); await sleep(2000);
        out.feature = { crumbs: crumbs(), ...nav() };
        $('[data-testid=nav-back]').click(); await sleep(2500);
        out.back = { ...nav(), canvas: Boolean(cy()) };
        $('[data-testid=nav-forward]').click(); await sleep(2000);
        out.forward = nav();
        return out;`),
    });
    const e = r.eval;
    const feature = e.node.slice('feature:'.length);
    expect('tap opens the feature', e.feature.hash.split('?')[0], '#/features/' + feature);
    expect('Back is enabled on the feature', e.feature.back, true);
    expect('Back returns to the diagram', [e.back.hash.split('?')[0], e.back.canvas, e.back.forward], [e.diagram.hash.split('?')[0], true, true]);
    expect('Forward returns to the feature', e.forward.hash.split('?')[0], '#/features/' + feature);
  }

  if (check === 'documents') {
    const exportPath = join(work, 'export', 'overview.pdf');
    mkdirSync(dirname(exportPath), { recursive: true });
    expect('the project has no documents file', existsSync(join(project, 'product-creator.documents.yml')), false);
    // a window that reloads itself while a script runs (the project was just cloned) loses that run: it is run again once
    const attempt = (name, env, timeout) => {
      try {
        return run(name, env, timeout);
      } catch (error) {
        if (!String(error).includes('no PC_SMOKE_RESULT')) throw error;
        console.log(`again: ${name}`);
        return run(name, env, timeout);
      }
    };
    // the menu: Documents is the one entry for documents, in en and in ru
    const menuScript = script(`
      const main = $$('header nav a').map((a) => a.innerText.trim());
      $$('header nav button')[0].click(); await sleep(300);
      const entries = $$('.app-nav-menu button').map((b) => b.innerText.trim());
      const out = { main, presentation: entries };
      location.hash = '#/doc'; await sleep(2500);
      out.hash = decodeURIComponent(location.hash);
      out.tab = tab();
      out.tabs = $$('[role=tab]').map((b) => b.innerText.trim());
      out.spec = Boolean($('article'));
      location.hash = '#/documents'; await sleep(2500);
      out.redirected = { hash: decodeURIComponent(location.hash), tab: tab() };
      return out;`);
    const en = attempt('documents-menu-en', { PC_SMOKE_ROUTE: '/', PC_SMOKE_EVAL: menuScript }).eval;
    expect('en: the menu has Documents once and no other entry for documents', [...en.main, ...en.presentation].filter((x) => /doc/i.test(x)), ['Documents']);
    expect('en: /doc opens the spec tab', [en.hash, en.tab, en.spec], ['#/doc', 'Spec', true]);
    expect('en: tabs: the spec, the three built-in documents, Settings', en.tabs, ['Spec', 'Review', 'Contract', 'Overview', 'Settings']);
    expect('en: the old /documents opens the Settings tab', en.redirected, { hash: '#/doc?tab=settings', tab: 'Settings' });
    uiLanguage('ru');
    const ru = attempt('documents-menu-ru', { PC_SMOKE_ROUTE: '/', PC_SMOKE_EVAL: menuScript }).eval;
    expect('ru: the menu has «Документы» once and no other entry for documents', [...ru.main, ...ru.presentation].filter((x) => /документ/i.test(x)), ['Документы']);
    expect('ru: /doc opens the spec tab (ТЗ)', [ru.hash, ru.tab, ru.spec], ['#/doc', 'ТЗ', true]);
    expect('ru: the Settings tab is Настройки', ru.tabs[ru.tabs.length - 1], 'Настройки');
    uiLanguage('en');

    // a document tab: pages, readiness, issues, sheets, Export PDF; Export PDF writes the file that was chosen
    const r = attempt(
      'documents-tab',
      {
        PC_SMOKE_ROUTE: '/doc',
        PC_SMOKE_EXPORT_PATH: exportPath,
        PC_SMOKE_EVAL: script(`
          await sleep(1500);
          $$('[role=tab]').find((b) => b.innerText.trim() === 'Overview').click(); await sleep(500);
          const out = { tab: tab() };
          // the preview is built by the print window: wait for its pages (at most two minutes)
          for (let i = 0; i < 240 && !$('[data-testid=doc-pages]'); i++) await sleep(500);
          out.error = $('[data-testid=doc-error]')?.innerText ?? null;
          for (let i = 0; i < 40 && $('[data-testid=doc-page]')?.dataset.drawn !== '1'; i++) await sleep(500);
          const pages = $$('[data-testid=doc-page]');
          out.count = Number($('[data-testid=doc-pages]')?.dataset.count ?? 0);
          out.pages = pages.length;
          out.sizes = [...new Set(pages.map((p) => p.dataset.size))];
          out.firstDrawn = pages[0]?.dataset.drawn === '1';
          const canvas = pages[0]?.querySelector('canvas');
          const data = canvas ? canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data : [];
          let dark = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) dark++;
          out.firstHasInk = dark > 100;
          out.readiness = $('[data-testid=doc-readiness]')?.dataset.ready ?? null;
          out.issues = $$('[data-testid=doc-issues] li').length;
          out.issuesHeading = $('[data-testid=doc-issues] h2')?.innerText ?? null;
          out.sheets = $$('[data-testid=doc-sheets] li').map((l) => l.innerText.trim());
          out.sheetsHeading = $('[data-testid=doc-sheets] h2')?.innerText ?? null;
          out.exportButton = $('[data-testid=doc-export]')?.innerText ?? null;
          $('[data-testid=doc-export]').click();
          for (let i = 0; i < 240 && !$('[data-testid=doc-note]'); i++) await sleep(500);
          out.note = $('[data-testid=doc-note]')?.innerText ?? null;
          out.stale = Boolean($('[data-testid=doc-stale]'));
          return out;`),
      },
      400_000
    );
    const d = r.eval;
    expect('a click on the tab of a document selects it', d.tab, 'Overview');
    expect('no error while the preview was built', d.error, null);
    expect('the tab shows the pages of the PDF', [d.count > 0, d.pages === d.count], [true, true]);
    expect('the pages have a page size', d.sizes.every((x) => /^(A4|A3|A2|A1|Letter) (landscape|portrait)$/.test(x)), true);
    expect('a page is drawn, with ink on it', [d.firstDrawn, d.firstHasInk], [true, true]);
    expect('the tab shows its readiness, issues and sheets', [d.readiness !== null, d.issuesHeading, d.sheetsHeading], [true, 'Issues', 'Sheets of diagrams']);
    expect('the tab has the button Export PDF', d.exportButton, 'Export PDF');
    expect('Export PDF says where the file was written', d.note, `Saved to ${exportPath}`);
    expect('the preview is not out of date', d.stale, false);
    const bytes = existsSync(exportPath) ? readFileSync(exportPath) : Buffer.alloc(0);
    expect('the chosen file is a PDF', bytes.subarray(0, 5).toString(), '%PDF-');
    const pdf = await inspectPdf(exportPath);
    expect('the exported PDF has the pages of the preview', pdf.pageCount, d.count);
    expect('no temporary file is left next to it', readdirSync(dirname(exportPath)), ['overview.pdf']);
    expect("no window is left but the app's own", r.windows, 1);
  }

  if (check === 'doc') {
    // a draft change in the copy gives the spec links to its heading ("Pending change: …")
    writeFileSync(
      join(project, 'docs/product/core/changes/SMOKE-1.yml'),
      'change: SMOKE-1\nname: Smoke anchor\nlifecycle: draft\nentries:\n  - kind: feature\n    id: catalog.matrix.show\n    op: delete\n'
    );
    const r = run('doc', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await presentation(2); await sleep(4000);
        const before = nav();
        const link = $$('main a').find((a) => (a.getAttribute('href') || '').startsWith('#') && !(a.getAttribute('href') || '').startsWith('#/'));
        if (!link) return { before, link: null };
        const id = decodeURIComponent(link.getAttribute('href').slice(1));
        const target = document.getElementById(id);
        const topBefore = target ? Math.round(target.getBoundingClientRect().top) : null;
        link.click(); await sleep(1500);
        const top = target ? Math.round(target.getBoundingClientRect().top) : null;
        return { before, link: link.getAttribute('href'), target: Boolean(target), after: nav(), topBefore, top, height: innerHeight };`),
    });
    const e = r.eval;
    expect('the spec has an in-document link', Boolean(e.link), true);
    expect('its heading exists', e.target, true);
    expect('the route stays the Doc page', e.after.hash.split('?')[0], e.before.hash.split('?')[0]);
    // the heading moved up into the window (the end of the page may keep it below the top edge)
    expect('the heading is scrolled into view', e.top < e.topBefore && e.top >= -5 && e.top < e.height, true);
  }

  if (check === 'restore') {
    const first = run('restore-1', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await menu('/features');
        const [context, , lifecycle, , sort] = featureSelects();
        await select(context, 'app'); await select(lifecycle, 'approved'); await select(sort, 'changed');
        await presentation(0);
        $$('[role=tab]')[1].click(); await sleep(2000);
        cy().viewport({ zoom: 1.7, pan: { x: 40, y: 60 } }); await sleep(800);
        const out = { features: 'set', graph: tab(), hash: decodeURIComponent(location.hash) };
        return out;`),
    });
    console.log('first run:', JSON.stringify(first.eval));
    expect('screen-state.json in the app data folder', Object.values(saved().projects).map((p) => [p.screens['/features'], p.screens['/graph']?.mode]), [[{ context: 'app', lifecycle: 'approved', sort: 'changed' }, 'data']]);
    expect('nothing written into the project folder', execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: project, encoding: 'utf-8' }).split('\n').filter(Boolean), []);
    const second = run('restore-2', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await menu('/features');
        const out = { features: featureSelects().map((s) => s.value), hash: decodeURIComponent(location.hash) };
        await presentation(0);
        out.graph = tab();
        out.viewport = { zoom: Math.round(cy().zoom() * 100) / 100, pan: cy().pan() };
        location.hash = '#/graph?mode=calls'; await sleep(2500);
        out.link = tab();
        await menu('/features'); await presentation(0);
        out.kept = tab();
        return out;`),
    });
    const e = second.eval;
    expect('after a restart: Features filters restored', e.features, ['app', '', 'approved', '', 'changed']);
    expect('after a restart: the diagram mode restored', e.graph, 'Data');
    expect('after a restart: the zoom and position of the diagram restored', e.viewport, { zoom: 1.7, pan: { x: 40, y: 60 } });
    expect('a link with ?mode= opens that mode', e.link, 'Calls and workflows');
    expect('… and keeps it', e.kept, 'Calls and workflows');
  }

  if (check === 'reset') {
    const r = run('reset', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await menu('/features');
        const [context, , lifecycle] = featureSelects();
        await select(context, 'app'); await select(lifecycle, 'approved');
        const out = { before: featureSelects().map((s) => s.value) };
        $('[data-testid=reset-view]').click(); await sleep(1000);
        out.after = featureSelects().map((s) => s.value);
        out.hash = decodeURIComponent(location.hash);
        await select(featureSelects()[0], 'app'); await sleep(800);
        location.hash = '#/settings'; await sleep(1500);
        $('[data-testid=reset-all-screens]').click(); await sleep(800);
        await menu('/features');
        out.afterResetAll = featureSelects().map((s) => s.value);
        return out;`),
    });
    const e = r.eval;
    expect('filters set', e.before, ['app', '', 'approved', '', 'default']);
    expect('Reset view: defaults', e.after, ['', '', '', '', 'default']);
    expect('Reset view: no filter in the URL', e.hash, '#/features');
    expect('Reset all screens: defaults when opened again', e.afterResetAll, ['', '', '', '', 'default']);
  }

  if (check === 'stale') {
    // first run: learn the project key, then write a state that cannot be applied
    run('stale-0', { PC_SMOKE_ROUTE: '/' });
    const key = Object.keys(saved().projects)[0];
    writeFileSync(
      join(userData, 'screen-state.json'),
      JSON.stringify({
        version: 1,
        projects: {
          [key]: {
            usedAt: new Date().toISOString(),
            screens: {
              '/features': { app: 'no-such-component', context: 'app' },
              '/streams': { app: 'no-such-project' },
              '/problems': { level: 'info' },
              '/graph': { mode: 'calls', viewport: { key: 'calls||||||', zoom: 1, pan: { x: -1e6, y: -1e6 } } },
            },
          },
        },
      })
    );
    const r = run('stale', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`
        await menu('/features');
        const out = { features: decodeURIComponent(location.hash), selects: featureSelects().map((s) => s.value) };
        await menu('/streams');
        out.streams = decodeURIComponent(location.hash);
        await menu('/problems');
        out.problems = decodeURIComponent(location.hash);
        await presentation(0); await sleep(1500);
        out.graph = { hash: decodeURIComponent(location.hash), tab: tab() };
        await sleep(800);
        return out;`),
    });
    const e = r.eval;
    expect('a saved component that no longer exists: Features at its defaults', [e.features, e.selects], ['#/features', ['', '', '', '', 'default']]);
    expect('a saved project that no longer exists: Streams at its defaults', e.streams, '#/streams');
    expect('another screen keeps its state', e.problems, '#/problems?level=info');
    expect('a diagram position outside the diagram: the diagram at its defaults', e.graph, { hash: '#/graph', tab: 'Events and streams' });
    const screens = Object.values(saved().projects)[0].screens;
    expect('the reset screens are dropped from screen-state.json', [screens['/features'], screens['/streams'], screens['/graph']?.viewport], [undefined, undefined, undefined]);
  }
  if (check === 'scope') {
    // A workspace of two projects: this copy and a second one with its own id, name, goal and a probe feature
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const project2 = join(work, 'project2');
    execFileSync('git', ['clone', '-q', '--local', repoDir, project2]);
    const cfgFile = (root) => join(root, 'product-creator.yml');
    const cfg = (root) => yaml.load(readFileSync(cfgFile(root), 'utf-8'));
    writeFileSync(cfgFile(project2), yaml.dump({ ...cfg(project2), id: '11111111-1111-4111-8111-111111111111', name: 'Smoke copy 2', goals: [...cfg(project2).goals, { id: 'GP2', name: 'Copy goal' }] }, { lineWidth: -1 }));
    writeFileSync(cfgFile(project), yaml.dump({ ...cfg(project), goals: [...cfg(project).goals, { id: 'GP1', name: 'Probe goal' }] }, { lineWidth: -1 }));
    // the clone shares every entry id of the original (PRODUCTCREATOR-83: the catalogs of projects are isolated,
    // equal ids never shadow each other); its components get their own ids, so a scope names one component of
    // one project. Both projects define the same probe id with their own name and goal.
    const idMap = new Map();
    let fresh = 0;
    for (const dir of readdirSync(join(project2, 'docs/product'))) {
      for (const file of ['service.pc.yml', 'library.pc.yml']) {
        const f = join(project2, 'docs/product', dir, file);
        if (!existsSync(f)) continue;
        const id = yaml.load(readFileSync(f, 'utf-8')).id;
        idMap.set(id, `22222222-2222-4222-8222-2222222222${String(++fresh).padStart(2, '0')}`);
      }
    }
    for (const dir of readdirSync(join(project2, 'docs/product'))) {
      for (const file of ['service.pc.yml', 'library.pc.yml']) {
        const f = join(project2, 'docs/product', dir, file);
        if (!existsSync(f)) continue;
        let text = readFileSync(f, 'utf-8');
        for (const [oldId, newId] of idMap) text = text.split(oldId).join(newId);
        writeFileSync(f, text);
      }
    }
    const probe = (name, goal) =>
      ['id: smoke.scope.probe', `name: ${name}`, 'bounded_context: catalog', 'entity: scope', 'action: probe', 'owner: atai', 'lifecycle: implemented', 'description: A probe of the scope smoke check.', 'goals:', `  - ${goal}`, ''].join('\n');
    mkdirSync(join(project, 'docs/product/core/features/catalog'), { recursive: true });
    writeFileSync(join(project, 'docs/product/core/features/catalog/smoke.scope.probe.yml'), probe('Smoke scope probe', 'GP1'));
    mkdirSync(join(project2, 'docs/product/core/features/catalog'), { recursive: true });
    writeFileSync(join(project2, 'docs/product/core/features/catalog/smoke.scope.probe.yml'), probe('Copy scope probe', 'GP2'));
    const projectId = cfg(project).id;
    const componentId = (root, dir, file) => yaml.load(readFileSync(join(root, dir, file), 'utf-8')).id;
    const mcpId = componentId(project, 'docs/product/mcp', 'library.pc.yml');
    const common = `
      const pid = ${JSON.stringify(projectId)};
      const mid = ${JSON.stringify(mcpId)};
      const sel = () => $('[data-testid=scope-select]');
      const groups = () => $$('[data-testid=scope-select] optgroup').map((g) => [g.label, [...g.querySelectorAll('option')].map((o) => o.value)]);
      const topOptions = () => [...sel().options].filter((o) => !o.parentElement.label).map((o) => o.innerText);
      const featureRows = () => $$('main a[href*="/features/"]').filter((a) => !a.getAttribute('href').endsWith('/new')).length;
      const sections = () => $$('[data-testid=goals-project]').length;
      const row = (id) => $('[data-testid=goal-' + id + ']');
      const links = (el, kind) => [...el.querySelectorAll('[data-testid=goal-' + kind + '-link]')].map((a) => a.innerText);
      const dashes = (el) => [...el.querySelectorAll('[data-testid=goal-serving] span')].filter((s) => s.textContent === '-').length;
      const waitFor = async (found, ms = 10000) => { for (let i = 0; i < ms / 250 && !found(); i++) await sleep(250); };
      const featureLinks = (el) => el.querySelectorAll('[data-testid=goal-feature-link]').length;`;

    // run 1: the groups of the select, project scope on the list pages and on the Goals page, component scope on the Goals page
    const first = run('scope-select', {
      PC_SMOKE_ROUTE: '/features',
      PC_SMOKE_EVAL: script(`${common}
        await waitFor(() => sel() && groups().length === 2); await sleep(500);
        const out = { top: topOptions(), groups: groups() };
        await select(sel(), pid); await sleep(1500);
        out.projectHash = decodeURIComponent(location.hash);
        out.projectValue = sel().value;
        await waitFor(() => featureRows() > 0); await sleep(500);
        out.featuresProject = { rows: featureRows(), probe: document.body.innerText.includes('Smoke scope probe'), copy: document.body.innerText.includes('Copy scope probe') };
        await menu('/problems');
        out.problemsHash = decodeURIComponent(location.hash);
        out.problemsValue = sel().value;
        location.hash = '#/goals'; await waitFor(() => document.body.innerText.includes('Smoke scope probe') && document.body.innerText.includes('Copy scope probe') && row('GP1') && row('GP2')); await sleep(500);
        const g1all = row('G1');
        out.goalsAll = { sections: sections(), gp1: Boolean(row('GP1')), gp2: Boolean(row('GP2')), probe: document.body.innerText.includes('Smoke scope probe'), copy: document.body.innerText.includes('Copy scope probe'), g1: { features: g1all.querySelectorAll('[data-testid=goal-feature-link]').length, streams: g1all.querySelectorAll('[data-testid=goal-stream-link]').length } };
        location.hash = '#/goals?app=' + pid; await waitFor(() => sections() === 1 && row('GP1') && row('G1')?.querySelector('[data-testid=goal-feature-link]')); await sleep(500);
        out.goalsProject = { sections: sections(), heading: $$('[data-testid=goals-project] h2').some((h) => h.innerText === 'Product Creator'), gp1: Boolean(row('GP1')), gp2: Boolean(row('GP2')) };
        location.hash = '#/goals?app=' + mid; await waitFor(() => sections() === 1 && row('GP1') && row('G5') && row('G1')?.querySelector('[data-testid=goal-feature-link]')); await sleep(500);
        const gp1 = row('GP1');
        const g5 = row('G5');
        const g1 = row('G1');
        out.goalsComponent = {
          sections: sections(),
          gp2: Boolean(row('GP2')),
          gp1: { features: gp1.querySelectorAll('[data-testid=goal-feature-link]').length, streams: gp1.querySelectorAll('[data-testid=goal-stream-link]').length, objects: gp1.querySelectorAll('[data-testid=goal-object-link]').length, dashes: dashes(gp1) },
          g5: { features: g5.querySelectorAll('[data-testid=goal-feature-link]').length, streams: g5.querySelectorAll('[data-testid=goal-stream-link]').length, objects: g5.querySelectorAll('[data-testid=goal-object-link]').length, dashes: dashes(g5) },
          g1: { features: featureLinks(g1), streams: g1.querySelectorAll('[data-testid=goal-stream-link]').length, names: links(g1, 'feature') },
        };
        // the matrix of the whole workspace: one row per project for the same id, the row naming its project (PRODUCTCREATOR-83)
        const probeRows = () => $$('[data-testid=matrix-feature]').filter((a) => a.getAttribute('data-feature') === 'smoke.scope.probe');
        const ctxSel = () => $$('select').find((s) => [...s.options].some((o) => o.value === 'catalog'));
        location.hash = '#/matrix'; await waitFor(() => ctxSel()); await sleep(500);
        await select(ctxSel(), 'catalog'); await sleep(1000);
        await waitFor(() => probeRows().length >= 2); await sleep(500);
        out.matrixAll = { probes: probeRows().length, named: probeRows().filter((a) => a.innerText.includes('Product Creator') || a.innerText.includes('Smoke copy 2')).length };
        location.hash = '#/matrix?app=' + pid; await waitFor(() => ctxSel()); await sleep(500);
        await select(ctxSel(), 'catalog'); await sleep(1000);
        await waitFor(() => probeRows().length === 1); await sleep(500);
        out.matrixProject = { probes: probeRows().length, named: probeRows().filter((a) => a.innerText.includes('Smoke copy 2')).length };
        return out;`),
    }, 240_000, [project2]);
    const e1 = first.eval;
    expect('the select has one entry above the groups: «All projects»', e1.top, ['All projects']);
    expect('the select has a group per project, the whole-project entry first, then its components', [e1.groups.length, e1.groups.map((g) => g[0])], [2, ['Product Creator', 'Smoke copy 2']]);
    expect('the group of the first project has the whole-project entry and its components', [e1.groups[0][1][0], e1.groups[0][1].length > 3], [projectId, true]);
    expect('the group of the second project has its whole-project entry', e1.groups[1][1][0], '11111111-1111-4111-8111-111111111111');
    expect('with the project chosen: the URL and the select show it', [e1.projectHash, e1.projectValue], [`#/features?app=${projectId}`, projectId]);
    expect('project scope: the Features list shows the own probe and none of the other project (equal ids)', [e1.featuresProject.probe, e1.featuresProject.copy, e1.featuresProject.rows > 0], [true, false, true]);
    expect('the scope follows another menu page', [e1.problemsHash, e1.problemsValue], [`#/problems?app=${projectId}`, projectId]);
    expect('all projects: the Goals page shows both projects, their goals and both probes of the same id', [e1.goalsAll.sections, e1.goalsAll.gp1, e1.goalsAll.gp2, e1.goalsAll.probe, e1.goalsAll.copy], [2, true, true, true, true]);
    expect('project scope: the Goals page shows only the goals of that project, without per-project headings', [e1.goalsProject.sections, e1.goalsProject.heading, e1.goalsProject.gp1, e1.goalsProject.gp2], [1, false, true, false]);
    expect(`component scope: the Goals page keeps the goals of that component's project only`, [e1.goalsComponent.sections, e1.goalsComponent.gp2], [1, false]);
    expect('component scope: a goal without entries of the component stays with three dashes', [e1.goalsComponent.gp1.features, e1.goalsComponent.gp1.streams, e1.goalsComponent.gp1.objects, e1.goalsComponent.gp1.dashes], [0, 0, 0, 3]);
    expect('component scope: a goal of other components stays with dashes too', [e1.goalsComponent.g5.features, e1.goalsComponent.g5.streams, e1.goalsComponent.g5.objects, e1.goalsComponent.g5.dashes], [0, 0, 0, 3]);
    expect('component scope: a goal of the component lists only its entries, fewer than all projects show', [e1.goalsComponent.g1.features > 0, e1.goalsComponent.g1.features < e1.goalsAll.g1.features, e1.goalsComponent.g1.streams <= e1.goalsAll.g1.streams, e1.goalsComponent.g1.names.every((n) => !n.includes('scope probe'))], [true, true, true, true]);
    expect('all projects: the Matrix keeps one row per project for the same id and names the project', [e1.matrixAll.probes, e1.matrixAll.named], [2, 2]);
    expect('project scope: the Matrix shows only the own row, without the other project name', [e1.matrixProject.probes, e1.matrixProject.named], [1, 0]);

    // run 2, a restart: the screen restores its saved scope
    const second = run('scope-restart', {
      PC_SMOKE_ROUTE: '/',
      PC_SMOKE_EVAL: script(`${common}
        await menu('/features'); await sleep(1500);
        return { hash: decodeURIComponent(location.hash), value: sel().value, probe: document.body.innerText.includes('Copy scope probe') };`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(2000); return { hash: decodeURIComponent(location.hash), value: sel().value };`),
    }, 240_000, [project2]);
    const e2 = second.eval;
    expect('after a restart the screen restores its saved scope', [e2.hash, e2.value, e2.probe], [`#/features?app=${projectId}`, projectId, false]);
    expect('after a reload the scope stays', second.evalAfterReload, { hash: `#/features?app=${projectId}`, value: projectId });
  }
  if (check === 'change-diff') {
    // a change of three entries of the copy: a 5000-character description, a nested stage, reordered steps
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const read = (file) => yaml.load(readFileSync(join(project, file), 'utf-8'));
    const LONG = Array.from({ length: 100 }, (_, i) => `Line ${String(i).padStart(3, '0')} of the long description of the change.`).join('\n').padEnd(4980, '.') + ' END-OF-DESCRIPTION';
    const feature = read('docs/product/core/features/spec/work_package.build.yml');
    const workflow = read('docs/product/core/workflows/spec.release.yml');
    const stream = read('docs/product/core/streams/catalog.change_lifecycle.yml');
    const kept = read('docs/product/core/features/spec/change.render.yml');
    const steps = [...workflow.steps].reverse();
    const stages = stream.stages.map((st, i) => (i === 0 ? { ...st, name: 'Planned (nested)', exit_events: [...st.exit_events, 'smoke.nested.event'], performed_by: ['ai_agent', 'product_owner'] } : st));
    const entries = [
      { kind: 'feature', id: feature.id, op: 'upsert', data: { ...feature, tickets: [...(feature.tickets ?? []), 'SMOKE-TICKET-7'], description: LONG, acceptance: feature.acceptance.map((a, i) => (i === 0 ? { ...a, verify: 'pnpm SMOKE-VERIFY-CHANGED' } : a)) } },
      { kind: 'workflow', id: workflow.workflow, op: 'upsert', data: { ...workflow, steps } },
      { kind: 'stream', id: stream.stream, op: 'upsert', data: { ...stream, stages } },
      // catalog.change.review R8: a new entry proposed as draft shows approved, with the note; an implemented one stays implemented, without it
      { kind: 'feature', id: 'smoke.new.entry', op: 'upsert', component: 'core', data: { id: 'smoke.new.entry', name: 'Smoke new entry', bounded_context: 'smoke', entity: 'new', action: 'entry', owner: 'team', lifecycle: 'draft', description: 'A new entry proposed as draft' } },
      { kind: 'feature', id: kept.id, op: 'upsert', data: { ...kept, description: 'An implemented entry that stays implemented' } },
    ];
    writeFileSync(join(project, 'docs/product/core/changes/SMOKE-DIFF.yml'), yaml.dump({ change: 'SMOKE-DIFF', name: 'Long and nested', lifecycle: 'draft', entries }));
    const shots = process.env.PC_SMOKE_SHOT_DIR || work;
    const common = `
      const values = () => $$('[data-testid=diff-value]');
      const scrollToValue = async () => { const v = values()[0]; if (v) v.scrollIntoView({ block: 'start', behavior: 'instant' }); await sleep(400); return v ? Math.round(v.getBoundingClientRect().top) : null; };`;
    const folded = run('change-diff-folded', {
      PC_SMOKE_ROUTE: '/changes/SMOKE-DIFF',
      PC_SMOKE_SCREENSHOT: join(shots, 'change-diff-folded.png'),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(1500);
        const folded = values().filter((v) => v.dataset.folded === 'true');
        const long = folded.find((v) => v.textContent.includes('Line 000'));
        const button = long?.querySelector('[data-testid=diff-fold]');
        const out = { folded: folded.length, shown: long ? long.textContent.length : 0, button: button?.textContent ?? null, hasEnd: document.body.textContent.includes('END-OF-DESCRIPTION') };
        out.page = document.body.innerText;
        out.overflowX = document.documentElement.scrollWidth > innerWidth + 1;
        out.approve = Boolean($$('button').find((b) => /Approve/.test(b.innerText)));
        out.top = await scrollToValue();
        return out;`),
    });
    const f = folded.eval;
    console.log('top of the first value after scrolling:', f.top);
    expect('a long value is folded and the end of it is hidden', [f.folded >= 1, f.hasEnd], [true, false]);
    expect('the fold says how much is hidden', f.button?.includes(String(LONG.length - 400)), true);
    expect('the reordered steps are shown, old and new', [f.page.includes(workflow.steps.join(', ')), f.page.includes(steps.join(', '))], [true, true]);
    expect('the nested stage is shown whole', ['Planned (nested)', 'smoke.nested.event', 'performed_by: ai_agent, product_owner', stream.stages[0].entry_events[0]].every((x) => f.page.includes(x)), true);
    expect('the page shows the changed verify (the owner approves the whole plan, agent fields included)', f.page.includes('pnpm SMOKE-VERIFY-CHANGED'), true);
    expect('the page stays usable: no sideways scroll, Approve is there', [f.overflowX, f.approve], [false, true]);
    // an added item of a plain list is printed once: "tickets SMOKE-TICKET-7", not "tickets SMOKE-TICKET-7 SMOKE-TICKET-7"
    expect('an added ticket is shown once', [f.page.split('SMOKE-TICKET-7').length - 1, /tickets\s+SMOKE-TICKET-7\s+SMOKE-TICKET-7/.test(f.page)], [1, false]);
    const open = run('change-diff-open', {
      PC_SMOKE_ROUTE: '/changes/SMOKE-DIFF',
      PC_SMOKE_SCREENSHOT: join(shots, 'change-diff-open.png'),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(1500);
        $$('[data-testid=diff-fold]').forEach((b) => b.click()); await sleep(500);
        const text = values().map((v) => v.textContent).join('\\n');
        const out = { complete: text.includes(${JSON.stringify(LONG)}), hasEnd: text.includes('END-OF-DESCRIPTION'), foldedLeft: values().filter((v) => v.dataset.folded === 'true').length, closeButton: $$('[data-testid=diff-fold]').map((b) => b.textContent) };
        out.overflowX = document.documentElement.scrollWidth > innerWidth + 1;
        const again = $$('[data-testid=diff-fold]')[0]; again.click(); await sleep(300);
        out.foldedAgain = values().filter((v) => v.dataset.folded === 'true').length;
        again.click(); await sleep(300);
        out.top = await scrollToValue();
        return out;`),
    });
    const o = open.eval;
    console.log('top of the first value after scrolling:', o.top);
    expect('opened in place, the 5000 characters are complete (new lines too)', [o.complete, o.hasEnd, o.foldedLeft], [true, true, 0]);
    expect('an open value can be folded again', [o.closeButton[0], o.foldedAgain >= 1], ['Fold', true]);
    expect('no sideways scroll when open', o.overflowX, false);
    console.log(`screenshots: ${join(shots, 'change-diff-folded.png')}, ${join(shots, 'change-diff-open.png')}`);

    // catalog.change.review A7: the new draft entry shows approved with the note, in en, ru and de; the implemented one has no note
    const WORDS = {
      en: { approved: 'approved', note: 'Approving the change also approves this entry', draftRow: /lifecycle\s+draft/ },
      ru: { approved: 'согласовано', note: 'Согласование изменения согласует и её', draftRow: /lifecycle\s+(черновик|draft)/ },
      de: { approved: 'freigegeben', note: 'Mit der Freigabe der Änderung wird auch dieser Eintrag freigegeben', draftRow: /lifecycle\s+(Entwurf|draft)/ },
    };
    const lifecycleShot = (language) => join(shots, `change-lifecycle-${language}.png`);
    for (const language of ['en', 'ru', 'de']) {
      uiLanguage(language);
      const word = WORDS[language];
      const page = run(`change-lifecycle-${language}`, {
        PC_SMOKE_ROUTE: '/changes/SMOKE-DIFF',
        PC_SMOKE_SCREENSHOT: lifecycleShot(language),
        PC_SMOKE_EVAL: script(`await sleep(2000);
          const articles = $$('article');
          const part = (id) => articles.find((a) => a.querySelector('h3 code')?.textContent === id);
          const fresh = part('smoke.new.entry');
          const stays = part(${JSON.stringify(kept.id)});
          const notes = $$('[data-testid=lifecycle-after]');
          const freshNote = fresh?.querySelector('[data-testid=lifecycle-after]');
          fresh?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(400);
          const box = freshNote?.getBoundingClientRect();
          return {
            freshNote: freshNote?.innerText ?? null,
            freshLifecycle: freshNote?.dataset.lifecycle ?? null,
            freshText: fresh?.innerText ?? '',
            staysNote: stays?.querySelector('[data-testid=lifecycle-after]')?.innerText ?? null,
            staysText: stays?.innerText ?? '',
            notes: notes.length,
            raw: /changes\\./.test(document.body.innerText),
            cut: box ? box.right > innerWidth || freshNote.scrollWidth > freshNote.clientWidth + 1 : null,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          };`),
      });
      const x = page.eval;
      expect(`${language}: the new draft entry shows approved with the note, once`, [x.freshLifecycle, x.freshNote?.includes(word.approved), x.freshNote?.includes(word.note), x.notes], ['approved', true, true, 1]);
      expect(`${language}: no draft as its lifecycle, approved instead`, [word.draftRow.test(x.freshText), /lifecycle\s+approved/.test(x.freshText)], [false, true]);
      expect(`${language}: the implemented entry that stays implemented has no note`, [x.staysNote, /lifecycle\s+(draft|approved)/.test(x.staysText)], [null, false]);
      expect(`${language}: no raw keys, no cut note, no sideways scroll`, [x.raw, x.cut, x.overflowX], [false, false, false]);
    }
    uiLanguage('en');
    // an implemented or a dropped change shows its proposals as they are, without the note
    for (const [id, state] of [['SMOKE-DONE', 'implemented'], ['SMOKE-DROP', 'dropped']]) {
      writeFileSync(join(project, `docs/product/core/changes/${id}.yml`), yaml.dump({ change: id, name: `Closed ${state}`, lifecycle: state === 'dropped' ? 'removed' : state, entries: [entries[3]] }));
      const closed = run(`change-${state}`, { PC_SMOKE_ROUTE: `/changes/${id}`, PC_SMOKE_EVAL: script(`await sleep(2000); return { notes: $$('[data-testid=lifecycle-after]').length, page: document.body.innerText.includes('smoke.new.entry') };`) });
      expect(`the ${state} change has no note`, [closed.eval.notes, closed.eval.page], [0, true]);
    }
    console.log(`screenshots: ${['en', 'ru', 'de'].map(lifecycleShot).join(', ')}`);
  }

  if (check === 'limits') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const ymlFile = join(project, 'product-creator.yml');
    const ymlText = () => readFileSync(ymlFile, 'utf-8');
    const limitsInFile = () => yaml.load(ymlText()).limits;
    const shots = process.env.PC_SMOKE_SHOT_DIR || work;
    const shot = (name) => join(shots, `limits-${name}.png`);
    uiLanguage('en');
    const read = (file) => yaml.load(readFileSync(join(project, file), 'utf-8'));
    const feature = read('docs/product/core/features/spec/work_package.build.yml');
    const planFor = (id, name, description, requirements) =>
      writeFileSync(
        join(project, `docs/product/core/changes/${id}.yml`),
        yaml.dump({ change: id, name, lifecycle: 'draft', entries: [{ kind: 'feature', id: feature.id, op: 'upsert', data: { ...feature, description, requirements: [...(feature.requirements ?? []), ...requirements] } }] })
      );
    // a plan above warn of the package (30000) and of the feature (8000), below block; and one above block of the feature (40000) and of an item (4000)
    planFor('LIM-WARN', 'Large plan', 'W'.repeat(33000), [{ id: 'R90', text: 'A requirement of the large plan' }]);
    planFor('LIM-NOGO', 'Too large plan', 'N'.repeat(45000), [{ id: 'R91', text: 'T'.repeat(4500) }]);
    const common = `
      const approve = () => $$('button').find((b) => /^Approve$/.test(b.innerText.trim()));
      const notice = () => $('[data-testid=size-notice]');
      const describeNotice = () => {
        const n = notice(); const a = approve();
        return n ? {
          verdict: n.dataset.verdict, text: n.innerText, parts: $$('[data-testid=size-part]').map((p) => p.innerText),
          nextToApprove: Boolean(a) && a.parentElement.parentElement === n.parentElement && a.parentElement.nextElementSibling === n,
          approveEnabled: Boolean(a) && !a.disabled,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          diffShown: document.body.innerText.includes('Large plan') || document.body.innerText.includes('Too large plan'),
          entries: $$('[data-testid=diff-list]').length,
        } : null;
      };
      const type = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); await sleep(150); };
      const editProject = async () => { $$('button').find((b) => /Edit project/.test(b.innerText)).click(); await sleep(800); };
      const limitCell = (name, part) => $('[data-testid=limit-' + name + '-' + part + ']');
      const save = async () => { $('form button[type=submit]').click(); await sleep(1500); };
      const form = () => ({ open: Boolean($('[data-testid=limits-editor]')), invalid: $('[data-testid=limits-invalid]')?.innerText ?? null, problems: $('[data-testid=limits-problems]')?.innerText ?? null, cells: Object.fromEntries($$('[data-testid^=limit-]').filter((i) => i.tagName === 'INPUT').map((i) => [i.dataset.testid.slice(6), i.value])) });
      const showLimits = () => $('[data-testid=limits-editor]').scrollIntoView({ block: 'start', behavior: 'instant' });`;

    // the change page, warn: next to Approve
    const warn = run('limits-warn', {
      PC_SMOKE_ROUTE: '/changes/LIM-WARN',
      PC_SMOKE_SCREENSHOT: shot('change-warn'),
      PC_SMOKE_EVAL: script(`${common} await sleep(2500); const out = describeNotice(); notice()?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300); return out;`),
    });
    const w = warn.eval;
    expect('warn: the notice is on the page and says warn', w?.verdict, 'warn');
    expect('warn: it is right under the buttons, next to Approve, and Approve works', [w?.nextToApprove, w?.approveEnabled], [true, true]);
    expect('warn: it names the package and the feature with size and limit', [w?.parts.some((p) => /^package: \d+ bytes, above warn \(limit package: warn 30000, block 200000\)/.test(p)), w?.parts.some((p) => p.startsWith('feature spec.work_package.build: ') && p.includes('limit feature: warn 8000, block 40000'))], [true, true]);
    expect('warn: the plan is still shown whole and the page does not scroll sideways', [w?.diffShown, w?.overflowX], [true, false]);

    // no-go
    const nogo = run('limits-nogo', {
      PC_SMOKE_ROUTE: '/changes/LIM-NOGO',
      PC_SMOKE_SCREENSHOT: shot('change-nogo'),
      PC_SMOKE_EVAL: script(`${common} await sleep(2500); const out = describeNotice(); notice()?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300); return out;`),
    });
    const g = nogo.eval;
    expect('no-go: the notice says no-go and that the work cannot be handed over', [g?.verdict, /cannot be handed over/.test(g?.text ?? '')], ['no-go', true]);
    expect('no-go: it is next to Approve, which still works', [g?.nextToApprove, g?.approveEnabled], [true, true]);
    expect('no-go: it names the part above block, its size, the limit and what to split', [g?.parts.some((p) => p.includes('above block (limit feature: warn 8000, block 40000)') && /Split this entry/.test(p)), g?.parts.some((p) => p.startsWith('feature spec.work_package.build, requirements R91: ') && p.includes('limit item: warn 800, block 4000') && /Shorten this item/.test(p))], [true, true]);
    expect('no-go: the plan is still shown whole', [g?.diffShown, g?.overflowX], [true, false]);

    // the same page in Russian and German: the texts are all there and fit
    for (const language of ['ru', 'de']) {
      uiLanguage(language);
      const other = run(`limits-nogo-${language}`, {
        PC_SMOKE_ROUTE: '/changes/LIM-NOGO',
        PC_SMOKE_SCREENSHOT: shot(`change-nogo-${language}`),
        PC_SMOKE_EVAL: script(`${common} await sleep(2500); const n = notice(); n?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300); return { text: n?.innerText ?? '', overflowX: document.documentElement.scrollWidth > innerWidth + 1, raw: /size\\.|ws\\.limit/.test(document.body.innerText) };`),
      });
      expect(`no-go in ${language}: translated, no raw keys, no sideways scroll`, [other.eval.text.length > 100, other.eval.raw, other.eval.overflowX], [true, false, false]);
    }
    uiLanguage('en');

    // the project form: a limit is changed and saved; the file has it
    const before = ymlText();
    const form1 = run('limits-form-save', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_SCREENSHOT: shot('form-saved'),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(1500); await editProject();
        const out = { first: form() };
        await type(limitCell('package', 'warn'), '40000'); await type(limitCell('item', 'block'), '5000');
        out.typed = form().cells;
        document.querySelector('form button[type=submit]').click(); // a saved project reloads the window: read the result after it
        return out;`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(1000); await editProject(); showLimits(); await sleep(300); return form();`),
    });
    const f1 = form1.eval;
    expect('form: opens with the limits table, nothing set', [f1.first.open, f1.first.cells['package-warn'], f1.first.invalid], [true, '', null]);
    const without = (text) => { const rest = yaml.load(text); delete rest.limits; return rest; };
    expect('form: a limit is saved: the file has it, the other settings are the same', [limitsInFile(), JSON.stringify(without(ymlText())) === JSON.stringify(without(before))], [{ package: { warn: 40000 }, item: { block: 5000 } }, true]);
    expect('form: reopened it shows the saved values', [form1.evalAfterReload.cells['package-warn'], form1.evalAfterReload.cells['item-block'], form1.evalAfterReload.cells['package-block']], ['40000', '5000', '']);

    // a value that cannot be saved is refused in the form, and nothing is written
    const form2 = run('limits-form-error', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_SCREENSHOT: shot('form-error'),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(1500); await editProject();
        await type(limitCell('feature', 'warn'), 'abc'); await type(limitCell('package', 'warn'), '50000'); await type(limitCell('package', 'block'), '1000');
        await save(); showLimits(); await sleep(300);
        return { ...form(), stillOpen: Boolean($('[data-testid=limits-editor]')) };`),
    });
    const f2 = form2.eval;
    expect('form: a value that is not a positive whole number, and warn above block, are shown and not saved', [f2.stillOpen, /feature: use a positive whole number/.test(f2.problems ?? ''), /package: warn 50000 is above block 1000/.test(f2.problems ?? ''), limitsInFile()], [true, true, true, { package: { warn: 40000 }, item: { block: 5000 } }]);

    // the file has invalid limits: the project opens, the form shows them, other settings keep them, a person corrects them
    const invalidText = 'limits:\n  package:\n    warn: abc\n    block: 60000\n  pakage:\n    warn: 1\n  chunk:\n    warn: 9000\n';
    const withInvalid = ymlText().replace(/\nlimits:[\s\S]*$/, '\n') + invalidText;
    writeFileSync(ymlFile, withInvalid);
    const form3 = run('limits-form-invalid', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_SCREENSHOT: shot('form-invalid'),
      PC_SMOKE_EVAL: script(`${common} await sleep(1500); await editProject(); showLimits(); await sleep(300); return form();`),
    });
    const f3 = form3.eval;
    expect('invalid: the project opens and the form names the invalid values', [f3.open, /limits\.package\.warn/.test(f3.invalid ?? ''), /limits\.pakage/.test(f3.invalid ?? ''), f3.cells['package-warn'], f3.cells['package-block'], f3.cells['chunk-warn']], [true, true, true, 'abc', '60000', '9000']);
    const page = run('limits-change-invalid', {
      PC_SMOKE_ROUTE: '/changes/LIM-WARN',
      PC_SMOKE_SCREENSHOT: shot('change-invalid'),
      PC_SMOKE_EVAL: script(`${common} await sleep(2500); const out = describeNotice(); notice()?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300); return out;`),
    });
    expect('invalid: the change page says no-go and names the limit', [page.eval?.verdict, /limits\.package\.warn/.test(page.eval?.text ?? '')], ['no-go', true]);
    // what is wrong is said for each case: an unknown name is not "a number is wrong"
    const names = 'package, feature, business_object, workflow, stream, item, criteria, chunk, manifest';
    const unknownEn = 'limits.pakage is not a limit that exists. The limits are: ' + names + '.';
    const wholeEn = 'limits.package.warn ("abc") must be a positive whole number.';
    expect('invalid: the form says the name is unknown and lists the names; the value is not a whole number', [f3.invalid?.includes(unknownEn), f3.invalid?.includes(wholeEn), /pakage[^\n]*positive whole/.test(f3.invalid ?? '')], [true, true, false]);
    expect('invalid: the change page says the same', [page.eval?.text.includes(unknownEn), page.eval?.text.includes(wholeEn)], [true, true]);
    uiLanguage('ru');
    const formRu = run('limits-form-invalid-ru', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_SCREENSHOT: shot('form-invalid-ru'),
      PC_SMOKE_EVAL: script(`${common} await sleep(1500); $$('button').find((b) => /Изменить проект/.test(b.innerText)).click(); await sleep(800); showLimits(); await sleep(300); return form();`),
    });
    expect('invalid in ru: the form says in Russian that the name is unknown and what is wrong with the value', [formRu.eval.invalid?.includes('limits.pakage — такого лимита нет. Есть лимиты: ' + names + '.'), formRu.eval.invalid?.includes('limits.package.warn ("abc") должно быть положительным целым числом.')], [true, true]);
    const pageRu = run('limits-change-invalid-ru', {
      PC_SMOKE_ROUTE: '/changes/LIM-WARN',
      PC_SMOKE_SCREENSHOT: shot('change-invalid-ru'),
      PC_SMOKE_EVAL: script(`${common} await sleep(2500); const out = describeNotice(); notice()?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300); return out;`),
    });
    expect('invalid in ru: the change page too', [pageRu.eval?.text.includes('такого лимита нет'), pageRu.eval?.text.includes('положительным целым числом')], [true, true]);
    uiLanguage('en');
    run('limits-form-other', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_EVAL: script(`${common} await sleep(1500); await editProject(); await type($$('form input')[2], 'Another description'); document.querySelector('form button[type=submit]').click(); return 'saved';`),
    });
    expect('invalid: saving other settings leaves the limits exactly as they were', [limitsInFile(), ymlText().includes('description: Another description')], [yaml.load(invalidText).limits, true]);
    const fixed = run('limits-form-fixed', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_SCREENSHOT: shot('form-fixed'),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(1500); await editProject();
        await type(limitCell('package', 'warn'), '12345');
        document.querySelector('form button[type=submit]').click();
        return 'saved';`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(1000); await editProject(); showLimits(); await sleep(300); return form();`),
    });
    expect('invalid: corrected in the form: saved, the unknown name is gone, the form shows no problem', [limitsInFile(), fixed.evalAfterReload.invalid], [{ package: { warn: 12345, block: 60000 }, chunk: { warn: 9000 } }, null]);
    const after = run('limits-change-fixed', {
      PC_SMOKE_ROUTE: '/changes/LIM-WARN',
      PC_SMOKE_EVAL: script(`${common} await sleep(2500); return describeNotice();`),
    });
    expect('corrected: the change page shows the report by the new limits, at once', [after.eval?.verdict, after.eval?.parts.some((p) => p.includes('limit package: warn 12345, block 60000'))], ['warn', true]);
    console.log(`screenshots: ${['change-warn', 'change-nogo', 'change-nogo-ru', 'change-nogo-de', 'form-saved', 'form-error', 'form-invalid', 'form-invalid-ru', 'change-invalid', 'change-invalid-ru', 'form-fixed'].map(shot).join(', ')}`);
  }
  if (check === 'links-check') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const read = (file) => yaml.load(readFileSync(join(project, file), 'utf-8'));
    const featureFile = 'docs/product/core/features/validation/model.validate.yml';
    const objectFile = 'docs/product/core/business-objects/links_check_probe.yml';
    const coreId = read('docs/product/core/library.pc.yml').id;
    const common = `
      const set = async (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(300); };
      const mode = () => { const s = $('[data-testid=links-check]'); return s ? { value: s.value, label: s.labels?.[0]?.innerText ?? null, options: [...s.options].map((o) => o.value + ': ' + o.text) } : null; };
      const submit = async () => { $('form button[type=submit]').click(); await sleep(2500); };`;
    const text = { en: { label: 'Link check', edit: 'Edit' }, ru: { label: 'Проверка связей', edit: 'Изменить' } };

    for (const language of ['en', 'ru']) {
      uiLanguage(language);
      const lang = text[language];
      // a feature: the form of its card
      const featureId = read(featureFile).id;
      expect(`${language} feature: the card has no links_check before`, read(featureFile).links_check, undefined);
      const open = (name, body) =>
        run(name, {
          PC_SMOKE_ROUTE: `/features/${featureId}`,
          PC_SMOKE_EVAL: script(`${common}
        await sleep(2000); $$('button').find((b) => b.innerText.trim() === ${JSON.stringify(lang.edit)}).click(); await sleep(1500);
        ${body}`),
        });
      const f1 = open(`links-check-feature-auto-${language}`, `const out = { first: mode() }; await set($('[data-testid=links-check]'), 'auto'); out.chosen = mode().value; await submit(); return out;`).eval;
      expect(`${language} feature: the form shows the mode, agent for an entry without the field`, [f1.first?.label, f1.first?.value, f1.first?.options.map((o) => o.split(':')[0])], [lang.label, 'agent', ['agent', 'auto']]);
      expect(`${language} feature: choosing auto and saving writes links_check: auto`, [f1.chosen, read(featureFile).links_check], ['auto', 'auto']);
      const f2 = open(`links-check-feature-agent-${language}`, `const out = { first: mode() }; await set($('[data-testid=links-check]'), 'agent'); await submit(); return out;`).eval;
      expect(`${language} feature: the saved auto is shown, and choosing agent again removes the field`, [f2.first?.value, 'links_check' in read(featureFile)], ['auto', false]);

      // a business object: the form creates it; the same id saved again with agent has no links_check
      const fill = `
        await sleep(2000);
        await set($('#object-id'), 'links_check_probe'); await set($('#object-name'), 'Links check probe'); await set($('#object-owner'), 'atai'); await set($('#field-name-0'), 'id');`;
      const o1 = run(`links-check-object-auto-${language}`, {
        PC_SMOKE_ROUTE: `/business-objects/new?app=${coreId}`,
        PC_SMOKE_EVAL: script(`${common} ${fill}
        const out = { first: mode() }; await set($('[data-testid=links-check]'), 'auto'); out.chosen = mode().value; await submit(); return out;`),
      }).eval;
      expect(`${language} object: the form shows the mode, agent for an entry without the field`, [o1.first?.label, o1.first?.value, o1.first?.options.map((o) => o.split(':')[0])], [lang.label, 'agent', ['agent', 'auto']]);
      expect(`${language} object: choosing auto and saving writes links_check: auto`, [o1.chosen, read(objectFile).links_check], ['auto', 'auto']);
      const o2 = run(`links-check-object-agent-${language}`, {
        PC_SMOKE_ROUTE: `/business-objects/new?app=${coreId}`,
        PC_SMOKE_EVAL: script(`${common} ${fill}
        const out = { first: mode() }; await set($('[data-testid=links-check]'), 'auto'); await set($('[data-testid=links-check]'), 'agent'); out.chosen = mode().value; await submit(); return out;`),
      }).eval;
      expect(`${language} object: choosing agent again and saving removes the field`, [o2.chosen, 'links_check' in read(objectFile)], ['agent', false]);
      rmSync(join(project, objectFile), { force: true });
    }
  }
  if (check === 'tracker') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const TOKEN = 'smoke-tracker-token-9f3a';
    // a fake YouTrack in a child process (the runs below block this one): it takes TOKEN and has every key but SMOKE-404
    const fakeCode = `
      const http = require('http');
      const server = http.createServer((req, res) => {
        const q = new URL(req.url, 'http://x').searchParams.get('query') || '';
        if (req.headers.authorization !== 'Bearer ${TOKEN}') return res.writeHead(401).end('{}');
        const keys = q.replace(/^issue ID:\\s*/, '').split(',').map((k) => k.trim()).filter(Boolean);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(keys.filter((k) => k !== 'SMOKE-404').map((k) => ({ idReadable: k, resolved: null }))));
      });
      server.listen(0, '127.0.0.1', () => console.log('PORT ' + server.address().port));`;
    const fake = spawn(process.execPath, ['-e', fakeCode], { stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const port = await new Promise((resolvePort, reject) => {
        const timer = setTimeout(() => reject(new Error('the fake tracker did not start')), 10_000);
        fake.stdout.on('data', (d) => {
          const m = /PORT (\d+)/.exec(String(d));
          if (m) {
            clearTimeout(timer);
            resolvePort(Number(m[1]));
          }
        });
      });
      const url = `http://127.0.0.1:${port}`;
      // an entry that names a key the tracker does not have
      writeFileSync(
        join(project, 'docs/product/core/features/validation/smoke.tracker.probe.yml'),
        'id: smoke.tracker.probe\nname: Smoke tracker probe\nbounded_context: smoke\nentity: tracker\naction: probe\nowner: team\nlifecycle: implemented\ntickets:\n  - PRODUCTCREATOR-1\n  - SMOKE-404\n'
      );
      uiLanguage('en');
      const common = `
        const set = async (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(200); };
        const tid = (id) => $('[data-testid=' + id + ']');
        const wait = async (id, ms = 15000) => { for (let i = 0; i < ms / 250 && !tid(id); i++) await sleep(250); return tid(id); };`;

      // saving the settings changes the project, so the app reloads its window: the script ends with the click, the next run reads the result
      run('tracker-save', {
        PC_SMOKE_ROUTE: '/settings',
        PC_SMOKE_EVAL: script(`${common}
          await wait('tracker-section'); await sleep(1500);
          await set(tid('tracker-kind'), 'youtrack');
          await set(tid('tracker-url'), ${JSON.stringify(url)});
          await set(tid('tracker-issue-url'), ${JSON.stringify(`${url}/issue/{id}`)});
          await set(tid('tracker-token-env'), 'SMOKE_TRACKER_TOKEN_UNSET');
          tid('tracker-save').click();
          return true;`),
      });
      const a = run('tracker-settings', {
        PC_SMOKE_ROUTE: '/settings',
        PC_SMOKE_EVAL: script(`${common}
          await wait('tracker-section'); await sleep(1500);
          const out = { sourceBefore: tid('tracker-source').dataset.source, shown: [tid('tracker-kind').value, tid('tracker-url').value, tid('tracker-issue-url').value, tid('tracker-token-env').value] };
          await set(tid('tracker-token'), ${JSON.stringify(TOKEN)});
          tid('tracker-token-save').click();
          await sleep(2500);
          out.tokenField = tid('tracker-token').value;
          out.source = tid('tracker-source').dataset.source;
          out.sourceText = tid('tracker-source').innerText;
          tid('tracker-check').click();
          await wait('tracker-connection');
          out.connection = { ok: tid('tracker-connection').dataset.ok, text: tid('tracker-connection').innerText };
          return out;`),
      }).eval;
      const saved = yaml.load(readFileSync(join(project, 'product-creator.yml'), 'utf-8'));
      expect('the section saves the settings to product-creator.yml', saved.tracker, { issueUrl: `${url}/issue/{id}`, kind: 'youtrack', url, token_env: 'SMOKE_TRACKER_TOKEN_UNSET' });
      expect('the section shows the saved settings after the reload', a.shown, ['youtrack', url, `${url}/issue/{id}`, 'SMOKE_TRACKER_TOKEN_UNSET']);
      expect('before a token there is none and the source says so', a.sourceBefore, 'none');
      expect('the token field is empty after saving the token (it is never shown again)', a.tokenField, '');
      expect('the source of the token is named: the token file', [a.source, a.sourceText.includes('token file')], ['file', true]);
      const tokenPath = join(userData, 'tracker', `${saved.id}.token`);
      expect('a typed token goes to the token file of the app data folder', existsSync(tokenPath) && readFileSync(tokenPath, 'utf-8'), TOKEN);
      expect('the token file has the mode 0600', (statSync(tokenPath).mode & 0o777).toString(8), '600');
      const leaked = spawnSync('grep', ['-rlF', TOKEN, project], { encoding: 'utf-8' }).stdout.trim();
      expect('the token is nowhere in the repository copy', leaked, '');
      expect('Check connection shows success', a.connection.ok, '1');

      // the Problems page: Check tickets shows unknown_ticket for the key the fake tracker does not have
      const b = run('tracker-problems', {
        PC_SMOKE_ROUTE: '/problems',
        PC_SMOKE_EVAL: script(`${common}
          await wait('check-tickets'); await sleep(1500);
          const mine = () => $$('[data-testid=validation-issues] li').filter((li) => li.innerText.includes('SMOKE-404')).map((li) => li.innerText.replace(/\\s+/g, ' '));
          const before = mine().length;
          tid('check-tickets').click();
          await wait('tickets-checked');
          const rows = mine();
          const api = await (await fetch('/api/tracker/check', { method: 'POST', body: JSON.stringify({}) })).json();
          return { before, rows, summary: tid('tickets-checked').innerText, codes: api.issues.map((i) => [i.code, i.id]) };`),
      }).eval;
      expect('before the check no ticket issue is shown', b.before, 0);
      expect('Check tickets shows unknown_ticket for the missing key and for it only', [b.rows.length, /SMOKE-404 is not in the tracker/.test(b.rows[0] ?? '')], [1, true]);
      expect('the issues of the check are unknown_ticket of the probe entry only', b.codes, [['unknown_ticket', 'smoke.tracker.probe']]);

      // with the server down the connection check gives the reason
      fake.kill('SIGKILL');
      await new Promise((r) => setTimeout(r, 300));
      const c = run('tracker-down', {
        PC_SMOKE_ROUTE: '/settings',
        PC_SMOKE_EVAL: script(`${common}
          await wait('tracker-section'); await sleep(1500);
          tid('tracker-check').click();
          await wait('tracker-connection');
          return { ok: tid('tracker-connection').dataset.ok, text: tid('tracker-connection').innerText };`),
      }).eval;
      expect('with the server down Check connection shows the reason', [c.ok, c.text.includes('tracker unreachable'), c.text.includes(TOKEN)], ['0', true, false]);
    } finally {
      fake.kill('SIGKILL');
    }
  }
  if (check === 'spec-refs') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const file = 'docs/product/core/features/validation/design.check.yml';
    const read = () => yaml.load(readFileSync(join(project, file), 'utf-8'));
    const target = 'validation.model.validate';
    const source = read();
    // a requirement that refines R1 of another feature and names R2 of it in its text
    source.requirements.push({ id: 'R99', text: `The smoke requirement details ${target}#R1 and relies on ${target}#R2`, refines: [`${target}#R1`] });
    writeFileSync(join(project, file), yaml.dump(source, { lineWidth: -1 }));
    uiLanguage('en');
    const common = `
      const set = async (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(300); };
      const links = (id) => $$('li[id=' + id + '] [data-testid=spec-ref]').map((a) => a.dataset.ref);`;

    // the page of the referring feature: the references are links that open the other feature at the item
    const a = run('spec-refs-page', {
      PC_SMOKE_ROUTE: `/features/${source.id}`,
      PC_SMOKE_EVAL: script(`${common}
        for (let i = 0; i < 20 && !$('li[id=R99] [data-testid=spec-ref]'); i++) await sleep(500);
        const out = { links: links('R99'), unknown: $$('[data-testid=spec-ref-unknown]').length };
        $('li[id=R99] [data-testid=spec-ref]').click(); await sleep(2500);
        out.opened = decodeURIComponent(location.hash);
        // the target item lists the item that refers to it, as a link that leads back
        for (let i = 0; i < 20 && !$('li[id=R1] [data-testid=referred-by]'); i++) await sleep(500);
        out.referredBy = $$('li[id=R1] [data-testid=referred-by] [data-testid=spec-ref]').map((x) => x.dataset.ref);
        out.marked = $('li[id=R1]')?.className.includes('bg-warn-soft') ?? false;
        return out;`),
    }).eval;
    expect('the references of the requirement are links to the other feature (two in the text, one of refines)', a.links, [`${target}#R1`, `${target}#R2`, `${target}#R1`]);
    expect('a link opens the other feature at the item', a.opened, `#/features/${target}?item=R1`);
    expect('the target item lists the referring requirement', a.referredBy.includes(`${source.id}#R99`), true);
    expect('the item the link leads to is marked', a.marked, true);
    expect('no reference is unknown', a.unknown, 0);

    // the form: refines is a list like covers; saved, it is in the file
    const b = run('spec-refs-form', {
      PC_SMOKE_ROUTE: `/features/${source.id}`,
      PC_SMOKE_EVAL: script(`${common}
        await sleep(2000); $$('button').find((x) => x.innerText.trim() === 'Edit').click(); await sleep(1500);
        const field = () => $$('[data-field=requirements] input').find((x) => x.value.startsWith(${JSON.stringify(target + '#')}));
        const out = { shown: field()?.value ?? null };
        await set(field(), ${JSON.stringify(`${target}#R1, ${target}#R2`)});
        $('form button[type=submit]').click(); await sleep(2500);
        return out;`),
    }).eval;
    expect('the form shows refines of the requirement', b.shown, `${target}#R1`);
    expect('refines saved through the form is in the file', read().requirements.find((r) => r.id === 'R99')?.refines, [`${target}#R1`, `${target}#R2`]);
    expect('the other requirements got no refines', read().requirements.filter((r) => r.id !== 'R99' && r.refines).length, 0);

    // the Russian interface names the field
    uiLanguage('ru');
    const c = run('spec-refs-ru', {
      PC_SMOKE_ROUTE: `/features/${source.id}`,
      PC_SMOKE_EVAL: script(`${common}
        for (let i = 0; i < 20 && !$('li[id=R99] [data-testid=spec-ref-field-уточняет]'); i++) await sleep(500);
        return { label: Boolean($('li[id=R99] [data-testid=spec-ref-field-уточняет]')) };`),
    }).eval;
    expect('ru: the field of the requirement is labelled «уточняет»', c.label, true);
    uiLanguage('en');
  }
  if (check === 'goals') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const goalsInFile = () => yaml.load(readFileSync(join(project, 'product-creator.yml'), 'utf-8')).goals.map((g) => [g.id, g.name]);
    const before = goalsInFile();
    const used = before.at(-1)[0];
    const nextId = `G${Math.max(...before.map(([id]) => Number(id.slice(1)))) + 1}`;
    const common = `
      const set = async (el, value) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300); };
      const row = (id) => $('[data-testid=goal-' + id + ']');
      const click = async (el) => { el.click(); await sleep(1500); };
      const rowsCount = () => $$('[data-testid^=goal-G]').length;`;

    // add
    const added = run('goals-add', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`${common} await sleep(2000);
        const out = { rows: rowsCount(), crumbs: crumbs() };
        await click($('[data-testid=goal-add]'));
        await set($('[data-testid=goal-name]'), 'Smoke goal');
        $('[data-testid=goal-save]').click();
        return out;`),
      // a saved change reloads the window (the open projects changed): the list is read after it
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(2000); return { after: rowsCount() };`),
    });
    expect('add: the page lists the goals of the file, the new goal is a row', [added.eval.rows, added.evalAfterReload.after, added.eval.crumbs], [before.length, before.length + 1, ['Goals']]);
    expect('add: product-creator.yml has the new goal with the next id', goalsInFile(), [...before, [nextId, 'Smoke goal']]);

    // rename
    run('goals-rename', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`${common} await sleep(2000);
        await click(row(${JSON.stringify(nextId)}).querySelector('[data-testid=goal-edit]'));
        await set($('[data-testid=goal-name]'), 'Smoke goal renamed');
        await set($('[data-testid=goal-name-ru]'), 'Тестовая цель');
        $('[data-testid=goal-save]').click();
        return 'renamed';`),
    });
    expect('rename: the name changed in product-creator.yml, the id stayed', goalsInFile(), [...before, [nextId, 'Smoke goal renamed']]);
    expect('rename: the Russian name typed on the Goals page is saved to i18n.ru.goals', yaml.load(readFileSync(join(project, 'product-creator.yml'), 'utf-8')).i18n.ru.goals[nextId]?.name, 'Тестовая цель');

    // delete: a goal that entries name asks first and lists them; the new goal has none and goes at once
    const used1 = run('goals-delete-used', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`${common} await sleep(2000);
        await click(row(${JSON.stringify(used)}).querySelector('[data-testid=goal-delete]'));
        const confirm = $('[data-testid=goal-delete-confirm]');
        const out = { asked: Boolean(confirm), entries: $$('[data-testid=goal-entry]').length, text: confirm?.innerText.slice(0, 40) };
        await click([...confirm.querySelectorAll('button')].find((b) => b.getAttribute('data-testid') !== 'goal-delete-do'));
        out.closed = !$('[data-testid=goal-delete-confirm]');
        return out;`),
    }).eval;
    expect('delete: a used goal asks first and lists its entries; cancelling keeps it', [used1.asked, used1.entries > 0, used1.text?.startsWith('Delete ' + used), used1.closed, goalsInFile()], [true, true, true, true, [...before, [nextId, 'Smoke goal renamed']]]);
    const unused1 = run('goals-delete-new', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`${common} await sleep(2000);
        $('[data-testid=goal-' + ${JSON.stringify(nextId)} + '] [data-testid=goal-delete]').click();
        return { asked: Boolean($('[data-testid=goal-delete-confirm]')) };`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(2000); return { rows: rowsCount() };`),
    });
    expect('delete: an unused goal goes at once; product-creator.yml is as before', [unused1.eval.asked, unused1.evalAfterReload.rows, goalsInFile()], [false, before.length, before]);

    // the project form of the Workspace page has no goals field
    const form = run('goals-workspace-form', {
      PC_SMOKE_ROUTE: '/workspace',
      PC_SMOKE_EVAL: script(`await sleep(2000);
        $$('button').find((b) => b.innerText.trim() === 'Edit project').click(); await sleep(1000);
        const f = $('form');
        const ruTab = [...f.querySelectorAll('[role=tab]')].find((b) => b.innerText.trim() === 'ru');
        ruTab?.click(); await sleep(800);
        const editor = $('[data-testid=translation-editor]');
        return { form: Boolean(f), translating: Boolean(editor), goalTexts: editor ? /Errors visible early|Smoke goal|Goal G[0-9]|Цель G[0-9]/.test(editor.innerText) : null, labels: [...f.querySelectorAll('label, span')].map((l) => l.innerText.trim()).filter((x) => /^goals?$/i.test(x)), placeholders: [...f.querySelectorAll('input')].map((i) => i.placeholder).filter((x) => /^G1$/.test(x)) };`),
    }).eval;
    expect('workspace: the project form is open and has no goals field', [form.form, form.labels, form.placeholders], [true, [], []]);
    expect('workspace: the translation editor of the form (ru) is open and shows no goals', [form.translating, form.goalTexts], [true, false]);

    // a goal links to both lists filtered by it; the filter is the saved view and survives a reload
    const filtered = run('goals-filter', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`${common} await sleep(2000);
        const filter = () => $('[data-testid=goal-filter]')?.value;
        const featureRows = () => $$('main a[href*="/features/"]').filter((a) => !a.getAttribute('href').endsWith('/new')).length;
        const out = {};
        await click(row(${JSON.stringify(used)}).querySelector('[data-testid=goal-features-link]'));
        out.featuresHash = decodeURIComponent(location.hash); out.featuresFilter = filter(); out.featuresRows = featureRows();
        const sel = $('[data-testid=goal-filter]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, ''); sel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(800);
        out.featuresAll = featureRows();
        location.hash = '#/goals'; await sleep(1500);
        await click(row(${JSON.stringify(used)}).querySelector('[data-testid=goal-objects-link]'));
        out.objectsHash = decodeURIComponent(location.hash); out.objectsFilter = filter(); out.objectsRows = $$('main tbody tr').length;
        return out;`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`await sleep(2000);
        const after = { hash: decodeURIComponent(location.hash), filter: $('[data-testid=goal-filter]')?.value, rows: $$('main tbody tr').length };
        location.hash = '#/features'; await sleep(2000);
        after.features = { filter: $('[data-testid=goal-filter]')?.value, hash: decodeURIComponent(location.hash) };
        return after;`),
    });
    const f = filtered.eval;
    expect('filter: the features link opens the list filtered by the goal', [f.featuresHash.includes('/features?goal=' + used), f.featuresFilter, f.featuresRows > 0 && f.featuresRows < f.featuresAll], [true, used, true]);
    expect('filter: the objects link opens the list filtered by the goal', [f.objectsHash.includes('/business-objects?goal=' + used), f.objectsFilter, f.objectsRows > 0], [true, used, true]);
    const r = filtered.evalAfterReload;
    expect('filter: after a reload the objects filter stays', [r.filter, r.rows], [used, f.objectsRows]);
    expect('filter: the features list had its filter cleared and shows none', [r.features.filter], ['']);
  }
  if (check === 'goal-view') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const goal = yaml.load(readFileSync(join(project, 'product-creator.yml'), 'utf-8')).goals.find((g) => g.id === 'G4');
    const r = run('goal-view', {
      PC_SMOKE_ROUTE: '/goals',
      PC_SMOKE_EVAL: script(`await sleep(2500);
        const row = () => $('[data-testid=goal-G4]');
        const links = (id) => [...row().querySelectorAll('[data-testid=' + id + ']')];
        const out = { features: links('goal-feature-link').length, streams: links('goal-stream-link').length, objects: links('goal-object-link').length };
        out.hrefs = { feature: links('goal-feature-link')[0]?.getAttribute('href'), stream: links('goal-stream-link')[0]?.getAttribute('href'), object: links('goal-object-link')[0]?.getAttribute('href'), name: row().querySelector('[data-testid=goal-view-link]')?.getAttribute('href') };
        links('goal-feature-link')[0].click(); await sleep(1500);
        out.featureHash = decodeURIComponent(location.hash);
        location.hash = '#/goals'; await sleep(2000);
        row().querySelector('[data-testid=goal-open]').click(); await sleep(2500);
        const stat = (id) => Number($('[data-testid=goal-view-stat-' + id + '] .text-2xl')?.innerText);
        out.view = {
          hash: decodeURIComponent(location.hash), crumbs: crumbs(), name: $('[data-testid=goal-view-name]')?.innerText,
          stats: [stat('features'), stat('streams'), stat('objects')], cards: $$('[data-testid=goal-view-feature]').length,
          streams: $$('[data-testid=goal-view-stream]').length, stageLinks: $$('[data-testid=goal-view-stream] ol a[href*="/features/"]').length,
          objects: $$('[data-testid=goal-view-objects] a').length, progress: Boolean($('[data-testid=goal-view-progress]')),
        };
        $('[data-testid=goal-view-feature] a').click(); await sleep(1500);
        out.cardHash = decodeURIComponent(location.hash);
        location.hash = '#/goals/G999'; await sleep(2000);
        out.missing = Boolean($('[data-testid=goal-view-missing]'));
        return out;`),
    }).eval;
    expect('goals page: G4 has features, a stream and business objects', [r.features > 0, r.streams > 0, r.objects > 0], [true, true, true]);
    expect('goals page: they and the goal name are links to their pages', [r.hrefs.feature?.startsWith('#/features/'), r.hrefs.stream?.startsWith('#/streams/'), r.hrefs.object?.startsWith('#/business-objects?id='), r.hrefs.name], [true, true, true, '#/goals/G4']);
    expect('goals page: a feature link opens the feature', r.featureHash.startsWith('#/features/'), true);
    expect('goal page: opened from the Goals page, crumbs and name', [r.view.hash, r.view.crumbs, r.view.name], ['#/goals/G4', ['Goals', goal.name], goal.name]);
    expect('goal page: the counts are those of the Goals page, a card per feature, the progress bar', [r.view.stats, r.view.cards, r.view.objects, r.view.progress], [[r.features, r.streams, r.objects], r.features, r.objects, true]);
    expect('goal page: the stream with the features of its stages', [r.view.streams, r.view.stageLinks > 0], [r.streams, true]);
    expect('goal page: a feature card opens the feature; an unknown goal says so', [r.cardHash.startsWith('#/features/'), r.missing], [true, true]);
  }
  if (check === 'usage') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    // two changes of the copy with records: 62 (features spec.bundle.generate, spec.change.render, app.error.report) and 63
    // (spec.work_package.build, mcp.skill.serve, mcp.server.serve, app.settings.edit); 59 has none
    const record = (change, runId, extra) => ({ change, features: [], role: 'implementer', agent: 'claude-code', model: 'sonnet', run: runId, source: 'notification', recorded: '2026-12-01T10:00:00Z', ...extra });
    const writeUsage = (change, records) => {
      mkdirSync(join(project, 'docs/product/core/usage'), { recursive: true });
      writeFileSync(join(project, `docs/product/core/usage/${change}.yml`), yaml.dump({ change, records }));
    };
    // the records of the repository itself are not part of the check
    for (const component of readdirSync(join(project, 'docs/product'))) rmSync(join(project, 'docs/product', component, 'usage'), { recursive: true, force: true });
    writeUsage('PRODUCTCREATOR-62', [
      record('PRODUCTCREATOR-62', 'r1', { features: ['spec.bundle.generate'], total: 1000, input: 600, output: 400 }),
      record('PRODUCTCREATOR-62', 'r2', { features: ['spec.bundle.generate', 'spec.change.render'], total: 500, role: 'reviewer', model: 'opus', sent_bytes: 2097152 }),
    ]);
    writeUsage('PRODUCTCREATOR-63', [record('PRODUCTCREATOR-63', 'r3', { total: 300, role: 'planner', model: 'opus', cache_read: 100 })]);
    const common = `
      const choose = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); await sleep(1200); };
      const cellOf = (row) => [...($$('[data-testid=usage-row]').find((r) => r.dataset.key === row)?.querySelectorAll('[data-testid=usage-cell]') ?? [])].map((c) => ({ kind: c.dataset.kind, total: c.dataset.total, text: c.innerText.replace(/\\s+/g, ' ').trim() }));
      const keys = () => $$('[data-testid=usage-row]').map((r) => r.dataset.key);
      const view = () => ({ group: $('[data-testid=usage-group]')?.value, tab: tab(), hash: decodeURIComponent(location.hash) });`;
    const shotDir = process.env.PC_SMOKE_SHOT_DIR;
    const done = run('usage', {
      PC_SMOKE_ROUTE: '/graph?mode=usage',
      ...(shotDir ? { PC_SMOKE_SCREENSHOT: join(shotDir, 'usage.png') } : {}),
      PC_SMOKE_EVAL: script(`${common}
        await sleep(2500);
        const out = { start: view(), feature: { keys: keys(), top: cellOf('spec.bundle.generate'), shared: cellOf('spec.change.render'), skill: cellOf('mcp.skill.serve') } };
        await choose($('[data-testid=usage-group]'), 'change');
        out.change = { keys: keys(), top: cellOf('PRODUCTCREATOR-62'), second: cellOf('PRODUCTCREATOR-63'), without: $$('[data-testid=usage-without-row]').map((r) => r.dataset.key + ': ' + r.innerText.replace(/\\s+/g, ' ').trim()) };
        await choose($('[data-testid=usage-group]'), 'ticket');
        out.ticket = { keys: keys(), t62: cellOf('PRODUCTCREATOR-62') };
        await choose($('[data-testid=usage-group]'), 'role');
        out.role = { keys: keys(), reviewer: cellOf('reviewer') };
        await choose($('[data-testid=usage-group]'), 'model');
        out.model = { keys: keys(), opus: cellOf('opus'), sonnet: cellOf('sonnet') };
        out.modelView = view();
        return out;`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(2500); return { reloaded: view(), keys: keys() };`),
    });
    const e = done.eval;
    expect('the mode opens with the grouping by feature', [e.start.tab, e.start.group], ['Token spent', 'feature']);
    expect('feature: largest first, exact and shared tokens apart', [e.feature.keys[0], e.feature.top.map((c) => [c.kind, c.total])], ['spec.bundle.generate', [['exact', '1000'], ['shared', '500']]]);
    expect('feature: the reported parts are shown', e.feature.top[0].text.includes('Input 600') && e.feature.top[0].text.includes('Output 400'), true);
    expect('feature: a feature without exact tokens shows no data there, and its shared tokens', e.feature.shared.map((c) => [c.kind, c.total, c.text.startsWith('no data') ? 'no data' : c.total]), [['exact', '', 'no data'], ['shared', '500', '500']]);
    expect('feature: the tokens of a run that named no feature are shared by all features of its change', e.feature.skill.map((c) => [c.kind, c.total]), [['exact', ''], ['shared', '300']]);
    expect('change: largest first, totals, and the change without data listed as such', [e.change.keys, e.change.top[0].total, e.change.second[0].total, e.change.without.some((w) => w.startsWith('PRODUCTCREATOR-59:') && w.includes('no data'))], [['PRODUCTCREATOR-62', 'PRODUCTCREATOR-63'], '1500', '300', true]);
    expect('ticket: totals by ticket of the change', [e.ticket.keys, e.ticket.t62[0].total], [['PRODUCTCREATOR-62', 'PRODUCTCREATOR-63'], '1500']);
    expect('role: totals, largest first', [e.role.keys, e.role.reviewer[0].total], [['implementer', 'reviewer', 'planner'], '500']);
    expect('model: totals, largest first', [e.model.keys, e.model.sonnet[0].total, e.model.opus[0].total], [['sonnet', 'opus'], '1000', '800']);
    expect('the grouping is in the URL and survives a reload', [e.modelView.group, e.modelView.hash.includes('group=model'), done.evalAfterReload.reloaded.group, done.evalAfterReload.reloaded.tab, done.evalAfterReload.keys], ['model', true, 'model', 'Token spent', ['sonnet', 'opus']]);
    expect('the grouping is part of the saved view of the screen', Object.values(saved().projects).map((p) => [p.screens['/graph']?.mode, p.screens['/graph']?.group]), [['usage', 'model']]);

    // an entry of the report opens its page
    const opens = run('usage-links', {
      PC_SMOKE_ROUTE: '/graph?mode=usage&group=feature',
      PC_SMOKE_EVAL: script(`${common}
        await sleep(2500);
        const out = {};
        $$('[data-testid=usage-link]').find((a) => a.innerText.trim() === 'spec.bundle.generate').click(); await sleep(1800);
        out.feature = decodeURIComponent(location.hash);
        history.back(); await sleep(1800);
        await choose($('[data-testid=usage-group]'), 'change');
        $$('[data-testid=usage-link]').find((a) => a.innerText.startsWith('PRODUCTCREATOR-62')).click(); await sleep(1800);
        out.change = decodeURIComponent(location.hash);
        history.back(); await sleep(1800);
        await choose($('[data-testid=usage-group]'), 'ticket');
        $$('[data-testid=usage-link]').find((a) => a.innerText.trim() === 'PRODUCTCREATOR-62').click(); await sleep(1800);
        out.ticket = { hash: decodeURIComponent(location.hash), rows: $$('main tbody tr').length };
        return out;`),
    });
    const o = opens.eval;
    expect('an entry of the report opens its page: the feature', o.feature.startsWith('#/features/spec.bundle.generate'), true);
    expect('an entry of the report opens its page: the change', o.change.startsWith('#/changes/PRODUCTCREATOR-62'), true);
    expect('an entry of the report opens its page: the ticket opens the changes of the ticket', [o.ticket.hash.startsWith('#/changes?q=PRODUCTCREATOR-62'), o.ticket.rows > 0], [true, true]);
  }
  if (check === 'usage-views') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    // three changes of the copy: 62 (1500 tokens), 63 (300, a run naming no feature) and 52 (200, one feature); 59 has none
    const record = (change, runId, extra) => ({ change, features: [], role: 'implementer', agent: 'claude-code', model: 'sonnet', run: runId, source: 'notification', recorded: '2026-12-01T10:00:00Z', ...extra });
    const writeUsage = (change, records) => {
      mkdirSync(join(project, 'docs/product/core/usage'), { recursive: true });
      writeFileSync(join(project, `docs/product/core/usage/${change}.yml`), yaml.dump({ change, records }));
    };
    // the records of the repository itself are not part of the check
    for (const component of readdirSync(join(project, 'docs/product'))) rmSync(join(project, 'docs/product', component, 'usage'), { recursive: true, force: true });
    writeUsage('PRODUCTCREATOR-62', [
      record('PRODUCTCREATOR-62', 'r1', { features: ['spec.bundle.generate'], total: 1000, sent_bytes: 1536, received_bytes: 300 }),
      record('PRODUCTCREATOR-62', 'r2', { features: ['spec.bundle.generate', 'spec.change.render'], total: 500, role: 'reviewer', model: 'opus', sent_bytes: 2097152 }),
    ]);
    writeUsage('PRODUCTCREATOR-63', [record('PRODUCTCREATOR-63', 'r3', { total: 300, role: 'planner', model: 'opus' })]);
    writeUsage('PRODUCTCREATOR-52', [record('PRODUCTCREATOR-52', 'r4', { features: ['validation.design.check'], total: 200 })]);
    const common = `
      const choose = async (el, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); await sleep(1200); };
      const click = async (el) => { el.click(); await sleep(900); };
      const keys = () => $$('[data-testid=usage-row]').map((r) => r.dataset.key);
      const shares = () => Object.fromEntries($$('[data-testid=usage-row]').map((r) => [r.dataset.key, Number(r.querySelector('[data-testid=usage-share]').dataset.percent)]));
      const widths = () => Object.fromEntries($$('[data-testid=usage-row]').map((r) => [r.dataset.key, r.querySelector('[data-testid=usage-bar]').style.width]));
      const sortBy = async (key) => click($$('[data-testid=usage-sort]').find((b) => b.dataset.sort === key));
      const bytes = () => Object.fromEntries($$('[data-testid=usage-row]').map((r) => [r.dataset.key, [...r.querySelectorAll('[data-testid=usage-bytes]')].map((c) => c.innerText.trim())]));
      const bubbles = () => $$('[data-testid=usage-bubble]').map((b) => ({ key: b.dataset.key, total: Number(b.dataset.total), d: b.querySelector('[data-testid=usage-bubble-circle]').getBoundingClientRect().width }));
      const view = () => ({ group: $('[data-testid=usage-group]')?.value, view: $('[data-testid=usage-view]')?.dataset.view, sort: $$('[data-testid=usage-sort]').map((b) => b.dataset.sort + ':' + b.dataset.active).filter((x) => !x.endsWith(':')), hash: decodeURIComponent(location.hash) });`;
    const done = run('usage-views', {
      PC_SMOKE_ROUTE: '/graph?mode=usage&group=change',
      PC_SMOKE_EVAL: script(`${common}
        await sleep(2500);
        const out = { start: view(), keys: keys(), shares: shares(), widths: widths() };
        await sortBy('name'); out.byNameAsc = { keys: keys(), view: view() };
        await sortBy('name'); out.byNameDesc = keys();
        out.bytes = bytes();
        await sortBy('sent'); out.bySentDesc = keys();
        await sortBy('sent'); out.bySentAsc = keys();
        await sortBy('received'); out.byReceived = keys();
        await sortBy('share'); out.byShare = { keys: keys(), view: view() };
        await sortBy('share'); out.byShareAgain = keys();
        await click($('[data-testid=usage-view-bubbles]'));
        out.bubbles = bubbles();
        await choose($('[data-testid=usage-group]'), 'model');
        out.modelBubbles = bubbles();
        await choose($('[data-testid=usage-group]'), 'feature');
        out.featureBubbles = bubbles();
        await choose($('[data-testid=usage-group]'), 'change');
        out.final = view();
        return out;`),
      PC_SMOKE_EVAL_AFTER_RELOAD: script(`${common} await sleep(2500); return { reloaded: view(), bubbles: bubbles().map((b) => b.key) };`),
    });
    const e = done.eval;
    expect('the largest row has a 100% bar, the others their share of it', [e.shares, e.widths['PRODUCTCREATOR-62'], e.widths['PRODUCTCREATOR-63']], [{ 'PRODUCTCREATOR-62': 100, 'PRODUCTCREATOR-63': 20, 'PRODUCTCREATOR-52': 13.3 }, '100%', '20%']);
    expect('the default order is the largest first', [e.keys, e.start.sort], [['PRODUCTCREATOR-62', 'PRODUCTCREATOR-63', 'PRODUCTCREATOR-52'], ['share:desc']]);
    expect('a click on a column header sorts by it, a second click reverses', [e.byNameAsc.keys, e.byNameAsc.view.sort, e.byNameDesc], [['PRODUCTCREATOR-52', 'PRODUCTCREATOR-62', 'PRODUCTCREATOR-63'], ['name:asc'], ['PRODUCTCREATOR-63', 'PRODUCTCREATOR-62', 'PRODUCTCREATOR-52']]);
    expect('bytes columns: readable sums, a dash for a row without them', e.bytes, { 'PRODUCTCREATOR-63': ['–', '–'], 'PRODUCTCREATOR-62': ['2.0 MB', '300 B'], 'PRODUCTCREATOR-52': ['–', '–'] });
    expect('a click on the sent column sorts by it, rows without bytes last in both directions, the larger total first among them', [e.bySentDesc[0], e.bySentAsc[0], e.bySentDesc[2], e.bySentAsc[2], e.byReceived[0]], ['PRODUCTCREATOR-62', 'PRODUCTCREATOR-62', 'PRODUCTCREATOR-52', 'PRODUCTCREATOR-52', 'PRODUCTCREATOR-62']);
    expect('the bar column sorts by the total, the largest first and then the smallest first', [e.byShare.keys, e.byShareAgain], [['PRODUCTCREATOR-62', 'PRODUCTCREATOR-63', 'PRODUCTCREATOR-52'], ['PRODUCTCREATOR-52', 'PRODUCTCREATOR-63', 'PRODUCTCREATOR-62']]);
    // the area of a bubble (the square of its diameter) per token is the same for every bubble
    const perToken = (list) => list.map((b) => (b.d * b.d) / b.total);
    const even = (list) => Math.max(...perToken(list)) / Math.min(...perToken(list)) < 1.02;
    expect('bubbles: one bubble per row with data, areas in the ratio of the totals', [e.bubbles.map((b) => [b.key, b.total]), even(e.bubbles)], [[['PRODUCTCREATOR-52', 200], ['PRODUCTCREATOR-63', 300], ['PRODUCTCREATOR-62', 1500]], true]);
    expect('bubbles follow the grouping: model', [e.modelBubbles.map((b) => [b.key, b.total]).sort(), even(e.modelBubbles)], [[['opus', 800], ['sonnet', 1200]], true]);
    expect('bubbles follow the grouping: feature, the exact and shared tokens together', [e.featureBubbles.find((b) => b.key === 'spec.bundle.generate')?.total, e.featureBubbles.find((b) => b.key === 'validation.design.check')?.total, new Set(e.featureBubbles.map((b) => b.key)).size === e.featureBubbles.length, even(e.featureBubbles)], [1500, 200, true, true]);
    expect('view, grouping and sort survive a reload', [e.final.hash.includes('view=bubbles'), e.final.hash.includes('sort=share'), done.evalAfterReload.reloaded.view, done.evalAfterReload.reloaded.group, done.evalAfterReload.reloaded.hash.includes('sort=share') && done.evalAfterReload.reloaded.hash.includes('dir=asc'), done.evalAfterReload.bubbles], [true, true, 'bubbles', 'change', true, ['PRODUCTCREATOR-52', 'PRODUCTCREATOR-63', 'PRODUCTCREATOR-62']]);
    expect('the view, the grouping and the sort are part of the saved view of the screen', Object.values(saved().projects).map((p) => [p.screens['/graph']?.view, p.screens['/graph']?.group, p.screens['/graph']?.sort, p.screens['/graph']?.dir]), [['bubbles', 'change', 'share', 'asc']]);

    // a bubble opens its page
    const opens = run('usage-views-open', {
      PC_SMOKE_ROUTE: '/graph?mode=usage&group=change&view=bubbles',
      PC_SMOKE_EVAL: script(`${common}
        await sleep(2500);
        $$('[data-testid=usage-bubble]').find((b) => b.dataset.key === 'PRODUCTCREATOR-62').click(); await sleep(1800);
        return { hash: decodeURIComponent(location.hash) };`),
    });
    expect('a bubble opens the page of its entry', opens.eval.hash.startsWith('#/changes/PRODUCTCREATOR-62'), true);
  }
  if (check === 'approval-gaps') {
    const probe = 'app.probe.gap';
    writeFileSync(
      join(project, 'docs/product/desktop/features/app/probe.gap.yml'),
      [
        `id: ${probe}`, 'name: Probe of approval gaps', 'bounded_context: app', 'entity: probe', 'action: gap', 'owner: atai', 'lifecycle: draft',
        'description: A draft with an uncovered requirement and an open question.', 'goals:', '  - G1', 'requirements:', '  - id: R1', '    text: The probe has a requirement nothing covers', '    priority: must',
        'open_questions:', '  - id: Q1', '    question: Is the probe needed?', '',
      ].join('\n')
    );
    const problems = run('approval-gaps-problems', {
      PC_SMOKE_ROUTE: '/problems',
      PC_SMOKE_EVAL: script(`
        await sleep(3000);
        await select($('main select'), 'info');
        const rows = () => $$('[data-testid=validation-issues] li');
        const probeRows = () => rows().filter((li) => li.innerText.includes(${JSON.stringify(probe)}));
        const out = { before: probeRows().map((li) => ({ field: li.innerText.replace(/\\s+/g, ' '), badge: Boolean(li.querySelector('[data-testid=approval-gap-badge]')) })), all: rows().length };
        $('[data-testid=gaps-only]').click(); await sleep(1200);
        out.only = rows().length;
        out.onlyProbe = probeRows().length;
        out.onlyBadged = rows().filter((li) => li.querySelector('[data-testid=approval-gap-badge]')).length;
        return out;`),
    }).eval;
    expect('problems: the uncovered requirement and the open question of the draft are marked as approval gaps', [problems.before.filter((r) => r.badge).length, problems.before.filter((r) => /requirements\[0\]|open_questions/.test(r.field)).every((r) => r.badge), problems.before.some((r) => r.field.includes('requirements[0]')), problems.before.some((r) => r.field.includes('open_questions'))], [2, true, true, true]);
    expect('problems: the filter shows only approval gaps', [problems.only < problems.all, problems.only === problems.onlyBadged, problems.onlyProbe], [true, true, 2]);

    const page = run('approval-gaps-feature', {
      PC_SMOKE_ROUTE: `/features/${probe}`,
      PC_SMOKE_EVAL: script(`
        await sleep(3000);
        const out = { gaps: $$('[data-testid=approval-gap-link]').map((a) => a.innerText.trim()) };
        $$('[data-testid=approval-gap-link]').find((a) => a.innerText.startsWith('open_questions')).click(); await sleep(2500);
        out.form = Boolean($('form'));
        out.hash = decodeURIComponent(location.hash);
        out.focusInField = Boolean($('[data-field=open_questions]')?.classList.contains('ring-2'));
        return out;`),
    }).eval;
    expect('feature page: lists both gaps with links', page.gaps, ['requirements[0]', 'open_questions']);
    expect('feature page: a link opens the form with the field focused', [page.form, page.hash.includes('field=open_questions'), page.focusInField], [true, true, true]);
  }

  if (check === 'matrix') {
    writeFileSync(
      join(project, 'docs/product/core/changes/SMOKE-65.yml'),
      [
        'change: SMOKE-65', 'name: Smoke matrix', 'lifecycle: draft', 'entries:', '  - kind: feature', '    id: app.probe.planned', '    op: upsert', '    component: desktop',
        '    data:', '      id: app.probe.planned', '      name: Planned probe', '      bounded_context: app', '      entity: probe', '      action: planned', '      owner: atai', '      lifecycle: draft', '',
      ].join('\n')
    );
    const r = run('matrix', {
      PC_SMOKE_ROUTE: '/matrix',
      PC_SMOKE_EVAL: script(`
        await sleep(3000);
        const out = { api: await (await fetch('/api/matrix?context=app')).json() };
        const sel = $('main select');
        await select(sel, 'app'); await sleep(1500);
        out.context = sel.value;
        out.cells = $$('[data-testid=matrix-feature]').map((a) => a.dataset.feature).sort();
        const planned = $('[data-testid=matrix-feature][data-feature="app.probe.planned"]');
        out.planned = planned ? { planned: planned.dataset.planned, change: planned.dataset.change, text: planned.innerText.replace(/\\s+/g, ' ').trim() } : null;
        out.grid = $$('[data-testid=matrix-cell]').filter((td) => td.querySelector('a')).length;
        return out;`),
    }).eval;
    const apiFeatures = r.api.contexts.flatMap((c) => c.entities.flatMap((e) => e.actions.flatMap((a) => a.features.map((f) => f.id)))).sort();
    expect('the page shows the features of /api/matrix for the chosen context', [r.context, r.cells], ['app', apiFeatures]);
    expect('the grid has a cell for each action × entity of the API', r.grid, r.api.contexts.flatMap((c) => c.entities.flatMap((e) => e.actions)).length);
    expect('the planned feature is marked new with its change', r.planned && [r.planned.planned, r.planned.change, r.planned.text.includes('SMOKE-65')], ['new', 'SMOKE-65', true]);
  }

  if (check === 'translations') {
    const probe = 'app.probe.translations';
    writeFileSync(
      join(project, 'docs/product/desktop/features/app/probe.translations.yml'),
      [
        `id: ${probe}`, 'name: Probe of translations', 'bounded_context: app', 'entity: probe', 'action: translations', 'owner: atai', 'lifecycle: draft',
        'description: A draft with a requirement that has no translation.', 'goals:', '  - G1', 'requirements:', '  - id: R1', '    text: The probe has a requirement without a translation', '    priority: must',
        'i18n:', '  fr:', '    name: Sonde', '',
      ].join('\n')
    );
    const r = run('translations', {
      PC_SMOKE_ROUTE: '/problems',
      PC_SMOKE_EVAL: script(`
        await sleep(3000);
        await select($('main select'), 'info');
        const info = await window.pc.workspace.get();
        const id = info.projects.find((p) => p.project).project.id;
        const languagesOf = () => [...new Set($$('[data-testid=validation-issues] li').flatMap((li) => [...li.innerText.matchAll(/i18n\\.([a-z]{2})/g)].map((m) => m[1])))].sort();
        const out = { before: languagesOf(), options: $$('[data-testid=translations-language] option').map((o) => o.value) };
        await select($('[data-testid=translations-language]'), 'ru'); await sleep(3000);
        const count = $('[data-testid=missing-count]');
        out.missing = Number(count.dataset.missing);
        out.spec = (await (await fetch('/api/spec?project=' + encodeURIComponent(id) + '&language=ru')).json()).untranslated;
        out.api = (await (await fetch('/api/translations?project=' + encodeURIComponent(id) + '&language=ru&state=missing&limit=1')).json()).missing;
        out.after = languagesOf();
        out.rows = $$('[data-testid=missing-translation]').length;
        const wanted = () => $('[data-testid=missing-translation][data-path="i18n.ru.requirements.R1.text"] a[href*="${probe}"]');
        for (let n = 0; n < 40 && !wanted() && $('[data-testid=missing-more]'); n++) { $('[data-testid=missing-more]').click(); await sleep(200); }
        out.paths = $$('[data-testid=missing-translation]').every((li) => li.dataset.path.startsWith('i18n.ru.'));
        const link = wanted();
        out.link = Boolean(link);
        link?.click(); await sleep(3000);
        out.hash = decodeURIComponent(location.hash);
        out.editor = Boolean($('[data-testid=translation-editor]'));
        out.focus = Boolean($('[data-field=requirements]')?.classList.contains('ring-2'));
        return out;`),
    }).eval;
    expect('problems: without a language the translation issues of fr are shown', r.before.includes('fr'), true);
    expect('problems: the language filter offers the translation languages', r.options, ['', 'ru']);
    expect('problems: the missing ru texts are counted as in the spec and in the API', [r.missing > 0, r.missing === r.spec, r.missing === r.api], [true, true, true]);
    expect('problems: ru chosen shows only ru translation issues', r.after.every((l) => l === 'ru'), true);
    expect('problems: the list shows at most a page, all of them ru texts', [r.rows <= 100, r.paths], [true, true]);
    expect('problems: a link opens the feature in ru at the field', [r.link, r.hash.includes('field=requirements'), r.hash.includes('lang=ru'), r.editor, r.focus], [true, true, true, true, true]);
  }

  if (check === 'acceptance') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const id = 'app.page.navigate';
    const featureFile = join(project, 'docs/product/desktop/features/app/page.navigate.yml');
    const featureBefore = readFileSync(featureFile, 'utf-8');
    const resultsFile = join(project, 'docs/product/desktop/acceptance', `${id}.yml`);
    uiLanguage('en');
    const r = run('acceptance', {
      PC_SMOKE_ROUTE: `/features/${id}`,
      PC_SMOKE_EVAL: script(`
        const set = async (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(300); };
        for (let i = 0; i < 20 && !$('[data-testid=acceptance-state]'); i++) await sleep(500);
        await sleep(1000);
        const rows = () => $$('[data-testid^=acceptance-A]').map((r) => ({ id: r.dataset.testid.replace('acceptance-', ''), state: r.dataset.state, text: r.innerText }));
        const out = { initial: rows().map((r) => r.state), ids: rows().map((r) => r.id) };
        const first = out.ids[0], second = out.ids[1];
        const row = (cid) => $('[data-testid=acceptance-' + cid + ']');
        const open = async (cid) => { row(cid).querySelector('[data-testid=acceptance-record]').click(); await sleep(500); };
        const submit = async (cid) => { row(cid).querySelector('[data-testid=acceptance-save]').click(); await sleep(2500); };
        // an empty version is refused at the field
        await open(first);
        out.defaultVersion = row(first).querySelector('[data-testid=acceptance-version]').value;
        await set(row(first).querySelector('[data-testid=acceptance-version]'), '');
        await submit(first);
        out.versionError = row(first).querySelector('[data-testid=acceptance-error-version]')?.innerText ?? null;
        out.stateAfterRefusal = row(first).dataset.state;
        // a manual pass with a link
        await set(row(first).querySelector('[data-testid=acceptance-version]'), '9.9.9');
        await set(row(first).querySelector('[data-testid=acceptance-evidence]'), 'https://ci.example/run/7');
        await submit(first);
        const pass = row(first);
        out.pass = { state: pass.dataset.state, text: pass.querySelector('[data-testid=acceptance-result]')?.innerText ?? '', link: pass.querySelector('[data-testid=acceptance-evidence-link]')?.getAttribute('href') ?? null };
        // a fail of the second criterion, and the history of the first
        await open(second);
        await set(row(second).querySelector('[data-testid=acceptance-outcome]'), 'fail');
        await set(row(second).querySelector('[data-testid=acceptance-version]'), '9.9.9');
        await submit(second);
        out.fail = row(second).dataset.state;
        row(first).querySelector('[data-testid=acceptance-history-toggle]').click(); await sleep(300);
        out.history = row(first).querySelectorAll('[data-testid=acceptance-history] li').length;
        out.others = rows().slice(2).map((r) => r.state);
        return out;`),
    }).eval;
    expect('every criterion is not accepted before a result', [r.initial.length >= 2, r.initial.every((s) => s === 'not_accepted')], [true, true]);
    expect('the form offers the version of the project', /^\d+\.\d+\.\d+/.test(r.defaultVersion), true);
    expect('an empty version shows the reason at the field and the criterion stays not accepted', [Boolean(r.versionError), r.stateAfterRefusal], [true, 'not_accepted']);
    const today = new Date().toISOString().slice(0, 10);
    expect('a manual pass with a link shows accepted with the date, version and link', [r.pass.state, r.pass.text.includes(today), r.pass.text.includes('9.9.9'), r.pass.link], ['accepted', true, true, 'https://ci.example/run/7']);
    expect('a fail shows failed', r.fail, 'failed');
    expect('the history of a criterion opens on a click', r.history, 1);
    expect('the other criteria stay not accepted', r.others.every((s) => s === 'not_accepted'), true);
    const stored = yaml.load(readFileSync(resultsFile, 'utf-8'));
    expect('the results are in the acceptance file next to the catalog, in order', stored.results.map((x) => `${x.criterion}:${x.way}:${x.outcome}`), [`${r.ids[0]}:manual:pass`, `${r.ids[1]}:manual:fail`]);
    expect('the feature file is byte-identical', readFileSync(featureFile, 'utf-8') === featureBefore, true);
  }
  if (check === 'graph-diagram') {
    const F = 'catalog.diagram.show';
    // A1: every mode opens from its URL; the last run keeps the screenshot
    const modes = {
      events: { tab: 'Events and streams', nodes: ['feature', 'service', 'stage', 'system'], edges: ['event', 'next', 'work'] },
      data: { tab: 'Data', nodes: ['feature', 'hub', 'object'], edges: ['read', 'write'] },
      unlinked: { tab: 'Unlinked' },
      calls: { tab: 'Calls and workflows', nodes: ['feature'], edges: ['calls'] },
    };
    for (const [mode, want] of Object.entries(modes)) {
      const r = graphRun(`graph-diagram-${mode}`, `/graph?mode=${mode}`, `
        if (${JSON.stringify(mode)} === 'unlinked') await sleep(3500); else await ready();
        const kinds = (items) => [...new Set(items)].sort();
        return { hash: decodeURIComponent(location.hash), tab: tab(), canvas: Boolean(cy()),
          nodeKinds: cy() ? kinds(nodes().map((n) => n.data('kind'))) : [], edgeKinds: cy() ? kinds(cy().edges().map((e) => e.data('kind'))) : [],
          list: $$('main ul.divide-y li').length };`, mode === 'calls' ? [F, 'A1'] : undefined);
      expect(`${F} A1: ${mode} opens from its URL with its tab selected`, [r.hash.includes(`mode=${mode}`), r.tab.startsWith(want.tab)], [true, true]);
      if (mode === 'unlinked') {
        expect(`${F} A1: unlinked mode lists the unlinked entries and draws no diagram`, [r.list > 0, r.canvas], [true, false]);
      } else {
        expect(`${F} A1: ${mode} mode draws its own kinds of nodes`, want.nodes.every((k) => r.nodeKinds.includes(k)), true);
        expect(`${F} A1: ${mode} mode draws its own kinds of edges`, want.edges.every((k) => r.edgeKinds.includes(k)), true);
        if (mode === 'calls') expect(`${F} A1: calls mode draws nothing of the events and data modes`, r.nodeKinds.filter((k) => k !== 'feature' && k !== 'workflow'), []);
      }
    }

    // A2: a click opens the entry; focus keeps the entry and its neighbours
    const tap = graphRun('graph-diagram-tap', '/graph?mode=events', `
      await ready();
      const node = cy().getElementById('feature:app.error.report');
      const present = node.nonempty();
      node.emit('tap'); await sleep(2000);
      return { present, hash: decodeURIComponent(location.hash) };`);
    expect(`${F} A2: a click on a feature node opens the feature`, [tap.present, tap.hash.split('?')[0]], [true, '#/features/app.error.report']);
    const focus = graphRun('graph-diagram-focus', '/graph?mode=events', `
      await ready();
      const full = ids();
      const around = new Set(['system:glitchtip']);
      cy().edges().forEach((e) => { if (e.data('source') === 'system:glitchtip') around.add(e.data('target')); if (e.data('target') === 'system:glitchtip') around.add(e.data('source')); });
      cy().getElementById('system:glitchtip').emit('cxttap'); await sleep(2500); await ready();
      return { full: full.length, around: [...around].sort(), hash: decodeURIComponent(location.hash), after: ids(),
        button: $$('main button').find((b) => b.innerText.startsWith('Focus:'))?.innerText ?? '' };`, [F, 'A2']);
    expect(`${F} A2: a right click puts the node in the URL as the focus`, focus.hash.includes('focus=system:glitchtip'), true);
    expect(`${F} A2: focus shows only the entry and its neighbours`, focus.after, focus.around);
    expect(`${F} A2: focus shows fewer nodes than the whole diagram, and a button clears it`, [focus.after.length < focus.full, focus.button.includes('GlitchTip')], [true, true]);
    const byUrl = graphRun('graph-diagram-focus-url', '/graph?mode=events&focus=system:glitchtip', `await ready(); return { after: ids() };`);
    expect(`${F} A2: the focus from the URL shows the same nodes`, byUrl.after, focus.around);

    // A3: filters change what is shown; the legend matches the styles used
    const KIND_TITLE = { workflow: 'Workflow', system: 'External system', service: 'Service (runtime events)', stage: 'Stream stage (in its stream)', event: 'Event nobody emits or consumes' };
    const EDGE_TITLE = { event: 'event', next: 'next stage', work: 'work of a stage' };
    const legend = graphRun('graph-diagram-legend', '/graph?mode=events', `
      await ready();
      const KIND_TITLE = ${JSON.stringify(KIND_TITLE)}; const EDGE_TITLE = ${JSON.stringify(EDGE_TITLE)};
      const items = [...legendOf().children].map((d) => ({ text: d.innerText.trim(), swatch: d.querySelector('div') ? rgb(getComputedStyle(d.querySelector('div')).backgroundColor) : '', stroke: d.querySelector('svg line') ? rgb(d.querySelector('svg line').getAttribute('stroke')) : '' }));
      const out = { items: items.map((i) => i.text), before: nodes().length };
      const swatch = (title) => items.find((i) => i.text === title)?.swatch;
      const LIFE = ['draft', 'approved', 'implemented', 'deprecated'];
      out.kindColors = [...new Set(nodes().map((n) => n.data('kind')))].filter((k) => k !== 'feature').map((k) => [k, swatch(KIND_TITLE[k]) === rgb(nodes().filter((n) => n.data('kind') === k)[0].style('background-color'))]);
      out.lifecycleColors = nodes().filter((n) => n.data('kind') === 'feature').map((n) => items[LIFE.indexOf(n.data('lifecycle'))]?.swatch === rgb(n.style('background-color'))).filter((ok) => !ok).length;
      out.edgeColors = [...new Set(cy().edges().map((e) => e.data('kind')))].map((k) => [k, items.find((i) => i.text === EDGE_TITLE[k])?.stroke === rgb(cy().edges().filter((e) => e.data('kind') === k)[0].style('line-color'))]);
      select($('select[aria-label="Bounded context"]'), 'app'); await sleep(2500); await ready();
      out.context = { count: nodes().length, features: nodes().filter((n) => n.data('kind') === 'feature').map((n) => n.id()), select: $('select[aria-label="Bounded context"]').value };
      select($('select[aria-label="Bounded context"]'), ''); await sleep(1500);
      select($('select[aria-label="Lifecycle"]'), 'implemented'); await sleep(2500); await ready();
      out.lifecycle = nodes().filter((n) => n.data('kind') === 'feature').map((n) => n.data('lifecycle'));
      legendOf().scrollIntoView({ block: 'end' }); await sleep(500);
      return out;`, [F, 'A3']);
    expect(`${F} A3: the legend of events mode lists the lifecycles, the kinds of nodes, the kinds of edges and the problem mark`, [legend.items.slice(0, 4).every((t) => t.startsWith('Feature: ')), legend.items.slice(4)], [true, [...Object.values(KIND_TITLE), ...Object.values(EDGE_TITLE), 'has problems']]);
    expect(`${F} A3: every kind of node drawn has the colour of its legend entry`, legend.kindColors.filter(([, ok]) => !ok), []);
    expect(`${F} A3: every feature drawn has the colour of its lifecycle in the legend`, legend.lifecycleColors, 0);
    expect(`${F} A3: every kind of edge drawn has the colour of its legend entry`, legend.edgeColors.filter(([, ok]) => !ok), []);
    expect(`${F} A3: the context filter changes the nodes and keeps the features of that context`, [legend.context.count < legend.before, legend.context.features.length > 0, legend.context.features.every((f) => f.startsWith('feature:app.'))], [true, true, true]);
    expect(`${F} A3: the lifecycle filter keeps the features of that lifecycle`, [legend.lifecycle.length > 0, legend.lifecycle.every((l) => l === 'implemented')], [true, true]);

    // A4: a feature with a design issue is marked and the mark names the issue (a probe with an unknown call is added to the copy)
    probeFeature('app.probe.design', ['calls:', '  - app.settings.edit', '  - app.probe.missing']);
    const issue = graphRun('graph-diagram-issue', '/graph?mode=calls', `
      await ready();
      const bad = cy().getElementById('feature:app.probe.design');
      const good = cy().getElementById('feature:app.settings.edit');
      const out = { bad: bad.nonempty() ? style(bad) : null, good: good.nonempty() ? style(good) : null };
      bad.emit('mouseover'); await sleep(600);
      out.hover = hoverText();
      return out;`, [F, 'A4']);
    expect(`${F} A4: the feature with an unknown call has a red border`, [issue.bad?.problem, issue.bad?.border, issue.bad?.width], ['yes', PROBLEM_RGB, '3px']);
    expect(`${F} A4: a feature without issues has no mark`, issue.good?.problem, '');
    expect(`${F} A4: the hover names the issue`, [issue.hover.includes('unknown_feature'), issue.hover.includes('app.probe.missing')], [true, true]);

    // A5: the exported SVG and PNG show the current view (the context filter is set)
    const exported = graphRun('graph-diagram-export', '/graph?mode=events', `
      await ready();
      const everything = nodes().map((n) => n.data('label'));
      const caught = []; let last = null;
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { last = blob; return create(blob); };
      HTMLAnchorElement.prototype.click = function () { caught.push({ name: this.download, blob: last }); };
      select($('select[aria-label="Bounded context"]'), 'app'); await sleep(2500); await ready();
      const view = nodes().map((n) => n.data('label'));
      const box = cy().elements().boundingBox();
      const button = (text) => $$('main button').find((b) => b.innerText.trim() === text);
      button('Export SVG').click(); button('Export PNG').click(); await sleep(1500);
      const svg = caught.find((c) => c.name === 'diagram-events.svg'); const png = caught.find((c) => c.name === 'diagram-events.png');
      const out = { names: caught.map((c) => c.name).sort(), view: view.length, outside: everything.filter((l) => !view.includes(l)).length };
      const text = await svg.blob.text();
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const texts = [...doc.querySelectorAll('text')].map((t) => t.textContent);
      out.svg = { type: svg.blob.type, valid: !doc.querySelector('parsererror'), root: doc.documentElement.nodeName, missing: view.filter((l) => !texts.includes(l)), foreign: everything.filter((l) => !view.includes(l) && texts.includes(l)) };
      const bytes = new Uint8Array(await png.blob.arrayBuffer());
      const dv = new DataView(bytes.buffer);
      out.png = { type: png.blob.type, signature: [...bytes.slice(1, 4)].map((b) => String.fromCharCode(b)).join(''), width: dv.getUint32(16), height: dv.getUint32(20), boxWidth: box.w, boxHeight: box.h, ratio: window.devicePixelRatio };
      return out;`, [F, 'A5']);
    expect(`${F} A5: the two buttons export an SVG and a PNG named after the mode`, exported.names, ['diagram-events.png', 'diagram-events.svg']);
    expect(`${F} A5: the context filter left out nodes`, [exported.view > 0, exported.outside > 0], [true, true]);
    expect(`${F} A5: the SVG is valid and has the text of every node of the view`, [exported.svg.valid, exported.svg.root, exported.svg.missing], [true, 'svg', []]);
    expect(`${F} A5: the SVG has the text of no node outside the view`, exported.svg.foreign, []);
    expect(`${F} A5: the PNG is a PNG of the size of the view (scale 2, times the pixel ratio of the screen)`, [exported.png.type, exported.png.signature, Math.abs(exported.png.width - 2 * exported.png.ratio * exported.png.boxWidth) <= 6, Math.abs(exported.png.height - 2 * exported.png.ratio * exported.png.boxHeight) <= 6], ['image/png', 'PNG', true, true]);
  }

  if (check === 'graph-flow') {
    const F = 'catalog.flow.show';
    const flow = graphRun('graph-flow-error', '/graph?mode=events', `
      await ready();
      const label = (id) => cy().getElementById(id).data('label');
      return { desktop: label('service:desktop'), report: label('feature:app.error.report'), glitchtip: label('system:glitchtip'),
        raised: hasEdge('event', 'service:desktop', 'stage:app.error_lifecycle/ST1', 'app.error.raised'),
        work: hasEdge('work', 'stage:app.error_lifecycle/ST1', 'feature:app.error.report'),
        reported: hasEdge('event', 'feature:app.error.report', 'system:glitchtip', 'app.error.reported'),
        reportedStage: hasEdge('event', 'feature:app.error.report', 'stage:app.error_lifecycle/ST2', 'app.error.reported'),
        next: hasEdge('next', 'stage:app.error_lifecycle/ST1', 'stage:app.error_lifecycle/ST2', 'app.error.reported') };`, [F, 'A1']);
    expect(`${F} A1: desktop emits app.error.raised into the first stage of the error stream`, [flow.desktop.includes('Desktop'), flow.raised], [true, true]);
    expect(`${F} A1: that stage is done by app.error.report`, [Boolean(flow.report), flow.work], [true, true]);
    expect(`${F} A1: app.error.report emits app.error.reported to GlitchTip and to the next stage`, [Boolean(flow.glitchtip), flow.reported, flow.reportedStage, flow.next], [true, true, true, true]);
    expect(`${F} A1: GlitchTip is drawn as an external system`, /glitchtip/i.test(flow.glitchtip), true);

    // A2: the stream app.error_lifecycle
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const stream = yaml.load(readFileSync(join(project, 'docs/product/desktop/streams/app.error_lifecycle.yml'), 'utf-8'));
    const stages = stream.stages.map((s) => `stage:app.error_lifecycle/${s.id}`);
    const stageLabels = stream.stages.map((s) => `${s.id} ${s.name}`);
    const work = {
      ST1: 'feature:app.error.report',
      ST2: 'system:glitchtip',
      ST3: 'system:youtrack',
      ST4: 'system:github',
      ST5: 'feature:app.update.install',
    };
    const lifecycle = graphRun('graph-flow-stream', '/graph?mode=events&stream=app.error_lifecycle', `
      await ready();
      const stage = nodes().filter((n) => n.data('kind') === 'stage').sort((a, b) => a.position('y') - b.position('y'));
      return { stream: $('select[aria-label="Stream"]').value, stages: stage.map((n) => n.id()), labels: stage.map((n) => n.data('label')),
        lanes: [...new Set(stage.map((n) => n.parent().id()))],
        work: cy().edges().filter((e) => e.data('kind') === 'work').map((e) => e.data('source') + ' > ' + e.data('target')).sort(),
        events: [...new Set(cy().edges().filter((e) => e.data('kind') === 'event' || e.data('kind') === 'next').map((e) => e.data('label')))].sort() };`, [F, 'A2']);
    expect(`${F} A2: the stream is chosen in the filter`, lifecycle.stream, 'app.error_lifecycle');
    expect(`${F} A2: the five stages are drawn from top to bottom in the order of the stream, in one box`, [lifecycle.stages, lifecycle.lanes.length], [stages, 1]);
    expect(`${F} A2: every stage shows its id and name`, lifecycle.labels, stageLabels);
    expect(`${F} A2: every stage is linked to its work`, lifecycle.work, stream.stages.map((s) => `stage:app.error_lifecycle/${s.id} > ${work[s.id]}`).sort());
    expect(`${F} A2: the entry events of the stages are drawn as events of the stream`, stream.stages.flatMap((s) => s.entry_events).every((e) => lifecycle.events.includes(e)), true);

    // A3: a consumed event nobody emits (a probe consumer is added to the copy)
    probeFeature('app.probe.dangling', ['calls:', '  - app.settings.edit', 'consumes:', '  - probe.never.emitted']);
    const dangling = graphRun('graph-flow-dangling', '/graph?mode=events', `
      await ready();
      const event = cy().getElementById('event:probe.never.emitted');
      const out = { drawn: event.nonempty(), style: event.nonempty() ? style(event) : null, edge: hasEdge('event', 'event:probe.never.emitted', 'feature:app.probe.dangling', 'probe.never.emitted'),
        others: nodes().filter((n) => n.data('kind') === 'event').length };
      event.emit('mouseover'); await sleep(600);
      out.hover = hoverText();
      return out;`, [F, 'A3']);
    expect(`${F} A3: the event nobody emits is drawn as a flag that ends in its consumer`, [dangling.drawn, dangling.style?.shape, dangling.edge], [true, 'tag', true]);
    expect(`${F} A3: the flag has a red border`, [dangling.style?.problem, dangling.style?.border, dangling.style?.width], ['yes', PROBLEM_RGB, '3px']);
    expect(`${F} A3: the hover says that nothing emits it`, dangling.hover.includes('Nothing emits this event.'), true);
  }

  if (check === 'graph-dataflow') {
    const F = 'catalog.dataflow.show';
    const data = graphRun('graph-dataflow-settings', '/graph?mode=data', `
      await ready();
      return { object: cy().getElementById('object:mcp_settings').data('label'),
        write: edgesOf('write').filter((e) => e.includes('object:mcp_settings')), read: edgesOf('read').filter((e) => e.includes('object:mcp_settings')) };`, [F, 'A1']);
    expect(`${F} A1: mcp_settings is drawn as an object`, data.object, 'MCP settings');
    expect(`${F} A1: app.settings.edit writes it`, data.write, ['feature:app.settings.edit > object:mcp_settings | ']);
    expect(`${F} A1: mcp.relay.connect and mcp.server.serve read it`, data.read, ['object:mcp_settings > feature:mcp.relay.connect | ', 'object:mcp_settings > feature:mcp.server.serve | ']);

    // A2: a folded object (hub) expands on a click or on focus and then shows all its writers and readers
    const hub = graphRun('graph-dataflow-hub', '/graph?mode=data', `
      await ready();
      const features = await (await fetch('/api/features')).json();
      const users = features.filter((f) => f.lifecycle !== 'removed' && (f.objects ?? []).some((o) => o.id === 'feature')).map((f) => 'feature:' + f.id).sort();
      const around = () => [...new Set(cy().edges().filter((e) => e.data('source') === 'object:feature' || e.data('target') === 'object:feature').map((e) => e.data('source') === 'object:feature' ? e.data('target') : e.data('source')))].sort();
      const out = { users: users.length, folded: { hub: cy().getElementById('hub:feature').data('label'), object: cy().getElementById('object:feature').nonempty(), around: cy().getElementById('hub:feature').connectedEdges().length } };
      cy().getElementById('hub:feature').emit('tap'); await sleep(2500); await ready();
      out.expandedHash = decodeURIComponent(location.hash);
      out.expanded = { hub: cy().getElementById('hub:feature').nonempty(), object: cy().getElementById('object:feature').nonempty(), around: around(), same: users.every((u) => around().includes(u)) && around().length === users.length, button: Boolean($$('main button').find((b) => b.innerText.startsWith('Fold'))) };
      return out;`, [F, 'A2']);
    expect(`${F} A2: the object used by many features is folded to a count`, [/^Feature \(\d+\)$/.test(hub.folded.hub), hub.folded.hub === `Feature (${hub.users})`, hub.folded.object], [true, true, false]);
    expect(`${F} A2: a click expands it in the URL`, hub.expandedHash.includes('expand=feature'), true);
    expect(`${F} A2: the expanded object shows every feature that uses it, and a button folds it again`, [hub.expanded.hub, hub.expanded.object, hub.expanded.same, hub.expanded.button], [false, true, true, true]);
    const chosen = graphRun('graph-dataflow-choose', '/graph?mode=data', `
      await ready();
      cy().getElementById('hub:feature').emit('cxttap'); await sleep(2500); await ready();
      return { hash: decodeURIComponent(location.hash), object: cy().getElementById('object:feature').nonempty(), hub: cy().getElementById('hub:feature').nonempty(), ids: ids() };`);
    expect(`${F} A2: choosing the folded object shows it unfolded with its writers and readers`, [chosen.hash.includes('focus=hub:feature'), chosen.object, chosen.hub, chosen.ids.length > 2], [true, true, false, true]);

    // A3: objects never read or never written (a probe that writes one and reads another is added to the copy)
    probeObject('probe_orphan');
    probeObject('probe_unwritten');
    probeFeature('app.probe.objects', ['calls:', '  - app.settings.edit', 'objects:', '  - id: probe_orphan', '    access: write', '  - id: probe_unwritten', '    access: read']);
    const marked = graphRun('graph-dataflow-marks', '/graph?mode=data', `
      await ready();
      const orphan = cy().getElementById('object:probe_orphan');
      const unwritten = cy().getElementById('object:probe_unwritten');
      const out = { orphan: orphan.nonempty(), unwritten: unwritten.nonempty(), clean: style(cy().getElementById('object:mcp_settings')).problem };
      orphan.emit('mouseover'); await sleep(500); out.orphanHover = hoverText();
      unwritten.emit('mouseover'); await sleep(500); out.unwrittenHover = hoverText();
      return out;`, [F, 'A3']);
    expect(`${F} A3: both objects are drawn`, [marked.orphan, marked.unwritten], [true, true]);
    expect(`${F} A3: the hover of an object nobody reads names object_never_read`, marked.orphanHover.includes('object_never_read'), true);
    expect(`${F} A3: the hover of an object nobody writes names object_never_written`, marked.unwrittenHover.includes('object_never_written'), true);
    expect(`${F} A3: an object with both writers and readers has no mark`, marked.clean, '');
  }

  if (check === 'graph-unlinked') {
    const F = 'catalog.unlinked.show';
    const list = graphRun('graph-unlinked-list', '/graph?mode=unlinked', `
      await sleep(3500);
      const api = await (await fetch('/api/diagram?mode=calls')).json();
      return { api: api.unlinked.map((u) => u.id + ' ' + u.code + ' ' + u.message), tab: tab(),
        rows: $$('main ul.divide-y li').map((li) => ({ text: li.innerText.replace(/\\s+/g, ' ').trim(), href: li.querySelector('a')?.getAttribute('href') })) };`, [F, 'A1']);
    expect(`${F} A1: the tab shows the count`, list.tab.trim(), `Unlinked (${list.api.length})`);
    expect(`${F} A1: the list has an entry for every isolated feature and object`, [list.api.length > 0, list.rows.length], [true, list.api.length]);
    expect(`${F} A1: every entry shows its name, id, code and reason`, list.api.every((line) => list.rows.some((r) => { const [id, code, ...message] = line.split(' '); return r.text.includes(id) && r.text.includes(code) && r.text.includes(message.join(' ')); })), true);
    expect(`${F} A1: this repository has the isolated feature mcp.flow.accept with feature_unlinked`, list.rows.some((r) => r.text.includes('mcp.flow.accept') && r.text.includes('feature_unlinked')), true);
    const open = graphRun('graph-unlinked-open', '/graph?mode=unlinked', `
      await sleep(3500);
      $$('main ul.divide-y li').find((li) => li.innerText.includes('mcp.flow.accept')).querySelector('a').click(); await sleep(2500);
      return { hash: decodeURIComponent(location.hash) };`);
    expect(`${F} A1: a click opens the feature`, open.hash.split('?')[0], '#/features/mcp.flow.accept');

    for (const mode of ['events', 'data', 'calls']) {
      const other = graphRun(`graph-unlinked-${mode}`, `/graph?mode=${mode}`, `
        await ready();
        const api = await (await fetch('/api/diagram?mode=${mode}')).json();
        const p = $$('main p').find((x) => x.innerText.includes('have no link of this kind'));
        const link = p?.querySelector('button');
        return { unlinked: api.unlinked.filter((u) => u.kind === 'feature').map((u) => 'feature:' + u.id), count: api.unlinked.length, notShown: api.notShown,
          drawn: ids(), text: p?.innerText.replace(/\\s+/g, ' ').trim() ?? '', link: link?.innerText.trim() ?? '' };`, mode === 'events' ? [F, 'A2'] : undefined);
      expect(`${F} A2: ${mode} mode does not draw the unlinked features`, [other.unlinked.length > 0, other.unlinked.filter((id) => other.drawn.includes(id))], [true, []]);
      expect(`${F} A2: ${mode} mode shows the count of features it does not draw and a link to Unlinked with its count`, [other.text.startsWith(`${other.notShown} feature(s)`), other.link], [true, `Unlinked: ${other.count}`]);
    }
    const follow = graphRun('graph-unlinked-follow', '/graph?mode=events', `
      await ready();
      $$('main p button').find((b) => b.innerText.startsWith('Unlinked:')).click(); await sleep(3000);
      return { hash: decodeURIComponent(location.hash), tab: tab(), rows: $$('main ul.divide-y li').length };`);
    expect(`${F} A2: the link opens the Unlinked mode`, [follow.hash.includes('mode=unlinked'), follow.tab.startsWith('Unlinked'), follow.rows > 0], [true, true, true]);
  }

  if (check === 'doc-diagrams') {
    const F = 'spec.diagram.render';
    const doc = graphRun('doc-diagrams', '/doc', `
      const workspace = await (await fetch('/api/workspace')).json();
      const spec = await (await fetch('/api/spec?project=' + workspace.projects[0].id)).json();
      const fence = String.fromCharCode(96).repeat(3);
      const expected = (spec.markdown.match(new RegExp('^' + fence + 'mermaid', 'gm')) ?? []).length;
      const drawn = () => $$('article .overflow-x-auto > svg');
      for (let i = 0; i < 120 && drawn().length < expected; i++) await sleep(500);
      await sleep(500);
      const svgs = drawn();
      drawn()[0]?.scrollIntoView({ block: 'start' }); await sleep(500);
      return { expected, drawn: svgs.length, texts: svgs.map((s) => s.querySelectorAll('text, foreignObject').length), sizes: svgs.map((s) => Math.round(s.getBoundingClientRect().width)),
        errors: $$('article').filter((a) => a.innerText.includes('The diagram could not be drawn')).length, loading: $$('article').filter((a) => a.innerText.includes('Drawing the diagram')).length,
        source: $$('article pre').filter((p) => p.innerText.includes('flowchart')).length };`, [F, 'A4']);
    expect(`${F} A4: the spec of this repository has mermaid blocks`, doc.expected > 0, true);
    expect(`${F} A4: the Doc page draws every mermaid block as an SVG`, doc.drawn, doc.expected);
    expect(`${F} A4: every drawn diagram has text and a width`, [doc.texts.every((n) => n > 0), doc.sizes.every((w) => w > 0)], [true, true]);
    expect(`${F} A4: no diagram shows an error, waits to be drawn or stays as source`, [doc.errors, doc.loading, doc.source], [0, 0, 0]);
  }
  if (check === 'streams-list') {
    // the Streams list of this repository in a window 1280 px wide: the table fits its container, every column header is in the visible area,
    // a row is at most twice as high as the header row (catalog.stream.edit A6, PRODUCTCREATOR-48)
    for (const language of ['en', 'ru']) {
      uiLanguage(language);
      const r = run(`streams-list-${language}`, {
        PC_SMOKE_ROUTE: '/streams',
        PC_SMOKE_EVAL: script(`
          const want = 1280;
          window.resizeTo(want + (outerWidth - innerWidth), 900 + (outerHeight - innerHeight)); await sleep(1000);
          for (let i = 0; i < 20 && !$('[data-testid=streams-table]'); i++) await sleep(500);
          await sleep(500);
          const table = $('[data-testid=streams-table]');
          const box = table.parentElement.getBoundingClientRect();
          const heads = $$('[data-testid=streams-table] thead th');
          const rows = $$('[data-testid=streams-table] tbody tr');
          const headHeight = heads[0].parentElement.getBoundingClientRect().height;
          return {
            innerWidth,
            table: Math.round(table.getBoundingClientRect().width),
            container: Math.round(box.width),
            scroll: [table.parentElement.scrollWidth, table.parentElement.clientWidth],
            headers: heads.length,
            outside: heads.filter((h) => { const b = h.getBoundingClientRect(); return b.left < box.left - 1 || b.right > box.right + 1 || h.scrollWidth > h.clientWidth + 1; }).map((h) => h.innerText.trim()),
            rows: rows.length,
            cut: $$('[data-testid=streams-table] td').filter((td) => td.scrollWidth > td.clientWidth + 1 && getComputedStyle(td).textOverflow !== 'ellipsis').map((td) => td.innerText.trim().slice(0, 30)),
            headHeight: Math.round(headHeight),
            tallest: Math.round(Math.max(...rows.map((tr) => tr.getBoundingClientRect().height))),
          };`),
      }).eval;
      expect(`${language}: the window is 1280 px wide`, r.innerWidth, 1280);
      expect(`${language}: the table has the 8 columns and the repository has streams`, [r.headers, r.rows > 0], [8, true]);
      expect(`${language}: the table is not wider than its container`, r.table <= r.container, true);
      expect(`${language}: nothing of the container is cut off`, r.scroll[0] <= r.scroll[1], true);
      expect(`${language}: every column header (KPIs and actions too) is inside the visible area`, r.outside, []);
      expect(`${language}: no cell has content wider than the cell (or it is cut with an ellipsis)`, r.cut, []);
      expect(`${language}: each row is at most twice the height of the header row`, r.tallest <= 2 * r.headHeight, true);
    }
  }

  if (check === 'services-table') {
    // the services and libraries tables of the Workspace page of this repository in a window 1280 px wide: each table fits its
    // container, every column header and the actions of every row are inside the visible area, and no cell has content wider
    // than the cell (project.component.edit A5, PRODUCTCREATOR-80). The copy gets two probe components with long unbroken
    // texts (a name, a path, a catalog folder and a dependency name), so the wrapping of long texts is really exercised.
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const long = 'smoke' + 'longtextname'.repeat(6);
    const lib = '0d3b5a41-2e64-4f0d-9a35-21ea2f6b7001';
    const svc = '0d3b5a41-2e64-4f0d-9a35-21ea2f6b7002';
    mkdirSync(join(project, `docs/product/${long}-lib-catalog`), { recursive: true });
    writeFileSync(join(project, `docs/product/${long}-lib-catalog/library.pc.yml`), yaml.dump({ id: lib, slug: `${long}-lib`, name: `Smoke library ${long}`, path: `packages/${long}-lib` }));
    mkdirSync(join(project, `docs/product/${long}-catalog`), { recursive: true });
    writeFileSync(join(project, `docs/product/${long}-catalog/service.pc.yml`), yaml.dump({ id: svc, slug: long, name: `Smoke service ${long}`, path: `packages/${long}/src/nested`, dependsOn: [lib] }));
    const measure = (id) => `
      const table = $('[data-testid=${id}]');
      if (!table) return null;
      const box = table.parentElement.getBoundingClientRect();
      const heads = $$('[data-testid=${id}] thead th');
      const inside = (el) => { const b = el.getBoundingClientRect(); return b.left >= box.left - 1 && b.right <= box.right + 1 && el.scrollWidth <= el.clientWidth + 1; };
      return {
        table: Math.round(table.getBoundingClientRect().width),
        container: Math.round(box.width),
        scroll: [table.parentElement.scrollWidth, table.parentElement.clientWidth],
        headers: heads.length,
        headersOutside: heads.filter((h) => !inside(h)).map((h) => h.innerText.trim()),
        actions: $$('[data-testid=${id}] tbody td:last-child').length,
        actionsOutside: $$('[data-testid=${id}] tbody td:last-child').filter((td) => !inside(td)).length,
        cut: $$('[data-testid=${id}] tbody td').filter((td) => td.scrollWidth > td.clientWidth + 1 && getComputedStyle(td).textOverflow !== 'ellipsis').map((td) => td.innerText.trim().slice(0, 30)),
      };`;
    for (const language of ['en', 'ru']) {
      uiLanguage(language);
      const r = run(`services-table-${language}`, {
        PC_SMOKE_ROUTE: '/workspace',
        PC_SMOKE_EVAL: script(`
          const want = 1280;
          window.resizeTo(want + (outerWidth - innerWidth), 900 + (outerHeight - innerHeight)); await sleep(1000);
          for (let i = 0; i < 20 && !($('[data-testid=services-table]') && $('[data-testid=libraries-table]')); i++) await sleep(500);
          await sleep(500);
          return { innerWidth, found: [!!$('[data-testid=services-table]'), !!$('[data-testid=libraries-table]')], services: (() => { ${measure('services-table')} })(), libraries: (() => { ${measure('libraries-table')} })() };`),
      }).eval;
      expect(`${language}: the window is 1280 px wide`, r.innerWidth, 1280);
      expect(`${language}: both tables (services and libraries) are on the page`, r.found, [true, true]);
      for (const kind of ['services', 'libraries']) {
        expect(`${language}: the ${kind} table is found on the page`, r[kind] !== null, true);
        if (r[kind] === null) continue;
        expect(`${language}: the ${kind} table has the 6 columns and the repository has rows of it`, [r[kind].headers, r[kind].actions > 0], [6, true]);
        expect(`${language}: the ${kind} table is not wider than its container`, r[kind].table <= r[kind].container, true);
        expect(`${language}: the ${kind} table has nothing cut off by its container`, r[kind].scroll[0] <= r[kind].scroll[1], true);
        expect(`${language}: every column header of the ${kind} table is inside the visible area`, r[kind].headersOutside, []);
        expect(`${language}: the actions of every row of the ${kind} table are inside the visible area`, r[kind].actionsOutside, 0);
        expect(`${language}: no cell of the ${kind} table has content wider than the cell (or it is cut with an ellipsis)`, r[kind].cut, []);
      }
    }
  }

  if (check === 'project-form') {
    // the external systems of the project form have a header row in en, ru and de; its Save button looks like the one of the service form
    // (project.context.edit A10, PRODUCTCREATOR-48)
    const names = {
      en: { edit: 'Edit project', add: 'Add service', headers: ['id', 'name', 'description', 'emits', 'consumes'] },
      ru: { edit: 'Изменить проект', add: 'Добавить сервис', headers: ['id', 'название', 'описание', 'публикует', 'принимает'] },
      de: { edit: 'Projekt bearbeiten', add: 'Dienst hinzufügen', headers: ['ID', 'Name', 'Beschreibung', 'sendet', 'empfängt'] },
    };
    for (const [language, n] of Object.entries(names)) {
      uiLanguage(language);
      const r = run(`project-form-${language}`, {
        PC_SMOKE_ROUTE: '/workspace',
        PC_SMOKE_EVAL: script(`
          for (let i = 0; i < 20 && !$$('button').some((b) => b.innerText.trim() === ${JSON.stringify(n.edit)}); i++) await sleep(500);
          const click = async (text) => { $$('button').find((b) => b.innerText.trim() === text).click(); await sleep(1000); };
          const save = () => { const b = $('form button[type=submit]'); return { className: b.className, background: getComputedStyle(b).backgroundColor }; };
          await click(${JSON.stringify(n.edit)});
          const header = $('[data-testid=rows-header]');
          const out = { headers: header ? [...header.querySelectorAll('[data-column]')].map((s) => s.innerText.trim()) : null, project: save() };
          const firstRow = header?.parentElement.querySelector('[data-testid=rows-row]');
          if (header && firstRow) {
            const inputs = [...firstRow.querySelectorAll('input')];
            out.offsets = [...header.querySelectorAll('[data-column]')].map((s, i) => Math.round(s.getBoundingClientRect().left - inputs[i].getBoundingClientRect().left));
            out.gap = Math.round(firstRow.getBoundingClientRect().top - header.getBoundingClientRect().bottom);
          }
          await click($$('form button[type=button]')[0].innerText.trim());
          await click(${JSON.stringify(n.add)});
          out.service = save();
          return out;`),
      }).eval;
      expect(`${language}: the external systems have their column headers`, r.headers, n.headers);
      expect(`${language}: each header is above its column (left edge within 3 px of the input's)`, r.offsets?.every((d) => Math.abs(d) <= 3), true);
      expect(`${language}: the header row sits directly above the first row (gap at most 8 px)`, r.gap !== undefined && r.gap >= 0 && r.gap <= 8, true);
      expect(`${language}: the Save button of the project form is the primary button, as in the service form`, r.project, r.service);
      expect(`${language}: the Save button has the accent background`, r.project.background !== 'rgba(0, 0, 0, 0)' && !r.project.className.split(' ').includes('en'), true);
    }
  }

  if (check === 'feature-review') {
    uiLanguage('en');
    const r = run('feature-review', {
      PC_SMOKE_ROUTE: '/features/spec.document.layout',
      PC_SMOKE_EVAL: script(`
        const want = 1280;
        window.resizeTo(want + (outerWidth - innerWidth), 900 + (outerHeight - innerHeight)); await sleep(1000);
        for (let i = 0; i < 30 && !$('[data-testid=feature-review-header]'); i++) await sleep(400);
        await sleep(800);
        const header = $('[data-testid=feature-review-header]');
        const tabs = $('[data-testid=feature-review-tabs]');
        const outline = $('[data-testid=feature-review-outline]');
        const reading = $('[data-testid=feature-review-reading]');
        const rail = $('[data-testid=feature-review-rail]');
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;font:inherit';
        probe.textContent = '0'.repeat(72);
        reading?.appendChild(probe);
        const ch72 = probe.getBoundingClientRect().width;
        probe.remove();
        const readingBox = reading?.getBoundingClientRect();
        const cols = [outline, reading, rail].filter(Boolean).map((el) => Math.round(el.getBoundingClientRect().left));
        const three = cols.length === 3 && cols[0] < cols[1] && cols[1] < cols[2];
        const desc = $('[data-testid=section-card]');
        const gridAbove = Boolean(reading && [...reading.querySelectorAll('.grid-cols-2')].some((g) => desc && g.compareDocumentPosition(desc) & Node.DOCUMENT_POSITION_FOLLOWING));
        const req = $('[data-testid=feature-review-requirement]');
        const acc = $('[data-testid=feature-review-acceptance]');
        return {
          innerWidth,
          header: Boolean(header),
          tabs: tabs ? tabs.innerText : '',
          tabCount: tabs ? tabs.querySelectorAll('[role=tab]').length : 0,
          three,
          readingWidth: readingBox ? Math.round(readingBox.width) : 0,
          ch72: Math.round(ch72),
          rail: Boolean(rail && rail.innerText.length > 10),
          outline: Boolean(outline),
          gridAbove,
          reqId: Boolean(req?.querySelector('[data-testid=id-badge]')),
          reqSpec: Boolean(req?.querySelector('[data-testid=spec-text]')),
          reqCover: Boolean(req?.querySelector('[data-testid=coverage-chips]') || document.body.innerText.includes('covered by')),
          accCover: Boolean(acc && /covers/i.test(acc.innerText)),
          accVerify: Boolean(acc?.querySelector('[data-testid=verify-chip]')),
          accBadge: Boolean(acc?.querySelector('[data-testid=acceptance-state]')),
          edit: Boolean($$('button').find((b) => b.innerText.trim() === 'Edit')),
          approve: Boolean($$('button').find((b) => /Approve/.test(b.innerText))),
        };`),
    }).eval;
    expect('the window is about 1280 px wide', r.innerWidth >= 1280 && r.innerWidth <= 1284, true);
    expect('the sticky header and section tabs with counts are shown', [r.header, r.tabCount >= 5, /Requirements/.test(r.tabs), /\d/.test(r.tabs)], [true, true, true, true]);
    expect('three columns: outline, reading column, metadata rail', [r.three, r.outline, r.rail], [true, true, true]);
    expect('the reading column is at most 72ch', r.readingWidth <= r.ch72 + 8, true);
    expect('no property grid above the description in the reading column', r.gridAbove, false);
    expect('requirement rows show ID, coverage chips and SpecText', [r.reqId, r.reqCover, r.reqSpec], [true, true, true]);
    expect('acceptance cards show covers, VerifyChip and the acceptance badge', [r.accCover, r.accVerify, r.accBadge], [true, true, true]);
    expect('Edit remains reachable on the implemented feature page', r.edit, true);

    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    writeFileSync(
      join(project, 'docs/product/desktop/features/app/smoke.review.draft.yml'),
      yaml.dump({
        id: 'smoke.review.draft',
        name: 'Smoke review draft',
        bounded_context: 'smoke',
        entity: 'review',
        action: 'draft',
        owner: 'atai',
        lifecycle: 'draft',
        description: 'A draft feature for the review page.',
        requirements: [{ id: 'R1', text: 'A draft requirement for the review page', priority: 'must' }],
        acceptance: [{ id: 'A1', covers: ['R1'], text: 'Checked', verify: 'pnpm test' }],
      }),
    );
    const draft = run('feature-review-draft', {
      PC_SMOKE_ROUTE: '/features/smoke.review.draft',
      PC_SMOKE_EVAL: script(`
        for (let i = 0; i < 30 && !$('[data-testid=feature-review-header]'); i++) await sleep(400);
        await sleep(600);
        return {
          edit: Boolean($$('button').find((b) => b.innerText.trim() === 'Edit')),
          approve: Boolean($$('button').find((b) => /Approve/.test(b.innerText))),
        };`),
    }).eval;
    expect('Edit and Approve remain reachable on a draft feature', [draft.edit, draft.approve], [true, true]);
    void yaml;

    const item = run('feature-review-item', {
      PC_SMOKE_ROUTE: '/features/spec.document.layout?item=R1',
      PC_SMOKE_EVAL: script(`
        for (let i = 0; i < 30 && !$('#R1'); i++) await sleep(400);
        await sleep(800);
        const el = $('#R1');
        const box = el?.getBoundingClientRect();
        return { found: Boolean(el), marked: el?.className.includes('bg-warn-soft') ?? false, top: box ? Math.round(box.top) : null, inView: box ? box.top >= 0 && box.top < innerHeight : false };
      `),
    }).eval;
    expect('?item=R1 scrolls to the requirement', [item.found, item.inView], [true, true]);
  }

  if (check === 'feature-claim') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const featureFile = join(project, 'docs/product/desktop/features/spec/document.layout.yml');
    const before = readFileSync(featureFile, 'utf-8');
    uiLanguage('en');
    const r = run('feature-claim', {
      PC_SMOKE_ROUTE: '/features/spec.document.layout',
      PC_SMOKE_EVAL: script(`
        for (let i = 0; i < 30 && !$('[data-testid=claim-mode-toggle]'); i++) await sleep(400);
        $('[data-testid=claim-mode-toggle]').click(); await sleep(1200);
        for (let i = 0; i < 20 && !$('[data-testid=claim-review-mode]'); i++) await sleep(300);
        const reqButtons = $$('[data-testid=claim-queue] button');
        const r8 = reqButtons.find((b) => b.innerText.includes('R8')) ?? reqButtons[7];
        r8?.click(); await sleep(600);
        const feedback = $('[data-testid=claim-feedback]')?.innerText ?? '';
        return {
          mode: Boolean($('[data-testid=claim-review-mode]')),
          badge: $('[data-testid=claim-experiment-badge]')?.innerText ?? '',
          spans: $$('[data-testid=claim-span]').length,
          correct: Boolean($('[data-testid=claim-correct]')),
          question: Boolean($('[data-testid=claim-question]')),
          feedback,
          hypothesis: Boolean($('[data-testid=claim-hypothesis]') && $('[data-testid=claim-hypothesis]').innerText.length > 20),
          exit: Boolean($('[data-testid=claim-exit]')),
        };`),
    }).eval;
    expect('claim mode shows the experiment badge', [r.mode, /Experiment/i.test(r.badge)], [true, true]);
    expect('source spans are highlighted', r.spans >= 1, true);
    expect('Correct and Question actions are shown', [r.correct, r.question], [true, true]);
    expect('the feedback summary includes the feature id, R id and claim index', [r.feedback.includes('spec.document.layout'), /R\d+/.test(r.feedback), /claim\s+\d+/.test(r.feedback)], [true, true, true]);
    expect('the hypothesis rail is visible and the mode can be left', [r.hypothesis, r.exit], [true, true]);
    expect('toggling claim mode writes no catalog YAML', readFileSync(featureFile, 'utf-8') === before, true);
    void yaml;
  }

  if (check === 'change-review') {
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const read = (file) => yaml.load(readFileSync(join(project, file), 'utf-8'));
    const feature = read('docs/product/desktop/features/spec/document.layout.yml');
    const modified = { ...feature, description: `${feature.description} Extra review sentence.` };
    const created = {
      id: 'smoke.review.entry',
      name: 'Smoke review entry',
      bounded_context: 'smoke',
      entity: 'review',
      action: 'entry',
      owner: 'team',
      lifecycle: 'draft',
      tags: [],
      emits: [],
      description: 'A new feature for the structured change review.',
      requirements: [{ id: 'R1', text: 'The smoke requirement is listed in the structured spec', priority: 'must' }],
      acceptance: [{ id: 'A1', covers: ['R1'], text: 'The smoke criterion is listed', verify: 'pnpm test smoke' }],
    };
    writeFileSync(
      join(project, 'docs/product/desktop/changes/SMOKE-REVIEW.yml'),
      yaml.dump({
        change: 'SMOKE-REVIEW',
        name: 'Structured review',
        lifecycle: 'draft',
        entries: [
          { kind: 'feature', id: created.id, op: 'upsert', component: 'desktop', data: created },
          { kind: 'feature', id: feature.id, op: 'upsert', data: modified },
        ],
      }),
    );
    uiLanguage('en');
    const r = run('change-review', {
      PC_SMOKE_ROUTE: '/changes/SMOKE-REVIEW',
      PC_SMOKE_EVAL: script(`
        for (let i = 0; i < 30 && !$('[data-testid=change-review-summary]'); i++) await sleep(400);
        await sleep(800);
        const summary = $('[data-testid=change-review-summary]')?.innerText ?? '';
        const sidebar = $('[data-testid=change-review-sidebar]')?.innerText ?? '';
        const checklist = $('[data-testid=change-review-checklist]')?.innerText ?? '';
        const articles = $$('article');
        const freshSidebar = [...$$('[data-testid=change-sidebar-entry]')].find((b) => b.innerText.includes('smoke.review.entry'));
        freshSidebar?.click(); await sleep(500);
        const freshNow = $$('article').find((a) => a.querySelector('h3 code')?.textContent === 'smoke.review.entry' && a.getAttribute('data-collapsed') !== 'true');
        const freshText = freshNow?.innerText ?? '';
        const tabs = freshNow?.querySelector('[data-testid=change-entry-tabs]')?.innerText ?? '';
        const chips = [...(freshNow?.querySelectorAll('[data-testid=change-property-chip]') ?? [])].map((c) => c.innerText);
        const classification = Boolean(freshNow?.querySelector('[data-testid=change-properties-classification]'));
        const modifiedSidebar = [...$$('[data-testid=change-sidebar-entry]')].find((b) => b.innerText.includes('spec.document.layout'));
        modifiedSidebar?.click(); await sleep(500);
        const modifiedNow = $$('article').find((a) => a.querySelector('h3 code')?.textContent === 'spec.document.layout' && a.getAttribute('data-collapsed') !== 'true');
        const collapsedOthers = $$('article[data-collapsed=true]').length;
        const beforeAfter = modifiedNow?.querySelector('[data-testid=change-before-after]');
        const highlighted = Boolean(modifiedNow?.querySelector('[data-diff=insert], [data-diff=delete]'));
        const reviewedBtn = $$('[data-testid^=entry-reviewed-]')[0];
        reviewedBtn?.click(); await sleep(400);
        const progress = $('[data-testid=change-review-bar-progress]')?.innerText ?? '';
        $('[data-testid=change-next-unreviewed]')?.click(); await sleep(400);
        return {
          summary,
          sidebar,
          checklist,
          chips,
          tabs,
          classification,
          collapsedOthers,
          freshHas: new RegExp('Specification', 'i').test(tabs) && new RegExp('requirements', 'i').test(freshText) && new RegExp('acceptance', 'i').test(freshText),
          propertiesTab: new RegExp('Properties', 'i').test(tabs),
          emptyTags: chips.some((c) => /^tags\\s*$/.test(c) || c === 'tags' || /^tags\\s*\\[/.test(c)),
          emptyEmits: chips.some((c) => /^emits\\s*$/.test(c) || c === 'emits'),
          beforeAfter: Boolean(beforeAfter),
          beforeWord: /Before/.test(modifiedNow?.innerText ?? ''),
          afterWord: /After/.test(modifiedNow?.innerText ?? ''),
          highlighted,
          progress,
          next: Boolean($('[data-testid=change-next-unreviewed]')),
          drop: Boolean($$('button').find((b) => b.innerText.trim() === 'Drop')),
          approve: Boolean($$('button').find((b) => /Approve/.test(b.innerText))),
        };`),
    }).eval;
    expect('the summary strip shows counts, size verdict and reviewed progress', [/entries/.test(r.summary), /new/.test(r.summary), /modified/.test(r.summary), /Size:/.test(r.summary), /reviewed/.test(r.summary)], [true, true, true, true, true]);
    expect('the sidebar lists entries with status and delta, and the pre-approval checklist', [/new|changed/.test(r.sidebar), /\+\d+ R/.test(r.sidebar), r.checklist.length > 10], [true, true, true]);
    expect('a new feature shows Specification and Properties tabs without property chips', [r.freshHas, r.propertiesTab, r.emptyTags, r.emptyEmits, r.chips.length === 0], [true, true, false, false, true]);
    expect('non-focused entries stay collapsed summary rows', r.collapsedOthers >= 1, true);
    expect('a modified description shows Before/After with changed words highlighted', [r.beforeAfter, r.beforeWord, r.afterWord, r.highlighted], [true, true, true, true]);
    expect('Reviewed updates the sticky bar; Next unreviewed, Drop and Approve remain', [/1 of/.test(r.progress) || /1/.test(r.progress), r.next, r.drop, r.approve], [true, true, true, true]);
  }

  if (check === 'spec-tables' || check === 'list-tables') {
    // Long ids in the copy, so that the tables have what overflowed: dotted ids in the Problems table of the spec and in the lists (PRODUCTCREATOR-80)
    const yaml = createRequire(join(repoDir, 'packages/core/package.json'))('js-yaml');
    const long = 'smoke_long_identifier_of_a_context.smoke_long_identifier_of_an_entity';
    const put = (file, data) => {
      mkdirSync(dirname(join(project, file)), { recursive: true });
      writeFileSync(join(project, file), yaml.dump(data, { lineWidth: -1 }));
    };
    const [context, entity] = long.split('.');
    const probe = `${long}.probe`;
    put(`docs/product/core/features/${context}/${entity}.probe.yml`, {
      id: probe, name: 'Smoke long ids', bounded_context: context, entity, action: 'probe', owner: 'atai', lifecycle: 'implemented', description: 'Probe of long ids in tables.',
      calls: ['app.settings.edit'], decisions: [{ id: 'D1', decision: `As decided in ${long}.missing#D2` }],
    });
    put('docs/product/core/workflows/smoke.long.yml', { workflow: `${long}.workflow`, name: `Workflow ${long}`, lifecycle: 'draft', steps: ['app.settings.edit'], emits: [`${long}.done`] });
    put('docs/product/core/business-objects/smoke_long.yml', { id: long.replace('.', '_'), name: `Object ${long}`, owner: 'atai', lifecycle: 'draft', fields: [{ name: 'value', type: 'string' }] });
    put('docs/product/core/changes/SMOKE-LONG.yml', { change: `SMOKE-LONG-${long.replace('.', '-')}`, name: `Change ${long}`, lifecycle: 'draft', entries: [{ kind: 'feature', id: probe, action: 'remove' }] });

    // What a person sees of a table: its right edge, or that of the element that scrolls it, against the inner right edge of its card;
    // content cut without a way to scroll to it; and plain words broken in the middle
    const MEASURE = `
      const bounds = (table, card) => {
        let scroller = null; let cut = false;
        for (let e = table.parentElement; e; e = e === card ? null : e.parentElement) {
          const x = getComputedStyle(e).overflowX;
          if (e !== card || !card.matches('article')) { if (!scroller && (x === 'auto' || x === 'scroll')) scroller = e; }
          if (!scroller && x === 'hidden' && e.scrollWidth > e.clientWidth + 1) cut = true;
        }
        const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
        const broken = [...table.querySelectorAll('th, td')].flatMap((th) => {
          const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT); const words = [];
          for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const m of n.data.matchAll(/(?<![^ ])[a-z]{2,14}(?![^ ])/gi)) {
            const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
            if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) words.push(m[0]);
          }
          return words;
        });
        return { past: Math.max(0, Math.round((scroller ?? table).getBoundingClientRect().right - inner)), cut, broken, scrolls: scroller ? scroller.scrollWidth - scroller.clientWidth : 0 };
      };
      const resize = async (want) => { window.resizeTo(want + (outerWidth - innerWidth), 900 + (outerHeight - innerHeight)); await sleep(1000); };`;
    const shotOf = (name) => (process.env.PC_SMOKE_SHOT_DIR ? (mkdirSync(process.env.PC_SMOKE_SHOT_DIR, { recursive: true }), { PC_SMOKE_SCREENSHOT: join(process.env.PC_SMOKE_SHOT_DIR, `${name}.png`) }) : {});

    if (check === 'spec-tables') {
      for (const width of [1280, 1000]) {
        const r = run(`spec-tables-${width}`, {
          ...shotOf(`spec-tables-${width}`),
          PC_SMOKE_ROUTE: '/doc',
          PC_SMOKE_EVAL: script(`${MEASURE}
            await resize(${width});
            for (let i = 0; i < 80 && !$('article table'); i++) await sleep(500);
            await sleep(1500);
            const article = $('article');
            const all = $$('article table').map((table) => ({ head: [...table.querySelectorAll('th')].map((h) => h.innerText.trim()).join('|'), table, ...bounds(table, article) }));
            const problems = all.filter((x) => x.head === 'Severity|Entry|Field|Message');
            problems[0]?.table.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(500);
            const plain = ({ table, ...x }) => x;
            return { tables: all.length, problems: problems.map(plain), ids: problems.flatMap((x) => [...x.table.querySelectorAll('code')].map((c) => c.innerText)),
              past: all.filter((x) => x.past > 1 || x.cut).map(plain), broken: all.flatMap((x) => x.broken) };`),
        }).eval;
        expect(`${width}: the spec has tables and one Problems table`, [r.tables > 1, r.problems.length], [true, 1]);
        expect(`${width}: the Problems table names the long id and the field of its problem`, [r.ids.includes(probe), r.ids.includes('decisions[0].decision')], [true, true]);
        expect(`${width}: no table of the spec goes past the inner edge of the article or is cut`, r.past, []);
        expect(`${width}: no plain word is broken in the middle`, r.broken, []);
      }
    } else {
      for (const width of [1280, 1000]) {
        for (const [route, text] of [['/changes', 'SMOKE-LONG'], ['/workflows', long], ['/business-objects', long.replace('.', '_')]]) {
          const name = `list-tables${route.replace('/', '-')}-${width}`;
          const r = run(name, {
            ...shotOf(name),
            PC_SMOKE_ROUTE: route,
            PC_SMOKE_EVAL: script(`${MEASURE}
              await resize(${width});
              for (let i = 0; i < 60 && !$('main table'); i++) await sleep(500);
              await sleep(800);
              const table = $('main table');
              const row = [...(table?.querySelectorAll('tbody tr') ?? [])].find((tr) => tr.innerText.includes(${JSON.stringify(text)}));
              row?.scrollIntoView({ block: 'center', behavior: 'instant' }); await sleep(300);
              return { row: !!row, page: document.documentElement.scrollWidth - innerWidth, ...(table ? bounds(table, table.parentElement) : {}),
                over: [...(table?.querySelectorAll('td') ?? [])].filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => td.innerText.trim().slice(0, 40)) };`),
          }).eval;
          expect(`${route} ${width}: the row with the long id is in the table`, r.row, true);
          expect(`${route} ${width}: the table stays in its card, nothing is cut, the page does not scroll sideways`, [r.past, r.cut, r.page <= 1], [0, false, true]);
          expect(`${route} ${width}: no cell has content wider than the cell`, r.over, []);
          expect(`${route} ${width}: no plain word is broken in the middle`, r.broken, []);
        }
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`smoke-screens ${check}: all checks passed`);
