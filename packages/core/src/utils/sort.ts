/**
 * The sort order of everything that is written to files or compared (PRODUCTCREATOR-38): always English, whatever the
 * system language. `localeCompare` without a locale follows the system and gave different spec files per computer.
 */
const collator = new Intl.Collator('en');
export const compareEn = (a: string, b: string): number => collator.compare(a, b);
