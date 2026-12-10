import * as fs from 'fs';
import { projectLanguages, type ComponentModel, type ProjectModel } from '../project/model';
import { resolveCodeLink } from '../codePath';
import { translationProblems } from '../i18n';
import { catalogSchemas } from './schemas';
import productSchema from '../../schema/product.schema.json';
import { kindOf, type BusinessObject, type Feature, type Lifecycle, type Stream, type Workflow } from '../types';
import { referencedType, typeKey, type CatalogModel, type DesignContext, type IssueKind, type ModelEntry, type Severity, type ValidationIssue } from './model';
import { compareEn } from '../utils/sort';
import { linkReasons, type CodeSource } from './codeLinks';
import { collectRefs, type FoundRef } from './specRefs';
import { featureAcceptance } from '../acceptance/store';

/**
 * Design checks (PRODUCTCREATOR-34): what is consistent but badly planned — architecture, events, object usage,
 * lifecycle consistency, completeness, code links, object kinds, actors, streams.
 *
 * Every check has an intended severity (the lifecycle rules of the catalog). It is reported according to
 * `checks` of product-creator.yml: advisory (default) shifts it one level down (error → warning, warning → info)
 * so that nothing is blocked while the checks are new; strict uses the intended level; an override per code wins,
 * `off` hides it. A draft entry never gets more than a warning from a design check.
 */
export const DESIGN_CHECKS = {
  call_outside_dependency: { intended: 'error', title: 'A feature calls a feature of a component its component does not depend on' },
  dependency_cycle: { intended: 'warning', title: 'Components depend on each other in a cycle' },
  call_cycle: { intended: 'warning', title: 'Features call each other in a cycle' },
  event_not_consumed: { intended: 'warning', title: 'An event is emitted but nothing consumes it' },
  event_not_emitted: { intended: 'warning', title: 'An event is consumed but nothing emits it' },
  object_never_written: { intended: 'warning', title: 'An entity is read but no feature writes it' },
  object_never_read: { intended: 'warning', title: 'An entity is written but no feature reads it' },
  feature_unlinked: { intended: 'warning', title: 'Nothing links a feature to the rest of the product' },
  object_unused: { intended: 'warning', title: 'No feature or other object uses the object' },
  value_unused: { intended: 'warning', title: 'No field uses the value object' },
  tables_on_non_entity: { intended: 'warning', title: 'A value or computed object has tables' },
  computed_without_producer: { intended: 'warning', title: 'A computed object does not say which features compute it' },
  computed_written: { intended: 'warning', title: 'A feature writes a computed object' },
  value_in_feature_objects: { intended: 'warning', title: 'A feature uses a value object directly' },
  entity_field_computed: { intended: 'warning', title: 'A stored entity has a field typed by a computed object' },
  uses_draft: { intended: 'error', title: 'Agreed work depends on a draft' },
  workflow_step_not_implemented: { intended: 'error', title: 'An implemented workflow has a step that is not implemented' },
  uses_deprecated: { intended: 'warning', title: 'New work uses a deprecated entry' },
  uses_removed: { intended: 'error', title: 'A removed entry is still referenced' },
  missing_description: { intended: 'error', title: 'An agreed feature has no description' },
  missing_requirements: { intended: 'error', title: 'An agreed feature has no requirements' },
  requirement_not_covered: { intended: 'error', title: 'A requirement has no acceptance criterion' },
  open_questions_left: { intended: 'error', title: 'An agreed feature still has open questions' },
  acceptance_without_verify: { intended: 'warning', title: 'An acceptance criterion of an implemented feature has no verify' },
  criteria_not_accepted: { intended: 'info', title: 'An implemented feature has acceptance criteria whose latest result failed or is outdated' },
  missing_source_file: { intended: 'error', title: 'An implemented feature has no source_file' },
  source_file_not_found: { intended: 'error', title: 'The source_file does not exist' },
  code_ref_file_not_found: { intended: 'error', title: 'A code_refs file does not exist' },
  code_path_outside_project: { intended: 'error', title: 'A source_file or code_refs path is absolute or leads outside the project root' },
  code_ref_unknown_component: { intended: 'error', title: 'code_refs names a component that is not in the project' },
  api_not_in_openapi: { intended: 'warning', title: 'An API of a feature is not an operation of the component OpenAPI spec' },
  unknown_actor: { intended: 'error', title: 'A feature names an actor the project does not define' },
  stream_event_unknown: { intended: 'warning', title: 'A stream stage waits for an event nothing emits' },
  stream_stage_not_implemented: { intended: 'error', title: 'An implemented stream has a stage whose features or workflows are not implemented' },
  unknown_performer: { intended: 'error', title: 'A stream stage is performed by someone the project does not define' },
  stage_without_work: { intended: 'warning', title: 'A stream stage names no feature, workflow or performer' },
  library_emits: { intended: 'error', title: 'A library declares runtime events (a library runs inside a service)' },
  unknown_goal: { intended: 'error', title: 'A feature or stream names a goal the product does not define' },
  feature_without_goal: { intended: 'warning', title: 'A feature serves no goal of the product' },
  stream_without_goal: { intended: 'warning', title: 'A stream serves no goal of the product' },
  replaced_by_unknown: { intended: 'error', title: 'A deprecated field is replaced by a field the object does not have' },
  translation_stale: { intended: 'warning', title: 'The primary text changed after it was translated' },
  translation_orphan: { intended: 'warning', title: 'A translation of an item that no longer exists' },
  code_call_missing: { intended: 'warning', title: 'The code of a feature in links_check: auto calls a feature that calls does not list' },
  code_call_extra: { intended: 'warning', title: 'A feature in links_check: auto lists a call its code does not make' },
  code_field_missing: { intended: 'warning', title: 'The Prisma model of an object in links_check: auto has a field that fields does not list' },
  code_field_extra: { intended: 'warning', title: 'An object in links_check: auto lists a field its Prisma model does not have' },
  code_owner_outside_component: { intended: 'warning', title: 'A feature owns a symbol that lies in another component' },
  links_check_unavailable: { intended: 'error', title: 'links_check: auto cannot work for the entry' },
  translation_unknown_language: { intended: 'warning', title: 'A translation into a language the project does not have' },
} as const satisfies Record<string, { intended: Severity; title: string }>;

