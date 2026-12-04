import type { ProjectModel } from '../../project/model';
import { primaryLanguage, projectLanguages } from '../../project/model';
import { checkLogo, textProblems, type DocumentsFile, type SettingsError } from '../../project/documents';
import { messagesFor } from '../messages';
import type { ResolvedDocument } from './profiles';

/**
 * Says what keeps a document from being final (PRODUCTCREATOR-19, spec.document.check). A document that is not ready can
 * still be exported, but every page carries the watermark "Draft". Every issue names its place and how to fix it.
 */
export type IssueSeverity = 'blocker' | 'warning';
export interface DocumentIssue {
  code: string;
  severity: IssueSeverity;
  /** Entry, setting or block */
  target?: string;
  message: string;
}

export const BLOCKER_CODES = {
  all: ['settings_broken', 'model_errors', 'logo_missing', 'scope_empty', 'scope_unknown', 'diagram_broken'],
  contract: ['party_missing', 'party_details_missing', 'signatory_missing', 'number_missing', 'version_missing', 'date_missing', 'open_questions', 'acceptance_missing', 'change_stale', 'change_conflict', 'untranslated_text', 'labels_missing', 'scope_incomplete', 'scope_no_match'],
} as const;
export const WARNING_CODES = ['scope_no_match', 'drafts_left_out', 'other_change', 'nothing_to_build', 'diagram_small', 'diagram_dense', 'font_fallback', 'page_numbers_unstable', 'image_missing', 'files_by_size'] as const;

const ROLE_FIX = (role: string) => `add a ${role} in the parties of the document`;

export function checkDocument(project: ProjectModel, files: DocumentsFile, r: ResolvedDocument, options: { settingsErrors?: SettingsError[] } = {}): DocumentIssue[] {
  const out: DocumentIssue[] = [];
  const blocker = (code: string, message: string, target?: string) => out.push({ code, severity: 'blocker', ...(target ? { target } : {}), message });
  const warning = (code: string, message: string, target?: string) => out.push({ code, severity: 'warning', ...(target ? { target } : {}), message });
  const contract = r.profile === 'contract';
  const doc = r.document;

  // every profile
  for (const e of options.settingsErrors ?? []) blocker('settings_broken', `${e.field}: ${e.message}`, e.field);
  const errors = r.spec.counts.errors;
  if (errors) blocker('model_errors', `The model has ${errors} error(s): fix them in the catalog (the Problems list names them)`, 'model');
  const logos: { file: string; target: string }[] = [
    ...r.parties.flatMap((p) => (p.party.logo ? [{ file: p.party.logo, target: `parties.${p.party.id}.logo` }] : [])),
    ...(r.brand?.logo ? [{ file: r.brand.logo, target: `brands.${r.brand.id}.logo` }] : []),
  ];
  for (const l of logos) {
    const e = checkLogo(project.root, l.file, l.target);
    if (e) blocker('logo_missing', `The logo of ${l.target} ${e.message}: choose another file`, l.target);
  }
  // the app exports one PDF; one file per page size is PRODUCTCREATOR-69
  if (r.diagrams.files === 'by_size') warning('files_by_size', 'files: by_size is set, but the app exports one PDF with every sheet: one file per page size is not available yet', 'diagrams.files');
  if (r.scope) {
    for (const p of r.scope.errors) {
      blocker(p.code === 'unknown_scope' ? 'scope_unknown' : 'scope_empty', `${doc.scope ? `Scope ${doc.scope}` : 'The scope'}: ${p.message}`, doc.scope ?? 'scope');
    }
    // a value without matches is a warning, in contract a blocker
    for (const w of r.scope.warnings) {
      const message = `${w.message}: remove it from the scope ${doc.scope ?? ''}`.trim();
      if (contract) blocker('scope_no_match', message, doc.scope);
      else warning('scope_no_match', message, doc.scope);
    }
  }

  if (contract) {
    const roles = new Set(r.parties.map((p) => p.role));
    for (const role of ['customer', 'contractor'] as const) if (!roles.has(role)) blocker('party_missing', `The document has no ${role}: ${ROLE_FIX(role)}`, `parties.${role}`);
    for (const p of r.parties) {
      if (!p.party.details?.length) blocker('party_details_missing', `The party ${p.party.id} has no details (tax id, address): add them to the party`, `parties.${p.party.id}`);
      if (!p.party.signatory?.name) blocker('signatory_missing', `The party ${p.party.id} has no signatory: add who signs for it`, `parties.${p.party.id}.signatory`);
    }
    if (!doc.number) blocker('number_missing', 'The document has no number: set it in the document settings', 'number');
    if (!doc.version) blocker('version_missing', 'The document has no version: set it in the document settings', 'version');
    if (!doc.date) blocker('date_missing', 'The document has no date: set it in the document settings', 'date');
    for (const f of r.spec.features) {
      if (f.data.open_questions?.length) blocker('open_questions', `The feature ${f.data.id} has open questions: answer them or move the feature out of the scope`, f.data.id);
      // every included feature needs acceptance criteria in its agreed version: new, changed or in place
      if (!f.data.acceptance?.length) blocker('acceptance_missing', `The feature ${f.data.id} has no acceptance criteria in the agreed version: add them`, f.data.id);
    }
    for (const c of r.badChanges) blocker(c.reason === 'stale' ? 'change_stale' : 'change_conflict', `The approved change ${c.change} ${c.reason === 'stale' ? `is stale for ${c.entry}: propose it again` : `conflicts with another approved change on ${c.entry}: merge them`}`, c.change);
    // texts in the language of the document: untranslated and stale ones, and labels
    const primary = primaryLanguage(project);
    const language = r.language;
    let problems = r.spec.untranslated;
    for (const p of files.parties) if (r.parties.some((x) => x.party.id === p.id)) problems += textProblems('party', p, language, primary).length;
    if (r.brand) problems += textProblems('brand', files.brands.find((b) => b.id === r.brand?.id) ?? r.brand, language, primary).length;
    const raw = files.documents.find((d) => d.id === doc.id);
    if (raw) problems += textProblems('document', raw, language, primary).length;
    if (problems) blocker('untranslated_text', `${problems} text(s) are not translated into ${language} or are stale: translate them`, 'translations');
    if (messagesFor(language).fallback) blocker('labels_missing', `There are no headings and labels in ${language}: the document would be in English`, 'language');
    for (const i of r.incomplete) {
      const where = i.where === 'change' ? `only in the approved change ${i.change}, which is not applied to this document` : i.where === 'draft' ? 'only as a draft' : 'nowhere in the agreed model';
      blocker('scope_incomplete', `${i.entry} needs ${i.needs}, which is ${where}: add it to the scope or agree it first`, i.entry);
    }
    if (r.leftOut.drafts || r.leftOut.draftChanges) warning('drafts_left_out', `${r.leftOut.drafts} draft entr${r.leftOut.drafts === 1 ? 'y' : 'ies'} and ${r.leftOut.draftChanges} draft change(s) were left out`, 'drafts');
    for (const o of r.otherChanges) warning('other_change', `${o.entry} has the approved change ${o.change}, which is not applied to this document`, o.entry);
    const empty = ![...(r.subject?.entries.values() ?? [])].some((s) => s.state !== 'in_place' || s.removed.length);
    if (empty) warning('nothing_to_build', 'The subject of the work is empty: nothing is new or changed', 'subject');
  }
  void projectLanguages;
  return out;
}

/** Blockers keep a document from being final: every page then carries the watermark */
export const hasBlockers = (issues: DocumentIssue[]) => issues.some((i) => i.severity === 'blocker');
