/**
 * What the layout finds out once the pages are in the window, which is as wide as the text of a page (spec.document.layout R8, R9):
 * a table whose words cannot all fit is `tight` (its words may break anywhere); words that break in the other tables; boxes whose
 * border reaches the edge of the printed area; the tables with their place.
 */
export interface LayoutFindings {
  /** Tables whose words cannot all fit: nothing overflows, words break anywhere */
  tight: string[];
  /** Words broken in a table that has room for them */
  brokenWords: string[];
  /** Boxes and tables whose border is closer than 1 px to the edge of the printed area */
  cutBorders: string[];
  /** Tables in the order of the document */
  tables: { header: string; heading: string; wide: boolean; widthMm: number; columns: number; rows: number; tight: boolean; wordsPerLine: number }[];
  /** Headings and lines (labels, status, tickets) that must stay with what follows, in the order of the document */
  keeps: { role: 'heading' | 'lead'; text: string }[];
  /** How many blocks of the document ask to stay with the next one (from the blocks, not from what the layout did with them) */
  keepsWanted: number;
  /** Marks of the watermark: where they are in the window, in mm from the top left of their page area, and the word's size */
  marks: { kind: 'pages' | 'sheet'; areaMm: [number, number]; fontMm: number; word: string }[];
}

/** What the print window reports when its pages are ready (PRODUCTCREATOR-19) */
export interface PrintReady {
  issues: { code: string; severity: 'blocker' | 'warning'; target?: string; message: string }[];
  sheets: { sheet: string; count: number }[];
  anchors: string[];
  /** Parts after every split, with the sheet each is on */
  parts: { number: number; key: string; title: string; sheet?: string; orientation?: string; textPt?: number; inline?: boolean; part?: { index: number; total: number } }[];
  accent: { color: string; darkened: boolean };
  /** What the layout found in its own pages (absent when the layout failed) */
  findings?: LayoutFindings;
}
