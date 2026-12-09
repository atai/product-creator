import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { composeSpecBlocks, block, featureBlocks, refLinks } from '../human';
import { headingAnchor } from '../anchor';
import type { Messages } from '../messages';
import type { SpecFeature, SpecModel } from '../build';
import type { Block, ComposedDocument, ContentOf, PartyView } from './types';
import type { ResolvedDocument, ResolvedParty, EntrySubject, ItemState } from './profiles';
import { forAudience } from '../audience';
import featureSchema from '../../../schema/feature.schema.json';
import { compareEn } from '../../utils/sort';
import type { Feature } from '../../types';
import { issueLink } from '../../project/model';
import type { OwnText } from '../../project/documents';
import { literal, markPipes, withoutMarks } from './escape';

/**
 * The blocks of a document (PRODUCTCREATOR-19, spec.document.compose): the spec model and a resolved profile become a list
 * of universal blocks. The Markdown spec (human.ts) and the print layout are two renderers of such lists.
 */
const cell = (text: string | undefined) => markPipes((text ?? '').replace(/\s*\n\s*/g, ' '));
/** A name of an entry in a text that the print layout reads as inline Markdown: its brackets, stars and quotes are text (R12); never in a heading without an id of its own (the anchor comes from its text) */
const named = (text: string | undefined) => literal(cell(text));
const heading = (level: number, text: string, anchor?: string): Block => block('heading', { level, text }, { anchor: anchor ?? headingAnchor(text), keep: { withNext: true } });
const text = (value: string): Block => block('text', { text: value });
/** A line under a heading (a note, a status): it stays with what follows (spec.document.layout R9) */
const lead = (value: string): Block => block('text', { text: value }, { keep: { withNext: true } });

/** Anchor of an item of a feature: featureId#R1 */
export const itemAnchor = (featureId: string, itemId: string) => `${featureId}#${itemId}`;

function partyView(r: ResolvedParty, full: boolean): PartyView {
  const p = r.party;
  return {
    role: r.role,
    roleLabel: r.roleLabel,
    name: p.name,
    ...(p.shortName ? { shortName: p.shortName } : {}),
    details: full ? (p.details ?? []) : [],
    ...(p.logo ? { logo: p.logo } : {}),
    ...(full && p.signatory ? { signatory: p.signatory } : {}),
  };
}

/** The parties of a document; contract shows an empty marked place for a missing customer or contractor */
export function partyViews(r: ResolvedDocument): PartyView[] {
  const views = r.parties.map((p) => partyView(p, r.profile === 'contract'));
  if (r.profile === 'contract') {
    for (const role of ['customer', 'contractor'] as const) {
      if (!views.some((v) => v.role === role)) views.push({ role, roleLabel: r.messages.doc.roles[role], name: r.messages.doc.partyMissing, details: [], missing: true });
    }
  }
  return views;
}

function ownTexts(r: ResolvedDocument, place: OwnText['place']): Block[] {
  return (r.document.texts ?? []).filter((t) => t.place === place).flatMap((t) => [heading(3, t.title, `text-${t.id}`), text(t.body)]);
}

const stateLabel = (m: Messages, s: ItemState | undefined) => (s ? m.doc.state[s] : '');

/** Content fingerprint: the same content and settings give the same value; text, party, brand, logo, page and diagram setting all change it */
export function fingerprintOf(r: ResolvedDocument, blocks: Block[], root: string): string {
  const logo = (file: string | undefined) => {
    if (!file) return null;
    try {
      return createHash('sha256').update(fs.readFileSync(path.resolve(root, file))).digest('hex').slice(0, 12);
    } catch {
      return 'missing';
    }
  };
  const parties = r.parties.map((p) => ({ ...p.party, logoHash: logo(p.party.logo), i18n: undefined }));
  const brand = r.brand ? { ...r.brand, logoHash: logo(r.brand.logo), i18n: undefined } : null;
  const payload = JSON.stringify({ blocks, profile: r.profile, language: r.language, page: r.page, diagrams: r.diagrams, sections: r.sections, parties, brand, doc: { number: r.document.number, version: r.document.version, date: r.document.date, basis: r.document.basis, revisions: r.document.revisions } });
  return createHash('sha256').update(payload).digest('hex').slice(0, 12);
}

