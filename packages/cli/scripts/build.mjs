// Bundles the CLI of the desktop app, @pc/core and @pc/mcp/skill into dist/product-creator.mjs (PRODUCTCREATOR-68).
// Packages from npm stay external and are the dependencies of the package; their versions come from the
// package.json of the workspace package that declares them, so there is one source.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(root, '../..');
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));

rmSync(resolve(root, 'dist'), { recursive: true, force: true });
mkdirSync(resolve(root, 'dist'), { recursive: true });

const result = await build({
  entryPoints: [resolve(root, 'src/main.ts')],
  outfile: resolve(root, 'dist/product-creator.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  alias: { '@pc/core': resolve(repo, 'packages/core/src'), '@pc/mcp': resolve(repo, 'packages/mcp/src') },
  metafile: true,
  logLevel: 'warning',
});

// external imports of the bundle → dependencies with the versions of the workspace packages
const declared = {};
for (const f of ['packages/core/package.json', 'packages/mcp/package.json', 'apps/desktop/package.json']) {
  const p = readJson(resolve(repo, f));
  for (const [name, range] of Object.entries(p.dependencies ?? {})) declared[name] ??= range;
}
const used = new Set();
for (const out of Object.values(result.metafile.outputs)) {
  for (const imp of out.imports) {
    if (!imp.external || imp.path.startsWith('node:')) continue;
    const parts = imp.path.split('/');
    used.add(imp.path.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
}
const builtins = new Set((await import('node:module')).builtinModules);
const dependencies = {};
for (const name of [...used].filter((n) => !builtins.has(n)).sort()) {
  if (!declared[name]) throw new Error(`The bundle imports ${name}, which no workspace package declares`);
  dependencies[name] = declared[name];
}
const file = resolve(root, 'package.json');
const pkg = readJson(file);
if (JSON.stringify(pkg.dependencies) !== JSON.stringify(dependencies)) {
  pkg.dependencies = dependencies;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`package.json: dependencies updated (${Object.keys(dependencies).join(', ')})`);
}
copyFileSync(resolve(repo, 'README.md'), resolve(root, 'README.md'));
console.log(`dist/product-creator.mjs built; dependencies: ${Object.keys(dependencies).join(', ') || 'none'}`);
