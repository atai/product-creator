'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { BusinessObject, Feature, Stream } from '@pc/core/types';
import type { ProductGoal } from '@pc/core/project/model';
import type { WorkspaceProjectInfo } from '../../../shared/ipc';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import CatalogPageLayout from '@/components/CatalogPageLayout';
import { t } from '@/i18n';
import { isRec, setAt, unsetAt, getAt, type Rec } from '@pc/core/i18n/text';
import { entriesNamingGoal, goalUsage, nextGoalId } from '@/goals';
import { projectOfScope, type ScopeApp } from '@/scope';

const input = 'w-full rounded border border-border-strong px-2 py-1 text-sm bg-surface text-fg';
const btn = 'px-3 py-1.5 rounded border border-border-strong bg-surface text-sm hover:bg-bg';

interface Catalog {
  features: Feature[];
  streams: Stream[];
  objects: BusinessObject[];
}

const load = (url: string) =>
  fetch(url)
    .then((r) => r.json())
    .then((d) => (Array.isArray(d) ? d : []))
    .catch(() => []);

/** A line of entries as links to their pages: the name, the id as a tooltip; a dash when there are none (PRODUCTCREATOR-78) */
function IdList({ label, ids, names, href, testId }: { label: string; ids: string[]; names: Map<string, string>; href: (id: string) => string; testId: string }) {
  return (
    <div className="text-sm">
      <span className="text-meta">{label}: </span>
      {ids.length ? ids.map((id, i) => (
        <span key={id}>
          {i > 0 ? ', ' : ''}
          <Link href={href(id)} className="text-accent hover:underline" title={id} data-testid={testId}>
            {names.get(id) || id}
          </Link>
        </span>
      )) : <span className="text-meta">-</span>}
    </div>
  );
}

/** A translation of a goal: empty text = not translated */
interface Tr {
  name: string;
  description: string;
}

interface RowProps {
  goal: ProductGoal;
  isNew?: boolean;
  usage: { features: string[]; streams: string[]; objects: string[] };
  naming: { features: string[]; streams: string[] };
  names: { features: Map<string, string>; streams: Map<string, string>; objects: Map<string, string> };
  /** Languages other than the primary one: the name and the description are translated in each (PRODUCTCREATOR-71) */
  languages: string[];
  translations: Record<string, Tr>;
  /** The chosen scope, kept by the links to the lists of features and business objects (app.scope.choose) */
  scope: string;
  onSave: (goal: ProductGoal, translations: Record<string, Tr>) => Promise<void>;
  onDelete: () => Promise<void>;
  onCancelNew?: () => void;
}