export type DesignCode = keyof typeof DESIGN_CHECKS;

/** `a draft`, `an implemented` */
const an = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;

const resolveCodePath = (project: ProjectModel, component: ComponentModel, file: string) =>
  resolveCodeLink(project.root, component.codeBasePath ?? component.path, file);

const AGREED = new Set<Lifecycle>(['approved', 'implemented', 'deprecated']);
const IN_CODE = new Set<Lifecycle>(['implemented', 'deprecated']);
const shift: Record<Severity, Severity> = { error: 'warning', warning: 'info', info: 'info' };

/**
 * Completeness checks a draft feature is held to once it is agreed (PRODUCTCREATOR-53): reported for a draft too,
 * marked approval_gap with the level the issue will have when the feature is approved
 */
export const APPROVAL_GAP_CODES: ReadonlySet<DesignCode> = new Set<DesignCode>(['missing_description', 'missing_requirements', 'requirement_not_covered', 'open_questions_left', 'acceptance_without_verify']);

interface Owner {
  project: ProjectModel;
  component: ComponentModel;
}

/**
 * The reporter of design checks: it gives a problem the severity its project asks for (checks.mode, overrides);
 * null lifecycle = not an entry with a lifecycle. The comparison with the code (codeLinks.ts) reports through it too.
 */
export function designReporter(context: DesignContext, issues: ValidationIssue[]) {
  return (
    code: DesignCode,
    entry: { kind: IssueKind; id: string; component?: string; file?: string; lifecycle?: Lifecycle | null },
    field: string | undefined,
    message: string,
    source?: CodeSource
  ): void => {
    let intended: Severity = DESIGN_CHECKS[code].intended;
    if (entry.lifecycle === 'draft' && intended === 'error') intended = 'warning';
    const project = entry.component
      ? context.projects.find((p) => p.components.some((c) => c.id === entry.component))
      : context.projects.length === 1
        ? context.projects[0]
        : undefined;
    const override = project?.checks?.overrides?.[code];
    if (override === 'off') return;
    const severity: Severity = override ?? (project?.checks?.mode === 'strict' ? intended : shift[intended]);
    // a draft's gap carries the level it will have when agreed: the intended level of the check, in the mode of the project
    const gap: { approval_gap?: Severity } =
      entry.lifecycle === 'draft' && APPROVAL_GAP_CODES.has(code) ? { approval_gap: override ?? (project?.checks?.mode === 'strict' ? DESIGN_CHECKS[code].intended : shift[DESIGN_CHECKS[code].intended]) } : {};
    issues.push({ severity, intended, ...gap, check: 'design', code, kind: entry.kind, id: entry.id, ...(field ? { field } : {}), message, ...(entry.file ? { file: entry.file } : {}), ...(entry.component ? { component: entry.component } : {}), ...(source ? { source } : {}) });
  };
}

