// Checks the lint rule of PRODUCTCREATOR-66 (mcp.links.review A4): a file of packages/mcp/src that imports a storage
// module of the core must fail eslint with no-restricted-imports. The temporary file is removed at the end.
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'packages/mcp/src');
const tmp = join(src, '__restricted_import_check.ts');
const forbidden = ['@pc/core/storage', '@pc/core/catalog/save', '@pc/core/catalog/migrate', '@pc/core/change/write', '@pc/core/repository/atomic', '@pc/core/sync/syncService'];
let failed = false;
try {
  for (const module of forbidden) {
    copyFileSync(join(src, 'linkReview.ts'), tmp);
    writeFileSync(tmp, `import * as storage from '${module}';\nexport const used = storage;\n${readFileSync(tmp, 'utf8')}`);
    const run = spawnSync('pnpm', ['exec', 'eslint', '--format', 'json', tmp], { cwd: root, encoding: 'utf8', timeout: 120000 });
    let rules = [];
    try {
      rules = JSON.parse(run.stdout)[0].messages.map((m) => m.ruleId);
    } catch {
      console.error(`${module}: eslint gave no result\n${run.stdout}${run.stderr}`);
    }
    const ok = rules.includes('no-restricted-imports');
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${module}: ${ok ? 'no-restricted-imports' : `not reported (${rules.join(', ') || 'no messages'})`}`);
    if (!ok) failed = true;
  }
} finally {
  rmSync(tmp, { force: true });
}
process.exit(failed ? 1 : 0);
