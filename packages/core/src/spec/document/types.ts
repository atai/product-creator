import type { Diagram } from '../../diagram/build';

/**
 * The universal blocks of a document (PRODUCTCREATOR-19, spec.document.compose): what a block says and how it may be
 * placed, never HTML, colours or page coordinates. The Markdown spec and the print layout are two renderers of one list.
 * Text of a block is inline Markdown (bold, italic, code, links) without HTML; renderers show everything else as text.
 */
export const BLOCK_TYPES = ['cover', 'parties', 'control', 'contents', 'heading', 'text', 'meta', 'items', 'table', 'diagram', 'screen', 'callout', 'signatures'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export type Placement = 'flow' | 'wide' | 'auto';

export interface Keep {
  /** Never split between pages or columns */
  whole?: boolean;
  /** Keep with the next block (a heading, a label, a line under a heading); the layout keeps the start of what follows with it */
  withNext?: boolean;
  /** Keep the last paragraph, list item or table row before it with it (signatures); a longer block before it is split as usual */
  withPrevious?: boolean;
}

export interface PartyView {
  role: 'customer' | 'contractor' | 'other';
  /** Role as it is printed: the own label of the document or the standard name of the role */
  roleLabel: string;
  name: string;
  shortName?: string;
  details: { label: string; value: string }[];
  logo?: string;
  signatory?: { name: string; position?: string; basis?: string };
  /** An empty marked place (contract without a customer or contractor) */
  missing?: boolean;
}

export interface ScreenView {
  id: string;
  title: string;
  file: string;
  exists: boolean;
}

/** Data of the blocks by type */
export interface ContentOf {
  cover: { title: string; subtitle?: string; scope?: string; profile: string; number?: string; version?: string; date?: string; basis?: string; draft: boolean };
  parties: { parties: PartyView[]; heading: string };
  control: { heading: string; rows: { label: string; value: string }[]; revisions: { version: string; date?: string; summary?: string }[]; revisionLabels: { version: string; date: string; summary: string } };
  /** `number` is the number of the heading the line leads to; a heading without a number has none */
  contents: { heading: string; items: { text: string; anchor?: string; level: number; number?: string }[] };
  heading: { level: number; text: string };
  text: { text: string };
  meta: { parts: string[] };
  items: { ordered?: boolean; items: string[]; /** Stable anchors of the items (featureId#R1), parallel to items */ anchors?: string[]; /** The Markdown spec marks the items with their anchors (the print layout always does) */ anchorsInMarkdown?: true };
  table: { header: string[]; rows: string[][] };
  diagram: { diagram: Diagram; streamNames?: Record<string, string>; title?: string; legend?: string };
  screen: { screen: ScreenView; caption: string; missingText: string };
  callout: { title?: string; lines: string[]; items?: string[] };
  signatures: { heading: string; places: { party: PartyView; labels: { position: string; name: string; basis: string; signature: string; date: string; stamp: string } }[] };
}

export type Block = { [T in BlockType]: { type: T; placement: Placement; anchor?: string; keep?: Keep; content: ContentOf[T] } }[BlockType];

/** A document: its blocks and the facts the layout and the check need */
export interface ComposedDocument {
  id?: string;
  profile: string;
  language: string;
  title: string;
  blocks: Block[];
  /** Content fingerprint: same content and settings, same value */
  fingerprint: string;
}