/** The document as blocks */
export function composeDocument(r: ResolvedDocument, options: { root?: string } = {}): ComposedDocument {
  const m = r.messages;
  const spec = r.spec;
  const sections = new Set(r.sections);
  const blocks: Block[] = [];
  const cover = block('cover', {
    title: r.document.name,
    subtitle: spec.project.name,
    ...(spec.scope ? { scope: spec.scope.name } : {}),
    profile: r.profile,
    ...(r.document.number ? { number: r.document.number } : {}),
    ...(r.document.version ? { version: r.document.version } : {}),
    ...(r.document.date ? { date: r.document.date } : {}),
    ...(r.document.basis ? { basis: r.document.basis } : {}),
    draft: false,
  }, { placement: 'wide', anchor: 'cover', keep: { whole: true } });
  blocks.push(cover);
  const views = partyViews(r);
  if (sections.has('parties') && views.length) blocks.push(block('parties', { heading: m.doc.parties, parties: views }, { placement: 'wide', anchor: 'parties', keep: { whole: true } }));
  let control: Block | undefined;
  if (sections.has('control')) {
    const rows = [
      ...(r.document.number ? [{ label: m.doc.number, value: r.document.number }] : []),
      ...(r.document.version ? [{ label: m.doc.version, value: r.document.version }] : []),
      ...(r.document.date ? [{ label: m.doc.date, value: r.document.date }] : []),
      ...(r.document.basis ? [{ label: m.doc.basis, value: r.document.basis }] : []),
      { label: m.doc.language, value: r.language },
      ...(spec.scope ? [{ label: m.doc.scope, value: spec.scope.name }] : []),
      { label: m.doc.fingerprint, value: '' },
    ];
    control = block('control', { heading: m.doc.control, rows, revisions: r.document.revisions ?? [], revisionLabels: { version: m.doc.revVersion, date: m.doc.revDate, summary: m.doc.revSummary } }, { placement: 'wide', anchor: 'control', keep: { whole: true } });
    blocks.push(control);
  }
  const contents = block('contents', { heading: m.contents, items: [] }, { placement: 'wide', anchor: 'contents' });
  blocks.push(contents);
  blocks.push(...ownTexts(r, 'intro'));

  if (r.profile === 'review') {
    const skip = new Set(['product', 'data', 'workflows', 'streams', 'changes', 'drafts', 'problems', 'glossary'].filter((s) => !sections.has(s)));
    blocks.push(...composeSpecBlocks(spec, m, { print: true, skip }));
  } else if (r.profile === 'contract') {
    blocks.push(...contractBlocks(r));
  } else {
    blocks.push(...overviewBlocks(r));
  }

  // signatures: a place per party, never split, with at least the previous block
  if (sections.has('signatures')) {
    blocks.push(...ownTexts(r, 'before_signatures'));
    const places = views.map((party) => ({ party, labels: { position: m.doc.sigPosition, name: m.doc.sigName, basis: m.doc.sigBasis, signature: m.doc.sigSignature, date: m.doc.sigDate, stamp: m.doc.sigStamp } }));
    blocks.push(block('signatures', { heading: m.doc.signatures, places }, { placement: 'wide', anchor: 'signatures', keep: { whole: true, withPrevious: true } }));
  }

  // contents: the level 2 headings, numbered by the order of the document
  (contents.content as ContentOf['contents']).items = blocks
    .filter((b) => (b.type === 'heading' && b.content.level === 2) || b.type === 'signatures')
    .map((b) => {
      const title = b.type === 'heading' ? b.content.text : (b.content as ContentOf['signatures']).heading;
      // R11: the number of the heading itself; signatures and diagrams have none
      const number = b.type === 'heading' ? /^(\d+)\.\s/.exec(title)?.[1] : undefined;
      return { text: title, level: 1, anchor: b.anchor, ...(number ? { number } : {}) };
    });
  const fingerprint = fingerprintOf(r, blocks, options.root ?? '.');
  if (control) {
    const rows = (control.content as ContentOf['control']).rows;
    rows[rows.length - 1].value = fingerprint;
  }
  // a print document shows text as people write it: the marks of escaped pipes (spec.document.compose R12) are gone
  const printed = blocks.map((b) => (b.type === 'diagram' ? b : withoutMarks(b)));
  return { id: r.document.id, profile: r.profile, language: r.language, title: r.document.name, blocks: printed, fingerprint };
}

