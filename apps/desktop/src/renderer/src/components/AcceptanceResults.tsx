import { useCallback, useEffect, useState } from 'react';
import type { AcceptanceResult, CriterionState, CriterionView, FeatureAcceptanceView } from '@pc/core/acceptance/store';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { t, type MessageKey } from '@/i18n';

/**
 * Acceptance results on the page of a feature (PRODUCTCREATOR-55, catalog.acceptance.edit): next to each criterion its
 * state with the date, version and evidence of the latest result, the history on a click, and a short form that records a
 * result through POST /api/acceptance. A refused result shows its reason at its field.
 */
export interface Acceptance {
  /** By criterion id */
  criteria: Record<string, CriterionView>;
  /** Version of the project: the default of a new result */
  version: string;
  reload: () => void;
}

/** The states of the criteria of a feature (GET /api/acceptance) */
export function useAcceptance(featureId: string): Acceptance {
  const [state, setState] = useState<{ criteria: Record<string, CriterionView>; version: string }>({ criteria: {}, version: '' });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let alive = true;
    fetch(`/api/acceptance?feature=${encodeURIComponent(featureId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { version: string | null; features: FeatureAcceptanceView[] } | null) => {
        if (alive) setState({ criteria: Object.fromEntries((data?.features[0]?.criteria ?? []).map((c) => [c.id, c])), version: data?.version ?? '' });
      })
      .catch(() => alive && setState({ criteria: {}, version: '' }));
    return () => {
      alive = false;
    };
  }, [featureId, tick]);
  // a catalog write updates the results in place (app.ui.refresh R1)
  useOnCatalogRefresh(reload);
  return { ...state, reload };
}

const TONE: Record<CriterionState, string> = {
  accepted: 'bg-success-muted text-success-fg',
  failed: 'bg-danger-soft text-danger-fg-strong',
  outdated: 'bg-warn-muted text-warn-fg',
  not_accepted: 'bg-surface-muted text-fg',
};

const btn = 'px-2 py-1 rounded border border-border-strong bg-surface text-xs hover:bg-bg disabled:opacity-50';
const input = 'mt-1 block w-full rounded border border-border-strong px-2 py-1 text-sm';
const FIELDS = ['way', 'outcome', 'version', 'evidence', 'note'] as const;
const isLink = (value: string) => /^https?:\/\//i.test(value);

function Evidence({ value }: { value?: string }) {
  if (!value) return null;
  return isLink(value) ? (
    <a href={value} target="_blank" rel="noreferrer" className="text-accent-fg underline" data-testid="acceptance-evidence-link">
      {t('acceptance.evidence')}
    </a>
  ) : (
    <span className="font-mono" data-testid="acceptance-evidence-file">
      {value}
    </span>
  );
}

function ResultLine({ result }: { result: AcceptanceResult }) {
  return (
    <span data-testid="acceptance-result">
      {t('acceptance.result', { date: result.date.slice(0, 10), version: result.version })}
      {result.evidence && (
        <>
          {', '}
          <Evidence value={result.evidence} />
        </>
      )}
    </span>
  );
}

function RecordForm({ feature, criterion, version, onSaved, onCancel }: { feature: string; criterion: string; version: string; onSaved: () => void; onCancel: () => void }) {
  const [way, setWay] = useState('manual');
  const [outcome, setOutcome] = useState('pass');
  const [ver, setVer] = useState(version);
  const [evidence, setEvidence] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  // the version of the project arrives after the page: it fills the field while nothing was typed
  useEffect(() => setVer((v) => v || version), [version]);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const r = await fetch('/api/acceptance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ feature, criterion, way, outcome, version: ver, evidence, note }) });
      const body = (await r.json()) as { error?: string; field?: string };
      if (r.ok) onSaved();
      else {
        const field = body.field && (FIELDS as readonly string[]).includes(body.field) ? body.field : 'form';
        setErrors({ [field]: (body.error ?? t('acceptance.failedSave')).replace(/^[a-z_]+: /, '') });
      }
    } catch {
      setErrors({ form: t('acceptance.failedSave') });
    } finally {
      setBusy(false);
    }
  };
  const problem = (field: string) =>
    errors[field] ? (
      <span className="block text-xs text-danger-fg" role="alert" data-testid={`acceptance-error-${field}`}>
        {errors[field]}
      </span>
    ) : null;
  return (
    <div className="mt-2 ml-6 max-w-xl space-y-2 rounded border border-border p-3" data-testid="acceptance-form">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-meta">
          {t('acceptance.form.way')}
          <select className={input} value={way} onChange={(e) => setWay(e.target.value)} data-testid="acceptance-way">
            {(['run', 'manual', 'external'] as const).map((w) => (
              <option key={w} value={w}>
                {t(`acceptance.way.${w}`)}
              </option>
            ))}
          </select>
          {problem('way')}
        </label>
        <label className="text-xs text-meta">
          {t('acceptance.form.outcome')}
          <select className={input} value={outcome} onChange={(e) => setOutcome(e.target.value)} data-testid="acceptance-outcome">
            {(['pass', 'fail'] as const).map((o) => (
              <option key={o} value={o}>
                {t(`acceptance.outcome.${o}`)}
              </option>
            ))}
          </select>
          {problem('outcome')}
        </label>
      </div>
      <label className="block text-xs text-meta">
        {t('acceptance.form.version')}
        <input className={input} value={ver} placeholder={t('acceptance.form.versionHint')} onChange={(e) => setVer(e.target.value)} data-testid="acceptance-version" />
        {problem('version')}
      </label>
      <label className="block text-xs text-meta">
        {t('acceptance.form.evidence')}
        <input className={input} value={evidence} placeholder={t('acceptance.form.evidenceHint')} onChange={(e) => setEvidence(e.target.value)} data-testid="acceptance-evidence" />
        {problem('evidence')}
      </label>
      <label className="block text-xs text-meta">
        {t('acceptance.form.note')}
        <textarea className={input} rows={2} value={note} onChange={(e) => setNote(e.target.value)} data-testid="acceptance-note" />
        {problem('note')}
      </label>
      {problem('form')}
      <div className="flex gap-2">
        <button type="button" className="px-3 py-1.5 rounded bg-accent text-on text-sm hover:bg-accent-hover disabled:opacity-50" disabled={busy} onClick={() => void save()} data-testid="acceptance-save">
          {t('acceptance.form.save')}
        </button>
        <button type="button" className={btn} disabled={busy} onClick={onCancel} data-testid="acceptance-cancel">
          {t('acceptance.form.cancel')}
        </button>
      </div>
    </div>
  );
}

/** State, latest result, history and the form of one criterion */
export default function AcceptanceResults({ feature, criterion, acceptance }: { feature: string; criterion: string; acceptance: Acceptance }) {
  const [form, setForm] = useState(false);
  const [history, setHistory] = useState(false);
  const view = acceptance.criteria[criterion];
  const state: CriterionState = view?.state ?? 'not_accepted';
  const latest = view?.latest;
  return (
    <div className="ml-6 mt-1 text-xs" data-testid={`acceptance-${criterion}`} data-state={state}>
      <span className={`inline-block rounded px-2 py-0.5 ${TONE[state]}`} data-testid="acceptance-state">
        {t(`acceptance.state.${state}` as MessageKey)}
      </span>
      {latest && (
        <span className="ml-2 text-fg-2">
          <ResultLine result={latest} />
        </span>
      )}
      <button type="button" className={`ml-2 ${btn}`} onClick={() => setForm((v) => !v)} data-testid="acceptance-record">
        {t('acceptance.record')}
      </button>
      {view && view.history.length > 0 && (
        <button type="button" className={`ml-2 ${btn}`} onClick={() => setHistory((v) => !v)} data-testid="acceptance-history-toggle">
          {history ? t('acceptance.hideHistory') : t('acceptance.history', { count: view.history.length })}
        </button>
      )}
      {history && view && (
        <ul className="mt-1 ml-2 space-y-0.5 text-fg-2" data-testid="acceptance-history">
          {[...view.history].reverse().map((r, i) => (
            <li key={`${r.date}:${i}`}>
              <span className="font-medium">{t(`acceptance.outcome.${r.outcome}`)}</span> — {t(`acceptance.way.${r.way}`)}, <ResultLine result={r} />, {t('acceptance.by', { who: r.recorded_by })}
              {r.note && <span className="text-meta"> — {r.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {form && (
        <RecordForm
          feature={feature}
          criterion={criterion}
          version={acceptance.version}
          onCancel={() => setForm(false)}
          onSaved={() => {
            setForm(false);
            acceptance.reload();
          }}
        />
      )}
    </div>
  );
}
