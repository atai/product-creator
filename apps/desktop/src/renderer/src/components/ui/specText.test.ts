import { describe, expect, it } from 'vitest';
import { formatSpecText } from './formatSpecText';

describe('formatSpecText', () => {
  it('turns a plain sentence with `code` and R9 into a bold lead-in plus chips', () => {
    const formatted = formatSpecText('Lay out a document for print with `layout.ts` and R9.');
    expect(formatted.markdown).toBe(false);
    expect(formatted.paragraphs).toHaveLength(1);
    const kinds = formatted.paragraphs[0].spans.map((s) => s.kind);
    expect(kinds).toContain('bold');
    expect(formatted.paragraphs[0].spans.some((s) => s.kind === 'code' && s.text === 'layout.ts')).toBe(true);
    expect(formatted.paragraphs[0].spans.some((s) => s.kind === 'id' && s.text === 'R9')).toBe(true);
    expect(formatted.paragraphs[0].spans[0].kind).toBe('bold');
  });

  it('leaves a Markdown list as Markdown', () => {
    const formatted = formatSpecText('- first item\n- second item');
    expect(formatted.markdown).toBe(true);
    expect(formatted.paragraphs).toEqual([]);
    expect(formatted.source).toBe('- first item\n- second item');
  });
});
