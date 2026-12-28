import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatSpecText, type SpecSpan } from './formatSpecText';
import { codeText, markdownTableComponents } from './markdownTable';

const MARKDOWN = { ...markdownTableComponents, code: codeText };

export const SPEC_TEXT_CLASS = 'pc-prose text-fg-2';

function Span({ span }: { span: SpecSpan }) {
  if (span.kind === 'bold') return <strong>{span.text}</strong>;
  if (span.kind === 'code') return <code className="pc-chip">{span.text}</code>;
  if (span.kind === 'id' || span.kind === 'ticket' || span.kind === 'feature') return <span className="pc-chip-id">{span.text}</span>;
  return <>{span.text}</>;
}

/** Agent-written catalog text: paragraphs, bold lead-in and chips, or Markdown when the source uses it */
export default function SpecText({ text, className = '' }: { text: string; className?: string }) {
  const formatted = formatSpecText(text);
  if (!text) return null;
  if (formatted.markdown) {
    return (
      <div className={`${SPEC_TEXT_CLASS} ${className}`} data-testid="spec-text" data-markdown="true">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>
          {text}
        </ReactMarkdown>
      </div>
    );
  }
  return (
    <div className={`${SPEC_TEXT_CLASS} ${className}`} data-testid="spec-text" data-markdown="false">
      {formatted.paragraphs.map((p, i) => (
        <p key={i}>
          {p.spans.map((span, j) => (
            <Span key={j} span={span} />
          ))}
        </p>
      ))}
    </div>
  );
}