function GoalRow({ goal, isNew, usage, naming, names, languages, translations, scope, onSave, onDelete, onCancelNew }: RowProps) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>(isNew ? 'edit' : 'view');
  const [name, setName] = useState(goal.name);
  const [description, setDescription] = useState(goal.description ?? '');
  const [tr, setTr] = useState<Record<string, Tr>>(translations);
  const used = naming.features.length + naming.streams.length > 0;
  const q = `?goal=${encodeURIComponent(goal.id)}${scope ? `&app=${encodeURIComponent(scope)}` : ''}`;
  const cancel = () => {
    if (isNew) onCancelNew?.();
    setName(goal.name);
    setDescription(goal.description ?? '');
    setTr(translations);
    setMode('view');
  };
  return (
    <li className="rounded bg-surface p-4 shadow space-y-2" data-testid={`goal-${goal.id}`}>
      {mode === 'edit' ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void onSave({ id: goal.id, name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) }, tr).then(() => setMode('view'))
              .catch(() => undefined);
          }}
        >
          <div className="flex gap-2 items-center">
            <span className="font-mono text-sm text-meta w-10">{goal.id}</span>
            <input className={input} data-testid="goal-name" placeholder={t('goals.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
          <input className={input} data-testid="goal-description" placeholder={t('goals.descriptionPlaceholder')} value={description} onChange={(e) => setDescription(e.target.value)} />
          {languages.map((l) => (
            <div key={l} className="flex gap-2 items-center" data-testid={`goal-tr-${l}`}>
              <span className="font-mono text-xs text-meta w-10">{l}</span>
              <input className={input} lang={l} data-testid={`goal-name-${l}`} placeholder={`${t('goals.translation')}: ${goal.name || t('goals.namePlaceholder')}`} value={tr[l]?.name ?? ''} onChange={(e) => setTr({ ...tr, [l]: { name: e.target.value, description: tr[l]?.description ?? '' } })} />
              <input className={input} lang={l} data-testid={`goal-description-${l}`} placeholder={t('goals.descriptionPlaceholder')} value={tr[l]?.description ?? ''} onChange={(e) => setTr({ ...tr, [l]: { name: tr[l]?.name ?? '', description: e.target.value } })} />
            </div>
          ))}
          <div className="flex gap-2">
            <button type="submit" className={btn} data-testid="goal-save">
              {t('common.save')}
            </button>
            <button type="button" className={btn} onClick={cancel}>
              {t('goals.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-fg">
              <span className="font-mono text-sm text-meta mr-2">{goal.id}</span>
              {isNew ? goal.name : (
                <Link href={`/goals/${encodeURIComponent(goal.id)}`} className="hover:text-accent-fg hover:underline" data-testid="goal-view-link">
                  {goal.name}
                </Link>
              )}
            </h2>
            {goal.description && <p className="text-sm text-muted mt-1">{goal.description}</p>}
          </div>
          <div className="flex gap-2 shrink-0">
            <Link href={`/goals/${encodeURIComponent(goal.id)}`} className={btn} data-testid="goal-open">
              {t('goals.view.open')}
            </Link>
            <button className={btn} data-testid="goal-edit" onClick={() => setMode('edit')}>
              {t('common.edit')}
            </button>
            <button
              className={btn}
              data-testid="goal-delete"
              onClick={() => {
                if (used) setMode('delete');
                else void onDelete();
              }}
            >
              {t('common.delete')}
            </button>
          </div>
        </div>
      )}
      {mode === 'delete' && (
        <div className="rounded border border-danger-border p-3 text-sm space-y-2" data-testid="goal-delete-confirm">
          <p className="text-danger-fg">{t('goals.deleteConfirm', { id: goal.id })}</p>
          <ul className="list-disc pl-5">
            {naming.features.map((id) => (
              <li key={`f-${id}`} data-testid="goal-entry">
                <Link href={`/features/${id}`} className="text-accent hover:underline">
                  {names.features.get(id) ?? id}
                </Link>{' '}
                <span className="font-mono text-xs text-meta">{id}</span>
              </li>
            ))}
            {naming.streams.map((id) => (
              <li key={`s-${id}`} data-testid="goal-entry">
                <Link href={`/streams/${id}`} className="text-accent hover:underline">
                  {names.streams.get(id) ?? id}
                </Link>{' '}
                <span className="font-mono text-xs text-meta">{id}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button className={btn} data-testid="goal-delete-do" onClick={() => void onDelete()}>
              {t('goals.deleteDo')}
            </button>
            <button className={btn} onClick={cancel}>
              {t('goals.cancel')}
            </button>
          </div>
        </div>
      )}
      {!isNew && (
        <div className="space-y-1" data-testid="goal-serving">
          <IdList label={t('goals.features')} ids={usage.features} names={names.features} href={(id) => `/features/${encodeURIComponent(id)}`} testId="goal-feature-link" />
          <IdList label={t('goals.streams')} ids={usage.streams} names={names.streams} href={(id) => `/streams/${encodeURIComponent(id)}`} testId="goal-stream-link" />
          <IdList label={t('goals.objects')} ids={usage.objects} names={names.objects} href={(id) => `/business-objects?id=${encodeURIComponent(id)}`} testId="goal-object-link" />
          <div className="flex gap-4 text-sm pt-1">
            <Link href={`/features${q}`} className="text-accent hover:underline" data-testid="goal-features-link">
              {t('goals.openFeatures')}
            </Link>
            <Link href={`/business-objects${q}`} className="text-accent hover:underline" data-testid="goal-objects-link">
              {t('goals.openObjects')}
            </Link>
          </div>
        </div>
      )}
    </li>
  );
}

function ProjectGoals({ info, many, scope, catalogScope, onInfo }: { info: WorkspaceProjectInfo; many: boolean; scope: string; catalogScope: string; onInfo: (projects: WorkspaceProjectInfo[]) => void }) {
  const project = info.project!;
  const goals = useMemo(() => project.goals ?? [], [project.goals]);
  const [adding, setAdding] = useState<ProductGoal | null>(null);
  const [error, setError] = useState('');
  // the catalog of this project (or of the chosen component of it) only (catalog.project.isolate R4): with
  // equal ids of two projects every section shows its own names, never the same-id entry of another project
  const [catalog, setCatalog] = useState<Catalog>({ features: [], streams: [], objects: [] });
  const loadCatalog = useCallback(() => {
    const q = `?app=${encodeURIComponent(catalogScope)}`;
    void Promise.all([load(`/api/features${q}`), load(`/api/streams${q}`), load(`/api/business-objects${q}`)]).then(([features, streams, objects]) => setCatalog({ features, streams, objects }));
  }, [catalogScope]);
  useEffect(loadCatalog, [loadCatalog]);
  // a catalog write updates the usage and the names in place (app.ui.refresh R1); the rows keep their unsubmitted input
  useOnCatalogRefresh(loadCatalog);
  const usage = useMemo(() => goalUsage(goals.map((g) => g.id), catalog.features, catalog.streams), [goals, catalog]);
  const names = useMemo(
    () => ({
      features: new Map(catalog.features.map((f) => [f.id, f.name])),
      streams: new Map(catalog.streams.map((s) => [s.stream, s.name])),
      objects: new Map(catalog.objects.map((o) => [o.id, o.name])),
    }),
    [catalog]
  );

  /** The whole list is saved to product-creator.yml; the translations of a deleted goal go with it */
  const languages = (project.languages?.length ? project.languages : project.spec?.language ? [project.spec.language] : ['en']).slice(1);
  const trOf = (id: string): Record<string, Tr> =>
    Object.fromEntries(languages.map((l) => [l, { name: String(getAt(project.i18n?.[l], ['goals', id, 'name']) ?? ''), description: String(getAt(project.i18n?.[l], ['goals', id, 'description']) ?? '') }]));

  const write = async (next: ProductGoal[], removedId?: string, edited?: { id: string; translations: Record<string, Tr> }) => {
    let i18n: Record<string, unknown> | undefined;
    if (removedId && project.i18n) {
      const copy = structuredClone(project.i18n) as Record<string, Record<string, Record<string, unknown> | undefined>>;
      for (const lang of Object.values(copy)) if (lang?.goals) delete lang.goals[removedId];
      i18n = copy;
    }
    if (edited) {
      const copy = structuredClone(project.i18n ?? {}) as Rec;
      for (const [l, tr] of Object.entries(edited.translations)) {
        const own: Rec = isRec(copy[l]) ? (copy[l] as Rec) : {};
        for (const field of ['name', 'description'] as const) {
          if (tr[field].trim()) setAt(own, ['goals', edited.id, field], tr[field].trim());
          else unsetAt(own, ['goals', edited.id, field]);
        }
        if (Object.keys(own).filter((k) => k !== '_source').length) copy[l] = own;
        else delete copy[l];
      }
      i18n = copy;
    }
    const result = await window.pc.editor.updateProject(info.root, { goals: next, ...(i18n ? { i18n } : {}) });
    setError(result.ok ? '' : result.error || t('goals.saveFailed'));
    onInfo(result.info.projects);
    if (result.ok) setAdding(null);
    else throw new Error(result.error);
  };
  const swallow = (p: Promise<void>) => p.catch(() => undefined);

  return (
    <section className="space-y-3" data-testid="goals-project">
      {many && <h2 className="text-xl font-semibold text-fg">{project.name}</h2>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      {!goals.length && !adding && <p className="text-muted">{t('goals.none')}</p>}
      <ul className="space-y-3">
        {goals.map((g) => (
          <GoalRow
            key={g.id}
            goal={g}
            usage={usage[g.id]}
            naming={entriesNamingGoal(g.id, catalog.features, catalog.streams)}
            names={names}
            languages={languages}
            translations={trOf(g.id)}
            scope={scope}
            onSave={(next, translations) => write(goals.map((x) => (x.id === g.id ? next : x)), undefined, { id: g.id, translations })}
            onDelete={() => swallow(write(goals.filter((x) => x.id !== g.id), g.id))}
          />
        ))}
        {adding && (
          <GoalRow
            key={`new-${adding.id}`}
            goal={adding}
            isNew
            usage={{ features: [], streams: [], objects: [] }}
            naming={{ features: [], streams: [] }}
            names={names}
            languages={languages}
            translations={{}}
            scope={scope}
            onSave={(next, translations) => write([...goals, next], undefined, { id: next.id, translations })}
            onDelete={async () => undefined}
            onCancelNew={() => setAdding(null)}
          />
        )}
      </ul>
      {!adding && (
        <button className={btn} data-testid="goal-add" onClick={() => setAdding({ id: nextGoalId(goals.map((g) => g.id)), name: '' })}>
          {t('goals.add')}
        </button>
      )}
    </section>
  );
}

export default function GoalsPage() {
  // The chosen scope (app.scope.choose): all projects, one project, or one component; the Goals page honors it (project.goals.edit R7)
  const scope = useSearchParams().get('app') ?? '';
  const [projects, setProjects] = useState<WorkspaceProjectInfo[] | null>(null);
  const [apps, setApps] = useState<ScopeApp[]>([]);
  const refresh = useCallback(() => {
    void window.pc.workspace.get().then((info) => setProjects(info.projects));
  }, [setProjects]);
  const load = useCallback(() => {
    void fetch('/api/apps')
      .then((r) => r.json())
      .then((d) => setApps(d.apps ?? []))
      .catch(() => setApps([]));
    refresh();
  }, [refresh]);
  useEffect(load, [load]);
  // a catalog write updates the goals (they live in the project model) in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);
  // Goals belong to a project: with a project or a component chosen only the sections of that project stay (R4, A5)
  const scopeProject = projectOfScope(apps, scope);
  const open = (projects ?? []).filter((p) => p.project && (!scopeProject || p.project.id === scopeProject));

  return (
    <CatalogPageLayout title={t('goals.title')} description={t('goals.description')}>
      <p className="text-xs text-meta mb-4">{t('goals.hint')}</p>
      {projects === null ? (
        <p className="text-muted">{t('common.loading')}</p>
      ) : !open.length ? (
        <p className="text-muted">{t('goals.noProject')}</p>
      ) : (
        <div className="space-y-8">
          {open.map((p) => (
            <ProjectGoals
              key={p.root}
              info={p}
              many={open.length > 1}
              // the scope stays when it names this project, otherwise the section shows the whole project
              scope={scope}
              catalogScope={scopeProject === p.project!.id ? scope : p.project!.id}
              onInfo={(next) => { setProjects(next); refresh(); }}
            />
          ))}
        </div>
      )}
    </CatalogPageLayout>
  );
}
