/** Project and component of a catalog list row (GET list APIs, PRODUCTCREATOR-93 R6) */
export type CatalogRowScope = { project?: string; component?: string };

/** Scope to pass as `app` on mutations and detail reads: row metadata wins over the header filter */
export function rowAppScope(row: CatalogRowScope, selectedApp?: string): string | undefined {
  return row.component ?? row.project ?? (selectedApp || undefined);
}

export function appendApp(url: string, app?: string): string {
  if (!app) return url;
  return `${url}${url.includes('?') ? '&' : '?'}app=${encodeURIComponent(app)}`;
}

/** Stable React key when the same id appears in several projects */
export function scopedRowKey(row: CatalogRowScope & { id: string }): string {
  return `${row.project ?? ''}:${row.component ?? ''}:${row.id}`;
}