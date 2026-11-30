import { BLOCK_TYPES, type Block } from './types';

/**
 * Shape of a block (document.block): the type, the placement and the content of that type. A block never carries HTML,
 * colours or page coordinates; this check is what "matches the schema" means.
 */
const FORBIDDEN_KEYS = new Set(['html', 'style', 'color', 'colour', 'x', 'y', 'top', 'left', 'width', 'height', 'page']);
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const REQUIRED: Record<(typeof BLOCK_TYPES)[number], string[]> = {
  cover: ['title', 'profile', 'draft'],
  parties: ['parties', 'heading'],
  control: ['heading', 'rows', 'revisions'],
  contents: ['heading', 'items'],
  heading: ['level', 'text'],
  text: ['text'],
  meta: ['parts'],
  items: ['items'],
  table: ['header', 'rows'],
  diagram: [],
  screen: ['screen', 'caption'],
  callout: ['lines'],
  signatures: ['heading', 'places'],
};

/** Problems of a block; empty when it matches */
export function blockProblems(block: unknown): string[] {
  const out: string[] = [];
  if (!isRec(block)) return ['a block is an object'];
  if (!(BLOCK_TYPES as readonly string[]).includes(String(block.type))) return [`unknown type ${String(block.type)}`];
  if (!['flow', 'wide', 'auto'].includes(String(block.placement))) out.push('placement must be flow, wide or auto');
  if (block.anchor !== undefined && typeof block.anchor !== 'string') out.push('anchor must be a string');
  if (!isRec(block.content)) return [...out, 'content is required'];
  for (const key of REQUIRED[block.type as keyof typeof REQUIRED]) if (block.content[key] === undefined) out.push(`content.${key} is required`);
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (isRec(value)) for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) out.push(`${path}.${k}: a block holds data, not ${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(block.content, 'content');
  return out;
}

export const blocksProblems = (blocks: Block[]): string[] => blocks.flatMap((b, i) => blockProblems(b).map((p) => `block ${i} (${b.type}): ${p}`));
