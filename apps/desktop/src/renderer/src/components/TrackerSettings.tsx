import { useCallback, useEffect, useState } from 'react';
import type { ProjectModel, TrackerConfig } from '@pc/core/project/model';
import { t } from '@/i18n';

/**
 * Settings → Issue tracker (PRODUCTCREATOR-40, tracker.connection.edit): the tracker of the open project (kind, server, issue link, project key,
 * Vault, environment variable) is saved to product-creator.yml. A typed token goes only to the token file of the project in the app data folder
 * and is never shown again; the section names the source that gives the token now, and Check connection shows the answer of the tracker or the reason.
 */
const btn = 'px-3 py-1.5 rounded border border-border-strong bg-surface text-sm hover:bg-bg disabled:opacity-50';
const input = 'mt-1 block w-full rounded border border-border-strong px-2 py-1 text-sm';

interface TrackerState {
  kinds: string[];
  tracker: TrackerConfig | null;
  source: 'vault' | 'file' | 'env' | null;
  reason: string | null;
  tokenFile: boolean;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-meta">{hint}</span>}
    </label>
  );
}

const errorOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export default function TrackerSettings() {
  const [projects, setProjects] = useState<{ root: string; project: ProjectModel }[]>([]);
  const [root, setRoot] = useState('');
  const [state, setState] = useState<TrackerState | null>(null);
  const [kind, setKind] = useState('');
  const [url, setUrl] = useState('');
  const [issueUrl, setIssueUrl] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [vaultAddress, setVaultAddress] = useState('');
  const [vaultPath, setVaultPath] = useState('');
  const [vaultField, setVaultField] = useState('');
  const [tokenEnv, setTokenEnv] = useState('');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [connection, setConnection] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const project = projects.find((p) => p.root === root)?.project;

  const load = useCallback(async (projectId: string) => {
    const res = await fetch(`/api/tracker?project=${encodeURIComponent(projectId)}`);
    const body = (await res.json()) as TrackerState;
    setState(body);
    const tr = body.tracker;
    setKind(tr?.kind ?? '');
    setUrl(tr?.url ?? '');
    setIssueUrl(tr?.issueUrl ?? '');
    setProjectKey(tr?.project ?? '');
    setVaultAddress(tr?.vault?.address ?? '');
    setVaultPath(tr?.vault?.path ?? '');
    setVaultField(tr?.vault?.field ?? '');
    setTokenEnv(tr?.token_env ?? '');
  }, []);

  useEffect(() => {
    void window.pc.workspace.get().then((info) => {
      const open = info.projects.flatMap((p) => (p.project ? [{ root: p.root, project: p.project }] : []));
      setProjects(open);
      setRoot((current) => current || open[0]?.root || '');
    });
  }, []);
  useEffect(() => {
    if (project) void load(project.id);
  }, [project?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projects.length) {
    return (
      <section className="rounded border border-border bg-surface p-5 mb-6" data-testid="tracker-section">
        <h2 className="text-xl font-semibold">{t('settings.tracker.title')}</h2>
        <p className="text-sm text-muted mt-1">{t('settings.tracker.noProject')}</p>
      </section>
    );
  }

  const trimmed = (v: string) => v.trim() || undefined;
  const save = async () => {
    if (!project) return;
    setBusy(true);
    setMessage(null);
    const tracker: TrackerConfig | null = issueUrl.trim()
      ? {
          issueUrl: issueUrl.trim(),
          ...(trimmed(kind) ? { kind: kind.trim() } : {}),
          ...(trimmed(url) ? { url: url.trim() } : {}),
          ...(trimmed(projectKey) ? { project: projectKey.trim() } : {}),
          ...(trimmed(vaultAddress) && trimmed(vaultPath) ? { vault: { address: vaultAddress.trim(), path: vaultPath.trim(), ...(trimmed(vaultField) ? { field: vaultField.trim() } : {}) } } : {}),
          ...(trimmed(tokenEnv) ? { token_env: tokenEnv.trim() } : {}),
        }
      : null;
    try {
      const result = await window.pc.editor.updateProject(root, { tracker });
      if (!result.ok) setMessage({ ok: false, text: result.error ?? '' });
      else {
        setMessage({ ok: true, text: t('settings.tracker.saved') });
        setProjects(result.info.projects.flatMap((p) => (p.project ? [{ root: p.root, project: p.project }] : [])));
        await load(project.id);
      }
    } catch (e) {
      setMessage({ ok: false, text: errorOf(e) });
    } finally {
      setBusy(false);
    }
  };

  const saveToken = async () => {
    if (!project || !token.trim()) return;
    setBusy(true);
    setMessage(null);
    const res = await fetch('/api/tracker/token', { method: 'POST', body: JSON.stringify({ project: project.id, token }) });
    // the typed token is forgotten by the form at once, saved or not
    setToken('');
    if (res.ok) {
      setMessage({ ok: true, text: t('settings.tracker.tokenSaved') });
      await load(project.id);
    } else setMessage({ ok: false, text: ((await res.json()) as { error?: string }).error ?? '' });
    setBusy(false);
  };

  const forgetToken = async () => {
    if (!project) return;
    await fetch(`/api/tracker/token?project=${encodeURIComponent(project.id)}`, { method: 'DELETE' });
    setMessage({ ok: true, text: t('settings.tracker.tokenForgotten') });
    await load(project.id);
  };

  const check = async () => {
    if (!project) return;
    setBusy(true);
    setConnection(null);
    const res = await fetch('/api/tracker/connection', { method: 'POST', body: JSON.stringify({ project: project.id }) });
    const body = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    setConnection(body.ok ? { ok: true, text: t('settings.tracker.connected', { message: body.message ?? '' }) } : { ok: false, text: t('settings.tracker.failed', { message: body.message ?? body.error ?? '' }) });
    setBusy(false);
    await load(project.id);
  };

  const sourceText = state ? (state.source ? t(`settings.tracker.source.${state.source}`) : t('settings.tracker.source.none', { reason: state.reason ?? '' })) : '';

  return (
    <section className="rounded border border-border bg-surface p-5 mb-6" data-testid="tracker-section">
      <h2 className="text-xl font-semibold">{t('settings.tracker.title')}</h2>
      <p className="text-sm text-muted mt-1 mb-4">{t('settings.tracker.lead')}</p>
      <div className="grid grid-cols-2 gap-3">
        {projects.length > 1 && (
          <Field label={t('settings.tracker.project')}>
            <select className={input} value={root} onChange={(e) => setRoot(e.target.value)} data-testid="tracker-project">
              {projects.map((p) => (
                <option key={p.root} value={p.root}>
                  {p.project.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t('settings.tracker.kind')}>
          <select className={input} value={kind} onChange={(e) => setKind(e.target.value)} data-testid="tracker-kind">
            <option value="">{t('settings.tracker.kindNone')}</option>
            {(state?.kinds ?? []).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('settings.tracker.server')}>
          <input className={input} value={url} placeholder="https://example.youtrack.cloud" onChange={(e) => setUrl(e.target.value)} data-testid="tracker-url" />
        </Field>
        <Field label={t('settings.tracker.issueUrl')} hint={t('ws.issueUrlHint')}>
          <input className={input} value={issueUrl} placeholder="https://example.youtrack.cloud/issue/{id}" onChange={(e) => setIssueUrl(e.target.value)} data-testid="tracker-issue-url" />
        </Field>
        <Field label={t('settings.tracker.projectKey')} hint={t('settings.tracker.projectKeyHint')}>
          <input className={input} value={projectKey} onChange={(e) => setProjectKey(e.target.value)} data-testid="tracker-project-key" />
        </Field>
        <Field label={t('settings.tracker.tokenEnv')}>
          <input className={input} value={tokenEnv} placeholder={'YOUTRACK_TOKEN'} onChange={(e) => setTokenEnv(e.target.value)} data-testid="tracker-token-env" />
        </Field>
        <Field label={t('settings.tracker.vaultAddress')}>
          <input className={input} value={vaultAddress} placeholder="https://vault.example.com" onChange={(e) => setVaultAddress(e.target.value)} data-testid="tracker-vault-address" />
        </Field>
        <Field label={t('settings.tracker.vaultPath')}>
          <input className={input} value={vaultPath} placeholder="secret/data/youtrack" onChange={(e) => setVaultPath(e.target.value)} data-testid="tracker-vault-path" />
        </Field>
        <Field label={t('settings.tracker.vaultField')}>
          <input className={input} value={vaultField} placeholder="token" onChange={(e) => setVaultField(e.target.value)} data-testid="tracker-vault-field" />
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button className={btn} disabled={busy} onClick={() => void save()} data-testid="tracker-save">
          {t('settings.tracker.save')}
        </button>
        {message && (
          <span className={`text-sm ${message.ok ? 'text-success-fg' : 'text-danger-fg'}`} role={message.ok ? 'status' : 'alert'} data-testid="tracker-message">
            {message.text}
          </span>
        )}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 items-end">
        <Field label={t('settings.tracker.token')} hint={t('settings.tracker.tokenHint')}>
          <input className={input} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} data-testid="tracker-token" />
        </Field>
        <div className="flex gap-2">
          <button className={btn} disabled={busy || !token.trim()} onClick={() => void saveToken()} data-testid="tracker-token-save">
            {t('settings.tracker.tokenSave')}
          </button>
          {state?.tokenFile && (
            <button className={btn} disabled={busy} onClick={() => void forgetToken()} data-testid="tracker-token-forget">
              {t('settings.tracker.tokenForget')}
            </button>
          )}
        </div>
      </div>
      <p className="text-sm mt-3" data-testid="tracker-source" data-source={state?.source ?? 'none'}>
        {t('settings.tracker.source', { source: sourceText })}
      </p>

      <div className="mt-3 flex items-center gap-3">
        <button className={btn} disabled={busy} onClick={() => void check()} data-testid="tracker-check">
          {t('settings.tracker.check')}
        </button>
        {connection && (
          <span className={`text-sm ${connection.ok ? 'text-success-fg' : 'text-danger-fg'}`} data-testid="tracker-connection" data-ok={connection.ok ? '1' : '0'}>
            {connection.text}
          </span>
        )}
      </div>
    </section>
  );
}
