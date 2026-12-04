/** Page size name of a PDF page from its size in millimetres, e.g. `A4 landscape` (a size that is not a standard one: `210x300`) */
const SIZES: Record<string, [number, number]> = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], Letter: [215.9, 279.4], Tabloid: [279.4, 431.8], 'ANSI C': [431.8, 558.8], 'ANSI D': [558.8, 863.6] };

export function sizeName(widthMm: number, heightMm: number): string {
  const [a, b] = [Math.min(widthMm, heightMm), Math.max(widthMm, heightMm)];
  for (const [name, [w, h]] of Object.entries(SIZES)) if (Math.abs(a - w) < 1.5 && Math.abs(b - h) < 1.5) return `${name} ${widthMm > heightMm ? 'landscape' : 'portrait'}`;
  return `${Math.round(widthMm)}x${Math.round(heightMm)}`;
}
