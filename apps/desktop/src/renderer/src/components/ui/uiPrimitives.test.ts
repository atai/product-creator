import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const DIR = path.resolve(__dirname);
const FILES = ['SpecText.tsx', 'SectionCard.tsx', 'ItemRow.tsx', 'IdBadge.tsx', 'VerifyChip.tsx', 'MetaRail.tsx', 'ReviewBar.tsx'];
const EXPORTS = ['SpecText', 'SectionCard', 'ItemRow', 'IdBadge', 'VerifyChip', 'MetaRail', 'ReviewBar'];

describe('ui primitives', () => {
  it('exports SpecText, SectionCard, ItemRow, IdBadge, VerifyChip, MetaRail and ReviewBar', () => {
    const barrel = fs.readFileSync(path.join(DIR, 'index.ts'), 'utf8');
    for (const name of EXPORTS) {
      expect(barrel).toContain(name);
      expect(fs.existsSync(path.join(DIR, `${name}.tsx`))).toBe(true);
    }
  });

  it('class strings have no raw gray-/blue-/red- palette utilities and no !important', () => {
    const fromSource = FILES.flatMap((file) => {
      const source = fs.readFileSync(path.join(DIR, file), 'utf8');
      return [...source.matchAll(/['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
    });
    const snapshot = fromSource.join('\n');
    expect(snapshot).not.toMatch(/\b(?:gray|blue|red)-/);
    expect(snapshot).not.toMatch(/!important/);
    expect(snapshot.split('\n').some((line) => /(?:^|\s)!/.test(line))).toBe(false);
  });
});
