import { renderMermaid } from '../mermaid';
import { markdownOf } from './escape';
import type { Block } from './types';

/**
 * Markdown renderer of the blocks (spec.document.compose R2): the spec for people. One block is one unit, units are
 * separated by a blank line. The output of the spec before the blocks existed stays byte-identical.
 */
export function blockMarkdown(block: Block): string[] {
  return unitOf(block).map(markdownOf);
}

function unitOf(block: Block): string[] {
  switch (block.type) {
    case 'heading':
      return [`${'#'.repeat(block.content.level)} ${block.content.text}`];
    case 'text':
      return [block.content.text];
    case 'meta':
      return [block.content.parts.join(' · ')];
    case 'items':
      return block.content.items.map((item, i) => {
        // an item that something refers to carries its anchor (PRODUCTCREATOR-41)
        const anchor = block.content.anchorsInMarkdown ? block.content.anchors?.[i] : undefined;
        const text = anchor ? `<a id="${anchor.replace(/"/g, '&quot;')}"></a>${item}` : item;
        return block.content.ordered ? `${i + 1}. ${text}` : `- ${text}`;
      });
    case 'table':
      return [`| ${block.content.header.join(' | ')} |`, `| ${block.content.header.map(() => '---').join(' | ')} |`, ...block.content.rows.map((r) => `| ${r.join(' | ')} |`)];
    case 'callout':
      return [...(block.content.title ? [`> **${block.content.title}:**`] : []), ...block.content.lines.map((l) => `> ${l}`), ...(block.content.items ?? []).map((i) => `> - ${i}`)];
    case 'screen': {
      const { screen, caption, missingText } = block.content;
      return [screen.exists ? `![${caption}](${screen.file})` : `> *${caption}: ${missingText}*`, '', `*${caption}*`];
    }
    case 'diagram': {
      const names = block.content.streamNames ? new Map(Object.entries(block.content.streamNames)) : undefined;
      const drawn = renderMermaid(block.content.diagram, names);
      return drawn ? [drawn] : [];
    }
    case 'contents':
      return block.content.items.map((item, i) => `${i + 1}. ${item.text}`);
    // blocks of the print documents: the spec has no cover, parties, control sheet or signatures
    case 'cover':
      return [`# ${block.content.title}`];
    case 'parties':
      return [`## ${block.content.heading}`, '', ...block.content.parties.map((p) => `- **${p.roleLabel}:** ${p.name}`)];
    case 'control':
      return [`## ${block.content.heading}`, '', ...block.content.rows.map((r) => `- **${r.label}:** ${r.value}`)];
    case 'signatures':
      return [`## ${block.content.heading}`, '', ...block.content.places.map((p) => `- **${p.party.roleLabel}:** ${p.party.name}`)];
  }
}

/** The Markdown of a block list: units separated by one blank line, a final line break */
export function renderBlocksMarkdown(blocks: Block[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    const unit = blockMarkdown(block);
    if (!unit.length) continue;
    lines.push('', ...unit);
  }
  // the first unit starts the document
  return lines.slice(1).join('\n') + '\n';
}
