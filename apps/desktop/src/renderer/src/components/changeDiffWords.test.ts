import { describe, expect, it } from 'vitest';
import { diffWords } from './changeDiffWords';

describe('changeDiffWords', () => {
  it('covers insert, delete and replace', () => {
    const inserted = diffWords('alpha beta', 'alpha gamma beta');
    expect(inserted.some((op) => op.kind === 'insert' && op.text.includes('gamma'))).toBe(true);
    expect(inserted.filter((op) => op.kind === 'equal').map((op) => op.text).join('')).toContain('alpha');

    const deleted = diffWords('alpha beta gamma', 'alpha gamma');
    expect(deleted.some((op) => op.kind === 'delete' && op.text.includes('beta'))).toBe(true);

    const replaced = diffWords('the old value', 'the new value');
    expect(replaced.some((op) => op.kind === 'delete' && op.text.includes('old'))).toBe(true);
    expect(replaced.some((op) => op.kind === 'insert' && op.text.includes('new'))).toBe(true);
    expect(replaced.some((op) => op.kind === 'equal' && op.text.includes('value'))).toBe(true);
  });
});
