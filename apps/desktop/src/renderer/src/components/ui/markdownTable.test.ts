import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const desktopDir = path.resolve(__dirname, '../../../../..');

describe('markdownTable', () => {
  it('shared markdown table module wraps tables in overflow-x-auto and wraps cell/code text (PRODUCTCREATOR-80)', () => {
    const src = fs.readFileSync(path.join(desktopDir, 'src/renderer/src/components/ui/markdownTable.tsx'), 'utf8');
    expect(src).toMatch(/overflow-x-auto/);
    expect(src).toMatch(/data-testid="md-table"/);
    expect(src).toMatch(/overflow-wrap:anywhere/);
    expect(src).toMatch(/table:/);
    expect(src).toMatch(/th:/);
    expect(src).toMatch(/td:/);
  });

  it('doc.tsx and SpecText.tsx use the shared markdown table components', () => {
    const doc = fs.readFileSync(path.join(desktopDir, 'src/renderer/src/pages/doc.tsx'), 'utf8');
    const spec = fs.readFileSync(path.join(desktopDir, 'src/renderer/src/components/ui/SpecText.tsx'), 'utf8');
    expect(doc).toMatch(/markdownTableComponents/);
    expect(spec).toMatch(/markdownTableComponents/);
    expect(spec).toMatch(/components=\{markdownTableComponents\}/);
  });
});
