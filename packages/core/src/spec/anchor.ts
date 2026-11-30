/**
 * GitHub-style anchor of a heading: lower case, punctuation dropped, spaces → hyphens. Pure: the human spec links
 * its headings with it and the Doc page of the app gives its headings the same ids (PRODUCTCREATOR-50).
 */
export function headingAnchor(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}