export function designIssues(model: CatalogModel, context: DesignContext, found: FoundRef[] = collectRefs(model.features.map((x) => x.data))): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const exists = context.exists ?? ((p: string) => fs.existsSync(p));
  const owners = new Map<string, Owner>();
  for (const project of context.projects) for (const component of project.components) owners.set(component.id, { project, component });

  const features = new Map(model.features.map((e) => [e.data.id, e]));
  const objects = new Map(model.objects.map((e) => [e.data.id, e]));
  const objectByType = new Map<string, ModelEntry<BusinessObject>>();
  for (const e of model.objects) {
    objectByType.set(typeKey(e.data.id), e);
    if (e.data.name) objectByType.set(typeKey(e.data.name), e);
  }
  const typeTarget = (type: string) => {
    const ref = referencedType(type);
    return ref ? objectByType.get(typeKey(ref)) : undefined;
  };

  const add = designReporter(context, issues);
  const fEntry = (e: ModelEntry<Feature>) => ({ kind: 'feature' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle });
  const oEntry = (e: ModelEntry<BusinessObject>) => ({ kind: 'business_object' as const, id: e.data.id, component: e.component, file: e.file, lifecycle: e.data.lifecycle });
  const wEntry = (e: ModelEntry<Workflow>) => ({ kind: 'workflow' as const, id: e.data.workflow, component: e.component, file: e.file, lifecycle: e.data.lifecycle });
  const sEntry = (e: ModelEntry<Stream>) => ({ kind: 'stream' as const, id: e.data.stream, component: e.component, file: e.file, lifecycle: e.data.lifecycle });
  const streams = (model.streams ?? []).filter((e) => e.data.lifecycle !== 'removed');
  const live = <T extends { lifecycle?: Lifecycle }>(e: ModelEntry<T>) => e.data.lifecycle !== 'removed';

  // links_check: auto where it cannot work (PRODUCTCREATOR-66): found without parsing code, so a save that sets it adds an error
  for (const r of linkReasons(model, context)) add('links_check_unavailable', { kind: r.kind, id: r.id, component: r.component, file: r.file, lifecycle: r.lifecycle }, 'links_check', r.message);

  // a symbol in code_refs is code the feature owns: it lies in the component of the feature (PRODUCTCREATOR-66)
  for (const e of model.features.filter(live)) {
    const owner = e.component ? owners.get(e.component) : undefined;
    if (!owner) continue;
    (e.data.code_refs ?? []).forEach((ref, i) => {
      if (!ref.symbol || ref.component === owner.component.slug || ref.component === owner.component.id) return;
      add('code_owner_outside_component', fEntry(e), `code_refs[${i}]`, `code_refs names the symbol ${ref.symbol} in component "${ref.component}", but the feature belongs to component "${owner.component.slug}". Move the feature to "${ref.component}", or name no symbol in this entry (a UI page, a route, a CLI command names only its file).`);
    });
  }

  // ------------------------------------------------------------------ architecture
  const closure = (componentId: string): Set<string> => {
    const seen = new Set<string>();
    const stack = [...(owners.get(componentId)?.component.dependsOn ?? [])];
    while (stack.length) {
      const id = stack.pop() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(owners.get(id)?.component.dependsOn ?? []));
    }
    return seen;
  };
  const deps = new Map<string, Set<string>>();
  for (const e of model.features.filter(live)) {
    if (!e.component || !owners.has(e.component)) continue;
    (e.data.calls ?? []).forEach((call, i) => {
      const target = features.get(call);
      if (!target?.component || target.component === e.component || !owners.has(target.component)) return;
      if (owners.get(target.component)?.project !== owners.get(e.component as string)?.project) return;
      const reach = deps.get(e.component as string) ?? closure(e.component as string);
      deps.set(e.component as string, reach);
      if (!reach.has(target.component)) {
        const from = owners.get(e.component as string)?.component.slug;
        const to = owners.get(target.component)?.component.slug;
        add('call_outside_dependency', fEntry(e), `calls[${i}]`, `Calls ${call} of component "${to}", but "${from}" does not depend on "${to}". Add "${to}" to dependsOn of "${from}", or move one of the features.`);
      }
    });
  }
  for (const project of context.projects) {
    for (const cycle of cycles(project.components.map((c) => c.id), (id) => project.components.find((c) => c.id === id)?.dependsOn ?? [])) {
      const slugs = cycle.map((id) => project.components.find((c) => c.id === id)?.slug ?? id);
      add('dependency_cycle', { kind: 'component', id: slugs[0], component: cycle[0] }, 'dependsOn', `Components depend on each other in a cycle: ${[...slugs, slugs[0]].join(' → ')}. Break the cycle: move the shared part to a library both depend on.`);
    }
  }
  const liveIds = model.features.filter(live).map((e) => e.data.id);
  for (const cycle of cycles(liveIds, (id) => (features.get(id)?.data.calls ?? []).filter((c) => features.has(c)))) {
    const first = features.get(cycle[0]) as ModelEntry<Feature>;
    add('call_cycle', fEntry(first), 'calls', `Features call each other in a cycle: ${[...cycle, cycle[0]].join(' → ')}. Check that the cycle is intended (e.g. recursion) or split a feature.`);
  }

  // ------------------------------------------------------------------ events
  const emitted = new Set<string>();
  const consumed = new Set<string>();
  for (const e of model.features.filter(live)) {
    (e.data.emits ?? []).forEach((ev) => emitted.add(ev));
    (e.data.consumes ?? []).forEach((ev) => consumed.add(ev));
  }
  for (const w of model.workflows.filter(live)) (w.data.emits ?? []).forEach((ev) => emitted.add(ev));
  for (const st of streams) for (const stage of st.data.stages ?? []) [...(stage.entry_events ?? []), ...(stage.exit_events ?? [])].forEach((ev) => consumed.add(ev));
  // external systems of the product context emit and consume events too (PRODUCTCREATOR-43)
  for (const project of context.projects) {
    // runtime events of running components: unhandled errors, start, scheduled jobs (PRODUCTCREATOR-43)
    for (const component of project.components) {
      (component.emits ?? []).forEach((ev, i) => {
        if (component.kind === 'library') add('library_emits', { kind: 'component', id: component.slug, component: component.id }, `emits[${i}]`, `The library ${component.slug} declares the event "${ev}", but a library runs inside a service. Declare it on the service that loads the library.`);
        else emitted.add(ev);
      });
    }
    for (const system of project.systems ?? []) {
      (system.emits ?? []).forEach((ev) => emitted.add(ev));
      (system.consumes ?? []).forEach((ev) => consumed.add(ev));
    }
  }
  for (const e of model.features.filter(live)) {
    (e.data.emits ?? []).forEach((ev, i) => {
      if (!consumed.has(ev)) add('event_not_consumed', fEntry(e), `emits[${i}]`, `Emits "${ev}", but no feature consumes it and no stream stage waits for it. Add the consumer, or drop the event.`);
    });
    (e.data.consumes ?? []).forEach((ev, i) => {
      if (!emitted.has(ev)) add('event_not_emitted', fEntry(e), `consumes[${i}]`, `Consumes "${ev}", but no feature, workflow or system emits it. Add the emitter, or fix the event name.`);
    });
  }
  for (const w of model.workflows.filter(live)) {
    (w.data.emits ?? []).forEach((ev, i) => {
      if (!consumed.has(ev)) add('event_not_consumed', wEntry(w), `emits[${i}]`, `Emits "${ev}", but no feature consumes it and no stream stage waits for it. Add the consumer, or drop the event.`);
    });
  }
  // an external system consumes events too: nothing emits one of them (PRODUCTCREATOR-54)
  for (const project of context.projects) {
    (project.systems ?? []).forEach((system, i) => {
      (system.consumes ?? []).forEach((ev, j) => {
        if (!emitted.has(ev)) add('event_not_emitted', { kind: 'project', id: project.slug, component: project.components[0]?.id, lifecycle: null }, `systems[${i}].consumes[${j}]`, `The system "${system.id}" consumes "${ev}", but no feature, workflow, other system or running service emits it. Add the emitter, or fix the event name.`);
      });
    });
  }
  for (const st of streams) {
    (st.data.stages ?? []).forEach((stage, i) => {
      [...(stage.entry_events ?? []).map((ev) => ['entry_events', ev] as const), ...(stage.exit_events ?? []).map((ev) => ['exit_events', ev] as const)].forEach(([list, ev]) => {
        if (!emitted.has(ev)) add('stream_event_unknown', sEntry(st), `stages[${i}].${list}`, `Stage "${stage.name}" waits for "${ev}", which no feature, workflow or system emits. Add the emitter (a feature, or a system in product-creator.yml), or fix the event name.`);
      });
    });
  }

  // ------------------------------------------------------------------ business objects and kinds
  const readers = new Map<string, string[]>();
  const writers = new Map<string, string[]>();
  for (const e of model.features.filter(live)) {
    for (const ref of e.data.objects ?? []) (ref.access === 'write' ? writers : readers).set(ref.id, [...((ref.access === 'write' ? writers : readers).get(ref.id) ?? []), e.data.id]);
  }
  const typedBy = new Map<string, string[]>(); // object id → objects with a field of its type
  for (const o of model.objects.filter(live)) {
    for (const f of o.data.fields ?? []) {
      const target = f && typeof f.type === 'string' ? typeTarget(f.type) : undefined;
      if (target && target.data.id !== o.data.id) typedBy.set(target.data.id, [...(typedBy.get(target.data.id) ?? []), o.data.id]);
    }
  }
  for (const o of model.objects.filter(live)) {
    const k = kindOf(o.data);
    const id = o.data.id;
    const used = readers.has(id) || writers.has(id) || typedBy.has(id) || Boolean(o.data.computedBy?.length);
    if (k === 'entity' && readers.has(id) && !writers.has(id)) add('object_never_written', oEntry(o), undefined, `Read by ${(readers.get(id) ?? []).join(', ')}, but no feature writes it. Add the feature that creates or changes it (objects: access write).`);
    if (k !== 'value' && !used) add('object_unused', oEntry(o), undefined, `No feature reads or writes it and no object has a field of its type. Link it from the features that use it (objects), or remove it.`);
    if (k === 'value' && !typedBy.has(id)) add('value_unused', oEntry(o), undefined, `No field of another object has this type. Use it as a field type (e.g. ${id}[]), or remove it.`);
    if (k !== 'entity' && o.data.tables?.length) add('tables_on_non_entity', oEntry(o), 'tables', `${an(k).replace(/^a/, 'A')} object is not stored on its own, but has tables. Remove tables, or make it an entity.`);
    if (k === 'computed' && !o.data.computedBy?.length) add('computed_without_producer', oEntry(o), 'computedBy', `Say which features compute it: computedBy: [feature ids].`);
    if (k === 'entity') {
      (o.data.fields ?? []).forEach((f) => {
        const target = f && typeof f.type === 'string' ? typeTarget(f.type) : undefined;
        if (target && kindOf(target.data) === 'computed') add('entity_field_computed', oEntry(o), `fields.${f.name}.type`, `Field "${f.name}" is typed by the computed object ${target.data.id}, which is not stored. Store what is needed, or make this object computed too.`);
      });
    }
  }
  // an entity that features write but nothing reads (validation.link.check R2, R3): a feature that keeps its own
  // state declares read as well; an entity held as a field of a read object is read with it
  const readThroughHolder = (id: string) => (typedBy.get(id) ?? []).some((holder) => readers.has(holder));
  for (const o of model.objects.filter(live)) {
    const id = o.data.id;
    if (kindOf(o.data) === 'entity' && writers.has(id) && !readers.has(id) && !readThroughHolder(id))
      add('object_never_read', oEntry(o), undefined, `Written by ${(writers.get(id) ?? []).join(', ')}, but no feature reads it and no read object holds it. Add the feature that reads or shows it (objects: access read); a feature that keeps its own state declares both write and read.`);
  }

  // ------------------------------------------------------------------ links (validation.link.check R1)
  // a feature that nothing connects to the rest of the product: no call either way, no workflow, no stream
  // stage, no event shared with someone else, no object shared with another feature
  const linked = new Set<string>();
  for (const e of model.features.filter(live)) {
    for (const target of e.data.calls ?? []) {
      if (target === e.data.id) continue;
      linked.add(e.data.id);
      linked.add(target);
    }
  }
  for (const w of model.workflows.filter(live)) {
    for (const step of w.data.steps ?? []) linked.add(step);
    for (const [step, compensation] of Object.entries(w.data.compensations ?? {})) [step, compensation].forEach((id) => linked.add(id));
  }
  for (const st of streams) for (const stage of st.data.stages ?? []) (stage.features ?? []).forEach((id) => linked.add(id));
  const eventEmitters = new Map<string, Set<string>>();
  const eventConsumers = new Map<string, Set<string>>();
  const note = (map: Map<string, Set<string>>, ev: string, who: string) => map.set(ev, (map.get(ev) ?? new Set()).add(who));
  for (const e of model.features.filter(live)) {
    (e.data.emits ?? []).forEach((ev) => note(eventEmitters, ev, `feature:${e.data.id}`));
    (e.data.consumes ?? []).forEach((ev) => note(eventConsumers, ev, `feature:${e.data.id}`));
  }
  for (const w of model.workflows.filter(live)) (w.data.emits ?? []).forEach((ev) => note(eventEmitters, ev, `workflow:${w.data.workflow}`));
  for (const st of streams) for (const stage of st.data.stages ?? []) [...(stage.entry_events ?? []), ...(stage.exit_events ?? [])].forEach((ev) => note(eventConsumers, ev, `stream:${st.data.stream}`));
  for (const project of context.projects) {
    for (const component of project.components) if (component.kind !== 'library') (component.emits ?? []).forEach((ev) => note(eventEmitters, ev, `component:${component.id}`));
    for (const system of project.systems ?? []) {
      (system.emits ?? []).forEach((ev) => note(eventEmitters, ev, `system:${system.id}`));
      (system.consumes ?? []).forEach((ev) => note(eventConsumers, ev, `system:${system.id}`));
    }
  }
  const othersThan = (set: Set<string> | undefined, self: string) => [...(set ?? [])].some((who) => who !== self);
  const objectUsers = (id: string) => [...(readers.get(id) ?? []), ...(writers.get(id) ?? [])];
  for (const e of model.features.filter(live)) {
    const id = e.data.id;
    if (linked.has(id)) continue;
    const self = `feature:${id}`;
    const byEvent = (e.data.emits ?? []).some((ev) => othersThan(eventConsumers.get(ev), self)) || (e.data.consumes ?? []).some((ev) => othersThan(eventEmitters.get(ev), self));
    const byObject = (e.data.objects ?? []).some((ref) => objectUsers(ref.id).some((user) => user !== id));
    if (!byEvent && !byObject)
      add('feature_unlinked', fEntry(e), undefined, `Nothing links this feature to the rest of the product: no call, workflow step, stream stage, event shared with someone else or object shared with another feature. Add the link that is missing (objects, events, calls), or check that the feature belongs here.`);
  }

  for (const e of model.features.filter(live)) {
    (e.data.objects ?? []).forEach((ref, i) => {
      const target = objects.get(ref.id);
      if (!target) return;
      if (kindOf(target.data) === 'computed' && ref.access === 'write') add('computed_written', fEntry(e), `objects[${i}]`, `Writes ${ref.id}, which is computed (not stored). Use access: read, or make ${ref.id} an entity.`);
      if (kindOf(target.data) === 'value') add('value_in_feature_objects', fEntry(e), `objects[${i}]`, `Uses the value object ${ref.id} directly; values come with the entity that holds them. Use that entity instead.`);
    });
  }

  // ------------------------------------------------------------------ lifecycle consistency
  const featureLife = (id: string) => features.get(id)?.data.lifecycle;
  for (const e of model.features.filter(live)) {
    const life = e.data.lifecycle;
    (e.data.calls ?? []).forEach((call, i) => {
      const target = featureLife(call);
      if (target === 'removed') add('uses_removed', fEntry(e), `calls[${i}]`, `Calls ${call}, which is removed. Remove the call, or call its replacement.`);
      else if (AGREED.has(life) && target === 'draft') add('uses_draft', fEntry(e), `calls[${i}]`, `This ${life} feature calls ${call}, which is still a draft. Agree ${call} first (approved), or make this feature a draft.`);
      else if (life !== 'deprecated' && target === 'deprecated') add('uses_deprecated', fEntry(e), `calls[${i}]`, `Calls ${call}, which is deprecated. Call its replacement.`);
    });
    (e.data.objects ?? []).forEach((ref, i) => {
      const target = objects.get(ref.id)?.data.lifecycle;
      if (target === 'removed') add('uses_removed', fEntry(e), `objects[${i}]`, `Uses ${ref.id}, which is removed. Remove the reference.`);
      else if (AGREED.has(life) && ref.access === 'write' && target === 'draft') add('uses_draft', fEntry(e), `objects[${i}]`, `This ${life} feature writes ${ref.id}, which is still a draft. Agree the object first, or make this feature a draft.`);
      else if (life !== 'deprecated' && target === 'deprecated') add('uses_deprecated', fEntry(e), `objects[${i}]`, `Uses ${ref.id}, which is deprecated. Use its replacement.`);
    });
  }
  for (const w of model.workflows.filter(live)) {
    const life = w.data.lifecycle;
    (w.data.steps ?? []).forEach((step, i) => {
      const target = featureLife(step);
      if (!target) return;
      if (target === 'removed') add('uses_removed', wEntry(w), `steps[${i}]`, `Step ${step} is removed. Remove the step, or use its replacement.`);
      else if (AGREED.has(life) && target === 'draft') add('uses_draft', wEntry(w), `steps[${i}]`, `This ${life} workflow has the draft step ${step}. Agree the step first, or make the workflow a draft.`);
      else if (life === 'implemented' && target !== 'implemented' && target !== 'deprecated') add('workflow_step_not_implemented', wEntry(w), `steps[${i}]`, `This workflow is implemented, but step ${step} is ${target}. Implement the step, or set the workflow back to approved.`);
      else if (life !== 'deprecated' && target === 'deprecated') add('uses_deprecated', wEntry(w), `steps[${i}]`, `Step ${step} is deprecated. Use its replacement.`);
    });
  }
  // streams (PRODUCTCREATOR-43): the features and workflows of a stage, like the steps of a workflow
  const workflowLife = new Map(model.workflows.map((w) => [w.data.workflow, w.data.lifecycle]));
  for (const st of streams) {
    const life = st.data.lifecycle;
    (st.data.stages ?? []).forEach((stage, i) => {
      const refs = [
        ...(stage.features ?? []).map((id, j) => ({ id, field: `stages[${i}].features[${j}]`, what: 'feature', target: featureLife(id) })),
        ...(stage.workflows ?? []).map((id, j) => ({ id, field: `stages[${i}].workflows[${j}]`, what: 'workflow', target: workflowLife.get(id) })),
      ];
      for (const r of refs) {
        if (!r.target) continue;
        if (r.target === 'removed') add('uses_removed', sEntry(st), r.field, `Stage "${stage.name}" uses the ${r.what} ${r.id}, which is removed. Remove it, or use its replacement.`);
        else if (AGREED.has(life) && r.target === 'draft') add('uses_draft', sEntry(st), r.field, `This ${life} stream uses the draft ${r.what} ${r.id} in stage "${stage.name}". Agree it first, or make the stream a draft.`);
        else if (life === 'implemented' && r.target !== 'implemented' && r.target !== 'deprecated') add('stream_stage_not_implemented', sEntry(st), r.field, `This stream is implemented, but the ${r.what} ${r.id} of stage "${stage.name}" is ${r.target}. Implement it, or set the stream back to approved.`);
        else if (life !== 'deprecated' && r.target === 'deprecated') add('uses_deprecated', sEntry(st), r.field, `Stage "${stage.name}" uses the deprecated ${r.what} ${r.id}. Use its replacement.`);
      }
      if (!stage.features?.length && !stage.workflows?.length && !stage.performed_by?.length) {
        add('stage_without_work', sEntry(st), `stages[${i}]`, `Stage "${stage.name}" names no feature, workflow or performer: say who or what does its work.`);
      }
    });
    // performers: actors or systems of the project of the stream
    const project = st.component ? owners.get(st.component)?.project : context.projects.length === 1 ? context.projects[0] : undefined;
    if (project) {
      const known = new Set([...(project.actors ?? []).map((a) => a.id), ...(project.systems ?? []).map((x) => x.id)]);
      (st.data.stages ?? []).forEach((stage, i) => {
        (stage.performed_by ?? []).forEach((who, j) => {
          if (!known.has(who)) add('unknown_performer', sEntry(st), `stages[${i}].performed_by[${j}]`, `"${who}" is neither an actor nor a system of the project (${[...known].join(', ') || 'none defined'}). Use one of them, or add it to actors or systems in product-creator.yml.`);
        });
      });
    }
  }
  for (const o of model.objects.filter(live)) {
    (o.data.fields ?? []).forEach((f) => {
      const target = f && typeof f.type === 'string' ? typeTarget(f.type) : undefined;
      if (target?.data.lifecycle === 'removed') add('uses_removed', oEntry(o), `fields.${f.name}.type`, `Field "${f.name}" is typed by ${target.data.id}, which is removed. Change the type.`);
    });
    (o.data.computedBy ?? []).forEach((fid, i) => {
      if (featureLife(fid) === 'removed') add('uses_removed', oEntry(o), `computedBy[${i}]`, `Computed by ${fid}, which is removed. Name the feature that computes it now.`);
    });
  }

  // ------------------------------------------------------------------ completeness and code links
  // requirements that criteria of other features cover count as covered (validation.spec_refs.check R3, PRODUCTCREATOR-41)
  const coveredElsewhere = new Map<string, Set<string>>();
  for (const r of found) {
    if (r.via === 'covers' && !r.wrongKind) coveredElsewhere.set(r.to.feature, (coveredElsewhere.get(r.to.feature) ?? new Set()).add(r.to.item));
  }
  for (const e of model.features.filter(live)) {
    const f = e.data;
    const owner = e.component ? owners.get(e.component) : undefined;
    // a draft gets the completeness gaps it will have when agreed, marked approval_gap (PRODUCTCREATOR-53)
    if (AGREED.has(f.lifecycle) || f.lifecycle === 'draft') {
      if (!f.description?.trim()) add('missing_description', fEntry(e), 'description', `${an(f.lifecycle).replace(/^a/, 'A')} feature needs a description: what it does and for whom.`);
      if (!f.requirements?.length) add('missing_requirements', fEntry(e), 'requirements', `${an(f.lifecycle).replace(/^a/, 'A')} feature needs requirements: what it must do, one testable statement each.`);
      const covered = new Set([...(f.acceptance ?? []).flatMap((a) => a.covers ?? []), ...(coveredElsewhere.get(f.id) ?? [])]);
      (f.requirements ?? []).forEach((r, i) => {
        if (!covered.has(r.id)) add('requirement_not_covered', fEntry(e), `requirements[${i}]`, `Requirement ${r.id} has no acceptance criterion. Add one with covers: [${r.id}].`);
      });
      if (f.open_questions?.length) add('open_questions_left', fEntry(e), 'open_questions', `${f.open_questions.length} open question(s) on ${an(f.lifecycle)} feature (${f.open_questions.map((q) => q.id).join(', ')}). Answer them (turn them into decisions)${f.lifecycle === 'draft' ? ' before the feature is approved' : ', or set the feature back to draft'}.`);
    }
    if (IN_CODE.has(f.lifecycle) || f.lifecycle === 'draft') {
      (f.acceptance ?? []).forEach((a, i) => {
        if (!a.verify) add('acceptance_without_verify', fEntry(e), `acceptance[${i}]`, `Acceptance ${a.id} has no verify: add the command or test that checks it.`);
      });
    }
    // results of criteria (PRODUCTCREATOR-55): reported once per implemented feature; criteria without results are not
    if (f.lifecycle === 'implemented' && f.acceptance?.length) {
      const bad = featureAcceptance(e).criteria.filter((c) => c.state === 'failed' || c.state === 'outdated');
      if (bad.length) add('criteria_not_accepted', fEntry(e), 'acceptance', `Criteria not accepted: ${bad.map((c) => `${c.id} (${c.state})`).join(', ')}. Check them again and record the result (record_acceptance, or the feature page), or fix the feature.`);
    }
    if (IN_CODE.has(f.lifecycle)) {
      if (!f.source_file) add('missing_source_file', fEntry(e), 'source_file', `${an(f.lifecycle).replace(/^a/, 'A')} feature needs source_file: the main file of its implementation (code sync can link it).`);
      else if (owner) {
        const file = resolveCodePath(owner.project, owner.component, f.source_file);
        if (file && !exists(file)) add('source_file_not_found', fEntry(e), 'source_file', `${f.source_file} does not exist in ${owner.component.codeBasePath ?? owner.component.path}. Fix the path, or run code sync.`);
      }
    }
    // a path outside the project root is wrong at any lifecycle, whether the file exists or not
    const outside = (field: string, file: string, component: ComponentModel) =>
      add('code_path_outside_project', fEntry(e), field, `${file} is absolute or leads outside the project root. Use a path relative to ${component.codeBasePath ?? component.path}; ../ may leave that folder, but not the project root.`);
    if (f.source_file && owner && !resolveCodePath(owner.project, owner.component, f.source_file)) outside('source_file', f.source_file, owner.component);
    (f.code_refs ?? []).forEach((ref, i) => {
      const project = owner?.project;
      if (!project) return;
      const target = project.components.find((c) => c.slug === ref.component || c.id === ref.component);
      if (!target) {
        add('code_ref_unknown_component', fEntry(e), `code_refs[${i}].component`, `"${ref.component}" is not a component of the project (${project.components.map((c) => c.slug).join(', ')}).`);
        return;
      }
      const file = resolveCodePath(project, target, ref.file);
      if (!file) outside(`code_refs[${i}].file`, ref.file, target);
      else if (IN_CODE.has(f.lifecycle) && !exists(file)) {
        add('code_ref_file_not_found', fEntry(e), `code_refs[${i}].file`, `${ref.file} does not exist in ${target.slug} (${target.codeBasePath ?? target.path}). Fix the path.`);
      }
    });
    const operations = e.component && context.operations ? context.operations(e.component) : null;
    if (operations) {
      (f.apis ?? []).forEach((api, i) => {
        if (!operations.has(operationKey(api.method, api.path))) add('api_not_in_openapi', fEntry(e), `apis[${i}]`, `${api.method} ${api.path} is not an operation of the OpenAPI spec of the component. Fix the path, or regenerate the spec.`);
      });
    }
    const actors = owner?.project.actors;
    if (actors?.length) {
      const ids = new Set(actors.map((a) => a.id));
      (f.actors ?? []).forEach((actor, i) => {
        if (!ids.has(actor)) add('unknown_actor', fEntry(e), `actors[${i}]`, `"${actor}" is not an actor of the project (${[...ids].join(', ')}). Use one of them, or add it to actors in product-creator.yml.`);
      });
    }
  }
  // ------------------------------------------------------------------ goals (PRODUCTCREATOR-46, validation.link.check)
  // a feature in a stage of a stream serves the goals of the stream too
  const streamGoals = new Map<string, Set<string>>();
  for (const st of streams) {
    for (const stage of st.data.stages ?? []) {
      for (const fid of stage.features ?? []) {
        const set = streamGoals.get(fid) ?? new Set<string>();
        (st.data.goals ?? []).forEach((g) => set.add(g));
        streamGoals.set(fid, set);
      }
    }
  }
  const checkGoals = (entry: ReturnType<typeof fEntry> | ReturnType<typeof sEntry>, goals: string[] | undefined, inherited: Set<string> | undefined, what: 'feature' | 'stream') => {
    const defined = (entry.component ? owners.get(entry.component)?.project.goals : undefined) ?? [];
    if (!defined.length) return; // a product without goals: nothing to link to
    const ids = new Set(defined.map((g) => g.id));
    const list = `${defined.map((g) => `${g.id} ${g.name}`).join(', ')}`;
    (goals ?? []).forEach((g, i) => {
      if (!ids.has(g)) add('unknown_goal', entry, `goals[${i}]`, `"${g}" is not a goal of the product (${list}). Use one of them, or add it to goals in product-creator.yml.`);
    });
    if (!goals?.length && !inherited?.size) {
      const hint = what === 'feature' ? ' (a feature in a stage of a stream also serves the goals of the stream)' : '';
      add(what === 'feature' ? 'feature_without_goal' : 'stream_without_goal', entry, 'goals', `The ${what} serves no goal of the product${hint}. Add the goals it serves (${list}), or check that it is needed.`);
    }
  };
  for (const e of model.features.filter(live)) checkGoals(fEntry(e), e.data.goals, streamGoals.get(e.data.id), 'feature');
  for (const st of streams) checkGoals(sEntry(st), st.data.goals, undefined, 'stream');

  // deprecated fields of objects name a field that replaces them (catalog.object.edit)
  for (const o of model.objects.filter(live)) {
    const names = new Set((o.data.fields ?? []).map((f) => f.name));
    (o.data.fields ?? []).forEach((f, i) => {
      if (f.replaced_by && !names.has(f.replaced_by)) add('replaced_by_unknown', oEntry(o), `fields[${i}].replaced_by`, `Field ${f.name} is replaced by "${f.replaced_by}", which is not a field of ${o.data.id}. Name a field of the object.`);
    });
  }

  // ------------------------------------------------------------------ translations (PRODUCTCREATOR-37)
  const translations = (entry: { kind: IssueKind; id: string; component?: string; file?: string; lifecycle?: Lifecycle | null }, data: unknown, schema: object, project: ProjectModel | undefined) => {
    if (!project) return;
    const languages = projectLanguages(project);
    for (const p of translationProblems(data, schema, languages)) {
      if (p.kind === 'unknown_language') add('translation_unknown_language', entry, `i18n.${p.language}`, `Translations into "${p.language}", which is not a language of the project (${languages.join(', ')}). Add it to languages in product-creator.yml, or remove the translations.`);
      else if (p.kind === 'orphan') add('translation_orphan', entry, `i18n.${p.language}.${p.path}`, `The ${p.language} translation of ${p.path} has no primary text any more (the item was removed or renamed). Remove it, or move it to the new item.`);
      else add('translation_stale', entry, `i18n.${p.language}.${p.path}`, `${p.path} changed after it was translated into ${p.language}. Update the translation (saving it marks it current).`);
    }
  };
  const projectOf = (component?: string) => (component ? owners.get(component)?.project : undefined);
  for (const e of model.features.filter(live)) translations(fEntry(e), e.data, catalogSchemas.feature, projectOf(e.component));
  for (const o of model.objects.filter(live)) translations(oEntry(o), o.data, catalogSchemas.business_object, projectOf(o.component));
  for (const w of model.workflows.filter(live)) translations(wEntry(w), w.data, catalogSchemas.workflow, projectOf(w.component));
  for (const st of streams) translations(sEntry(st), st.data, catalogSchemas.stream, projectOf(st.component));
  for (const project of context.projects) translations({ kind: 'project', id: project.slug, component: project.components[0]?.id }, project, productSchema, project);
  return issues;
}

/** `GET /orders/{id}` and `get /orders/:id` are the same operation */
export function operationKey(method: string, p: string): string {
  return `${method.toUpperCase()} ${p.replace(/:([A-Za-z0-9_]+)/g, '{$1}').replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '') || '/'}`;
}

/** Cycles of a directed graph (strongly connected components with more than one node, or a self-loop), sorted */
export function cycles(nodes: string[], next: (id: string) => string[]): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const result: string[][] = [];
  const known = new Set(nodes);
  const visit = (v: string) => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    onStack.add(v);
    for (const w of next(v).filter((x) => known.has(x))) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v) as number, idx.get(w) as number));
    }
    if (low.get(v) === idx.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop() as string;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1 || next(v).includes(v)) result.push(scc.sort());
    }
  };
  for (const n of nodes) if (!idx.has(n)) visit(n);
  return result.sort((a, b) => compareEn(a[0], b[0]));
}
