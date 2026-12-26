/**
 * Format agent-written catalog prose for reading (app.ui.primitives R2).
 * Full Markdown is used only when Markdown syntax is present; otherwise paragraphs, a bold lead-in
 * and chips for code spans and known identifiers.
 */

export type SpecSpanKind = 'text' | 'bold' | 'code' | 'id' | 'feature' | 'ticket';

export interface SpecSpan {
  kind: SpecSpanKind;
  text: string;
}

export interface SpecParagraph {
  spans: SpecSpan[];
}

export interface SpecFormat {
  markdown: boolean;
  source: string;
  paragraphs: SpecParagraph[];
}

const MARKDOWN =
  /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))|(`{3})/;

const TOKEN =
  /`([^`]+)`|\b([A-Z][A-Z0-9]+-\d+)\b|\b([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\b|\b([RACDQ]\d+)\b/g;

/** True when the text uses Markdown syntax that should be rendered as Markdown */
export function hasMarkdownSyntax(text: string): boolean {
  return MARKDOWN.test(text);
}

function withoutCode(text: string): string {
  return text.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
}

function leadInEnd(text: string): number {
  const plain = withoutCode(text);
  const match = plain.match(/^(.{8,}?)([.;:!?]| — | – )/);
  if (match) return match[1].length;
  const sentence = plain.match(/^(.{8,}?[.!?])(\s|$)/);
  if (sentence) return sentence[1].length;
  return 0;
}

function spansOf(text: string, boldLead: boolean): SpecSpan[] {
  const spans: SpecSpan[] = [];
  const lead = boldLead ? leadInEnd(text) : 0;
  let last = 0;
  TOKEN.lastIndex = 0;
  const pushPlain = (chunk: string, from: number) => {
    if (!chunk) return;
    const boldUntil = Math.max(0, lead - from);
    if (boldUntil <= 0) spans.push({ kind: 'text', text: chunk });
    else if (boldUntil >= chunk.length) spans.push({ kind: 'bold', text: chunk });
    else {
      spans.push({ kind: 'bold', text: chunk.slice(0, boldUntil) });
      spans.push({ kind: 'text', text: chunk.slice(boldUntil) });
    }
  };
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) pushPlain(text.slice(last, at), last);
    if (m[1] !== undefined) spans.push({ kind: 'code', text: m[1] });
    else if (m[2] !== undefined) spans.push({ kind: 'ticket', text: m[2] });
    else if (m[3] !== undefined) spans.push({ kind: 'feature', text: m[3] });
    else if (m[4] !== undefined) spans.push({ kind: 'id', text: m[4] });
    last = at + m[0].length;
  }
  if (last < text.length) pushPlain(text.slice(last), last);
  return spans;
}

/** Turn a catalog text into paragraphs of spans, or mark it as Markdown to render whole */
export function formatSpecText(text: string): SpecFormat {
  const source = text ?? '';
  if (!source.trim()) return { markdown: false, source, paragraphs: [] };
  if (hasMarkdownSyntax(source)) return { markdown: true, source, paragraphs: [] };
  const paragraphs = source
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').trim())
    .filter(Boolean)
    .map((p, i) => ({ spans: spansOf(p, i === 0) }));
  return { markdown: false, source, paragraphs };
}
