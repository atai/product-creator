import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

describe('htmlExport', () => {
  it('screen CSS scrolls body, sheets and text main so tables do not spill (PRODUCTCREATOR-80)', () => {
    const src = readFileSync(join(here, 'htmlExport.ts'), 'utf8');
    expect(src).toMatch(/body\{[^}]*overflow-x:auto/);
    expect(src).toMatch(/section\.sheet\{overflow-x:auto\}/);
    expect(src).toMatch(/main\.text\{overflow-x:auto\}/);
    expect(src).toMatch(/table\{max-width:100%\}/);
  });
});
