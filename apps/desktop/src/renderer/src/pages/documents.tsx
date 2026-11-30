import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { WorkspaceProjectInfo } from '../../../shared/ipc';
import { t } from '@/i18n';
import type { Brand, DiagramSettings, DocumentSettings, DocumentsFile, OwnText, Party, PartyRef, SettingsError } from '@pc/core/project/documents';
import { translatableTexts } from '@pc/core/project/documentTexts';

/**
 * Documents settings (PRODUCTCREATOR-19, spec.document.configure): parties, brands and documents of the project, with the role
 * of each party in each document, own texts, page and diagram print settings and translations. Saved through /api/documents
 * into product-creator.documents.yml; a refusal comes back with the field and the reason, and the file stays as it was.
 */
interface Loaded {
  settings: DocumentsFile;
  source: 'file' | 'builtin';
  errors: SettingsError[];
  languages: string[];
  scopes: { id: string; name: string }[];
}

const PROFILES = ['review', 'contract', 'overview'] as const;
const ROLES = ['customer', 'contractor', 'other'] as const;
const SHEETS = ['A4', 'A3', 'A2', 'A1', 'Letter', 'Tabloid', 'ANSI C', 'ANSI D'] as const;
const KINDS = ['stream', 'workflow', 'links', 'data'] as const;
const OPTIONAL = ['parties', 'product', 'data', 'workflows', 'streams', 'changes', 'drafts', 'problems', 'glossary', 'subject', 'constraints', 'processes', 'key_screens'] as const;
const input = 'px-2 py-1 border border-border-strong rounded bg-surface text-fg text-sm';
const btn = 'px-2 py-1 bg-surface-strong text-fg-2 rounded hover:bg-surface-stronger text-sm';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-meta">
      {label}
      {children}
    </label>
  );
}

