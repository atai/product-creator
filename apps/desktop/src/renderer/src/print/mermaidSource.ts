import type { DiagramPart, PartNode } from '@pc/core/diagram/parts';

/**
 * Mermaid source of a diagram part (PRODUCTCREATOR-19, spec.document.layout): short stable node ids n1, n2, … in the order
 * of the part, so the print page can put the links of the part on the drawn nodes. Labels are text: quotes and markup
 * characters are entities.
 */
export const mermaidText = (text: string) => text.replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/\s*\n\s*/g, ' ');

const SHAPES: Record<PartNode['kind'], [string, string]> = {
  feature: ['("', '")'],
  object: ['[("', '")]'],
  block: ['[["', '"]]'],
  stage: ['["', '"]'],
  step: ['("', '")'],
  goal: ['{{"', '"}}'],
  context: ['["', '"]'],
};

export interface MermaidParts {
  source: string;
  /** Node id of the part by the id Mermaid draws (n1, …) */
  ids: Map<string, PartNode>;
}

export function mermaidOf(part: DiagramPart, direction: 'TB' | 'LR'): MermaidParts {
  const ids = new Map<string, PartNode>();
  const groupId = new Map<string, string>();
  const idOf = new Map<string, string>();
  part.nodes.forEach((n, i) => {
    idOf.set(n.id, `n${i + 1}`);
    ids.set(`n${i + 1}`, n);
  });
  const label = (n: PartNode): string => {
    if (n.kind === 'block') return `${n.label} (${n.count ?? 0})`;
    const base = n.dashed || n.outside ? `${n.label}${n.link && typeof n.link === 'number' ? ` → ${n.link}` : ''}${n.outside ? ' ⟂' : ''}` : n.label;
    return n.covers?.length ? `${base} [${n.covers.join(', ')}]` : n.empty ? `${base} (0)` : base;
  };
  const line = (n: PartNode) => {
    const [open, close] = SHAPES[n.kind];
    return `${idOf.get(n.id)}${open}${mermaidText(label(n))}${close}`;
  };
  const out = ['flowchart ' + direction];
  // overviews: a block per group; details: the nodes as they are
  const grouped = part.kind === 'overview_scopes' || part.kind === 'overview_goals' || part.kind === 'block';
  if (grouped) {
    const groups = [...new Set(part.nodes.map((n) => n.group ?? ''))];
    groups.forEach((g, i) => {
      groupId.set(g, `g${i + 1}`);
      out.push(`  subgraph g${i + 1}["${mermaidText(g || '—')}"]`);
      // blocks side by side hold their features one under the other, and the other way round
      out.push(`    direction ${direction === 'LR' ? 'TB' : 'LR'}`);
      for (const n of part.nodes.filter((x) => (x.group ?? '') === g)) out.push(`    ${line(n)}`);
      out.push('  end');
    });
  } else {
    for (const n of part.nodes) out.push(`  ${line(n)}`);
  }
  for (const e of part.edges) {
    const s = idOf.get(e.source) ?? idOf.get(`block:${e.source}`) ?? groupId.get(e.source);
    const t = idOf.get(e.target) ?? idOf.get(`block:${e.target}`) ?? groupId.get(e.target);
    if (!s || !t) continue;
    const l = e.label ? `|"${mermaidText(e.label)}"|` : '';
    out.push(`  ${s} ${e.kind === 'read' ? '-.->' : e.kind === 'write' ? '==>' : '-->'}${l} ${t}`);
  }
  const dashed = part.nodes.filter((n) => n.dashed || n.outside).map((n) => idOf.get(n.id));
  if (dashed.length) out.push('  classDef outer stroke-dasharray: 4 3', `  class ${dashed.join(',')} outer`);
  return { source: out.join('\n'), ids };
}
