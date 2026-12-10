import featureSchema from '../../schema/feature.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import businessObjectSchema from '../../schema/business-object.schema.json';
import { describe, DIFF_SKIP, isEmptyValue } from '../change/diff';
import { issueLink } from '../project/model';
import { kindOf, type BusinessObject, type Feature, type Stream, type Workflow } from '../types';
import { referencedType, typeKey } from '../validation/model';
import { itemIds, mapTextRefs, parseFieldRef } from '../validation/specRefs';
import type { ValidationIssue } from '../validation/model';
import { forAudience } from './audience';
import { headingAnchor } from './anchor';
import type { SpecFeature, SpecModel } from './build';
import type { Messages } from './messages';
import type { CriterionView } from '../acceptance/store';
import type { Block, ContentOf, Placement } from './document/types';
import { renderBlocksMarkdown } from './document/markdown';
import { literal, markPipes } from './document/escape';

/**
 * Human view of the spec (PRODUCTCREATOR-35): one Markdown document. Only fields for people (`x-audience`
 * human / both) are rendered; labels come from `messages`. Problems are shown next to the entry and listed at the end.
 */

/** One line of table cell or inline text: no line breaks, no column separators */
/** A value of a change in full (PRODUCTCREATOR-19): only the pipe is escaped, new lines stay, indented to continue the list item */
const full = (text: string | undefined, inList = true) => markPipes(text ?? '').replace(/\n/g, inList ? '\n  ' : '\n');
const cell = (text: string | undefined) => markPipes((text ?? '').replace(/\s*\n\s*/g, ' '));
/** A name of an entry in a text that the print layout reads as inline Markdown: its brackets, stars and quotes are text (R12); free texts of authors stay as they are */
const named = (text: string | undefined) => literal(cell(text));


/** Anchor of an item of a feature in the spec and the documents: featureId#R1 (PRODUCTCREATOR-41) */
export const refAnchor = (featureId: string, itemId: string) => `${featureId}#${itemId}`;

/** An item that something refers to has an anchor in the spec, so that the references are links */
const referred = (entry: SpecFeature, item: string) => Boolean(entry.references[item]?.referredBy.length) && itemIds(entry.data).has(item);

/**
 * References to spec items of other features in a text or a field (PRODUCTCREATOR-41, validation.spec_refs.check R5): a
 * link to the anchor of the item; when the item has no anchor here (a reference out of the scope of the document) the
 * name of the feature and the item as text; one that does not resolve stays as it was written. `present` says which
 * items of the features of the spec have an anchor in the output.
 */
export function refLinks(spec: SpecModel, present: (feature: SpecFeature, item: string) => boolean = referred) {
  const byId = new Map(spec.features.map((f) => [f.data.id, f]));
  const show = (feature: string, item: string, raw: string): string | undefined => {
    const target = byId.get(feature);
    if (target && present(target, item)) return `[${raw}](#${refAnchor(feature, item)})`;
    const name = target?.data.name ?? spec.refNames[feature];
    // only an item that exists is named; one that does not stays as written
    const exists = target ? itemIds(target.data).has(item) : Boolean(name);
    return name && exists ? `${named(name)} ${item}` : undefined;
  };
  return {
    /** A text of an item (already a cell) with its references */
    text: (value: string): string => mapTextRefs(value, (r) => show(r.feature, r.item, r.raw)),
    /** The reference of a field value (`covers`, `refines`, `supersedes`): bare ones are items of the own feature */
    field: (value: string, own: string): string => {
      const ref = parseFieldRef(value, own);
      return ref && value.includes('#') ? show(ref.feature, ref.item, value) ?? value : value;
    },
  };
}

/** Builders of blocks: the spec is a list of universal blocks (PRODUCTCREATOR-19, spec.document.compose) */
export const block = <T extends Block['type']>(type: T, content: ContentOf[T], extra: { placement?: Placement; anchor?: string; keep?: Block['keep'] } = {}): Block =>
  ({ type, placement: extra.placement ?? (type === 'table' || type === 'diagram' || type === 'screen' ? 'auto' : 'flow'), ...(extra.anchor ? { anchor: extra.anchor } : {}), ...(extra.keep ? { keep: extra.keep } : {}), content }) as Block;
