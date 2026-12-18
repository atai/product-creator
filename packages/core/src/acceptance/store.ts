/**
 * Acceptance results of criteria (PRODUCTCREATOR-55, catalog.acceptance.record): a result of a criterion of a feature
 * (a run of its verify command, a manual or an external acceptance) is kept in
 * `<catalog folder of the component>/acceptance/<feature id>.yml`, in the order it was recorded, apart from the feature
 * file: saving a result changes neither the feature, nor its dates, lifecycle or approval.
 *
 * The state of a criterion comes from its latest result and the fingerprint of the criterion text it was recorded for:
 * accepted (passed, criterion unchanged), failed, outdated (the criterion changed after the result) or not accepted
 * (no result).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import type { Feature, FeatureAcceptance } from '../types';
import type { ProjectModel } from '../project/model';
import type { CatalogModel, ModelEntry } from '../validation/model';
import { fingerprint } from '../i18n';
import { writeFileAtomic } from '../repository/atomic';
import { isoNow } from '../repository/dates';
import { compareEn } from '../utils/sort';

export const ACCEPTANCE_DIR = 'acceptance';
export const ACCEPTANCE_WAYS = ['run', 'manual', 'external'] as const;
export const ACCEPTANCE_OUTCOMES = ['pass', 'fail'] as const;
export type AcceptanceWay = (typeof ACCEPTANCE_WAYS)[number];
export type AcceptanceOutcome = (typeof ACCEPTANCE_OUTCOMES)[number];
export type CriterionState = 'accepted' | 'failed' | 'outdated' | 'not_accepted';

/** One recorded result: the stored record */
export interface AcceptanceResult {
  criterion: string;
  way: AcceptanceWay;
  outcome: AcceptanceOutcome;
  /** The release, commit or build it was checked on */
  version: string;
  recorded_by: string;
  /** ISO 8601 date-time in UTC, set when saved */
  date: string;
  /** Fingerprint of the criterion text (given, when, then, text, verify) the result was recorded for */
  fingerprint: string;
  /** An http(s) link or a file of the repository */
  evidence?: string;
  note?: string;
}

export interface AcceptanceFile {
  feature: string;
  results: AcceptanceResult[];
}

/** A criterion with its state, the latest result and the history (oldest first) */
export interface CriterionView {
  id: string;
  state: CriterionState;
  latest?: AcceptanceResult;
  history: AcceptanceResult[];
}

export interface FeatureAcceptanceView {
  feature: string;
  criteria: CriterionView[];
  /** Criteria in the state accepted */
  accepted: number;
  total: number;
}

export interface AcceptanceList {
  /** Version of the project (package.json of its root), the default of a new result; null when it has none */
  version: string | null;
  features: FeatureAcceptanceView[];
}

/** A result that is refused: `field` names what is wrong */
export interface AcceptanceError {
  field: string;
  message: string;
}

/** Fingerprint of what a criterion says: its text and its verify; a change of either outdates the results */
export const criterionFingerprint = (a: FeatureAcceptance): string => fingerprint(JSON.stringify([a.given ?? '', a.when ?? '', a.then ?? '', a.text ?? '', a.verify ?? '']));

/** The catalog folder of the component a feature file is in: the parent of its features/ (or functions/) folder */
export function catalogFolderOf(featureFile: string): string {
  const dir = path.dirname(featureFile);
  for (let d = dir; d !== path.dirname(d); d = path.dirname(d)) {
    if (path.basename(d) === 'features' || path.basename(d) === 'functions') return path.dirname(d);
  }
  return dir;
}

/** The acceptance file of a feature of the model; null when the feature has no file */
export const acceptanceFileOf = (entry: ModelEntry<Feature>): string | null => (entry.file ? path.join(catalogFolderOf(entry.file), ACCEPTANCE_DIR, `${entry.data.id}.yml`) : null);

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The results of a file in the order they were recorded; an unreadable file has none */
export function readAcceptanceFile(file: string | null): AcceptanceResult[] {
  if (!file || !fs.existsSync(file)) return [];
  try {
    const data = yaml.load(fs.readFileSync(file, 'utf-8'));
    const list = isRec(data) && Array.isArray(data.results) ? data.results : [];
    return list.filter((r): r is AcceptanceResult => isRec(r) && typeof r.criterion === 'string' && (r.outcome === 'pass' || r.outcome === 'fail'));
  } catch {
    return [];
  }
}

export function criterionState(latest: AcceptanceResult | undefined, criterion: FeatureAcceptance): CriterionState {
  if (!latest) return 'not_accepted';
  if (latest.fingerprint !== criterionFingerprint(criterion)) return 'outdated';
  return latest.outcome === 'pass' ? 'accepted' : 'failed';
}

/** States of the criteria of a feature from the results of its file */
export function viewOf(feature: Feature, results: AcceptanceResult[]): FeatureAcceptanceView {
  const criteria = (feature.acceptance ?? []).map((a): CriterionView => {
    const history = results.filter((r) => r.criterion === a.id);
    const latest = history[history.length - 1];
    return { id: a.id, state: criterionState(latest, a), ...(latest ? { latest } : {}), history };
  });
  return { feature: feature.id, criteria, accepted: criteria.filter((c) => c.state === 'accepted').length, total: criteria.length };
}

export const featureAcceptance = (entry: ModelEntry<Feature>): FeatureAcceptanceView => viewOf(entry.data, readAcceptanceFile(acceptanceFileOf(entry)));

