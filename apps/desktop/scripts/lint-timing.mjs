#!/usr/bin/env node
/**
 * Time of the comparison with the code (PRODUCTCREATOR-66, validation.code_links.compare A6, R8):
 *
 *   node apps/desktop/scripts/lint-timing.mjs
 *
 * On a copy of this repository (`git clone --local`; nothing of the repository is touched) it runs
 * `product-creator lint .` of the build (apps/desktop/out, so `pnpm desktop:build` first) twice: with the features as they are, and with
 * every feature that can be in auto set to auto (a feature that links_check_unavailable reports is left in agent).
 * The packages of the copy resolve their imports of each other inside the copy (node_modules/@pc of packages/mcp and
 * apps/desktop link to the packages of the copy); the script fails when an import of @pc/core from packages/mcp resolves outside it.
 * The times are printed side by side; the difference must be at most 3 s. Each case runs RUNS times and its median counts.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT_MS = 3000;
const RUNS = 3;
const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(desktopDir, '../..');
const cli = join(desktopDir, 'out/main/cli.js');
if (!existsSync(cli)) {
  console.error(`No build: ${cli} is missing. Run pnpm desktop:build`);
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), 'pc-lint-timing-'));
const copy = join(work, 'repo');
try {
  execFileSync('git', ['clone', '-q', '--local', repoDir, copy]);

  // the workspace links of the copy point into the copy, never to the repository it was cloned from
  const workspace = { core: 'packages/core', mcp: 'packages/mcp', 'design-system': 'design-system' };
  for (const holder of ['packages/mcp', 'apps/desktop']) {
    const scope = join(copy, holder, 'node_modules/@pc');
    mkdirSync(scope, { recursive: true });
    for (const [name, target] of Object.entries(workspace)) if (existsSync(join(copy, target)) && name !== (holder === 'packages/mcp' ? 'mcp' : '')) symlinkSync(relative(scope, join(copy, target)), join(scope, name));
  }
  const inside = (file) => !relative(realpathSync(copy), realpathSync(file)).startsWith('..');
  const ts = createRequire(join(repoDir, 'packages/core/package.json'))('typescript');
  const hit = ts.resolveModuleName('@pc/core/project/model', join(copy, 'packages/mcp/src/tools.ts'), { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext }, ts.sys).resolvedModule;
  if (!hit || !inside(hit.resolvedFileName)) {
    console.error(`FAIL @pc/core imported from packages/mcp (@pc/core/project/model) resolves ${hit ? `outside the copy (${hit.resolvedFileName})` : 'nowhere'}`);
    process.exit(1);
  }
  console.log(`PASS @pc/core of packages/mcp resolves inside the copy (${relative(realpathSync(copy), realpathSync(hit.resolvedFileName))})`);

  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
  const catalog = join(copy, 'docs/product');
  const features = walk(catalog).filter((f) => f.includes('/features/') && f.endsWith('.yml'));
  const original = new Map(features.map((f) => [f, readFileSync(f, 'utf-8')]));
  const withAuto = (text) => (/^links_check:/m.test(text) ? text : text.replace(/^(lifecycle: .*)$/m, '$1\nlinks_check: auto'));

  const lint = (json = false) => {
    const started = process.hrtime.bigint();
    const result = spawnSync(process.execPath, [cli, 'lint', '.', ...(json ? ['--json', '--info'] : [])], { cwd: copy, encoding: 'utf-8', timeout: 300_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, INIT_CWD: copy } });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    return { ms, out: result.stdout, status: result.status };
  };

  // every feature with a source_file or a symbol goes to auto; the ones the check says cannot work go back to agent
  for (const [file, text] of original) if (/^source_file: |^\s+symbol: /m.test(text)) writeFileSync(file, withAuto(text));
  const first = lint(true);
  const report = JSON.parse(first.out.slice(first.out.indexOf('{')));
  const unavailable = new Set(report.issues.filter((i) => i.code === 'links_check_unavailable' && i.kind === 'feature').map((i) => i.id));
  for (const [file, text] of original) {
    const id = /^id: (.*)$/m.exec(text)?.[1]?.trim();
    if (id && unavailable.has(id)) writeFileSync(file, text);
  }
  const autoCount = [...original].filter(([file, text]) => /links_check: auto/.test(readFileSync(file, 'utf-8')) && !/links_check: auto/.test(text)).length;
  const compared = report.issues.filter((i) => /^code_(call|field)_/.test(i.code)).length;

  // the three links the comparison once reported as extra must not be reported (A9)
  const MUST_NOT_BE_EXTRA = [['catalog.problems.show', 'validation.model.validate'], ['catalog.feature.edit', 'validation.save.guard'], ['catalog.change.review', 'catalog.change.apply']];
  for (const [from, to] of MUST_NOT_BE_EXTRA) {
    const extra = report.issues.some((i) => i.code === 'code_call_extra' && i.id === from && i.message.includes(` ${to},`));
    if (extra) {
      console.error(`FAIL code_call_extra of ${from} -> ${to}`);
      process.exitCode = 1;
    } else console.log(`PASS no code_call_extra of ${from} -> ${to}`);
  }

  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const timeAll = (setup) => {
    setup();
    return median(Array.from({ length: RUNS }, () => lint().ms));
  };
  const keep = new Map(features.map((f) => [f, readFileSync(f, 'utf-8')]));
  const without = timeAll(() => keep.forEach((text, f) => writeFileSync(f, original.get(f))));
  const auto = timeAll(() => keep.forEach((text, f) => writeFileSync(f, text)));

  const diff = auto - without;
  console.log(`features in auto: ${autoCount} (comparison problems found: ${compared}, left in agent: ${unavailable.size})`);
  console.log(`lint .   without auto: ${(without / 1000).toFixed(2)} s   with auto: ${(auto / 1000).toFixed(2)} s   difference: ${(diff / 1000).toFixed(2)} s (limit ${LIMIT_MS / 1000} s)`);
  if (autoCount === 0) {
    console.error('FAIL no feature could be set to auto');
    process.exitCode = 1;
  } else if (diff > LIMIT_MS) {
    console.error('FAIL the comparison with the code adds more than the limit');
    process.exitCode = 1;
  } else console.log('PASS');
} finally {
  rmSync(work, { recursive: true, force: true });
}