// ---------------------------------------------------------------------------------------------------------------
// contract: the agreed state with the subject of the work apart from what is in place

function contractBlocks(r: ResolvedDocument): Block[] {
  const m = r.messages;
  const spec = r.spec;
  const sections = new Set(r.sections);
  const subject = r.subject?.entries ?? new Map<string, EntrySubject>();
  const out: Block[] = [];
  const marks: { head: Block }[] = [];
  const h2 = (title: string, anchor: string) => {
    const head = heading(2, title, anchor);
    marks.push({ head });
    out.push(head);
  };
  const subjectItems = (feature: SpecFeature) => subject.get(`feature:${feature.data.id}`);
  const featureName = new Map(spec.features.map((f) => [f.data.id, f.data.name]));
  // references to items of other features are links where the item has an anchor in this document, else the name of the feature (PRODUCTCREATOR-41)
  const links = refLinks(spec, (f, item) => item[0] === 'R' || (item[0] === 'C' && sections.has('constraints')) || (item[0] === 'A' && (subjectItems(f)?.items[`acceptance.${item}`] ?? 'in_place') !== 'in_place'));

  if (sections.has('product') && (spec.project.description || spec.project.vision)) {
    h2(m.product, 'product');
    if (spec.project.description) out.push(text(spec.project.description));
    if (spec.project.vision) out.push(text(spec.project.vision));
  }

  if (sections.has('subject')) {
    h2(m.doc.subject, 'subject');
    out.push(lead(`*${m.doc.subjectNote}*`));
    const lines: string[] = [];
    const anchors: string[] = [];
    for (const [key, s] of [...subject.entries()].sort((a, b) => compareEn(a[0], b[0]))) {
      const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
      const name = kind === 'feature' ? featureName.get(id) ?? id : id;
      const own = Object.entries(s.items).filter(([, st]) => st !== 'in_place');
      if (s.state === 'new' && kind === 'feature') {
        lines.push(`**${named(name)}** (\`${id}\`) — ${m.doc.state.new}`);
        anchors.push(id);
      } else if (own.length) {
        lines.push(`**${named(name)}** (\`${id}\`) — ${own.map(([k, st]) => `${k.split('.')[1]} ${m.doc.state[st]}`).join(', ')}`);
        anchors.push(id);
      }
      for (const rm of s.removed) {
        lines.push(`${m.doc.removedItems}: **${named(name)}** (\`${id}\`) ${rm.field}${rm.key ? ` ${rm.key}` : ''}${rm.text ? ` — ${markPipes(rm.text).replace(/\n/g, '\n  ')}` : ''}`);
        anchors.push(`${id}#removed-${rm.key ?? rm.field}`);
      }
    }
    out.push(lines.length ? block('items', { items: lines, anchors }) : text(m.doc.subjectEmpty));
  }

  // clauses: requirements with their anchors next to the numbers, constraints; acceptance has its own section.
  // Every number is unique: chapter 3, clause 3.1, requirement 3.1.1
  const chapter = marks.length + 1;
  h2(m.doc.clauses, 'clauses');
  let clause = 0;
  for (const f of spec.features) {
    clause += 1;
    const data = forAudience(f.data, featureSchema, 'human') as Partial<Feature>;
    const s = subjectItems(f);
    out.push(heading(3, `${chapter}.${clause} ${named(data.name)}`, f.data.id), block('meta', { parts: [`\`${f.data.id}\``, ...(s ? [`*${stateLabel(m, s.state)}*`] : [])] }, { keep: { withNext: true } }));
    if (data.description) out.push(text(data.description));
    const reqs = data.requirements ?? [];
    if (reqs.length) {
      out.push(
        block('items', {
          items: reqs.map((q, i) => `**${chapter}.${clause}.${i + 1}** ${links.text(cell(q.text))} *(${stateLabel(m, s?.items[`requirements.${q.id}`] ?? 'in_place')})* \`${itemAnchor(f.data.id, q.id)}\``),
          anchors: reqs.map((q) => itemAnchor(f.data.id, q.id)),
          ...(reqs.some((q) => f.references[q.id]?.referredBy.length) ? { anchorsInMarkdown: true as const } : {}),
        })
      );
    }
    if (sections.has('constraints') && data.constraints?.length) {
      out.push(block('items', { items: data.constraints.map((c) => `**${c.id}**${c.kind ? ` *${m.doc.constraintKind[c.kind] ?? c.kind}*` : ''} ${links.text(cell(c.text))}`), anchors: data.constraints.map((c) => itemAnchor(f.data.id, c.id)), ...(data.constraints.some((c) => f.references[c.id]?.referredBy.length) ? { anchorsInMarkdown: true as const } : {}) }));
    }
    if (f.screens.length) for (const sc of f.screens) out.push(block('screen', { screen: { id: sc.screen.id, title: sc.screen.title, file: sc.file, exists: sc.exists }, caption: `${sc.screen.id} — ${cell(sc.screen.title)}`, missingText: m.screenNotCaptured }));
  }
  if (!spec.features.length) out.push(text(m.none));

  if (sections.has('data') && spec.objects.length) {
    h2(m.data, 'data');
    for (const o of spec.objects) {
      out.push(heading(3, `${named(o.data.name)} (\`${o.data.id}\`)`, `object-${o.data.id}`));
      if (o.data.description) out.push(text(o.data.description));
      if (o.data.fields?.length) out.push(block('table', { header: [m.field, m.type, m.description], rows: o.data.fields.map((f) => [named(f.name), `\`${cell(f.type)}\``, cell(f.description)]) }, { placement: 'auto', keep: o.data.fields.length <= 8 ? { whole: true } : undefined }));
    }
  }
  if (sections.has('processes') && (spec.workflows.length || spec.streams.length)) {
    h2(m.doc.processes, 'processes');
    for (const w of spec.workflows) {
      out.push(heading(3, `${named(w.data.name ?? w.data.workflow)} (\`${w.data.workflow}\`)`, `workflow-${w.data.workflow}`));
      if (w.data.steps?.length) out.push(block('items', { ordered: true, items: w.data.steps.map((id) => `${named(featureName.get(id) ?? spec.outsideNames?.[id] ?? id)} (\`${id}\`)${spec.outsideNames?.[id] && !featureName.has(id) ? ` *(${m.doc.outsideFeature})*` : ''}`) }));
    }
    for (const st of spec.streams) {
      out.push(heading(3, `${named(st.data.name ?? st.data.stream)} (\`${st.data.stream}\`)`, `stream-${st.data.stream}`));
      if (st.data.goal) out.push(text(`**${m.goal}:** ${cell(st.data.goal)}`));
      if (st.data.stages?.length) out.push(block('table', { header: [m.stage, m.entryEvents, m.exitEvents], rows: st.data.stages.map((x) => [`**${x.id}** ${named(x.name)}`,(x.entry_events ?? []).map((e) => `\`${e}\``).join(', '), (x.exit_events ?? []).map((e) => `\`${e}\``).join(', ')]) }, { placement: 'auto' }));
    }
  }

  // acceptance: the criteria that apply to the subject of the work
  h2(m.doc.acceptance, 'acceptance');
  out.push(...ownTexts(r, 'before_acceptance'));
  out.push(lead(`*${m.doc.acceptanceNote}*`));
  // by feature (R10): the name and id of the feature, then its criteria; a feature without criteria in the subject is left out
  let any = false;
  for (const f of spec.features) {
    const data = forAudience(f.data, featureSchema, 'human') as Partial<Feature>;
    const s = subjectItems(f);
    const criteria: { text: string; anchor: string }[] = [];
    for (const a of data.acceptance ?? []) {
      const st = s?.items[`acceptance.${a.id}`] ?? 'in_place';
      if (st === 'in_place') continue;
      const parts = [a.given && `**${m.given}** ${links.text(cell(a.given))}`, a.when && `**${m.when}** ${links.text(cell(a.when))}`, a.then && `**${m.then}** ${links.text(cell(a.then))}`].filter(Boolean);
      criteria.push({ text: `\`${itemAnchor(f.data.id, a.id)}\` *(${stateLabel(m, st)})* ${[...parts, a.text ? links.text(cell(a.text)) : ''].filter(Boolean).join('; ')}`, anchor: itemAnchor(f.data.id, a.id) });
    }
    if (!criteria.length) continue;
    any = true;
    out.push(heading(3, `${named(data.name)} (\`${f.data.id}\`)`, `acceptance-${f.data.id}`), block('items', { items: criteria.map((c) => c.text), anchors: criteria.map((c) => c.anchor), ...(data.acceptance?.some((a) => f.references[a.id]?.referredBy.length) ? { anchorsInMarkdown: true as const } : {}) }));
  }
  if (!any) out.push(text(m.none));

  if (spec.scope) {
    h2(m.outsideScope, 'outside');
    out.push(lead(`*${m.outsideNote}*`));
    out.push(spec.scope.outside.length ? block('items', { items: spec.scope.outside.map((o) => `${named(o.name)} (\`${o.id}\`)`) }) : text(m.none));
  }
  // top-level clauses are numbered in the order they stay
  marks.forEach((mark, i) => {
    const h = mark.head as Extract<Block, { type: 'heading' }>;
    h.content.text = `${i + 1}. ${h.content.text}`;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// overview: grouped by goals; ids only on the overview diagram

function overviewBlocks(r: ResolvedDocument): Block[] {
  const m = r.messages;
  const spec = r.spec;
  const sections = new Set(r.sections);
  const out: Block[] = [];
  const told = new Set<string>();
  const byId = new Map(spec.features.map((f) => [f.data.id, f]));
  const streamName = new Map(spec.streams.map((s) => [s.data.stream, s.data.name ?? s.data.stream]));
  const goalLabel = (id: string) => spec.goals.find((g) => g.id === id)?.name ?? id;
  let n = 0;
  const chapter = (title: string, anchor: string): Block => {
    n += 1;
    return heading(2, `${n}. ${title}`, anchor);
  };
  const featureParagraph = (f: SpecFeature): Block => text(`**${named(f.data.name)}.** ${cell((forAudience(f.data, featureSchema, 'human') as Partial<Feature>).description) || ''}`.trim());
  for (const g of spec.goals) {
    out.push(chapter(`${named(g.name)}`, `goal-${g.id}`));
    if (g.description) out.push(text(`**${m.doc.goalValue}.** ${cell(g.description)}`));
    if (sections.has('streams') && g.streams.length) out.push(block('items', { items: g.streams.map((id) => named(streamName.get(id) ?? id)) }));
    const own = g.features.filter((id) => byId.has(id));
    if (!own.length && !g.streams.length) out.push(text(`*${m.doc.emptyGoal}*`));
    for (const id of own) {
      const f = byId.get(id) as SpecFeature;
      if (told.has(id)) {
        // a feature told under another goal: one link with its name (R12)
        out.push(block('text', { text: `[${literal(cell(f.data.name))}](#${itemFeatureAnchor(id)})` }));
        continue;
      }
      told.add(id);
      const para = featureParagraph(f);
      para.anchor = itemFeatureAnchor(id);
      out.push(para);
      if (sections.has('key_screens')) {
        const s = f.screens[0];
        if (s) out.push(block('screen', { screen: { id: s.screen.id, title: s.screen.title, file: s.file, exists: s.exists }, caption: cell(s.screen.title), missingText: m.screenNotCaptured }));
      }
      const others = f.goals.filter((x) => x !== g.id);
      if (others.length) out.push(text(`*${m.doc.alsoServes(others.map(goalLabel).join(', '))}*`));
    }
  }
  const rest = spec.features.filter((f) => !told.has(f.data.id));
  if (rest.length) {
    out.push(chapter(m.doc.noGoal, 'no-goal'));
    for (const f of rest) {
      told.add(f.data.id);
      const para = featureParagraph(f);
      para.anchor = itemFeatureAnchor(f.data.id);
      out.push(para);
    }
  }
  if (spec.scope) {
    out.push(chapter(m.outsideScope, 'outside'), lead(`*${m.outsideNote}*`));
    out.push(spec.scope.outside.length ? block('items', { items: spec.scope.outside.map((o) => `${named(o.name)}`) }) : text(m.none));
  }
  void issueLink;
  void featureBlocks;
  return out;
}

const itemFeatureAnchor = (id: string) => `feature-${id}`;

export type { ComposedDocument, SpecModel };
