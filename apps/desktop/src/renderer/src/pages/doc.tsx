import { Children, isValidElement, useCallback, useEffect, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useSearchParams, useRouter } from 'next/navigation';
import type { WorkspaceProjectInfo } from '../../../shared/ipc';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { t } from '@/i18n';
import DocumentPreview, { markDocumentsChanged } from '@/components/DocumentPreview';
import DocumentsSettings from '@/pages/documents';
import MermaidDiagram from '@/components/MermaidDiagram';
import FormHelpHint from '@/components/FormHelpHint';
import { headingAnchor } from '@pc/core/spec/anchor';

/** Plain text of rendered Markdown children (for the id of a heading) */
function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : ''))
    .join('');
}

/**
 * Links of the spec (PRODUCTCREATOR-50): `#anchor` is a heading of this document — it scrolls there and never
 * touches the location (the hash is the route of the app); other links open in the browser.
 */
function SpecLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (href?.startsWith('#')) {
    return (
      <a
        href={href}
        className="text-accent-fg underline"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      >
        {children}
      </a>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-accent-fg underline">
      {children}
    </a>
  );
}

/**
 * Doc page (PRODUCTCREATOR-35): the human view of the spec generated from the catalog, the same Markdown that
 * `product-creator spec` writes to spec.output. Raw HTML in the catalog is not rendered (react-markdown default).
 */
/** A part of the product: the whole spec, a saved scope or a filter (PRODUCTCREATOR-38) */
interface ScopeChoice {
  /** '' the whole product, `scope:<id>` a saved scope, `filter` the fields below */
  pick: string;
  components: string;
  tickets: string;
  lifecycles: string;
  features: string;
}
const WHOLE: ScopeChoice = { pick: '', components: '', tickets: '', lifecycles: '', features: '' };
const list = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
const filterOf = (c: ScopeChoice) => ({ components: list(c.components), tickets: list(c.tickets), lifecycles: list(c.lifecycles), features: list(c.features) });
/** Query string of the choice for GET /api/spec */
function scopeQuery(c: ScopeChoice): string {
  if (c.pick.startsWith('scope:')) return `&scope=${encodeURIComponent(c.pick.slice(6))}`;
  if (c.pick !== 'filter') return '';
  const f = filterOf(c);
  return [['components', f.components], ['tickets', f.tickets], ['lifecycle', f.lifecycles], ['feature', f.features]].filter(([, v]) => v.length).map(([k, v]) => `&${k}=${encodeURIComponent((v as string[]).join(','))}`).join('');
}

interface SpecResponse {
  scope?: { id?: string; name: string; warnings: { message: string }[] };
  project: { id: string; name: string };
  language: string;
  languages: string[];
  primary: string;
  untranslated: number;
  labelsLanguage: string;
  labelsFallback: boolean;
  counts: { errors: number; warnings: number };
  output?: string;
  markdown: string;
  error?: string;
}

interface ScreensStatus {
  configured: boolean;
  screens: number;
  running: boolean;
  log: string;
  report?: { state: string; message?: string; requested: number; captured: number; failed: { feature: string; id: string; error?: string }[] };
}

