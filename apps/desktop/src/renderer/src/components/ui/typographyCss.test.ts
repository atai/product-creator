import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const desktopDir = path.resolve(__dirname, '../../../../..');
const repoDir = path.resolve(desktopDir, '../..');

describe('typographyCss', () => {
  it('typography.css defines .pc-prose with max-width ~72ch and line-height ~1.6; package exports include typography; USAGE.md names typography.css', () => {
    const css = fs.readFileSync(path.join(repoDir, 'design-system/typography.css'), 'utf8');
    expect(css).toMatch(/\.pc-prose\s*\{/);
    expect(css).toMatch(/max-width:\s*72ch/);
    expect(css).toMatch(/line-height:\s*1\.6/);
    const pkg = JSON.parse(fs.readFileSync(path.join(repoDir, 'design-system/package.json'), 'utf8')) as { exports: Record<string, string> };
    expect(pkg.exports['./typography'] ?? pkg.exports['./typography.css']).toBeTruthy();
    expect(Object.keys(pkg.exports).some((k) => k.includes('typography'))).toBe(true);
    const usage = fs.readFileSync(path.join(repoDir, 'design-system/USAGE.md'), 'utf8');
    expect(usage).toContain('typography.css');
  });
});