/** Version of the project: the `version` of package.json in its root */
export function projectVersion(project: ProjectModel): string | null {
  try {
    const v = (JSON.parse(fs.readFileSync(path.join(project.root, 'package.json'), 'utf-8')) as { version?: unknown }).version;
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

/** States of every feature of the model that belongs to the project (or of one feature); features without criteria are left out */
export function listAcceptance(project: ProjectModel, model: CatalogModel, featureId?: string): AcceptanceList {
  const components = new Set(project.components.map((c) => c.id));
  const features = model.features
    .filter((e) => e.data.lifecycle !== 'removed' && e.component && components.has(e.component) && (!featureId || e.data.id === featureId))
    .map(featureAcceptance)
    .filter((v) => v.total > 0)
    .sort((a, b) => compareEn(a.feature, b.feature));
  return { version: projectVersion(project), features };
}

/** The states of all features of the project by feature id, for the spec and the checks; features without a result have no entry */
export function acceptanceIndex(project: ProjectModel, model: CatalogModel): Map<string, FeatureAcceptanceView> {
  const out = new Map<string, FeatureAcceptanceView>();
  const components = new Set(project.components.map((c) => c.id));
  for (const e of model.features) {
    if (!e.component || !components.has(e.component) || !e.data.acceptance?.length) continue;
    const results = readAcceptanceFile(acceptanceFileOf(e));
    if (results.length) out.set(e.data.id, viewOf(e.data, results));
  }
  return out;
}

export type RecordResult = { ok: true; feature: FeatureAcceptanceView; result: AcceptanceResult; file: string } | { ok: false; status: number; error: AcceptanceError };

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const refuse = (field: string, message: string, status = 400): RecordResult => ({ ok: false, status, error: { field, message } });

/** Is the evidence an http(s) link or an existing file inside the project root */
function evidenceProblem(project: ProjectModel, evidence: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(evidence)) {
    try {
      const u = new URL(evidence);
      return u.protocol === 'http:' || u.protocol === 'https:' ? null : 'evidence must be an http(s) link or a file of the repository';
    } catch {
      return 'evidence is not a valid link';
    }
  }
  const root = path.resolve(project.root);
  const file = path.resolve(root, evidence);
  if (path.isAbsolute(evidence) || !file.startsWith(root + path.sep)) return 'evidence must be an http(s) link or a file inside the repository';
  return fs.existsSync(file) && fs.statSync(file).isFile() ? null : `the evidence file "${evidence}" does not exist in the repository`;
}

/**
 * Checks and saves a result: `body` = { feature, criterion, way, outcome, version, evidence?, note?, recorded_by? }.
 * A refused result names its field and changes nothing; the feature file is never written.
 */
export function recordAcceptance(project: ProjectModel, model: CatalogModel, body: unknown, now: Date = new Date()): RecordResult {
  const raw = isRec(body) ? body : {};
  if (!isText(raw.feature)) return refuse('feature', 'feature is required');
  const components = new Set(project.components.map((c) => c.id));
  const entry = model.features.find((e) => e.data.id === raw.feature && e.component && components.has(e.component) && e.data.lifecycle !== 'removed');
  if (!entry) return refuse('feature', `feature "${raw.feature}" does not exist`, 404);
  const criterion = (entry.data.acceptance ?? []).find((a) => a.id === raw.criterion);
  if (!isText(raw.criterion) || !criterion) return refuse('criterion', `${isText(raw.criterion) ? `feature ${entry.data.id} has no criterion "${raw.criterion}"` : 'criterion is required'} (criteria: ${(entry.data.acceptance ?? []).map((a) => a.id).join(', ') || 'none'})`);
  if (typeof raw.way !== 'string' || !(ACCEPTANCE_WAYS as readonly string[]).includes(raw.way)) return refuse('way', `way must be one of ${ACCEPTANCE_WAYS.join(', ')}`);
  if (typeof raw.outcome !== 'string' || !(ACCEPTANCE_OUTCOMES as readonly string[]).includes(raw.outcome)) return refuse('outcome', `outcome must be one of ${ACCEPTANCE_OUTCOMES.join(', ')}`);
  if (!isText(raw.version)) return refuse('version', 'version is required: the release, commit or build the criterion was checked on');
  if (raw.evidence !== undefined && raw.evidence !== null && raw.evidence !== '') {
    if (typeof raw.evidence !== 'string') return refuse('evidence', 'evidence must be text');
    const problem = evidenceProblem(project, raw.evidence.trim());
    if (problem) return refuse('evidence', problem);
  }
  if (raw.note !== undefined && raw.note !== null && typeof raw.note !== 'string') return refuse('note', 'note must be text');
  if (raw.recorded_by !== undefined && raw.recorded_by !== null && typeof raw.recorded_by !== 'string') return refuse('recorded_by', 'recorded_by must be text');
  const file = acceptanceFileOf(entry);
  if (!file) return refuse('feature', `feature "${entry.data.id}" has no file`, 500);
  const evidence = typeof raw.evidence === 'string' ? raw.evidence.trim() : '';
  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  const result: AcceptanceResult = {
    criterion: criterion.id,
    way: raw.way as AcceptanceWay,
    outcome: raw.outcome as AcceptanceOutcome,
    version: raw.version.trim(),
    recorded_by: isText(raw.recorded_by) ? raw.recorded_by.trim() : os.userInfo().username,
    date: isoNow(now),
    fingerprint: criterionFingerprint(criterion),
    ...(evidence ? { evidence } : {}),
    ...(note ? { note } : {}),
  };
  const results = [...readAcceptanceFile(file), result];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, yaml.dump({ feature: entry.data.id, results } satisfies AcceptanceFile, { lineWidth: -1, noRefs: true }));
  return { ok: true, feature: viewOf(entry.data, results), result, file };
}
