import { renderMermaid } from './mermaid';
import featureSchema from '../../schema/feature.schema.json';
import workflowSchema from '../../schema/workflow.schema.json';
import streamSchema from '../../schema/stream.schema.json';
import businessObjectSchema from '../../schema/business-object.schema.json';
import { issueLink } from '../project/model';
import { kindOf, type BusinessObject, type Feature, type Stream, type Workflow } from '../types';
import { referencedType, typeKey } from '../validation/model';
import type { ValidationIssue } from '../validation/model';
import { forAudience } from './audience';
import type { SpecFeature, SpecModel } from './build';
import type { Messages } from './messages';

/**
 * Human view of the spec (PRODUCTCREATOR-35): one Markdown document. Only fields for people (`x-audience`
 * human / both) are rendered; labels come from `messages`. Problems are shown next to the entry and listed at the end.
 */

/** One line of table cell or inline text: no line breaks, no column separators */
const cell = (text: string | undefined) => (text ?? '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');

/** Errors and warnings next to the entry; info (low-confidence hints) only in the Problems list */
function issueLines(m: Messages, all: ValidationIssue[]): string[] {
  const issues = all.filter((i) => i.severity !== 'info');
  if (!issues.length) return [];
  return [
    '',
    `> **${m.problems}:**`,
    ...issues.map((i) => `> - ${i.severity === 'error' ? `**${m.error}**` : m.warning}: ${cell(i.message)}${i.field ? ` (\`${i.field}\`)` : ''}`),
  ];
}

function tickets(spec: SpecModel, keys: string[] | undefined): string {
  return (keys ?? []).map((k) => (issueLink(spec.project.tracker, k) ? `[${k}](${issueLink(spec.project.tracker, k)})` : k)).join(', ');
}

/** `G1 Errors visible early, G2 …` (PRODUCTCREATOR-46) */
function goalNames(spec: SpecModel, ids: string[]): string {
  const names = new Map(spec.goals.map((g) => [g.id, g.name]));
  return ids.map((id) => (names.has(id) ? `${id} ${cell(names.get(id))}` : id)).join(', ');
}

function actorNames(spec: SpecModel, ids: string[] | undefined): string {
  const names = new Map((spec.project.actors ?? []).map((a) => [a.id, a.name]));
  return (ids ?? []).map((id) => names.get(id) ?? id).join(', ');
}

/** `added 2026-11-29 08:00 UTC · changed …` of an entry with dates (PRODUCTCREATOR-59) */
function dateParts(m: Messages, data: { created?: string; updated?: string }): string[] {
  const show = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  const parts: string[] = [];
  if (data.created) parts.push(`${m.addedAt} ${show(data.created)}`);
  if (data.updated && data.updated !== data.created) parts.push(`${m.changedAt} ${show(data.updated)}`);
  return parts;
}

/** Lists shown for a new entry of a change: what is to be agreed */
const NEW_ENTRY_LISTS = new Set(['requirements', 'acceptance', 'decisions', 'constraints', 'open_questions', 'stages', 'kpis', 'fields']);

/** GitHub-style anchor of a heading: lower case, punctuation dropped, spaces → hyphens */
export function headingAnchor(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** `*Pending change: [X](#…)*` lines for an entry with pending changes (PRODUCTCREATOR-44) */
function pendingLines(spec: SpecModel, m: Messages, kind: string, id: string): string[] {
  const ids = spec.pending[`${kind}:${id}`];
  if (!ids?.length) return [];
  return ['', `*${m.pendingChange}: ${ids.map((c) => `[${c}](#${headingAnchor(changeHeading(spec, c))})`).join(', ')}*`];
}

function changeHeading(spec: SpecModel, id: string): string {
  const c = spec.changes.find((x) => x.data.change === id);
  return `${id}: ${c?.data.name ?? id}`;
}

function featureSection(spec: SpecModel, m: Messages, entry: SpecFeature): string[] {
  const f = forAudience(entry.data, featureSchema, 'human') as Partial<Feature>;
  const out: string[] = ['', `#### ${cell(f.name)} (\`${entry.data.id}\`)`, ''];
  const meta = [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle}*`, `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)];
  if (f.tickets?.length) meta.push(`${m.tickets}: ${tickets(spec, f.tickets)}`);
  out.push(meta.join(' · '));
  out.push(...pendingLines(spec, m, 'feature', entry.data.id));
  if (f.description) out.push('', f.description);
  if (f.actors?.length) out.push('', `**${m.actors}:** ${actorNames(spec, f.actors)}`);
  if (entry.goals.length) out.push('', `**${m.servesGoals}:** ${goalNames(spec, entry.goals)}`);
  if (f.requirements?.length) {
    out.push('', `**${m.requirements}**`, '');
    for (const r of f.requirements) out.push(`- **${r.id}** ${cell(r.text)}${r.priority && r.priority !== 'must' ? ` *(${m.priority[r.priority]})*` : ''}`);
  }
  if (f.acceptance?.length) {
    out.push('', `**${m.acceptance}**`, '');
    for (const a of f.acceptance) {
      const covers = a.covers?.length ? ` (${m.covers} ${a.covers.join(', ')})` : '';
      const parts = [a.given && `**${m.given}** ${cell(a.given)}`, a.when && `**${m.when}** ${cell(a.when)}`, a.then && `**${m.then}** ${cell(a.then)}`].filter(Boolean);
      out.push(`- **${a.id}**${covers}: ${[...parts, a.text ? cell(a.text) : ''].filter(Boolean).join('; ')}`);
    }
  }
  if (f.constraints?.length) {
    out.push('', `**${m.constraints}**`, '');
    for (const c of f.constraints) out.push(`- **${c.id}**${c.kind ? ` *${c.kind}*` : ''} ${cell(c.text)}`);
  }
  if (f.decisions?.length) {
    out.push('', `**${m.decisions}**`, '');
    for (const d of f.decisions) {
      const text = `**${d.id}** ${cell(d.decision)}${d.reason ? ` — ${cell(d.reason)}` : ''}${d.date ? ` (${d.date})` : ''}`;
      out.push(`- ${d.status === 'superseded' ? `~~${text}~~ *(${m.superseded})*` : text}`);
    }
  }
  if (f.open_questions?.length) {
    out.push('', `**${m.openQuestions}**`, '');
    for (const q of f.open_questions) out.push(`- **${q.id}** ${cell(q.question)}${q.owner ? ` — ${q.owner}` : ''}`);
  }
  if (entry.screens.length) {
    out.push('', `**${m.screens}**`);
    for (const s of entry.screens) {
      const caption = `${s.screen.id} — ${cell(s.screen.title)}`;
      // spec.md lives in <lang>/, images under the output folder
      out.push('', s.exists ? `![${caption}](../${s.file})` : `> *${caption}: ${m.screenNotCaptured}*`, '', `*${caption}*`);
    }
  }
  if (f.objects?.length) out.push('', `**${m.objects}:** ${f.objects.map((o) => `\`${o.id}\` (${o.access === 'write' ? m.write : m.read})`).join(', ')}`);
  if (f.apis?.length) out.push('', `**${m.apis}:** ${f.apis.map((a) => `\`${a.method} ${a.path}\``).join(', ')}`);
  if (f.emits?.length) out.push('', `**${m.emits}:** ${f.emits.map((e) => `\`${e}\``).join(', ')}`);
  if (f.consumes?.length) out.push('', `**${m.consumes}:** ${f.consumes.map((e) => `\`${e}\``).join(', ')}`);
  out.push(...issueLines(m, entry.issues));
  return out;
}

function featureGroups(spec: SpecModel, m: Messages, features: SpecFeature[]): string[] {
  const out: string[] = [];
  let context = '';
  for (const f of features) {
    if (f.data.bounded_context !== context) {
      context = f.data.bounded_context;
      out.push('', `### ${context}`);
    }
    out.push(...featureSection(spec, m, f));
  }
  return out;
}

export function renderHuman(spec: SpecModel, m: Messages): string {
  const p = spec.project;
  const agreed = spec.features.filter((f) => f.data.lifecycle !== 'draft');
  const drafts = spec.features.filter((f) => f.data.lifecycle === 'draft');
  const featureName = new Map(spec.features.map((f) => [f.data.id, f.data.name]));
  const sections = [m.product, m.features, m.data, m.workflows, m.streams, ...(spec.changes.length ? [m.changes] : []), ...(drafts.length ? [m.drafts] : []), m.problems];
  const status = spec.counts.errors ? m.statusErrors(spec.counts.errors, spec.counts.warnings) : spec.counts.warnings ? m.statusWarnings(spec.counts.warnings) : spec.counts.infos ? m.statusHints(spec.counts.infos) : m.statusClean;

  // errors and warnings are a highlighted block; a clean model (hints at most) is a plain line
  const out: string[] = [`# ${p.name}: ${m.title}`, '', spec.counts.errors || spec.counts.warnings ? `> ${status}` : status, '', `*${m.generatedNote}*`];
  if (spec.untranslated) out.push('', `*${m.untranslated(spec.untranslated, spec.primary)}*`);
  out.push('', `## ${m.contents}`, '');
  sections.forEach((s, i) => out.push(`${i + 1}. ${s}`));
  let n = 0;
  const h2 = (title: string) => out.push('', `## ${++n}. ${title}`);

  h2(m.product);
  if (p.description) out.push('', p.description);
  if (p.vision) out.push('', `### ${m.vision}`, '', p.vision);
  if (p.goals?.length) {
    out.push('', `### ${m.goals}`, '');
    const streamName = new Map(spec.streams.map((st) => [st.data.stream, st.data.name ?? st.data.stream]));
    for (const g of spec.goals) {
      out.push(`- **${g.id} ${cell(g.name)}**${g.description ? ` — ${cell(g.description)}` : ''}`);
      const served = [
        ...g.features.map((id) => `${cell(featureName.get(id) ?? id)} (\`${id}\`)`),
        ...(g.streams.length ? [`${m.streamsLabel}: ${g.streams.map((id) => `${cell(streamName.get(id) ?? id)} (\`${id}\`)`).join(', ')}`] : []),
      ];
      if (served.length) out.push(`  *${m.servedBy}:* ${served.join(', ')}`);
    }
  }
  if (p.actors?.length) {
    out.push('', `### ${m.actors}`, '', `| ${m.actor} | ${m.description} |`, '| --- | --- |');
    for (const a of p.actors) out.push(`| ${cell(a.name)} | ${cell(a.description)} |`);
  }
  if (p.systems?.length) {
    const events = (list: string[] | undefined) => (list ?? []).map((e) => `\`${e}\``).join(', ');
    out.push('', `### ${m.systems}`, '', `| ${m.system} | ${m.description} | ${m.emits} | ${m.consumes} |`, '| --- | --- | --- | --- |');
    for (const x of p.systems) out.push(`| ${cell(x.name)} | ${cell(x.description)} | ${events(x.emits)} | ${events(x.consumes)} |`);
  }
  // components that emit events by themselves (PRODUCTCREATOR-43); the event checks count them
  const emitting = spec.components.filter((c) => c.emits?.length);
  if (emitting.length) {
    out.push('', `### ${m.components}`, '', `| ${m.component} | ${m.runtimeEvents} |`, '| --- | --- |');
    for (const c of emitting) out.push(`| ${cell(c.name)} | ${(c.emits ?? []).map((e) => `\`${e}\``).join(', ')} |`);
  }
  // the product as events and streams (PRODUCTCREATOR-51): who starts work and what follows
  const streamNames = new Map(spec.streams.map((st) => [st.data.stream, st.data.name ?? st.data.stream]));
  const eventsDiagram = renderMermaid(spec.diagrams.events, streamNames);
  if (eventsDiagram) {
    out.push('', `### ${m.eventsDiagram}`, '', eventsDiagram, '', `*${m.diagramLegend}*`);
    if (spec.diagrams.events.notShown) out.push('', `*${m.notShown(spec.diagrams.events.notShown)}*`);
  }
  if (p.glossary?.length) {
    out.push('', `### ${m.glossary}`, '', `| ${m.term} | ${m.definition} |`, '| --- | --- |');
    for (const t of p.glossary) out.push(`| ${cell(t.term)} | ${cell(t.definition)} |`);
  }

  h2(m.features);
  out.push(...(agreed.length ? featureGroups(spec, m, agreed) : ['', m.none]));

  h2(m.data);
  // field types that name an object (value objects, references) get the object's name (PRODUCTCREATOR-39)
  const objectNames = new Map(spec.objects.flatMap((e) => [[typeKey(e.data.id), e.data.name] as const, [typeKey(e.data.name), e.data.name] as const]));
  const typeLabel = (type: string) => {
    const ref = referencedType(type);
    const name = ref ? objectNames.get(typeKey(ref)) : undefined;
    return `\`${cell(type)}\`${name ? ` — ${cell(name)}` : ''}`;
  };
  const dataDiagram = renderMermaid(spec.diagrams.data);
  if (dataDiagram) out.push('', `### ${m.dataDiagram}`, '', dataDiagram, '', `*${m.dataLegend}*`);
  for (const entry of spec.objects) {
    const o = forAudience(entry.data, businessObjectSchema, 'human') as Partial<BusinessObject>;
    out.push('', `### ${cell(o.name)} (\`${entry.data.id}\`)`, '', [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle}*`, m.objectKind[kindOf(entry.data)], `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)].join(' · '));
    out.push(...pendingLines(spec, m, 'business_object', entry.data.id));
    if (o.computedBy?.length) out.push('', `**${m.computedBy}:** ${o.computedBy.map((id) => `${featureName.get(id) ?? id} (\`${id}\`)`).join(', ')}`);
    if (o.tickets?.length) out.push('', `${m.tickets}: ${tickets(spec, o.tickets)}`);
    if (o.description) out.push('', o.description);
    if (o.fields?.length) {
      out.push('', `| ${m.field} | ${m.type} | ${m.description} |`, '| --- | --- | --- |');
      // a deprecated field is marked with the field that replaces it (PRODUCTCREATOR-46)
      for (const fl of o.fields) out.push(`| ${cell(fl.name)}${fl.deprecated ? ` *(${m.deprecatedField(fl.replaced_by)})*` : ''} | ${typeLabel(fl.type)} | ${cell(fl.description)} |`);
    }
    if (entry.usedBy.length) out.push('', `**${m.usedBy}:** ${entry.usedBy.map((u) => `${featureName.get(u.id) ?? u.id} (${u.access === 'write' ? m.write : m.read})`).join(', ')}`);
    out.push(...issueLines(m, entry.issues));
  }
  if (!spec.objects.length) out.push('', m.none);

  h2(m.workflows);
  for (const entry of spec.workflows) {
    const w = forAudience(entry.data, workflowSchema, 'human') as Partial<Workflow>;
    out.push('', `### ${cell(w.name ?? entry.data.workflow)} (\`${entry.data.workflow}\`)`, '', [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle ?? '?'}*`, ...dateParts(m, entry.data)].join(' · '));
    out.push(...pendingLines(spec, m, 'workflow', entry.data.workflow));
    if (w.tickets?.length) out.push('', `${m.tickets}: ${tickets(spec, w.tickets)}`);
    if (w.description) out.push('', w.description);
    if (w.steps?.length) {
      out.push('', `**${m.steps}**`, '');
      w.steps.forEach((step, i) => {
        const comp = w.compensations?.[step];
        out.push(`${i + 1}. ${featureName.get(step) ?? step} (\`${step}\`)${comp ? ` — ${m.compensation}: ${featureName.get(comp) ?? comp} (\`${comp}\`)` : ''}`);
      });
    }
    out.push(...issueLines(m, entry.issues));
  }
  if (!spec.workflows.length) out.push('', m.none);

  // streams (PRODUCTCREATOR-43): goal, KPIs and the stages with who or what does their work
  h2(m.streams);
  const workflowName = new Map(spec.workflows.map((w) => [w.data.workflow, w.data.name ?? w.data.workflow]));
  const performer = new Map([...(p.actors ?? []).map((a) => [a.id, a.name] as const), ...(p.systems ?? []).map((x) => [x.id, x.name] as const)]);
  for (const entry of spec.streams) {
    const st = forAudience(entry.data, streamSchema, 'human') as Partial<Stream>;
    const meta = [`*${m.lifecycle[entry.data.lifecycle] ?? entry.data.lifecycle ?? '?'}*`, `${m.component}: ${entry.component.name}`, ...dateParts(m, entry.data)];
    if (st.tickets?.length) meta.push(`${m.tickets}: ${tickets(spec, st.tickets)}`);
    out.push('', `### ${cell(st.name ?? entry.data.stream)} (\`${entry.data.stream}\`)`, '', meta.join(' · '));
    out.push(...pendingLines(spec, m, 'stream', entry.data.stream));
    if (st.goal) out.push('', `**${m.goal}:** ${cell(st.goal)}`);
    if (entry.data.goals?.length) out.push('', `**${m.servesGoals}:** ${goalNames(spec, entry.data.goals)}`);
    if (st.description) out.push('', st.description);
    if (st.kpis?.length) {
      out.push('', `**${m.kpis}**`, '');
      for (const k of st.kpis) out.push(`- **${k.id}** ${cell(k.name)}${k.target ? ` (${m.target}: ${cell(k.target)})` : ''}`);
    }
    if (st.stages?.length) {
      const events = (list: string[] | undefined) => (list ?? []).map((e) => `\`${e}\``).join(', ');
      out.push('', `| ${m.stage} | ${m.entryEvents} | ${m.exitEvents} | ${m.work} | ${m.performedBy} |`, '| --- | --- | --- | --- | --- |');
      for (const stage of st.stages) {
        const work = [...(stage.features ?? []).map((id) => `${cell(featureName.get(id) ?? id)} (\`${id}\`)`), ...(stage.workflows ?? []).map((id) => `${cell(workflowName.get(id) ?? id)} (\`${id}\`)`)].join(', ');
        const who = (stage.performed_by ?? []).map((id) => cell(performer.get(id) ?? id)).join(', ');
        out.push(`| **${stage.id}** ${cell(stage.name)} | ${events(stage.entry_events)} | ${events(stage.exit_events)} | ${work} | ${who} |`);
      }
    }
    const diagram = spec.diagrams.streams[entry.data.stream];
    const drawn = diagram ? renderMermaid(diagram, streamNames) : null;
    if (drawn) out.push('', `**${m.streamDiagram}**`, '', drawn);
    out.push(...issueLines(m, entry.issues));
  }
  if (!spec.streams.length) out.push('', m.none);

  // planned changes (PRODUCTCREATOR-44): per change and entry, what is added, removed and changed
  if (spec.changes.length) {
    h2(m.changes);
    out.push('', `*${m.changesNote}*`);
    const label = (field: string) => `\`${field}\``;
    for (const c of spec.changes) {
      const meta = [`*${m.lifecycle[c.data.lifecycle as keyof typeof m.lifecycle] ?? c.data.lifecycle}*`, `${m.component}: ${c.component.name}`, ...dateParts(m, c.data)];
      if (c.data.tickets?.length) meta.push(`${m.tickets}: ${tickets(spec, c.data.tickets)}`);
      out.push('', `### ${cell(changeHeading(spec, c.data.change))}`, '', meta.join(' · '));
      if (c.data.description) out.push('', c.data.description);
      for (const e of c.entries) {
        const name = String(e.proposed?.name ?? e.current?.name ?? e.id);
        const state = e.op === 'delete' ? m.entryRemoved : e.isNew ? m.entryNew : m.entryChanged;
        out.push('', `**${m.entryKind[e.kind]} ${cell(name)}** (\`${e.id}\`) — ${state}`);
        if (e.stale) out.push('', `> ${m.staleEntry}`);
        if (e.op === 'delete') continue;
        if (e.isNew) {
          // a new entry: its description and the items to agree on (requirements, acceptance, decisions, stages, fields)
          if (e.proposed?.description) out.push('', cell(String(e.proposed.description)));
          const items = e.diff.added.filter((d) => d.key && NEW_ENTRY_LISTS.has(d.field));
          if (items.length) out.push('', ...items.map((d) => `- ${label(d.field)} **${cell(d.key)}** ${cell(d.text)}`));
          continue;
        }
        const lines = [
          ...e.diff.added.map((d) => `- ${m.added}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}${d.text ? ` ${cell(d.text)}` : ''}`),
          ...e.diff.removed.map((d) => `- ${m.removedItems}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}${d.text ? ` ${cell(d.text)}` : ''}`),
          ...e.diff.changed.map((d) => `- ${m.changedItems}: ${label(d.field)}${d.key ? ` **${cell(d.key)}**` : ''}: ${cell(d.from) || '—'} → ${cell(d.to) || '—'}`),
        ];
        if (lines.length) out.push('', ...lines);
      }
      out.push(...issueLines(m, c.issues));
    }
  }

  if (drafts.length) {
    h2(m.drafts);
    out.push('', `*${m.draftsNote}*`, ...featureGroups(spec, m, drafts));
  }

  h2(m.problems);
  if (!spec.issues.length) out.push('', m.statusClean);
  else {
    out.push('', `| ${m.severity} | ${m.entry} | ${m.field} | ${m.message} |`, '| --- | --- | --- | --- |');
    const order = { error: 0, warning: 1, info: 2 };
    for (const i of [...spec.issues].sort((a, b) => order[a.severity] - order[b.severity])) out.push(`| ${m.severity_[i.severity]} | \`${i.id}\` | ${i.field ? `\`${cell(i.field)}\`` : ''} | ${cell(i.message)} |`);
  }
  return out.join('\n') + '\n';
}
