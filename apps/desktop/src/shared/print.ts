/** What the print window reports when its pages are ready (PRODUCTCREATOR-19) */
export interface PrintReady {
  issues: { code: string; severity: 'blocker' | 'warning'; target?: string; message: string }[];
  sheets: { sheet: string; count: number }[];
  anchors: string[];
  /** Parts after every split, with the sheet each is on */
  parts: { number: number; key: string; title: string; sheet?: string; orientation?: string; textPt?: number; inline?: boolean }[];
  accent: { color: string; darkened: boolean };
}
