import { useCallback, useEffect, useState } from 'react';
import type { ProductGoal } from '@pc/core/project/model';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { t } from '@/i18n';

/** Goals of the open projects (first project wins on a clash of ids), PRODUCTCREATOR-46 */
export function useProductGoals(): ProductGoal[] {
  const [goals, setGoals] = useState<ProductGoal[]>([]);
  const load = useCallback(() => {
    void window.pc.workspace.get().then((info) => {
      const byId = new Map<string, ProductGoal>();
      for (const p of info.projects) for (const g of p.project?.goals ?? []) if (!byId.has(g.id)) byId.set(g.id, g);
      setGoals([...byId.values()]);
    });
  }, []);
  useEffect(load, [load]);
  // a catalog write updates the goals (they live in the project model) in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);
  return goals;
}

/** Goals an entry serves, picked from the goals of the product; ids that are not goals any more stay visible to be removed */
export function GoalPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const goals = useProductGoals();
  const unknown = value.filter((id) => !goals.some((g) => g.id === id));
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id));
  if (!goals.length && !unknown.length) return <p className="text-xs text-meta">{t('goals.none')}</p>;
  return (
    <div className="space-y-1">
      {goals.map((g) => (
        <label key={g.id} className="flex items-start gap-2 text-sm text-fg" title={g.description}>
          <input type="checkbox" className="mt-1" checked={value.includes(g.id)} onChange={(e) => toggle(g.id, e.target.checked)} />
          <span>
            <span className="font-mono text-xs text-meta mr-2">{g.id}</span>
            {g.name}
          </span>
        </label>
      ))}
      {unknown.map((id) => (
        <label key={id} className="flex items-center gap-2 text-sm text-danger-fg">
          <input type="checkbox" checked onChange={() => toggle(id, false)} />
          <span className="font-mono text-xs">{id}</span> {t('goals.unknown')}
        </label>
      ))}
    </div>
  );
}

/** `G1 Name, G2 Name` with the description as a tooltip */
export function GoalList({ ids }: { ids: string[] }) {
  const goals = useProductGoals();
  return (
    <p className="text-fg-2">
      {ids.map((id, i) => {
        const g = goals.find((x) => x.id === id);
        return (
          <span key={id} title={g?.description}>
            {i > 0 ? ', ' : ''}
            <span className="font-mono text-xs text-meta mr-1">{id}</span>
            {g?.name ?? t('goals.unknown')}
          </span>
        );
      })}
    </p>
  );
}
