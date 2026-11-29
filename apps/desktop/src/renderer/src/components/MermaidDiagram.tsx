import { useEffect, useId, useState } from 'react';
import { t } from '@/i18n';

/**
 * A ```mermaid block of the spec drawn as SVG (PRODUCTCREATOR-51, spec.diagram.render R5). mermaid is loaded on
 * first use; `securityLevel: strict` keeps labels as text (no HTML, no click handlers). A diagram that does not
 * parse is shown as its source with the error, so a broken diagram is visible, not hidden.
 */
let loaded: Promise<typeof import('mermaid').default> | null = null;
function mermaid() {
  loaded ??= import('mermaid').then(({ default: m }) => {
    m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', flowchart: { htmlLabels: false, useMaxWidth: false } });
    return m;
  });
  return loaded;
}

export default function MermaidDiagram({ source }: { source: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    mermaid()
      .then((m) => m.render(id, source))
      .then(({ svg: drawn }) => alive && (setSvg(drawn), setError(null)))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [id, source]);
  if (error)
    return (
      <div className="my-3 rounded border border-danger-border bg-danger-soft p-2 text-sm text-danger-fg">
        <div className="font-medium">{t('doc.diagramError')}</div>
        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-xs">{error}</pre>
        <pre className="mt-1 overflow-x-auto font-mono text-xs text-fg-2">{source}</pre>
      </div>
    );
  if (!svg) return <div className="my-3 text-sm text-meta">{t('doc.diagramLoading')}</div>;
  // the SVG comes from mermaid with securityLevel strict (sanitized), generated from the spec text
  return <div className="my-3 overflow-x-auto rounded border border-border bg-surface p-2" dangerouslySetInnerHTML={{ __html: svg }} />;
}
