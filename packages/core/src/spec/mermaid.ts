/**
 * Diagrams of the spec as Mermaid (PRODUCTCREATOR-51, spec.diagram.render, decision D1): a ```mermaid block
 * in the Markdown, drawn by GitHub and the Doc page, readable as text. Node ids are short and stable (n1, n2, …
 * in the order of the diagram, which is sorted), labels are the names in the language of the spec.
 */
import type { Diagram, DiagramEdge, DiagramNode } from '../diagram/build';

/** Text inside a Mermaid label: quotes and markup characters as entities */
export function mermaidText(text: string): string {
  return text.replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/\s*\n\s*/g, ' ');
}

const SHAPES: Record<DiagramNode['kind'], [string, string]> = {
  feature: ['("', '")'],
  workflow: ['[["', '"]]'],
  system: ['{{"', '"}}'],
  service: ['[/"', '"/]'],
  stage: ['["', '"]'],
  object: ['[("', '")]'],
  hub: ['[("', '")]'],
  event: ['>"', '"]'],
};

function nodeLabel(n: DiagramNode): string {
  if (n.kind === 'hub') return `${n.label} (${n.count ?? 0})`;
  if (n.kind === 'stage') return `${n.ref} ${n.label}`;
  return n.label;
}

function arrow(e: DiagramEdge): string {
  const label = e.label ? `|"${mermaidText(e.label)}"|` : '';
  if (e.kind === 'read') return `-.->${label}`;
  if (e.kind === 'write') return `==>${label}`;
  if (e.kind === 'work') return `-.-${label}`;
  return `-->${label}`;
}

/**
 * Mermaid flowchart of a diagram; stages are grouped into a subgraph per stream (in stage order).
 * `streamNames` labels those subgraphs. Returns the fenced block, or null when there is nothing to draw.
 */
export function renderMermaid(diagram: Diagram, streamNames: Map<string, string> = new Map()): string | null {
  if (!diagram.nodes.length) return null;
  const ids = new Map(diagram.nodes.map((n, i) => [n.id, `n${i + 1}`]));
  const line = (n: DiagramNode) => {
    const [open, close] = SHAPES[n.kind];
    return `${ids.get(n.id)}${open}${mermaidText(nodeLabel(n))}${close}`;
  };
  const out = ['```mermaid', 'flowchart TB'];
  const stages = diagram.nodes.filter((n) => n.kind === 'stage');
  const streams = [...new Set(stages.map((n) => n.stream ?? ''))].sort();
  streams.forEach((stream, i) => {
    out.push(`  subgraph s${i + 1}["${mermaidText(streamNames.get(stream) ?? stream)}"]`, '    direction LR');
    for (const n of stages.filter((x) => x.stream === stream).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) out.push(`    ${line(n)}`);
    out.push('  end');
  });
  for (const n of diagram.nodes) if (n.kind !== 'stage') out.push(`  ${line(n)}`);
  for (const e of diagram.edges) {
    const s = ids.get(e.source);
    const t = ids.get(e.target);
    if (s && t) out.push(`  ${s} ${arrow(e)} ${t}`);
  }
  // drafts are dashed, entries with problems and dangling events are marked
  const draft = diagram.nodes.filter((n) => n.lifecycle === 'draft').map((n) => ids.get(n.id));
  const problem = diagram.nodes.filter((n) => n.dangling || n.issues.some((i) => i.severity !== 'info')).map((n) => ids.get(n.id));
  if (draft.length) out.push('  classDef draft stroke-dasharray: 4 3', `  class ${draft.join(',')} draft`);
  if (problem.length) out.push('  classDef problem stroke:#c62828,stroke-width:2px', `  class ${problem.join(',')} problem`);
  out.push('```');
  return out.join('\n');
}
