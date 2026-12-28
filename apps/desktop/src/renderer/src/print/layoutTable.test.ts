import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

describe('print layout tables', () => {
  it('revision table values go through breakable so long ids wrap (PRODUCTCREATOR-80)', () => {
    const src = readFileSync(join(here, 'layout.ts'), 'utf8');
    expect(src).toMatch(/el\('table', 'revisions'\)/);
    expect(src).toMatch(/for \(const v of \[r\.version, r\.date \?\? '', r\.summary \?\? ''\]\) tr\.append\(el\('td', undefined, breakable\(v\)\)\)/);
  });
});
