import type { Issue } from '@/components/ValidationIssues';
import type { ChangeRow } from '@/components/PendingChanges';
import type { SizeReport } from '@pc/core/spec/limits';

/**
 * The data of the change screens (PRODUCTCREATOR-44), in its own module so a test can stub `fetch` and drive it
 * the way the pages do (app.ui.refresh A3: a screen fetches again on a refresh event).
 */

/** Rows of /api/changes; throws with the error of the body on a non-OK response */
export async function loadChanges(app: string): Promise<ChangeRow[]> {
  const response = await fetch(`/api/changes${app ? `?app=${encodeURIComponent(app)}` : ''}`);
  const body: unknown = await response.json();
  if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
  return body as ChangeRow[];
}

/** The view of one change as the change page (pages/changes-id.tsx) shows it */
export interface ChangeView {
  change: { change: string; name: string; description?: string; lifecycle: string; tickets?: string[]; entries: unknown[]; created?: string; updated?: string };
  component?: string;
  issues: Issue[];
  size?: SizeReport;
}

/** One change of /api/change; throws with the error of the body on a non-OK response. The page keeps its own, stricter view type. */
export async function loadChange<T = ChangeView>(id: string): Promise<T> {
  const response = await fetch(`/api/change?id=${encodeURIComponent(id)}`);
  const body: unknown = await response.json();
  if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
  return body as T;
}
