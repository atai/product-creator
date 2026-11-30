import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateSpec } from '../src/spec/index';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import { readBaseline } from './fixtures/baseline';

let root: string;
beforeEach(() => {
  root = makeRoot();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('Markdown of the spec stays as it was (spec.document.compose A2)', () => {
  const baseline = readBaseline();
  it.each(['en/spec.md', 'ru/spec.md'])('%s is byte-identical to the stored output of the renderer before the change', (file) => {
    const { files } = generateSpec(fixtureProject(root), fixtureModel());
    expect(files[file]).toBe(baseline[file]);
  });
  it('the baseline fixture has every kind of entry', () => {
    const md = baseline['en/spec.md'];
    for (const part of ['## 7. Drafts', '## 5. Streams', '### External systems', '**Not ready:**', '## 6. Changes', '### SHOP-9: Receipts', '## 8. Problems']) expect(md).toContain(part);
  });
});
