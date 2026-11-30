#!/usr/bin/env node
/**
 * Smoke checks of navigation and saved screen state (PRODUCTCREATOR-50) in the built desktop app:
 *
 *   node apps/desktop/scripts/smoke-screens.mjs navigation|diagram|doc|restore|reset|stale|change-diff
 *
 * - navigation: crumbs of the features list and of a feature; Back / Forward by the buttons, Cmd/Ctrl+[ ],
 *   the mouse buttons; after a reload of the window Back still works (app.page.navigate A2)
 * - diagram: a feature opened from the diagram (a tap on its node) is a step of the history: Back returns to the
 *   diagram in the same mode, Forward to the feature (app.page.navigate A2)
 * - doc: a link of the spec to one of its headings (#anchor) scrolls to the heading and leaves the route alone
 * - restore: filters of Features and the mode of the diagram survive a restart; a link with ?mode= opens that
 *   mode and keeps it (app.screen_state.restore A2)
 * - reset: Reset view returns the Features filters to the defaults; Settings → Reset all screens (A3)
 * - stale: a saved filter for a component that no longer exists and a diagram position outside the diagram
 *   reset that screen to its defaults (A4)
 * - change-diff: the page of a change shows a 5000-character description (folded with the hidden count, then open
 *   in place, complete), a nested stage and reordered steps in full (catalog.change.review A6, PRODUCTCREATOR-19);
 *   PC_SMOKE_SHOT_DIR=<folder> keeps the screenshots of the folded and of the open page
 *
 * The app is run with PC_SMOKE_TEST on a copy of this repository (`git clone --local`) and a temporary app data
 * folder; nothing of the repository or of the real app data is touched. It needs a build (`pnpm desktop:build`);
 * PC_SMOKE_APP_DIR=<folder with package.json and out/> runs another build. Exit code 0: every check passed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(desktopDir, '../..');
const appDir = resolve(process.env.PC_SMOKE_APP_DIR || desktopDir);
const check = process.argv[2];
const CHECKS = ['navigation', 'diagram', 'doc', 'restore', 'reset', 'stale', 'change-diff'];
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

function run(name, env) {
  const electron = require(join(appDir, 'node_modules/electron'));
  const result = spawnSync(electron, [appDir, '--project', project], {
    env: { ...process.env, PC_SMOKE_TEST: '1', PC_USER_DATA_DIR: userData, PC_SMOKE_EVAL_WAIT: '800', ...env },
    encoding: 'utf-8',
    timeout: 120_000,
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
    const steps = [...workflow.steps].reverse();
    const stages = stream.stages.map((st, i) => (i === 0 ? { ...st, name: 'Planned (nested)', exit_events: [...st.exit_events, 'smoke.nested.event'], performed_by: ['ai_agent', 'product_owner'] } : st));
    const entries = [
      { kind: 'feature', id: feature.id, op: 'upsert', data: { ...feature, description: LONG, acceptance: feature.acceptance.map((a, i) => (i === 0 ? { ...a, verify: 'pnpm SMOKE-VERIFY-CHANGED' } : a)) } },
      { kind: 'workflow', id: workflow.workflow, op: 'upsert', data: { ...workflow, steps } },
      { kind: 'stream', id: stream.stream, op: 'upsert', data: { ...stream, stages } },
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
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(`smoke-screens ${check}: all checks passed`);
