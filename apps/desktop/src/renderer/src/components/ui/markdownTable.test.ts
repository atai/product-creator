import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { breakable } from './breakable';
import SpecText from './SpecText';

const html = (text: string) => renderToStaticMarkup(createElement(SpecText, { text }));

describe('Markdown tables (PRODUCTCREATOR-80)', () => {
  it('a table of SpecText is in a box that scrolls, and an id in a cell may wrap between its parts', () => {
    const out = html('- item\n\n| Entry | Field |\n| --- | --- |\n| `news.news_signal.ingest` | decisions[3].decision |');
    expect(out).toMatch(/<div class="pc-md-table[^"]*"[^>]*><table/);
    expect(out).toContain('news.<wbr/>news_<wbr/>signal.<wbr/>ingest');
    expect(out).toContain('decisions[3].<wbr/>decision');
  });

  it('a code block stays as it is', () => {
    expect(html('- item\n\n```\na.b_c\n```')).toContain('a.b_c\n');
  });

  it('text without ids gets no break, nor the end of a sentence', () => {
    expect(renderToStaticMarkup(createElement('p', null, breakable('A plain sentence. Another one.')))).toBe('<p>A plain sentence. Another one.</p>');
  });
});
