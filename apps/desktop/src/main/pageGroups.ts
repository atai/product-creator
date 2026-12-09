/**
 * One PDF per page size (PRODUCTCREATOR-69, spec.document.export R8): the pages of the whole document are grouped by their size, every group
 * becomes a file that keeps the numbers of the whole document. Free of Electron: pure functions on the sizes read from the PDF.
 */
const SIZES: [string, number, number][] = [
  ['A4', 210, 297],
  ['A3', 297, 420],
  ['A2', 420, 594],
  ['A1', 594, 841],
  ['A0', 841, 1189],
  ['Letter', 215.9, 279.4],
  ['Tabloid', 279.4, 431.8],
  ['ANSI C', 431.8, 558.8],
  ['ANSI D', 558.8, 863.6],
];

export interface PageSize {
  /** A4, A3, Letter, ...; `210x297` for a size that has no name */
  name: string;
  orientation: 'landscape' | 'portrait';
}

/** The name of a page size from its width and height in mm (a tolerance of 1.5 mm) */
export function pageSizeOf(widthMm: number, heightMm: number): PageSize {
  const [a, b] = [Math.min(widthMm, heightMm), Math.max(widthMm, heightMm)];
  const orientation = widthMm > heightMm ? 'landscape' : 'portrait';
  const hit = SIZES.find(([, w, h]) => Math.abs(a - w) < 1.5 && Math.abs(b - h) < 1.5);
  return { name: hit ? hit[0] : `${Math.round(a)}x${Math.round(b)}`, orientation };
}

export interface PageGroup extends PageSize {
  /** Page numbers of the whole document (from 1), in order */
  pages: number[];
}

/** The pages grouped by size and orientation, in the order in which the sizes first appear */
export function groupPages(sizes: { widthMm: number; heightMm: number }[]): PageGroup[] {
  const groups = new Map<string, PageGroup>();
  sizes.forEach((s, i) => {
    const size = pageSizeOf(s.widthMm, s.heightMm);
    const key = `${size.name} ${size.orientation}`;
    const group = groups.get(key) ?? { ...size, pages: [] };
    group.pages.push(i + 1);
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** The ranges of printToPDF: `[1,2,3,7]` is `1-3,7` */
export function rangesOf(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(j > i ? `${pages[i]}-${pages[j]}` : String(pages[i]));
    i = j + 1;
  }
  return out.join(',');
}

/**
 * What goes into the name of each file: the size (A2); when the same size is on landscape and on portrait pages the orientation is added
 * (A2-landscape), so that two files never have one name.
 */
export function sizeLabels(groups: PageSize[]): string[] {
  return groups.map((g) => (groups.filter((o) => o.name === g.name).length > 1 ? `${g.name}-${g.orientation}` : g.name).replace(/\s+/g, '-'));
}

/** `Doc-en.pdf` with `A2` is `Doc-en-A2.pdf`; `Doc-en-draft.pdf` is `Doc-en-A2-draft.pdf` (the mark of a draft stays last) */
export function sizedPath(target: string, label: string): string {
  const m = /^(.*?)((?:-draft)?)(\.[^./\\]*)?$/.exec(target) as RegExpExecArray;
  return `${m[1]}-${label}${m[2]}${m[3] ?? ''}`;
}