const heading = (level: number, text: string, anchor?: string): Block => block('heading', { level, text }, { anchor: anchor ?? headingAnchor(text), keep: { withNext: true } });
const text = (value: string): Block => block('text', { text: value });
/** A line under a heading (status, tickets, what is pending) or a label before a list: it stays with what follows (spec.document.layout R9) */
const lead = (value: string): Block => block('text', { text: value }, { keep: { withNext: true } });
const meta = (parts: string[]): Block => block('meta', { parts }, { keep: { withNext: true } });
const items = (list: string[], ordered = false): Block => block('items', { items: list, ...(ordered ? { ordered: true } : {}) });
const table = (header: string[], rows: string[][]): Block => block('table', { header, rows }, { placement: 'auto', keep: rows.length <= 8 ? { whole: true } : undefined });
const callout = (lines: string[], title?: string, list?: string[]): Block => block('callout', { ...(title ? { title } : {}), lines, ...(list ? { items: list } : {}) });

/** Errors and warnings next to the entry; info (low-confidence hints) only in the Problems list */
function issueBlocks(m: Messages, all: ValidationIssue[]): Block[] {
  const issues = all.filter((i) => i.severity !== 'info');
  if (!issues.length) return [];
  return [callout([], m.problems, issues.map((i) => `${i.severity === 'error' ? `**${m.error}**` : m.warning}: ${cell(i.message)}${i.field ? ` (\`${i.field}\`)` : ''}`))];
}

function tickets(spec: SpecModel, keys: string[] | undefined): string {
  return (keys ?? []).map((k) => (issueLink(spec.project.tracker, k) ? `[${k}](${issueLink(spec.project.tracker, k)})` : k)).join(', ');
}

/** `G1 Errors visible early, G2 …` (PRODUCTCREATOR-46) */
function goalNames(spec: SpecModel, ids: string[]): string {
  const names = new Map(spec.goals.map((g) => [g.id, g.name]));
  return ids.map((id) => (names.has(id) ? `${id} ${literal(cell(names.get(id)))}` : id)).join(', ');
}

function actorNames(spec: SpecModel, ids: string[] | undefined): string {
  const names = new Map((spec.project.actors ?? []).map((a) => [a.id, a.name]));
  return (ids ?? []).map((id) => named(names.get(id) ?? id)).join(', ');
}

/** `added 2026-11-29 08:00 UTC · changed …` of an entry with dates (PRODUCTCREATOR-59) */
function dateParts(m: Messages, data: { created?: string; updated?: string }): string[] {
  const show = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  const parts: string[] = [];
  if (data.created) parts.push(`${m.addedAt} ${show(data.created)}`);
  if (data.updated && data.updated !== data.created) parts.push(`${m.changedAt} ${show(data.updated)}`);
  return parts;
}

export { headingAnchor };

/** `*Pending change: [X](#…)*` for an entry with pending changes (PRODUCTCREATOR-44) */
function pendingBlocks(spec: SpecModel, m: Messages, kind: string, id: string): Block[] {
  const ids = spec.pending[`${kind}:${id}`];
  if (!ids?.length) return [];
  return [lead(`*${m.pendingChange}: ${ids.map((c) => `[${literal(c)}](#${headingAnchor(changeHeading(spec, c))})`).join(', ')}*`)];
}

function changeHeading(spec: SpecModel, id: string): string {
  const c = spec.changes.find((x) => x.data.change === id);
  return `${id}: ${c?.data.name ?? id}`;
}

/** ` *(accepted 2026-12-10, version 0.6.0, evidence …)*` after a criterion that has a result; nothing for one that has none */
function acceptanceMark(m: Messages, c: CriterionView | undefined): string {
  if (!c?.latest || c.state === 'not_accepted') return '';
  const r = c.latest;
  const evidence = r.evidence ? (/^https?:\/\//i.test(r.evidence) ? `[${m.acceptanceEvidence}](${r.evidence})` : `${m.acceptanceEvidence} \`${r.evidence}\``) : '';
  return ` *(${[`${m.acceptanceMarks[c.state]} ${r.date.slice(0, 10)}`, `${m.acceptanceVersion} ${literal(r.version)}`].join(', ')}${evidence ? `, ${evidence}` : ''})*`;
}

export function featureBlocks(spec: SpecModel, m: Messages, entry: SpecFeature, print = false): Block[] {
  const f = forAudience(entry.data, featureSchema, 'human') as Partial<Feature>;
  const out: Block[] = [heading(4, `${named(f.name)} (\`${entry.data.id}\`)`, entry.data.id)];
  const metaParts = [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle}*`, `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)];
  if (f.tickets?.length) metaParts.push(`${m.tickets}: ${tickets(spec, f.tickets)}`);
  out.push(meta(metaParts));
  out.push(...pendingBlocks(spec, m, 'feature', entry.data.id));
  if (f.description) out.push(text(f.description));
  if (f.actors?.length) out.push(text(`**${m.actors}:** ${actorNames(spec, f.actors)}`));
  if (entry.goals.length) out.push(text(`**${m.servesGoals}:** ${goalNames(spec, entry.goals)}`));
  const links = refLinks(spec, (e, item) => referred(e, item));
  /** An items block whose referred items carry an anchor (the Markdown has it too) */
  const listOf = (ids: string[], lines: string[]): Block => {
    const anchors = ids.map((id) => (referred(entry, id) ? refAnchor(entry.data.id, id) : ''));
    return anchors.some(Boolean) ? block('items', { items: lines, anchors, anchorsInMarkdown: true }) : items(lines);
  };
  const refs = (label: string, values: string[] | undefined) => (values?.length ? ` *(${label} ${values.map((v) => links.field(v, entry.data.id)).join(', ')})*` : '');
  if (f.requirements?.length) {
    out.push(lead(`**${m.requirements}**`));
    out.push(listOf(f.requirements.map((r) => r.id), f.requirements.map((r) => `**${r.id}** ${links.text(cell(r.text))}${r.priority && r.priority !== 'must' ? ` *(${m.priority[r.priority]})*` : ''}${refs(m.refines, r.refines)}`)));
  }
  if (f.acceptance?.length) {
    out.push(lead(`**${m.acceptance}**`));
    // results of the criteria (PRODUCTCREATOR-55): shown once a result is recorded
    const results = entry.acceptance;
    if (results) out.push(text(`*${m.acceptanceCount(results.accepted, results.total)}*`));
    out.push(
      listOf(
        f.acceptance.map((a) => a.id),
        f.acceptance.map((a) => {
          const covers = a.covers?.length ? ` (${m.covers} ${a.covers.map((c) => links.field(c, entry.data.id)).join(', ')})` : '';
          const parts = [a.given && `**${m.given}** ${links.text(cell(a.given))}`, a.when && `**${m.when}** ${links.text(cell(a.when))}`, a.then && `**${m.then}** ${links.text(cell(a.then))}`].filter(Boolean);
          return `**${a.id}**${covers}: ${[...parts, a.text ? links.text(cell(a.text)) : ''].filter(Boolean).join('; ')}${acceptanceMark(m, results?.criteria.find((c) => c.id === a.id))}`;
        })
      )
    );
  }
  if (f.constraints?.length) {
    out.push(lead(`**${m.constraints}**`));
    // a print document names the kind in its language; the Markdown spec keeps the id of the kind
    out.push(listOf(f.constraints.map((c) => c.id), f.constraints.map((c) => `**${c.id}**${c.kind ? ` *${print ? m.doc.constraintKind[c.kind] ?? c.kind : c.kind}*` : ''} ${links.text(cell(c.text))}`)));
  }
  if (f.decisions?.length) {
    out.push(lead(`**${m.decisions}**`));
    out.push(
      listOf(
        f.decisions.map((d) => d.id),
        f.decisions.map((d) => {
          const t = `**${d.id}** ${links.text(cell(d.decision))}${d.reason ? ` — ${links.text(cell(d.reason))}` : ''}${d.date ? ` (${d.date})` : ''}`;
          const replaces = refs(m.supersedes, d.supersedes);
          return d.status === 'superseded' ? `~~${t}~~ *(${m.superseded})*${replaces}` : `${t}${replaces}`;
        })
      )
    );
  }
  if (f.open_questions?.length) {
    out.push(lead(`**${m.openQuestions}**`));
    out.push(listOf(f.open_questions.map((q) => q.id), f.open_questions.map((q) => `**${q.id}** ${links.text(cell(q.question))}${q.owner ? ` — ${q.owner}` : ''}`)));
  }
  if (entry.screens.length) {
    out.push(lead(`**${m.screens}**`));
    for (const s of entry.screens) {
      const caption = `${s.screen.id} — ${cell(s.screen.title)}`;
      // spec.md lives in <lang>/, images under the output folder
      out.push(block('screen', { screen: { id: s.screen.id, title: s.screen.title, file: `${spec.imageBase}/${s.file}`, exists: s.exists }, caption, missingText: m.screenNotCaptured }));
    }
  }
  if (f.objects?.length) out.push(text(`**${m.objects}:** ${f.objects.map((o) => `\`${o.id}\` (${o.access === 'write' ? m.write : m.read})`).join(', ')}`));
  if (f.apis?.length) out.push(text(`**${m.apis}:** ${f.apis.map((a) => `\`${a.method} ${a.path}\``).join(', ')}`));
  if (f.emits?.length) out.push(text(`**${m.emits}:** ${f.emits.map((e) => `\`${e}\``).join(', ')}`));
  if (f.consumes?.length) out.push(text(`**${m.consumes}:** ${f.consumes.map((e) => `\`${e}\``).join(', ')}`));
  out.push(...issueBlocks(m, entry.issues));
  return out;
}

export function featureGroupBlocks(spec: SpecModel, m: Messages, features: SpecFeature[], print = false): Block[] {
  const out: Block[] = [];
  let context = '';
  for (const f of features) {
    if (f.data.bounded_context !== context) {
      context = f.data.bounded_context;
      out.push(heading(3, context, `context-${context}`));
    }
    out.push(...featureBlocks(spec, m, f, print));
  }
  return out;
}

/** Facts the section builders share */
export interface SpecNames {
  featureName: Map<string, string>;
  outsideMark: (id: string) => string;
}

/**
 * The spec for people as universal blocks (PRODUCTCREATOR-35, -19): the Markdown renders them as they are.
 * Only fields for people (`x-audience` human / both) are used; labels come from `messages`.
 */
export interface ComposeOptions {
  /** Print document: no title block (the cover has it), no contents list and no Mermaid diagrams (the appendix has the sheets) */
  print?: boolean;
  /** Sections left out: product, data, workflows, streams, changes, drafts, problems, glossary, parties */
  skip?: Set<string>;
}

export function composeSpecBlocks(spec: SpecModel, m: Messages, options: ComposeOptions = {}): Block[] {
  const print = options.print === true;
  const skip = options.skip ?? new Set<string>();
  const p = spec.project;
  const agreed = spec.features.filter((f) => f.data.lifecycle !== 'draft');
  const drafts = spec.features.filter((f) => f.data.lifecycle === 'draft');
  const outsideNames = spec.outsideNames ?? {};
  const featureName = new Map([...Object.entries(outsideNames), ...spec.features.map((f) => [f.data.id, f.data.name] as const)]);
  const outsideMark = (id: string) => (id in outsideNames && !spec.features.some((f) => f.data.id === id) ? ` *(${m.outsideMark})*` : '');
  const sections = [m.product, m.features, m.data, m.workflows, m.streams, ...(spec.changes.length ? [m.changes] : []), ...(drafts.length ? [m.drafts] : []), ...(spec.scope ? [m.outsideScope] : []), m.problems];
  const status = spec.counts.errors ? m.statusErrors(spec.counts.errors, spec.counts.warnings) : spec.counts.warnings ? m.statusWarnings(spec.counts.warnings) : spec.counts.infos ? m.statusHints(spec.counts.infos) : m.statusClean;

  // errors and warnings are a highlighted block; a clean model (hints at most) is a plain line
  const out: Block[] = print ? [] : [block('heading', { level: 1, text: `${p.name}: ${m.title}` }), spec.counts.errors || spec.counts.warnings ? callout([status]) : text(status), text(`*${m.generatedNote}*`)];
  if (!print) {
    if (spec.scope) out.push(callout([`**${m.scopePart(spec.scope.name)}**`]));
    if (spec.untranslated) out.push(text(`*${m.untranslated(spec.untranslated, spec.primary)}*`));
    out.push(heading(2, m.contents, 'contents'));
    out.push(block('contents', { heading: m.contents, items: sections.map((text, i) => ({ text, level: 1, anchor: `section-${i + 1}` })) }));
  }
  // sections are numbered after the skipped ones are gone
  const marks: { id: string; start: number; head: Block }[] = [];
  const h2 = (id: string, title: string) => {
    const head = heading(2, title, id);
    marks.push({ id, start: out.length, head });
    out.push(head);
  };

  h2('product', m.product);
  if (p.description) out.push(text(p.description));
  if (p.vision) out.push(heading(3, m.vision), text(p.vision));
  if (p.goals?.length) {
    out.push(heading(3, m.goals));
    const streamName = new Map(spec.streams.map((st) => [st.data.stream, st.data.name ?? st.data.stream]));
    out.push(
      items(
        spec.goals.map((g) => {
          const served = [
            ...g.features.map((id) => `${cell(featureName.get(id) ?? id)} (\`${id}\`)`),
            ...(g.streams.length ? [`${m.streamsLabel}: ${g.streams.map((id) => `${cell(streamName.get(id) ?? id)} (\`${id}\`)`).join(', ')}`] : []),
          ];
          return `**${g.id} ${named(g.name)}**${g.description ? ` — ${cell(g.description)}` : ''}${served.length ? `\n  *${m.servedBy}:* ${served.join(', ')}` : ''}`;
        })
      )
    );
  }
  if (p.actors?.length) {
    out.push(heading(3, m.actors), table([m.actor, m.description], p.actors.map((a) => [named(a.name), cell(a.description)])));
  }
  if (p.systems?.length) {
    const events = (list: string[] | undefined) => (list ?? []).map((e) => `\`${e}\``).join(', ');
    out.push(heading(3, m.systems), table([m.system, m.description, m.emits, m.consumes], p.systems.map((x) => [named(x.name), cell(x.description), events(x.emits), events(x.consumes)])));
  }
  // components that emit events by themselves (PRODUCTCREATOR-43); the event checks count them
  const emitting = spec.components.filter((c) => c.emits?.length);
  if (emitting.length) {
    out.push(heading(3, m.components), table([m.component, m.runtimeEvents], emitting.map((c) => [named(c.name), (c.emits ?? []).map((e) => `\`${e}\``).join(', ')])));
  }
  // the product as events and streams (PRODUCTCREATOR-51): who starts work and what follows
  const streamNames = new Map(spec.streams.map((st) => [st.data.stream, st.data.name ?? st.data.stream]));
  if (!print && spec.diagrams.events.nodes.length) {
    out.push(heading(3, m.eventsDiagram), block('diagram', { diagram: spec.diagrams.events, streamNames: Object.fromEntries(streamNames), legend: m.diagramLegend }), text(`*${m.diagramLegend}*`));
    if (spec.diagrams.events.notShown) out.push(text(`*${m.notShown(spec.diagrams.events.notShown)}*`));
  }
  if (p.glossary?.length) {
    out.push(heading(3, m.glossary), table([m.term, m.definition], p.glossary.map((t) => [cell(t.term), cell(t.definition)])));
  }

  h2('features', m.features);
  out.push(...(agreed.length ? featureGroupBlocks(spec, m, agreed, print) : [text(m.none)]));

  h2('data', m.data);
  // field types that name an object (value objects, references) get the object's name (PRODUCTCREATOR-39)
  const objectNames = new Map(spec.objects.flatMap((e) => [[typeKey(e.data.id), e.data.name] as const, [typeKey(e.data.name), e.data.name] as const]));
  const typeLabel = (type: string) => {
    const ref = referencedType(type);
    const name = ref ? objectNames.get(typeKey(ref)) : undefined;
    return `\`${cell(type)}\`${name ? ` — ${named(name)}` : ''}`;
  };
  if (!print && spec.diagrams.data.nodes.length) out.push(heading(3, m.dataDiagram), block('diagram', { diagram: spec.diagrams.data }), text(`*${m.dataLegend}*`));
  for (const entry of spec.objects) {
    const o = forAudience(entry.data, businessObjectSchema, 'human') as Partial<BusinessObject>;
    out.push(heading(3, `${named(o.name)} (\`${entry.data.id}\`)`, `object-${entry.data.id}`), meta([`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle}*`, m.objectKind[kindOf(entry.data)], `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)]));
    out.push(...pendingBlocks(spec, m, 'business_object', entry.data.id));
    if (o.computedBy?.length) out.push(lead(`**${m.computedBy}:** ${o.computedBy.map((id) => `${featureName.get(id) ?? id} (\`${id}\`)`).join(', ')}`));
    if (o.tickets?.length) out.push(lead(`${m.tickets}: ${tickets(spec, o.tickets)}`));
    if (o.description) out.push(text(o.description));
    if (o.fields?.length) {
      // a deprecated field is marked with the field that replaces it (PRODUCTCREATOR-46)
      out.push(table([m.field, m.type, m.description], o.fields.map((fl) => [`${named(fl.name)}${fl.deprecated ? ` *(${m.deprecatedField(fl.replaced_by)})*` : ''}`, typeLabel(fl.type), cell(fl.description)])));
    }
    if (entry.usedBy.length) out.push(text(`**${m.usedBy}:** ${entry.usedBy.map((u) => `${featureName.get(u.id) ?? u.id} (${u.access === 'write' ? m.write : m.read})`).join(', ')}`));
    out.push(...issueBlocks(m, entry.issues));
  }
  if (!spec.objects.length) out.push(text(m.none));

  h2('workflows', m.workflows);
  for (const entry of spec.workflows) {
    const w = forAudience(entry.data, workflowSchema, 'human') as Partial<Workflow>;
    out.push(heading(3, `${named(w.name ?? entry.data.workflow)} (\`${entry.data.workflow}\`)`, `workflow-${entry.data.workflow}`), meta([`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle ?? '?'}*`, ...dateParts(m, entry.data)]));
    out.push(...pendingBlocks(spec, m, 'workflow', entry.data.workflow));
    if (w.tickets?.length) out.push(lead(`${m.tickets}: ${tickets(spec, w.tickets)}`));
    if (w.description) out.push(text(w.description));
    if (w.steps?.length) {
      out.push(lead(`**${m.steps}**`));
      out.push(
        items(
          w.steps.map((step) => {
            const comp = w.compensations?.[step];
            return `${featureName.get(step) ?? step} (\`${step}\`)${outsideMark(step)}${comp ? ` — ${m.compensation}: ${featureName.get(comp) ?? comp} (\`${comp}\`)` : ''}`;
          }),
          true
        )
      );
    }
    out.push(...issueBlocks(m, entry.issues));
  }
  if (!spec.workflows.length) out.push(text(m.none));

  // streams (PRODUCTCREATOR-43): goal, KPIs and the stages with who or what does their work
  h2('streams', m.streams);
  const workflowName = new Map(spec.workflows.map((w) => [w.data.workflow, w.data.name ?? w.data.workflow]));
  const performer = new Map([...(p.actors ?? []).map((a) => [a.id, a.name] as const), ...(p.systems ?? []).map((x) => [x.id, x.name] as const)]);
  for (const entry of spec.streams) {
    const st = forAudience(entry.data, streamSchema, 'human') as Partial<Stream>;
    const metaParts = [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle ?? '?'}*`, `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)];
    if (st.tickets?.length) metaParts.push(`${m.tickets}: ${tickets(spec, st.tickets)}`);
    out.push(heading(3, `${named(st.name ?? entry.data.stream)} (\`${entry.data.stream}\`)`, `stream-${entry.data.stream}`), meta(metaParts));
    out.push(...pendingBlocks(spec, m, 'stream', entry.data.stream));
    if (st.goal) out.push(text(`**${m.goal}:** ${cell(st.goal)}`));
    if (entry.data.goals?.length) out.push(text(`**${m.servesGoals}:** ${goalNames(spec, entry.data.goals)}`));
    if (st.description) out.push(text(st.description));
    if (st.kpis?.length) {
      out.push(lead(`**${m.kpis}**`));
      out.push(items(st.kpis.map((k) => `**${k.id}** ${named(k.name)}${k.target ? ` (${m.target}: ${cell(k.target)})` : ''}`)));
    }
    if (st.stages?.length) {
      const events = (list: string[] | undefined) => (list ?? []).map((e) => `\`${e}\``).join(', ');
      out.push(
        table(
          [m.stage, m.entryEvents, m.exitEvents, m.work, m.performedBy],
          st.stages.map((stage) => {
            const work = [...(stage.features ?? []).map((id) => `${cell(featureName.get(id) ?? id)} (\`${id}\`)${outsideMark(id)}`), ...(stage.workflows ?? []).map((id) => `${cell(workflowName.get(id) ?? id)} (\`${id}\`)`)].join(', ');
            const who = (stage.performed_by ?? []).map((id) => named(performer.get(id) ?? id)).join(', ');
            return [`**${stage.id}** ${named(stage.name)}`, events(stage.entry_events), events(stage.exit_events), work, who];
          })
        )
      );
    }
    const diagram = spec.diagrams.streams[entry.data.stream];
    if (!print && diagram && diagram.nodes.length) out.push(text(`**${m.streamDiagram}**`), block('diagram', { diagram, streamNames: Object.fromEntries(streamNames) }));
    out.push(...issueBlocks(m, entry.issues));
  }
  if (!spec.streams.length) out.push(text(m.none));

  // planned changes (PRODUCTCREATOR-44): per change and entry, what is added, removed and changed
  if (spec.changes.length) {
    h2('changes', m.changes);
    out.push(text(`*${m.changesNote}*`));
    const label = (field: string) => `\`${field}\``;
    for (const c of spec.changes) {
      const metaParts = [`*${m.lifecycle[c.data.lifecycle as keyof typeof m.lifecycle] ?? c.data.lifecycle}*`, `${m.component}: ${c.component.name}`, ...dateParts(m, c.data)];
      if (c.data.tickets?.length) metaParts.push(`${m.tickets}: ${tickets(spec, c.data.tickets)}`);
      out.push(heading(3, cell(changeHeading(spec, c.data.change)), `change-${c.data.change}`), meta(metaParts));
      if (c.data.description) out.push(text(c.data.description));
      for (const e of c.entries) {
        const name = String(e.proposed?.name ?? e.current?.name ?? e.id);
        const state = e.op === 'delete' ? m.entryRemoved : e.isNew ? m.entryNew : m.entryChanged;
        out.push(lead(`**${m.entryKind[e.kind]} ${named(name)}** (\`${e.id}\`) — ${state}`));
        if (e.stale) out.push(callout([m.staleEntry]));
        if (e.op === 'delete') continue;
        if (e.isNew) {
          // a new entry: its description, then every value meant for people (agent-only fields are not in humanProposed),
          // with nested properties and in order; what stands in the heading (id, name) or above (description) is not repeated
          if (e.humanProposed?.description) out.push(text(full(String(e.humanProposed.description), false)));
          const own = new Set(['id', 'name', 'description', e.kind === 'workflow' ? 'workflow' : e.kind === 'stream' ? 'stream' : 'id', ...DIFF_SKIP]);
          const lines: string[] = [];
          for (const [field, value] of Object.entries(e.humanProposed ?? {})) {
            if (own.has(field) || isEmptyValue(value)) continue;
            if (Array.isArray(value) && value.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x) && typeof ((x as Record<string, unknown>).id ?? (x as Record<string, unknown>).name) === 'string')) {
              for (const item of value as Record<string, unknown>[]) {
                const key = String(item.id ?? item.name);
                const value = describe(item, key);
                lines.push(`${label(field)} **${cell(key)}**${value ? ` ${full(value)}` : ''}`);
              }
            } else lines.push(`${label(field)} ${full(describe(value))}`);
          }
          if (lines.length) out.push(items(lines));
          continue;
        }
        const lines = [
          ...e.humanDiff.added.map((d) => `${m.added}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}${describe(d.value, d.key) ? ` ${full(describe(d.value, d.key))}` : ''}`),
          ...e.humanDiff.removed.map((d) => `${m.removedItems}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}${describe(d.value, d.key) ? ` ${full(describe(d.value, d.key))}` : ''}`),
          ...e.humanDiff.changed.map((d) => `${m.changedItems}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}: ${full(describe(d.from, d.key)) || '—'} → ${full(describe(d.to, d.key)) || '—'}`),
          ...e.humanDiff.reordered.map((d) => `${m.reorderedItems}: ${label(d.field)}: ${full(describe(d.from))} → ${full(describe(d.to))}`),
        ];
        if (lines.length) out.push(items(lines));
      }
      if (c.leftOut) out.push(text(`*${m.changesLeftOut(c.leftOut)}*`));
      out.push(...issueBlocks(m, c.issues));
    }
  }

  if (drafts.length) {
    h2('drafts', m.drafts);
    out.push(text(`*${m.draftsNote}*`), ...featureGroupBlocks(spec, m, drafts, print));
  }

  if (spec.scope) {
    h2('outside', m.outsideScope);
    out.push(text(`*${m.outsideNote}*`));
    out.push(spec.scope.outside.length ? items(spec.scope.outside.map((o) => `${named(o.name)} (\`${o.id}\`)`)) : text(m.none));
  }

  h2('problems', m.problems);
  if (!spec.issues.length) out.push(text(m.statusClean));
  else {
    const order = { error: 0, warning: 1, info: 2 };
    out.push(table([m.severity, m.entry, m.field, m.message], [...spec.issues].sort((a, b) => order[a.severity] - order[b.severity]).map((i) => [m.severity_[i.severity], `\`${i.id}\``, i.field ? `\`${cell(i.field)}\`` : '', cell(i.message)])));
  }
  // skipped sections go; the others are numbered in the order they stay
  const dropped = new Set<Block>();
  marks.forEach((mark, i) => {
    if (skip.has(mark.id)) for (let k = mark.start; k < (marks[i + 1]?.start ?? out.length); k++) dropped.add(out[k]);
  });
  const kept = out.filter((b) => !dropped.has(b));
  let n = 0;
  for (const mark of marks) {
    if (dropped.has(mark.head)) continue;
    n += 1;
    (mark.head as Extract<Block, { type: 'heading' }>).content.text = `${n}. ${(mark.head as Extract<Block, { type: 'heading' }>).content.text}`;
    mark.head.anchor = `section-${n}`;
  }
  return kept;
}

export function renderHuman(spec: SpecModel, m: Messages): string {
  return renderBlocksMarkdown(composeSpecBlocks(spec, m));
}
