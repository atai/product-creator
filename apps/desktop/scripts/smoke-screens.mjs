#!/usr/bin/env node
/**
 * Smoke checks of navigation and saved screen state (PRODUCTCREATOR-50) in the built desktop app:
 *
 *   node apps/desktop/scripts/smoke-screens.mjs navigation|diagram|doc|documents|restore|reset|stale|change-diff|limits|links-check|goals|usage|usage-views|approval-gaps|matrix|spec-refs|translations|acceptance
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
 * - stale: a saved filter for a component that no longer exists and a diagram position outside the diagram
 *   reset that screen to its defaults (A4)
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
const CHECKS = ['navigation', 'diagram', 'doc', 'documents', 'restore', 'reset', 'stale', 'change-diff', 'limits', 'links-check', 'goals', 'usage', 'usage-views', 'approval-gaps', 'matrix', 'spec-refs', 'tracker', 'translations', 'acceptance'];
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

function run(name, env, timeout = 120_000) {
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', project], {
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
        const [context, , lifecycle, sort] = featureSelects();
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
    expect('after a restart: Features filters restored', e.features, ['app', '', 'approved', 'changed']);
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
    expect('filters set', e.before, ['app', '', 'approved', 'default']);
    expect('Reset view: defaults', e.after, ['', '', '', 'default']);
    expect('Reset view: no filter in the URL', e.hash, '#/features');
    expect('Reset all screens: defaults when opened again', e.afterResetAll, ['', '', '', 'default']);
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
        await menu('/problems');
        out.problems = decodeURIComponent(location.hash);
        await presentation(0); await sleep(1500);
        out.graph = { hash: decodeURIComponent(location.hash), tab: tab() };
        await sleep(800);
        return out;`),
    });
    const e = r.eval;
    expect('a saved component that no longer exists: Features at its defaults', [e.features, e.selects], ['#/features', ['', '', '', 'default']]);
    expect('another screen keeps its state', e.problems, '#/problems?level=info');
    expect('a diagram position outside the diagram: the diagram at its defaults', e.graph, { hash: '#/graph', tab: 'Events and streams' });
    const screens = Object.values(saved().projects)[0].screens;
    expect('the reset screens are dropped from screen-state.json', [screens['/features'], screens['/graph']?.viewport], [undefined, undefined]);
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
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`smoke-screens ${check}: all checks passed`);