/** Images of the spec are files next to spec.md; the renderer gets them as data URLs through the API */
function SpecImage({ projectId, src, alt }: { projectId: string; src?: string; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    // spec.md lives in <lang>/: its images are ../screens/…, served relative to the spec folder
    void fetch(`/api/spec?project=${encodeURIComponent(projectId)}&asset=${encodeURIComponent(src.replace(/^\.\.\//, ''))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { dataUrl?: string } | null) => setUrl(b?.dataUrl ?? null));
  }, [projectId, src]);
  return url ? <img src={url} alt={alt} className="my-3 max-w-full rounded border border-border shadow-sm" /> : <span className="text-sm text-meta">[{alt}]</span>;
}

const md: Components = {
  // headings carry the ids the spec links to (headingAnchor, as in the generated Markdown)
  h1: ({ children }) => <h1 id={headingAnchor(textOf(children))} className="text-3xl font-bold text-fg mb-4">{children}</h1>,
  h2: ({ children }) => <h2 id={headingAnchor(textOf(children))} className="text-2xl font-semibold text-fg mt-10 mb-3 border-b border-border pb-1">{children}</h2>,
  h3: ({ children }) => <h3 id={headingAnchor(textOf(children))} className="text-xl font-semibold text-fg mt-8 mb-2">{children}</h3>,
  h4: ({ children }) => <h4 id={headingAnchor(textOf(children))} className="text-lg font-semibold text-fg mt-6 mb-1">{children}</h4>,
  p: ({ children }) => <p className="text-fg-2 my-2 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-6 my-2 space-y-1 text-fg-2">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-6 my-2 space-y-1 text-fg-2">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="my-3 rounded border-l-4 border-warn-border-strong bg-warn-soft px-4 py-2 text-warn-fg">{children}</blockquote>,
  // ```mermaid blocks are diagrams of the spec (PRODUCTCREATOR-51); other code blocks stay code
  pre: ({ node, children }) => {
    const first = node?.children[0];
    const classes = first?.type === 'element' ? first.properties.className : undefined;
    if (Array.isArray(classes) && classes.includes('language-mermaid')) return <>{children}</>;
    return <pre className="my-3 overflow-x-auto rounded bg-surface-muted p-2 font-mono text-sm">{children}</pre>;
  },
  code: ({ className, children }) =>
    className?.includes('language-mermaid') ? (
      <MermaidDiagram source={String(children).replace(/\n$/, '')} />
    ) : (
      <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-sm">{children}</code>
    ),
  a: ({ href, children }) => <SpecLink href={href}>{children}</SpecLink>,
  table: ({ children }) => <table className="my-3 w-full border-collapse text-sm">{children}</table>,
  th: ({ children }) => <th className="border border-border bg-surface-muted px-2 py-1 text-left font-medium">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{children}</td>,
};

/** The spec tab: the Markdown spec of the project, its scope, its screens and the files written to spec.output */
function SpecTab({ projects, setProjects, projectId }: { projects: WorkspaceProjectInfo[]; setProjects: (p: WorkspaceProjectInfo[]) => void; projectId: string }) {
  const [spec, setSpec] = useState<SpecResponse | null>(null);
  const [error, setError] = useState('');
  const [written, setWritten] = useState('');
  const [language, setLanguage] = useState('');
  const [screens, setScreens] = useState<ScreensStatus | null>(null);
  const [choice, setChoice] = useState<ScopeChoice>(WHOLE);
  const [saveAs, setSaveAs] = useState({ id: '', name: '' });
  const saved = projects.find((p) => p.project?.id === projectId)?.project?.spec?.scopes ?? [];

  const load = useCallback(async () => {
    if (!projectId) return;
    setError('');
    const res = await fetch(`/api/spec?project=${encodeURIComponent(projectId)}${language ? `&language=${encodeURIComponent(language)}` : ''}${scopeQuery(choice)}`);
    const body = (await res.json()) as SpecResponse;
    if (!res.ok) setError(body.error ?? t('doc.loadFailed'));
    else setSpec(body);
  }, [projectId, language, choice]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadScreens = useCallback(async () => {
    if (!projectId) return;
    const res = await fetch(`/api/screens?project=${encodeURIComponent(projectId)}`);
    if (res.ok) setScreens((await res.json()) as ScreensStatus);
  }, [projectId]);

  useEffect(() => {
    void loadScreens();
  }, [loadScreens]);
  // a catalog write regenerates the spec view and the screen count in place (app.ui.refresh R1); the scope choice and the save-as inputs stay
  const reload = useCallback(() => {
    void load();
    void loadScreens();
  }, [load, loadScreens]);
  useOnCatalogRefresh(reload);

  // poll while a capture runs; regenerate the spec when it ends
  useEffect(() => {
    if (!screens?.running) return;
    const timer = setInterval(() => {
      void fetch(`/api/screens?project=${encodeURIComponent(projectId)}`)
        .then((r) => r.json())
        .then((s: ScreensStatus) => {
          setScreens(s);
          if (!s.running) void load();
        });
    }, 1000);
    return () => clearInterval(timer);
  }, [screens?.running, projectId, load]);

  const capture = async () => {
    setError('');
    const res = await fetch('/api/screens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: projectId }) });
    if (!res.ok) setError(((await res.json()) as { error?: string }).error ?? t('doc.captureFailed'));
    await loadScreens();
  };

  const cancelCapture = async () => {
    await fetch(`/api/screens?project=${encodeURIComponent(projectId)}`, { method: 'DELETE' });
  };

  const write = async () => {
    setWritten('');
    const res = await fetch('/api/spec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: projectId, ...(choice.pick.startsWith('scope:') ? { scope: choice.pick.slice(6) } : choice.pick === 'filter' ? filterOf(choice) : {}) }) });
    const body = (await res.json()) as { dir?: string; files?: string[]; error?: string };
    if (!res.ok) setError(body.error ?? t('doc.writeFailed'));
    else setWritten(t('doc.written', { count: body.files?.length ?? 0, dir: body.dir ?? '' }));
  };

  const root = projects.find((p) => p.project?.id === projectId)?.root;
  const saveScope = async () => {
    if (!root) return;
    const f = filterOf(choice);
    const scope = { id: saveAs.id.trim(), name: saveAs.name.trim() || saveAs.id.trim(), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v.length)) };
    const result = await window.pc.editor.updateProject(root, { spec: { scopes: [...saved, scope] } });
    if (!result.ok) {
      setError(result.error ?? t('doc.writeFailed'));
      return;
    }
    setProjects(result.info.projects.filter((p) => p.project));
    setChoice({ ...WHOLE, pick: `scope:${scope.id}` });
    setSaveAs({ id: '', name: '' });
  };
  const input = 'px-2 py-1 border border-border-strong rounded bg-surface text-fg text-sm';

  return (
    <div>
      <div>
        <div className="mb-6 flex flex-wrap items-center gap-3">
          {spec && spec.languages.length > 1 && (
            <select value={spec.language} onChange={(e) => setLanguage(e.target.value)} title={t('doc.language')} className="px-3 py-2 border border-border-strong rounded bg-surface text-fg">
              {spec.languages.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <button type="button" onClick={() => void load()} className="px-3 py-2 bg-surface-strong text-fg-2 rounded hover:bg-surface-stronger text-sm">
            {t('doc.regenerate')}
          </button>
          <button type="button" onClick={() => void write()} disabled={!spec?.output} className="px-3 py-2 bg-accent text-on rounded hover:bg-accent-hover disabled:bg-surface-disabled text-sm">
            {t('doc.writeFiles')}
            {spec?.output ? '' : ` ${t('doc.outputNotAllowed')}`}
          </button>
          {screens?.configured && screens.screens > 0 && (
            <button type="button" onClick={() => void (screens.running ? cancelCapture() : capture())} className="px-3 py-2 bg-surface-strong text-fg-2 rounded hover:bg-surface-stronger text-sm">
              {screens.running ? t('doc.cancelCapture') : t('doc.captureScreens', { count: screens.screens })}
            </button>
          )}
          {spec && (
            <span className="text-sm text-meta">
              {t('doc.status', { errors: spec.counts.errors, warnings: spec.counts.warnings })}
              {spec.untranslated ? ` · ${t('doc.untranslated', { count: spec.untranslated, primary: spec.primary })}` : ''}
              {spec.labelsFallback ? ` (${t('doc.labelsFallback', { language: spec.labelsLanguage })})` : ''}
            </span>
          )}
        </div>
        <div className="mb-6 flex flex-wrap items-center gap-3" data-testid="doc-scope">
          <label className="text-sm text-meta" htmlFor="doc-scope-pick">
            {t('doc.scope')}
          </label>
          <select id="doc-scope-pick" data-testid="doc-scope-pick" value={choice.pick} onChange={(e) => setChoice({ ...choice, pick: e.target.value })} className="px-3 py-2 border border-border-strong rounded bg-surface text-fg">
            <option value="">{t('doc.scopeWhole')}</option>
            {saved.map((x) => (
              <option key={x.id} value={`scope:${x.id}`}>
                {x.name}
              </option>
            ))}
            <option value="filter">{t('doc.scopeFilter')}</option>
          </select>
          {choice.pick === 'filter' && (
            <>
              <input data-testid="doc-scope-components" className={input} placeholder={t('doc.scopeComponents')} value={choice.components} onChange={(e) => setChoice({ ...choice, components: e.target.value })} />
              <input data-testid="doc-scope-tickets" className={input} placeholder={t('doc.scopeTickets')} value={choice.tickets} onChange={(e) => setChoice({ ...choice, tickets: e.target.value })} />
              <input data-testid="doc-scope-lifecycles" className={input} placeholder={t('doc.scopeLifecycles')} value={choice.lifecycles} onChange={(e) => setChoice({ ...choice, lifecycles: e.target.value })} />
              <input data-testid="doc-scope-features" className={input} placeholder={t('doc.scopeFeatures')} value={choice.features} onChange={(e) => setChoice({ ...choice, features: e.target.value })} />
              <input data-testid="doc-scope-id" className={input} placeholder={t('doc.scopeId')} value={saveAs.id} onChange={(e) => setSaveAs({ ...saveAs, id: e.target.value })} />
              <input data-testid="doc-scope-name" className={input} placeholder={t('doc.scopeName')} value={saveAs.name} onChange={(e) => setSaveAs({ ...saveAs, name: e.target.value })} />
              <button type="button" data-testid="doc-scope-save" onClick={() => void saveScope()} disabled={!saveAs.id.trim()} className="px-3 py-2 bg-surface-strong text-fg-2 rounded hover:bg-surface-stronger text-sm disabled:bg-surface-disabled">
                {t('doc.scopeSave')}
              </button>
            </>
          )}
          {spec?.scope && (
            <span className="text-sm text-meta" data-testid="doc-scope-note">
              {t('doc.scopePart', { name: spec.scope.name })}
              {spec.scope.warnings.map((w) => ` · ${w.message}`).join('')}
            </span>
          )}
        </div>
        {screens?.report && !screens.running && (
          <div className={`mb-4 rounded px-4 py-2 text-sm ${screens.report.state === 'ok' && !screens.report.failed.length ? 'bg-success-muted text-success-fg' : 'bg-warn-soft text-warn-fg'}`}>
            {t('doc.screenshots', { state: screens.report.state })}
            {screens.report.message ? ` — ${screens.report.message}` : ''} · {t('doc.withImage', { captured: screens.report.captured, requested: screens.report.requested })}
            {screens.report.failed.map((f) => (
              <div key={`${f.feature}#${f.id}`}>
                {f.feature} {f.id}: {f.error ?? t('doc.failed')}
              </div>
            ))}
          </div>
        )}
        {(screens?.running || (screens?.report && screens.report.state !== 'ok')) && screens.log && (
          <pre className="mb-4 max-h-64 overflow-auto rounded bg-surface-muted p-3 text-xs">{screens.log}</pre>
        )}
        {written && <div className="mb-4 rounded bg-success-muted px-4 py-2 text-sm text-success-fg">{written}</div>}
        {error && <div className="mb-4 rounded bg-danger-soft px-4 py-2 text-sm text-danger-fg-strong">{error}</div>}
        {spec && (
          <article className="rounded-lg bg-surface p-8 shadow">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ ...md, img: ({ src, alt }) => <SpecImage projectId={projectId} src={typeof src === 'string' ? src : undefined} alt={alt} /> }}>
              {spec.markdown}
            </ReactMarkdown>
          </article>
        )}
      </div>
    </div>
  );
}

/** What the tabs need to know of a document of the project */
interface DocumentTab {
  id: string;
  name: string;
}

/**
 * Documents page (PRODUCTCREATOR-35, PRODUCTCREATOR-19): one menu entry for everything a person reads or hands over. Tabs: the spec
 * (the human view of the spec generated from the catalog, the same Markdown that `product-creator spec` writes to spec.output; the
 * default tab), one tab per document of the project (its pages as they will be exported, readiness, issues, sheets, Export PDF) and
 * Settings (documents, parties, brands and print settings). Raw HTML in the catalog is not rendered (react-markdown default).
 */
export default function DocPage() {
  const params = useSearchParams();
  const router = useRouter();
  const [projects, setProjects] = useState<WorkspaceProjectInfo[]>([]);
  const [projectId, setProjectId] = useState('');
  const [documents, setDocuments] = useState<DocumentTab[]>([]);

  useEffect(() => {
    void window.pc.workspace.get().then((info) => {
      const open = info.projects.filter((p) => p.project);
      setProjects(open);
      setProjectId((current) => current || open[0]?.project?.id || '');
    });
  }, []);

  // the documents of the project: the file, or the three built-in ones
  const loadDocuments = useCallback(async () => {
    if (!projectId) return;
    const res = await fetch(`/api/documents?project=${encodeURIComponent(projectId)}`);
    if (!res.ok) return;
    const body = (await res.json()) as { settings: { documents: DocumentTab[] } };
    setDocuments(body.settings.documents.map((d) => ({ id: d.id, name: d.name })));
  }, [projectId]);
  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);
  // a catalog write updates the documents of the project in place (app.ui.refresh R1)
  const reloadDocuments = useCallback(() => void loadDocuments(), [loadDocuments]);
  useOnCatalogRefresh(reloadDocuments);

  const root = projects.find((p) => p.project?.id === projectId)?.root ?? '';
  const tab = params.get('tab') ?? 'spec';
  const open = (next: string) => router.replace(next === 'spec' ? '/doc' : `/doc?tab=${encodeURIComponent(next)}`);
  const current = tab.startsWith('d:') ? documents.find((d) => `d:${d.id}` === tab) : undefined;
  const tabs: { id: string; label: string }[] = [{ id: 'spec', label: t('doc.tabSpec') }, ...documents.map((d) => ({ id: `d:${d.id}`, label: d.name })), { id: 'settings', label: t('doc.tabSettings') }];
  const active = tab === 'settings' || current ? tab : 'spec';

  return (
    <div className="min-h-full bg-bg">
      <div className="max-w-4xl mx-auto px-8 py-8">
        <div className="mb-4 flex items-center gap-3">
          <h1 className="text-2xl font-bold">{t('nav.doc')}</h1>
          <FormHelpHint hintKey="doc" />
          {projects.length > 1 && (
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="px-3 py-2 border border-border-strong rounded bg-surface text-fg">
              {projects.map((p) => (
                <option key={p.root} value={p.project?.id}>
                  {p.project?.name}
                </option>
              ))}
            </select>
          )}
        </div>
        {!projects.length && <p className="text-muted">{t('doc.openProject')}</p>}
        {projectId && (
          <>
            <div role="tablist" aria-label={t('doc.tabs')} data-testid="doc-tabs" className="mb-6 flex flex-wrap gap-1 border-b border-border">
              {tabs.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  aria-selected={active === x.id}
                  data-tab={x.id}
                  onClick={() => open(x.id)}
                  className={`px-3 py-2 text-sm -mb-px border-b-2 ${active === x.id ? 'border-accent text-fg font-medium' : 'border-transparent text-meta hover:text-fg'}`}
                >
                  {x.label}
                </button>
              ))}
            </div>
            {active === 'spec' && <SpecTab projects={projects} setProjects={setProjects} projectId={projectId} />}
            {current && <DocumentPreview key={`${projectId}:${current.id}`} root={root} document={current} />}
            {active === 'settings' && (
              <DocumentsSettings
                projectId={projectId}
                onSaved={() => {
                  markDocumentsChanged();
                  void loadDocuments();
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
