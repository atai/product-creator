import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

/** File of documents, parties and brands, next to product-creator.yml (spec.document.configure R1) */
export const DOCUMENTS_FILE = 'product-creator.documents.yml';

/** The documents of the file as plain data, without checks; [] when the file is missing or cannot be read */
export function rawDocuments(root: string): { id: string; scope?: string; parties?: { party?: string }[]; brand?: string }[] {
  try {
    const parsed = yaml.load(fs.readFileSync(path.join(root, DOCUMENTS_FILE), 'utf8')) as { documents?: unknown } | null;
    return Array.isArray(parsed?.documents) ? (parsed?.documents as { id: string }[]).filter((d) => d && typeof d === 'object' && typeof d.id === 'string') : [];
  } catch {
    return [];
  }
}

/** A scope a document uses cannot be deleted; the message names the documents (spec.scope.select R7) */
export function assertScopeUnused(root: string, scopeId: string): void {
  const using = rawDocuments(root).filter((d) => d.scope === scopeId).map((d) => d.id);
  if (using.length) throw new Error(`Scope "${scopeId}" is used by the document(s) ${using.join(', ')}: change them first`);
}