export default function DocumentsPage() {
  const [projects, setProjects] = useState<WorkspaceProjectInfo[]>([]);
  const [projectId, setProjectId] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [file, setFile] = useState<DocumentsFile | null>(null);
  const [errors, setErrors] = useState<SettingsError[]>([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void window.pc.workspace.get().then((info) => {
      const open = info.projects.filter((p) => p.project);
      setProjects(open);
      setProjectId((c) => c || open[0]?.project?.id || '');
    });
  }, []);

  const load = useCallback(async () => {
    if (!projectId) return;
    const res = await fetch(`/api/documents?project=${encodeURIComponent(projectId)}`);
    const body = (await res.json()) as Loaded;
    setLoaded(body);
    setFile(body.settings);
    setErrors(body.errors);
  }, [projectId]);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!file) return;
    setMessage('');
    const res = await fetch('/api/documents', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: projectId, settings: file }) });
    const body = (await res.json()) as { ok: boolean; errors: SettingsError[] };
    setErrors(body.errors ?? []);
    if (body.ok) {
      setMessage(t('documents.saved'));
      await load();
    }
  };

  if (!file || !loaded) return <div className="p-8 text-muted">{projects.length ? '' : t('doc.openProject')}</div>;
  const primary = loaded.languages[0];
  const update = (patch: Partial<DocumentsFile>) => setFile({ ...file, ...patch });
  const setParty = (i: number, patch: Partial<Party>) => update({ parties: file.parties.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const setBrand = (i: number, patch: Partial<Brand>) => update({ brands: file.brands.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const setDoc = (i: number, patch: Partial<DocumentSettings>) => update({ documents: file.documents.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const num = (v: string) => (v === '' ? undefined : Number(v));
  const fieldErrors = (prefix: string) => errors.filter((e) => e.field === prefix || e.field.startsWith(`${prefix}.`) || e.field.startsWith(`${prefix}[`));

  /** Translations of one entry: a text per language and per translatable text */
  const translations = (kind: 'party' | 'brand' | 'document', entity: Party | Brand | DocumentSettings, set: (i18n: Record<string, Record<string, unknown>>) => void) => {
    const texts = translatableTexts(kind, entity);
    const others = loaded.languages.filter((l) => l !== primary);
    if (!others.length || !Object.keys(texts).length) return null;
    return (
      <details className="mt-2">
        <summary className="text-sm text-meta cursor-pointer">{t('documents.translations')}</summary>
        {others.map((lang) => (
          <div key={lang} className="mt-1">
            <div className="text-xs text-meta">{lang}</div>
            {Object.entries(texts).map(([path, value]) => (
              <div key={path} className="flex items-center gap-2 mt-1">
                <span className="w-48 text-xs text-meta truncate" title={value}>
                  {path}
                </span>
                <input
                  className={`${input} flex-1`}
                  data-testid={`tr-${lang}-${path}`}
                  value={String(entity.i18n?.[lang]?.[path] ?? '')}
                  onChange={(e) => set({ ...(entity.i18n ?? {}), [lang]: { ...(entity.i18n?.[lang] ?? {}), [path]: e.target.value } })}
                />
              </div>
            ))}
          </div>
        ))}
      </details>
    );
  };

  return (
    <div className="min-h-full bg-bg">
      <div className="max-w-4xl mx-auto px-8 py-8 space-y-8" data-testid="documents-page">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{t('nav.documents')}</h1>
          {projects.length > 1 && (
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={input}>
              {projects.map((p) => (
                <option key={p.root} value={p.project?.id}>
                  {p.project?.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" data-testid="documents-save" onClick={() => void save()} className="px-3 py-2 bg-accent text-on rounded hover:bg-accent-hover text-sm">
            {t('documents.save')}
          </button>
          <span className="text-sm text-meta">{loaded.source === 'file' ? t('documents.fromFile') : t('documents.builtin')}</span>
        </div>
        {message && <div className="rounded bg-success-muted px-4 py-2 text-sm text-success-fg">{message}</div>}
        {errors.length > 0 && (
          <ul data-testid="documents-errors" className="rounded bg-danger-soft px-4 py-2 text-sm text-danger-fg-strong list-disc pl-6">
            {errors.map((e, i) => (
              <li key={i}>
                <code>{e.field}</code>: {e.message}
              </li>
            ))}
          </ul>
        )}

        <section>
          <h2 className="text-xl font-semibold mb-2">{t('documents.parties')}</h2>
          <p className="text-sm text-meta mb-2">{t('documents.partiesNote')}</p>
          {file.parties.map((p, i) => (
            <div key={i} className="mb-3 rounded border border-border p-3" data-testid={`party-${i}`}>
              <div className="grid grid-cols-3 gap-2">
                <Field label={t('documents.id')}>
                  <input className={input} data-testid={`party-id-${i}`} value={p.id} onChange={(e) => setParty(i, { id: e.target.value })} />
                </Field>
                <Field label={t('documents.name')}>
                  <input className={input} data-testid={`party-name-${i}`} value={p.name} onChange={(e) => setParty(i, { name: e.target.value })} />
                </Field>
                <Field label={t('documents.shortName')}>
                  <input className={input} value={p.shortName ?? ''} onChange={(e) => setParty(i, { shortName: e.target.value || undefined })} />
                </Field>
                <Field label={t('documents.signatory')}>
                  <input className={input} data-testid={`party-signatory-${i}`} value={p.signatory?.name ?? ''} onChange={(e) => setParty(i, { signatory: e.target.value ? { ...p.signatory, name: e.target.value } : undefined })} />
                </Field>
                <Field label={t('documents.position')}>
                  <input className={input} value={p.signatory?.position ?? ''} onChange={(e) => p.signatory && setParty(i, { signatory: { ...p.signatory, position: e.target.value || undefined } })} />
                </Field>
                <Field label={t('documents.basis')}>
                  <input className={input} value={p.signatory?.basis ?? ''} onChange={(e) => p.signatory && setParty(i, { signatory: { ...p.signatory, basis: e.target.value || undefined } })} />
                </Field>
                <Field label={t('documents.logo')}>
                  <input className={input} value={p.logo ?? ''} onChange={(e) => setParty(i, { logo: e.target.value || undefined })} />
                </Field>
              </div>
              {(p.details ?? []).map((d, j) => (
                <div key={j} className="mt-1 flex gap-2">
                  <input className={input} placeholder={t('documents.detailLabel')} value={d.label} onChange={(e) => setParty(i, { details: (p.details ?? []).map((x, k) => (k === j ? { ...x, label: e.target.value } : x)) })} />
                  <input className={`${input} flex-1`} placeholder={t('documents.detailValue')} value={d.value} onChange={(e) => setParty(i, { details: (p.details ?? []).map((x, k) => (k === j ? { ...x, value: e.target.value } : x)) })} />
                  <button type="button" className={btn} onClick={() => setParty(i, { details: (p.details ?? []).filter((_, k) => k !== j) })}>
                    {t('documents.remove')}
                  </button>
                </div>
              ))}
              <div className="mt-2 flex gap-2">
                <button type="button" className={btn} onClick={() => setParty(i, { details: [...(p.details ?? []), { label: '', value: '' }] })}>
                  {t('documents.addDetail')}
                </button>
                <button type="button" className={btn} onClick={() => update({ parties: file.parties.filter((_, k) => k !== i) })}>
                  {t('documents.remove')}
                </button>
              </div>
              {translations('party', p, (i18n) => setParty(i, { i18n }))}
              {fieldErrors(`parties[${i}]`).map((e) => (
                <div key={e.field} className="text-xs text-danger-fg-strong">
                  {e.field}: {e.message}
                </div>
              ))}
            </div>
          ))}
          <button type="button" data-testid="party-add" className={btn} onClick={() => update({ parties: [...file.parties, { id: '', name: '' }] })}>
            {t('documents.addParty')}
          </button>
        </section>

        <section>
          <h2 className="text-xl font-semibold mb-2">{t('documents.brands')}</h2>
          {file.brands.map((b, i) => (
            <div key={i} className="mb-3 rounded border border-border p-3">
              <div className="grid grid-cols-3 gap-2">
                <Field label={t('documents.id')}>
                  <input className={input} value={b.id} onChange={(e) => setBrand(i, { id: e.target.value })} />
                </Field>
                <Field label={t('documents.accent')}>
                  <input className={input} placeholder="#rrggbb" value={b.accent ?? ''} onChange={(e) => setBrand(i, { accent: e.target.value || undefined })} />
                </Field>
                <Field label={t('documents.font')}>
                  <select className={input} value={b.font ?? ''} onChange={(e) => setBrand(i, { font: (e.target.value || undefined) as Brand['font'] })}>
                    <option value="">{t('documents.none')}</option>
                    <option value="sans">sans</option>
                    <option value="serif">serif</option>
                  </select>
                </Field>
                <Field label={t('documents.footer')}>
                  <input className={input} value={b.footer ?? ''} onChange={(e) => setBrand(i, { footer: e.target.value || undefined })} />
                </Field>
                <Field label={t('documents.logo')}>
                  <input className={input} value={b.logo ?? ''} onChange={(e) => setBrand(i, { logo: e.target.value || undefined })} />
                </Field>
              </div>
              <button type="button" className={`${btn} mt-2`} onClick={() => update({ brands: file.brands.filter((_, k) => k !== i) })}>
                {t('documents.remove')}
              </button>
              {translations('brand', b, (i18n) => setBrand(i, { i18n }))}
              {fieldErrors(`brands[${i}]`).map((e) => (
                <div key={e.field} className="text-xs text-danger-fg-strong">
                  {e.field}: {e.message}
                </div>
              ))}
            </div>
          ))}
          <button type="button" className={btn} onClick={() => update({ brands: [...file.brands, { id: '' }] })}>
            {t('documents.addBrand')}
          </button>
        </section>

        <section>
          <h2 className="text-xl font-semibold mb-2">{t('documents.documents')}</h2>
          {file.documents.map((d, i) => {
            const setRef = (j: number, patch: Partial<PartyRef>) => setDoc(i, { parties: (d.parties ?? []).map((r, k) => (k === j ? { ...r, ...patch } : r)) });
            const setDiagrams = (patch: Partial<DiagramSettings>) => setDoc(i, { diagrams: { ...(d.diagrams ?? {}), ...patch } });
            const setText = (j: number, patch: Partial<OwnText>) => setDoc(i, { texts: (d.texts ?? []).map((x, k) => (k === j ? { ...x, ...patch } : x)) });
            return (
              <div key={i} className="mb-4 rounded border border-border p-3" data-testid={`document-${i}`}>
                <div className="grid grid-cols-3 gap-2">
                  <Field label={t('documents.id')}>
                    <input className={input} value={d.id} onChange={(e) => setDoc(i, { id: e.target.value })} />
                  </Field>
                  <Field label={t('documents.name')}>
                    <input className={input} data-testid={`doc-name-${i}`} value={d.name} onChange={(e) => setDoc(i, { name: e.target.value })} />
                  </Field>
                  <Field label={t('documents.profile')}>
                    <select className={input} value={d.profile} onChange={(e) => setDoc(i, { profile: e.target.value as DocumentSettings['profile'] })}>
                      {PROFILES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.language')}>
                    <select className={input} value={d.language} onChange={(e) => setDoc(i, { language: e.target.value })}>
                      {loaded.languages.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.scope')}>
                    <select className={input} value={d.scope ?? ''} onChange={(e) => setDoc(i, { scope: e.target.value || undefined })}>
                      <option value="">{t('doc.scopeWhole')}</option>
                      {loaded.scopes.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.brand')}>
                    <select className={input} value={d.brand ?? ''} onChange={(e) => setDoc(i, { brand: e.target.value || undefined })}>
                      <option value="">{t('documents.none')}</option>
                      {file.brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.id}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.number')}>
                    <input className={input} value={d.number ?? ''} onChange={(e) => setDoc(i, { number: e.target.value || undefined })} />
                  </Field>
                  <Field label={t('documents.version')}>
                    <input className={input} value={d.version ?? ''} onChange={(e) => setDoc(i, { version: e.target.value || undefined })} />
                  </Field>
                  <Field label={t('documents.date')}>
                    <input className={input} placeholder="YYYY-MM-DD" value={d.date ?? ''} onChange={(e) => setDoc(i, { date: e.target.value || undefined })} />
                  </Field>
                  <Field label={t('documents.basis')}>
                    <input className={input} value={d.basis ?? ''} onChange={(e) => setDoc(i, { basis: e.target.value || undefined })} />
                  </Field>
                </div>

                <h3 className="mt-3 font-medium">{t('documents.documentParties')}</h3>
                {(d.parties ?? []).map((r, j) => (
                  <div key={j} className="mt-1 flex gap-2">
                    <select className={input} data-testid={`doc-${i}-party-${j}`} value={r.party} onChange={(e) => setRef(j, { party: e.target.value })}>
                      <option value="">{t('documents.none')}</option>
                      {file.parties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name || p.id}
                        </option>
                      ))}
                    </select>
                    <select className={input} data-testid={`doc-${i}-role-${j}`} value={r.role} onChange={(e) => setRef(j, { role: e.target.value as PartyRef['role'] })}>
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                    <input className={input} placeholder={t('documents.ownLabel')} value={r.label ?? ''} onChange={(e) => setRef(j, { label: e.target.value || undefined })} />
                    <button type="button" className={btn} onClick={() => setDoc(i, { parties: (d.parties ?? []).filter((_, k) => k !== j) })}>
                      {t('documents.remove')}
                    </button>
                  </div>
                ))}
                <button type="button" data-testid={`doc-${i}-party-add`} className={`${btn} mt-1`} onClick={() => setDoc(i, { parties: [...(d.parties ?? []), { party: file.parties[0]?.id ?? '', role: 'customer' }] })}>
                  {t('documents.addPartyToDocument')}
                </button>

                <h3 className="mt-3 font-medium">{t('documents.page')}</h3>
                <div className="grid grid-cols-4 gap-2">
                  <Field label={t('documents.pageSize')}>
                    <select className={input} value={d.page?.size ?? ''} onChange={(e) => setDoc(i, { page: { ...(d.page ?? {}), size: (e.target.value || undefined) as 'A4' | 'Letter' | undefined } })}>
                      <option value="">{t('documents.byProfile')}</option>
                      <option value="A4">A4</option>
                      <option value="Letter">{"Letter"}</option>
                    </select>
                  </Field>
                  <Field label={t('documents.orientation')}>
                    <select className={input} value={d.page?.orientation ?? ''} onChange={(e) => setDoc(i, { page: { ...(d.page ?? {}), orientation: (e.target.value || undefined) as 'landscape' | 'portrait' | undefined } })}>
                      <option value="">{t('documents.byProfile')}</option>
                      <option value="landscape">landscape</option>
                      <option value="portrait">portrait</option>
                    </select>
                  </Field>
                  <Field label={t('documents.columns')}>
                    <select className={input} data-testid={`doc-${i}-columns`} value={d.page?.columns ?? ''} onChange={(e) => setDoc(i, { page: { ...(d.page ?? {}), columns: num(e.target.value) as 1 | 2 | undefined } })}>
                      <option value="">{t('documents.byProfile')}</option>
                      <option value="1">1</option>
                      <option value="2">2</option>
                    </select>
                  </Field>
                  <Field label={t('documents.binding')}>
                    <input className={input} type="number" value={d.page?.bindingMm ?? ''} onChange={(e) => setDoc(i, { page: { ...(d.page ?? {}), bindingMm: num(e.target.value) } })} />
                  </Field>
                </div>

                <h3 className="mt-3 font-medium">{t('documents.diagrams')}</h3>
                <div className="grid grid-cols-4 gap-2">
                  <Field label={t('documents.overview')}>
                    <select className={input} value={d.diagrams?.overview ?? ''} onChange={(e) => setDiagrams({ overview: (e.target.value || undefined) as DiagramSettings['overview'] })}>
                      <option value="">{t('documents.byProfile')}</option>
                      {['scopes', 'goals', 'both', 'none'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.place')}>
                    <select className={input} value={d.diagrams?.place ?? ''} onChange={(e) => setDiagrams({ place: (e.target.value || undefined) as DiagramSettings['place'] })}>
                      <option value="">{t('documents.byProfile')}</option>
                      <option value="appendix">appendix</option>
                      <option value="inline">inline</option>
                    </select>
                  </Field>
                  {(['overviewSheet', 'detailSheet', 'maxSheet'] as const).map((key) => (
                    <Field key={key} label={t(`documents.${key}`)}>
                      <select className={input} data-testid={`doc-${i}-${key}`} value={d.diagrams?.[key] ?? ''} onChange={(e) => setDiagrams({ [key]: e.target.value || undefined } as Partial<DiagramSettings>)}>
                        <option value="">{t('documents.byProfile')}</option>
                        {key !== 'maxSheet' && <option value="auto">auto</option>}
                        {SHEETS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ))}
                  <Field label={t('documents.diagramOrientation')}>
                    <select className={input} value={d.diagrams?.orientation ?? ''} onChange={(e) => setDiagrams({ orientation: (e.target.value || undefined) as DiagramSettings['orientation'] })}>
                      <option value="">{t('documents.byProfile')}</option>
                      {['auto', 'landscape', 'portrait'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t('documents.files')}>
                    <select className={input} value={d.diagrams?.files ?? ''} onChange={(e) => setDiagrams({ files: (e.target.value || undefined) as DiagramSettings['files'] })}>
                      <option value="">{t('documents.byProfile')}</option>
                      <option value="one">one</option>
                      <option value="by_size">by_size</option>
                    </select>
                  </Field>
                </div>
                <div className="mt-1 flex gap-3 text-sm">
                  {KINDS.map((k) => (
                    <label key={k} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={d.diagrams?.details?.includes(k) ?? false}
                        onChange={(e) => setDiagrams({ details: e.target.checked ? [...(d.diagrams?.details ?? []), k] : (d.diagrams?.details ?? []).filter((x) => x !== k) })}
                      />
                      {k}
                    </label>
                  ))}
                </div>

                <h3 className="mt-3 font-medium">{t('documents.sections')}</h3>
                <div className="flex flex-wrap gap-3 text-sm">
                  {OPTIONAL.map((s) => (
                    <label key={s} className="flex items-center gap-1">
                      <input type="checkbox" checked={d.sections?.[s] !== false} onChange={(e) => setDoc(i, { sections: { ...(d.sections ?? {}), [s]: e.target.checked } })} />
                      {s}
                    </label>
                  ))}
                </div>

                <h3 className="mt-3 font-medium">{t('documents.texts')}</h3>
                {(d.texts ?? []).map((x, j) => (
                  <div key={j} className="mt-1 grid grid-cols-4 gap-2">
                    <input className={input} placeholder={t('documents.id')} value={x.id} onChange={(e) => setText(j, { id: e.target.value })} />
                    <select className={input} value={x.place} onChange={(e) => setText(j, { place: e.target.value as OwnText['place'] })}>
                      {['intro', 'before_acceptance', 'before_signatures'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <input className={input} placeholder={t('documents.textTitle')} value={x.title} onChange={(e) => setText(j, { title: e.target.value })} />
                    <button type="button" className={btn} onClick={() => setDoc(i, { texts: (d.texts ?? []).filter((_, k) => k !== j) })}>
                      {t('documents.remove')}
                    </button>
                    <textarea className={`${input} col-span-4`} placeholder={t('documents.textBody')} value={x.body} onChange={(e) => setText(j, { body: e.target.value })} />
                  </div>
                ))}
                <button type="button" className={`${btn} mt-1`} onClick={() => setDoc(i, { texts: [...(d.texts ?? []), { id: '', place: 'intro', title: '', body: '' }] })}>
                  {t('documents.addText')}
                </button>

                <div className="mt-2 flex gap-2">
                  <button type="button" className={btn} onClick={() => update({ documents: file.documents.filter((_, k) => k !== i) })}>
                    {t('documents.remove')}
                  </button>
                </div>
                {translations('document', d, (i18n) => setDoc(i, { i18n }))}
                {fieldErrors(`documents[${i}]`).map((e) => (
                  <div key={e.field} className="text-xs text-danger-fg-strong">
                    {e.field}: {e.message}
                  </div>
                ))}
              </div>
            );
          })}
          <button type="button" className={btn} onClick={() => update({ documents: [...file.documents, { id: '', name: '', profile: 'review', language: primary }] })}>
            {t('documents.addDocument')}
          </button>
        </section>
      </div>
    </div>
  );
}
