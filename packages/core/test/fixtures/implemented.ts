import { currentModel, planChangesOf } from '../../src/change/model';
import { applyPlan } from '../../src/validation/plan';
import { compareEn } from '../../src/utils/sort';
import type { CatalogModel } from '../../src/validation/model';
import type { ProjectModel } from '../../src/project/model';
import { resolveLimits, LIMIT_NAMES } from '../../src/spec/limits';
import type { GeneratedSpec } from '../../src/spec/index';

/**
 * The catalog with every approved change implemented, in memory (spec.bundle.generate R8): the entries of the approved
 * changes (by id) are written into the current entries like implement_change does, and those changes are implemented.
 * "Approved" is the lifecycle approved, nothing else; a catalog may have no such change.
 */
export function implementApproved(model: CatalogModel): CatalogModel {
  const approved = (model.changes ?? []).filter((c) => c.data.lifecycle === 'approved').sort((a, b) => compareEn(a.data.change, b.data.change));
  let next = currentModel(model);
  for (const c of approved) next = currentModel(applyPlan(next, planChangesOf(c.data)));
  return { ...next, changes: (model.changes ?? []).map((c) => (c.data.lifecycle === 'approved' ? { ...c, data: { ...c.data, lifecycle: 'implemented' as const } } : c)) };
}

/** `kind:id` of every entry the bundle must have, worked out from the plans and not from the model after them */
export function expectedEntries(model: CatalogModel, projectComponents: string[], options: { implemented: boolean }): string[] {
  const live = new Set<string>();
  const key = (kind: string, e: unknown) => `${kind}:${String((e as { id?: string; workflow?: string; stream?: string }).id ?? (e as { workflow?: string }).workflow ?? (e as { stream?: string }).stream)}`;
  const put = (kind: string, list: { data: unknown; component?: string }[]) => list.filter((e) => e.component && projectComponents.includes(e.component) && (e.data as { lifecycle?: string }).lifecycle !== 'removed').forEach((e) => live.add(key(kind, e.data)));
  put('feature', model.features);
  put('business_object', model.objects);
  put('workflow', model.workflows);
  put('stream', model.streams ?? []);
  for (const c of (options.implemented ? model.changes ?? [] : []).filter((x) => x.data.lifecycle === 'approved').sort((a, b) => compareEn(a.data.change, b.data.change))) {
    for (const e of c.data.entries) {
      const k = `${e.kind}:${e.id}`;
      if (e.op === 'delete') live.delete(k);
      else if ((e.data as { lifecycle?: string } | undefined)?.lifecycle === 'removed') live.delete(k);
      else live.add(k);
    }
  }
  return [...live].sort(compareEn);
}

export interface BundleFile {
  file: string;
  bytes: number;
  limit: 'chunk' | 'package' | 'manifest';
  warn: number;
  block: number;
}

/** The files of the bundle measured from their text alone (compact JSON, whatever the indentation) against the limits of the project */
export function bundleFiles(project: ProjectModel, generated: Pick<GeneratedSpec, 'files'>): BundleFile[] {
  const { limits } = resolveLimits(project.limits);
  return Object.entries(generated.files)
    .filter(([file]) => file.startsWith('agent/'))
    .map(([file, content]) => {
      const limit = file === 'agent/manifest.json' ? 'manifest' : file.startsWith('agent/changes/') ? 'package' : 'chunk';
      return { file, bytes: Buffer.byteLength(JSON.stringify(JSON.parse(content))), limit, ...limits[limit] } as BundleFile;
    });
}

/** The check of the budget: the files above block, and the ones above warn */
export function budgetCheck(project: ProjectModel, generated: GeneratedSpec): { aboveBlock: BundleFile[]; aboveWarn: BundleFile[]; problems: string[] } {
  const files = bundleFiles(project, generated);
  const problems: string[] = [];
  if (generated.overBudget.length) problems.push(`reported to the host: ${JSON.stringify(generated.overBudget)}`);
  const noGo = generated.sizes.filter((s) => s.level === 'no-go');
  if (noGo.length) problems.push(`no-go in the bundle: ${JSON.stringify(noGo)}`);
  return { aboveBlock: files.filter((f) => f.bytes > f.block), aboveWarn: files.filter((f) => f.bytes > f.warn && f.bytes <= f.block), problems };
}
export const LIMITS = LIMIT_NAMES;
