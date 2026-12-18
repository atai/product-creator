import { describe, expect, it } from 'vitest';
import type { ChecksSettings, ProjectModel } from '../src/project/model';
import type { BusinessObject, Feature, Stream, Workflow } from '../src/types';
import { validateModel, type CatalogModel, type ValidationIssue } from '../src/validation/model';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { criterionFingerprint, type AcceptanceResult } from '../src/acceptance/store';
import { cycles, operationKey } from '../src/validation/design';
import { planIssues } from '../src/validation/plan';

const feature = (id: string, component: string, extra: Partial<Feature> = {}) => {
  const [bounded_context, entity, action] = id.split('.');
  return { data: { id, name: id, bounded_context, entity, action, owner: 't', lifecycle: 'draft', ...extra } as Feature, component, file: `/repo/${id}.yml` };
};
const object = (id: string, extra: Partial<BusinessObject> = {}) => ({ data: { id, name: id, owner: 't', lifecycle: 'draft', fields: [{ name: 'id', type: 'string' }], ...extra } as BusinessObject, component: 'core' });
const workflow = (key: string, steps: string[], extra: Partial<Workflow> = {}) => ({ data: { workflow: key, lifecycle: 'draft', steps, ...extra } as Workflow, component: 'core' });

function project(checks?: ChecksSettings, extra: Partial<ProjectModel> = {}): ProjectModel {
  return {
    id: 'p',
    slug: 'p',
    name: 'P',
    catalogRoot: 'docs/product',
    root: '/repo',
    components: [
      { id: 'core', slug: 'core', name: 'Core', kind: 'library', path: 'core', catalog: 'docs/product/core', codeBasePath: 'core/src' },
      { id: 'app', slug: 'app', name: 'App', kind: 'service', path: 'app', catalog: 'docs/product/app', dependsOn: ['core'] },
    ],
    ...(checks ? { checks } : {}),
    ...extra,
  };
}

function model(parts: Partial<CatalogModel>, p: ProjectModel = project(), files: string[] = []): CatalogModel {
  return {
    features: [],
    workflows: [],
    objects: [],
    ...parts,
    context: { projects: [p], exists: (f) => files.includes(f), operations: (c) => (c === 'app' ? new Set([operationKey('GET', '/orders/{id}')]) : null) },
  };
}

const design = (m: CatalogModel) => validateModel(m).filter((i) => i.check === 'design');
const codes = (issues: ValidationIssue[]) => issues.map((i) => `${i.code}:${i.id}${i.field ? ':' + i.field : ''}`);

describe('design checks (PRODUCTCREATOR-34)', () => {
  it('architecture: calls across components follow dependsOn; cycles in calls and dependsOn', () => {
    const m = model({
      features: [
        feature('core.a.do', 'core', { calls: ['app.b.do'] }), // core does not depend on app
        feature('app.b.do', 'app', { calls: ['core.c.do'] }), // ok: app depends on core
        feature('core.c.do', 'core', { calls: ['core.a.do'] }),
      ],
    });
    const found = codes(design(m));
    expect(found).toContain('call_outside_dependency:core.a.do:calls[0]');
    expect(found).not.toContain('call_outside_dependency:app.b.do:calls[0]');
    expect(found).toContain('call_cycle:app.b.do:calls');
    const cyclic = project(undefined, { components: [...project().components.slice(0, 1).map((c) => ({ ...c, dependsOn: ['app'] })), project().components[1]] });
    expect(codes(design(model({}, cyclic)))).toContain('dependency_cycle:app:dependsOn');
  });

  it('events: emitted without consumer, consumed without emitter, stream stages', () => {
    const stream: Stream = { stream: 'crm.sales', name: 'Sales', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'lead', entry_events: ['lead.created'], exit_events: ['deal.won'], performed_by: ['t'] }] };
    const m = model({
      features: [feature('crm.lead.create', 'core', { emits: ['lead.created', 'lead.logged'] }), feature('crm.deal.close', 'core', { consumes: ['deal.signed'] })],
      streams: [{ data: stream, component: 'core' }],
    });
    expect(codes(design(m))).toEqual(
      expect.arrayContaining(['event_not_consumed:crm.lead.create:emits[1]', 'event_not_emitted:crm.deal.close:consumes[0]', 'stream_event_unknown:crm.sales:stages[0].exit_events'])
    );
    expect(codes(design(m))).not.toContain('event_not_consumed:crm.lead.create:emits[0]');
  });

  // validation.design.check A7 (R10)
  it('events consumed but never emitted: systems, every kind of emitter, a removed emitter, a draft consumer (PRODUCTCREATOR-54)', () => {
    const sys = (consumes: string[], extra: Record<string, unknown> = {}) => project(undefined, { systems: [{ id: 'tracker', name: 'Tracker', consumes, ...extra }, { id: 'mailer', name: 'Mailer', emits: ['mail.sent'] }] });
    const found = (m: CatalogModel) => codes(design(m).filter((i) => i.code === 'event_not_emitted' || i.code === 'stream_event_unknown'));
    // nothing emits it: reported at the consumes of the system
    expect(found(model({}, sys(['a.lost'])))).toEqual(['event_not_emitted:p:systems[0].consumes[0]']);
    // a feature, a workflow, another system and a service runtime event emit it: none
    expect(found(model({ features: [feature('a.b.c', 'app', { emits: ['a.lost'] })] }, sys(['a.lost'])))).toEqual([]);
    expect(found(model({ workflows: [workflow('a.flow', ['a.b.c'], { emits: ['a.lost'] })] }, sys(['a.lost'])))).toEqual([]);
    expect(found(model({}, sys(['mail.sent'])))).toEqual([]);
    const runtime = sys(['app.started']);
    runtime.components[1] = { ...runtime.components[1], emits: ['app.started'] };
    expect(found(model({}, runtime))).toEqual([]);
    // the only emitter is removed: a feature, a system and a stream stage are reported
    const stream: Stream = { stream: 'a.flow', name: 'F', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'S', entry_events: ['a.lost'], exit_events: [], performed_by: ['t'] }] };
    const withEmitter = (lifecycle: Feature['lifecycle']) =>
      model({ features: [feature('a.b.c', 'app', { emits: ['a.lost'], lifecycle }), feature('a.d.e', 'app', { consumes: ['a.lost'] })], streams: [{ data: stream, component: 'app' }] }, sys(['a.lost']));
    expect(found(withEmitter('implemented'))).toEqual([]);
    expect(found(withEmitter('removed')).sort()).toEqual(['event_not_emitted:a.d.e:consumes[0]', 'event_not_emitted:p:systems[0].consumes[0]', 'stream_event_unknown:a.flow:stages[0].entry_events']);
    // a draft consumer: a warning at most
    const draft = design(model({ features: [feature('a.d.e', 'app', { consumes: ['a.nobody'], lifecycle: 'draft' })] })).filter((i) => i.code === 'event_not_emitted');
    expect(draft.map((i) => i.severity)).toEqual(['info']);
    const strict = design(model({ features: [feature('a.d.e', 'app', { consumes: ['a.nobody'], lifecycle: 'draft' })] }, project({ mode: 'strict' }))).filter((i) => i.code === 'event_not_emitted');
    expect(strict.map((i) => i.severity)).toEqual(['warning']);
  });

  it('objects and kinds', () => {
    const m = model({
      features: [
        feature('shop.order.view', 'core', { objects: [{ id: 'order', access: 'read' }, { id: 'total', access: 'write' }, { id: 'order.line', access: 'read' }] }),
      ],
      objects: [
        object('order', { fields: [{ name: 'lines', type: 'order.line[]' }, { name: 'sum', type: 'total' }] }),
        object('order.line', { kind: 'value' }),
        object('orphan'),
        object('note', { kind: 'value', tables: [{ name: 'notes' }] }),
        object('total', { kind: 'computed' }),
      ],
    });
    expect(codes(design(m))).toEqual(
      expect.arrayContaining([
        'object_never_written:order',
        'object_unused:orphan',
        'value_unused:note',
        'tables_on_non_entity:note:tables',
        'computed_without_producer:total:computedBy',
        'computed_written:shop.order.view:objects[1]',
        'value_in_feature_objects:shop.order.view:objects[2]',
        'entity_field_computed:order:fields.sum.type',
      ])
    );
    expect(codes(design(m))).not.toContain('value_unused:order.line');
  });

  it('lifecycle consistency: drafts, deprecated and removed references, implemented workflows', () => {
    const m = model({
      features: [
        feature('a.b.agreed', 'core', { lifecycle: 'approved', calls: ['a.b.draft', 'a.b.old', 'a.b.gone'], description: 'd' }),
        feature('a.b.draft', 'core'),
        feature('a.b.old', 'core', { lifecycle: 'deprecated' }),
        feature('a.b.gone', 'core', { lifecycle: 'removed' }),
      ],
      workflows: [workflow('a.flow', ['a.b.agreed', 'a.b.draft'], { lifecycle: 'implemented' })],
    });
    expect(codes(design(m))).toEqual(
      expect.arrayContaining([
        'uses_draft:a.b.agreed:calls[0]',
        'uses_deprecated:a.b.agreed:calls[1]',
        'uses_removed:a.b.agreed:calls[2]',
        'uses_draft:a.flow:steps[1]',
        'workflow_step_not_implemented:a.flow:steps[0]',
      ])
    );
  });

  it('validation.design.check A6: a draft gets the completeness gaps of an agreed feature, marked approval_gap with the agreed level', () => {
    const incomplete: Partial<Feature> = {
      requirements: [{ id: 'R1', text: 'x' }, { id: 'R2', text: 'y' }],
      acceptance: [{ id: 'A1', covers: ['R1'], text: 'ok' }],
      open_questions: [{ id: 'Q1', question: '?' }],
    };
    const gaps = (lifecycle: Feature['lifecycle'], checks?: ChecksSettings) =>
      validateModel(model({ features: [feature('a.b.gap', 'core', { ...incomplete, lifecycle })] }, project(checks))).filter((i) => i.id === 'a.b.gap' && ['missing_description', 'requirement_not_covered', 'open_questions_left', 'acceptance_without_verify', 'missing_requirements'].includes(i.code));
    const draft = gaps('draft', { mode: 'strict' });
    expect(draft.map((i) => `${i.code}:${i.severity}:${i.approval_gap}`).sort()).toEqual([
      'acceptance_without_verify:warning:warning',
      'missing_description:warning:error',
      'open_questions_left:warning:error',
      'requirement_not_covered:warning:error',
    ]);
    // advisory mode: both levels one lower
    expect(gaps('draft').map((i) => `${i.code}:${i.severity}:${i.approval_gap}`).sort()).toContain('missing_description:info:warning');
    // no requirements is a gap too
    expect(validateModel(model({ features: [feature('a.b.none', 'core', {})] }, project({ mode: 'strict' }))).find((i) => i.code === 'missing_requirements')?.approval_gap).toBe('error');
    // approved: as before, without the mark
    const approved = gaps('approved', { mode: 'strict' });
    expect(approved.map((i) => i.code).sort()).toEqual(['missing_description', 'open_questions_left', 'requirement_not_covered']);
    expect(approved.every((i) => i.approval_gap === undefined && i.severity === 'error')).toBe(true);
    // a complete draft gets none
    const complete = feature('a.b.ok', 'core', { description: 'd', requirements: [{ id: 'R1', text: 'x' }], acceptance: [{ id: 'A1', covers: ['R1'], text: 'ok', verify: 'pnpm test' }] });
    expect(validateModel(model({ features: [complete] }, project({ mode: 'strict' }))).filter((i) => i.approval_gap)).toEqual([]);
  });

  it('completeness of agreed features and code links of implemented ones', () => {
    const done = feature('a.b.done', 'core', {
      lifecycle: 'implemented',
      requirements: [{ id: 'R1', text: 'x' }, { id: 'R2', text: 'y' }],
      acceptance: [{ id: 'A1', covers: ['R1'], text: 'ok' }],
      open_questions: [{ id: 'Q1', question: '?' }],
      source_file: 'gone.ts',
      code_refs: [{ component: 'app', file: 'page.tsx' }, { component: 'web', file: 'x.ts' }],
      apis: [{ method: 'GET', path: '/orders/:id' }, { method: 'POST', path: '/orders' }],
      actors: ['buyer', 'ghost'],
    });
    const m = model({ features: [done, feature('a.b.plan', 'core', { lifecycle: 'approved' })] }, project(undefined, { actors: [{ id: 'buyer', name: 'Buyer' }] }), ['/repo/app/page.tsx']);
    const found = codes(design(m));
    expect(found).toEqual(
      expect.arrayContaining([
        'missing_description:a.b.done:description',
        'requirement_not_covered:a.b.done:requirements[1]',
        'open_questions_left:a.b.done:open_questions',
        'acceptance_without_verify:a.b.done:acceptance[0]',
        'source_file_not_found:a.b.done:source_file',
        'code_ref_unknown_component:a.b.done:code_refs[1].component',
        'unknown_actor:a.b.done:actors[1]',
        'missing_requirements:a.b.plan:requirements',
      ])
    );
    expect(found).not.toContain('code_ref_file_not_found:a.b.done:code_refs[0].file');
    // apis are checked against the OpenAPI spec of the feature's component only (core has none)
    expect(found.filter((c) => c.startsWith('api_not_in_openapi'))).toEqual([]);
    const inApp = model({ features: [feature('a.b.api', 'app', { apis: [{ method: 'GET', path: '/orders/:id' }, { method: 'POST', path: '/orders' }] })] });
    expect(codes(design(inApp)).filter((c) => c.startsWith('api_not_in_openapi'))).toEqual(['api_not_in_openapi:a.b.api:apis[1]']);
  });

  it('code links may leave the code base with ../, never the project root (PRODUCTCREATOR-52, A5)', () => {
    const linked = (id: string, source_file: string, files: string[] = [], extra: Partial<Feature> = {}) =>
      feature(id, 'core', { lifecycle: 'implemented', source_file, code_refs: files.map((file) => ({ component: 'core', file })), ...extra });
    const links = (f: ReturnType<typeof linked>, existing: string[] = [], checks?: ChecksSettings) =>
      design(model({ features: [f] }, project(checks), existing)).filter((i) => /^(source_file_|code_ref_|code_path_)/.test(i.code));

    // inside the project root: found where it is, also in the root itself and in a folder whose name starts with ..
    const inside = linked('a.b.in', '../build.mjs', ['../scripts/x.mjs', '../../.github/workflows/ci.yml', '../../..cache/x.ts', '..\\scripts\\x.mjs']);
    expect(links(inside, ['/repo/core/build.mjs', '/repo/core/scripts/x.mjs', '/repo/.github/workflows/ci.yml', '/repo/..cache/x.ts'])).toEqual([]);
    expect(codes(links(inside, ['/repo/core/build.mjs', '/repo/.github/workflows/ci.yml', '/repo/..cache/x.ts']))).toEqual([
      'code_ref_file_not_found:a.b.in:code_refs[0].file',
      'code_ref_file_not_found:a.b.in:code_refs[3].file',
    ]);

    // outside: reported as such even when the file exists, and not as a missing file as well
    const outside = linked('a.b.out', '/etc/x', ['../../../../outside.ts', 'C:\\work\\x.ts', 'c:/work/x.ts', '\\\\server\\share\\x.ts', '..\\..\\..\\outside.ts', '../../../repo2/x.ts', '/repo/core/src/x.ts']);
    const found = links(outside, ['/etc/x', '/outside.ts', '/repo2/x.ts', '/repo/core/src/x.ts'], { mode: 'strict' });
    expect(codes(found)).toEqual(['code_path_outside_project:a.b.out:source_file', ...[0, 1, 2, 3, 4, 5, 6].map((i) => `code_path_outside_project:a.b.out:code_refs[${i}].file`)]);
    expect(found.every((i) => i.severity === 'error' && i.intended === 'error')).toBe(true);

    // a draft is told too, as a warning; a missing file of a draft is still fine
    const draft = links(linked('a.b.draft', '/etc/x', ['../scripts/later.mjs'], { lifecycle: 'draft' }), [], { mode: 'strict' });
    expect(draft.map((i) => `${i.severity}:${i.code}`)).toEqual(['warning:code_path_outside_project']);
  });

  it('severity: advisory shifts one level down, strict uses the intended level, overrides win, off hides, drafts stay warnings', () => {
    const parts = { features: [feature('a.b.done', 'core', { lifecycle: 'implemented', description: 'd', emits: ['x.happened'] })] };
    const sev = (checks?: ChecksSettings) => Object.fromEntries(design(model(parts, project(checks))).map((i) => [i.code, i.severity]));
    expect(sev()).toMatchObject({ missing_requirements: 'warning', missing_source_file: 'warning', event_not_consumed: 'info' });
    expect(sev({ mode: 'strict' })).toMatchObject({ missing_requirements: 'error', missing_source_file: 'error', event_not_consumed: 'warning' });
    expect(sev({ overrides: { missing_source_file: 'error', event_not_consumed: 'off' } })).toMatchObject({ missing_source_file: 'error', missing_requirements: 'warning' });
    expect(sev({ overrides: { event_not_consumed: 'off' } }).event_not_consumed).toBeUndefined();
    const issue = design(model(parts)).find((i) => i.code === 'missing_source_file');
    expect(issue).toMatchObject({ check: 'design', intended: 'error', severity: 'warning' });
    // a draft never gets an error from a design check, even in strict mode
    const draft = model({ features: [feature('core.a.do', 'core', { calls: ['app.b.do'] }), feature('app.b.do', 'app')] }, project({ mode: 'strict' }));
    expect(design(draft).find((i) => i.code === 'call_outside_dependency')?.severity).toBe('warning');
  });

  it('advisory checks never block a plan; strict ones do', () => {
    const change = [{ kind: 'feature' as const, data: feature('a.b.done', 'core', { lifecycle: 'implemented', description: 'd' }).data, component: 'core' }];
    expect(planIssues(model({}), change).ok).toBe(true);
    expect(planIssues(model({}, project({ mode: 'strict' })), change).ok).toBe(false);
  });

  it('helpers: operation keys and cycles', () => {
    expect(operationKey('get', '/orders/:id/')).toBe(operationKey('GET', '/orders/{orderId}'));
    expect(cycles(['a', 'b', 'c', 'd'], (n) => ({ a: ['b'], b: ['a'], c: ['c'], d: [] })[n] ?? [])).toEqual([['a', 'b'], ['c']]);
  });

  it('a plan that writes a translation is checked as it will be saved (stamped): no false stale issue (PRODUCTCREATOR-37)', () => {
    const m = model({}, project(undefined, { languages: ['en', 'ru'] }));
    const f = feature('shop.order.create', 'core', { i18n: { ru: { name: 'Создать заказ' } } });
    expect(planIssues(m, [{ kind: 'feature', data: f.data, component: 'core' }]).introduced.filter((i) => i.code.startsWith('translation_'))).toEqual([]);
    // an unstamped translation already in the model is still reported
    expect(validateModel(model({ features: [f] }, project(undefined, { languages: ['en', 'ru'] }))).map((i) => i.code)).toContain('translation_stale');
  });

  it('runtime events of a service count as emitted; a library cannot declare them (PRODUCTCREATOR-43)', () => {
    const base = project();
    const p = { ...base, components: [{ ...base.components[0], emits: ['core.started'] }, { ...base.components[1], emits: ['app.error.raised'] }] };
    const stream: Stream = { stream: 'app.errors', name: 'Errors', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'Raised', entry_events: ['app.error.raised'], exit_events: ['app.error.raised'], performed_by: ['t'] }] };
    const found = codes(design(model({ streams: [{ data: stream, component: 'app' }] }, p)));
    expect(found.filter((c) => c.startsWith('stream_event_unknown'))).toEqual([]);
    expect(found).toContain('library_emits:core:emits[0]');
  });
  // validation.link.check A1 (R1)
  it('feature_unlinked: an isolated feature; links by call, workflow, stream stage, event or shared object count', () => {
    const p = { ...project(), systems: [{ id: 'tracker', name: 'Tracker', consumes: ['app.error.reported'] }] };
    const stream: Stream = { stream: 'app.flow', name: 'Flow', goal: 'g', lifecycle: 'draft', stages: [{ id: 'ST1', name: 'S', entry_events: ['x.started'], exit_events: ['x.done'], features: ['app.staged.do'] }] };
    const found = codes(
      design(
        model(
          {
            features: [
              feature('app.alone.do', 'app'),
              feature('app.alone2.do', 'app', { objects: [{ id: 'note', access: 'write' }] }), // the object is its own only
              feature('app.caller.do', 'app', { calls: ['app.callee.do'] }),
              feature('app.callee.do', 'app'),
              feature('app.step.do', 'app'),
              feature('app.staged.do', 'app'),
              feature('app.report.do', 'app', { emits: ['app.error.reported'] }), // consumed by a system only
              feature('app.writer.do', 'app', { objects: [{ id: 'order', access: 'write' }] }),
              feature('app.reader.do', 'app', { objects: [{ id: 'order', access: 'read' }] }),
            ],
            workflows: [workflow('app.flow', ['app.step.do'])],
            objects: [object('order'), object('note')],
            streams: [{ data: stream, component: 'app' }],
          },
          p
        )
      )
    ).filter((c) => c.startsWith('feature_unlinked'));
    expect(found).toEqual(['feature_unlinked:app.alone.do', 'feature_unlinked:app.alone2.do']);
  });

  // validation.link.check A2 (R2, R3)
  it('goals (PRODUCTCREATOR-46): unknown goals, features and streams without a goal, goals of a stream count for its features', () => {
    const goals = project(undefined, { goals: [{ id: 'G1', name: 'Fast checkout' }, { id: 'G2', name: 'Fewer returns' }] });
    const stream: Stream = { stream: 'shop.sale', name: 'Sale', goal: 'g', goals: ['G1'], lifecycle: 'draft', stages: [{ id: 'ST1', name: 'Pay', entry_events: [], exit_events: [], features: ['shop.order.pay'] }] };
    const m = model(
      {
        features: [feature('shop.order.place', 'core', { goals: ['G9'] }), feature('shop.order.pay', 'core'), feature('shop.order.ship', 'core'), feature('shop.order.track', 'core', { goals: ['G2'] })],
        streams: [{ data: stream, component: 'core' }, { data: { ...stream, stream: 'shop.return', name: 'Return', goals: undefined, stages: [] }, component: 'core' }],
      },
      goals
    );
    const found = codes(design(m));
    expect(found).toContain('unknown_goal:shop.order.place:goals[0]');
    expect(found).toContain('feature_without_goal:shop.order.ship:goals');
    expect(found).toContain('stream_without_goal:shop.return:goals');
    expect(found).not.toContain('feature_without_goal:shop.order.pay:goals'); // a stage of shop.sale (G1)
    expect(found).not.toContain('feature_without_goal:shop.order.place:goals'); // names a goal, even an unknown one
    expect(found.filter((c) => c.includes('goal') && c.includes('shop.order.track'))).toEqual([]);
    expect(design(m).find((i) => i.code === 'unknown_goal')?.message).toContain('G1 Fast checkout');
    // a product without goals reports nothing about goals
    expect(codes(design(model(m))).filter((c) => /goal/.test(c))).toEqual([]);
  });

  it('a deprecated field names a field of the object that replaces it (catalog.object.edit)', () => {
    const goal = object('project.goal', { fields: [{ name: 'id', type: 'string' }, { name: 'name', type: 'string' }, { name: 'text', type: 'text?', deprecated: true, replaced_by: 'name' }] });
    const broken = object('project.actor', { fields: [{ name: 'label', type: 'string', deprecated: true, replaced_by: 'title' }] });
    expect(codes(design(model({ objects: [goal, broken] })))).toEqual(expect.arrayContaining(['replaced_by_unknown:project.actor:fields[0].replaced_by']));
    expect(codes(design(model({ objects: [goal] }))).filter((c) => c.startsWith('replaced_by'))).toEqual([]);
  });

  it('object_never_read: an entity written and never read; read by its writer or held by a read object is fine', () => {
    const found = codes(
      design(
        model({
          features: [
            feature('app.log.write', 'app', { objects: [{ id: 'log_entry', access: 'write' }] }),
            feature('app.sync.run', 'app', { objects: [{ id: 'mapping', access: 'write' }, { id: 'mapping', access: 'read' }] }),
            feature('app.order.edit', 'app', { objects: [{ id: 'line', access: 'write' }, { id: 'order', access: 'write' }] }),
            feature('app.order.show', 'app', { objects: [{ id: 'order', access: 'read' }] }),
          ],
          objects: [object('log_entry'), object('mapping'), object('line'), object('order', { fields: [{ name: 'lines', type: 'line[]' }] })],
        })
      )
    ).filter((c) => c.startsWith('object_never_read'));
    expect(found).toEqual(['object_never_read:log_entry']);
  });
});

describe('criteria that are not accepted (PRODUCTCREATOR-55, validation.design.check A8)', () => {
  it('reports an implemented feature with a failed and an outdated criterion once, names both; none when accepted, without results or for a draft', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-design-accept-'));
    try {
      const dir = path.join(root, 'docs/product/app');
      fs.mkdirSync(path.join(dir, 'acceptance'), { recursive: true });
      const criteria = [
        { id: 'A1', text: 'passes' },
        { id: 'A2', text: 'fails' },
        { id: 'A3', text: 'changed since' },
      ];
      const result = (criterion: string, outcome: 'pass' | 'fail', text: string): AcceptanceResult => ({ criterion, way: 'run', outcome, version: '1', recorded_by: 'u', date: '2026-01-01T00:00:00Z', fingerprint: criterionFingerprint({ id: criterion, text }) });
      const write = (id: string, results: AcceptanceResult[]) => fs.writeFileSync(path.join(dir, 'acceptance', `${id}.yml`), yaml.dump({ feature: id, results }));
      const make = (id: string, lifecycle: Feature['lifecycle'], list = criteria) => {
        const f = feature(id, 'app', { lifecycle, acceptance: list });
        return { ...f, file: path.join(dir, 'features', `${id}.yml`) };
      };
      write('app.bad.one', [result('A1', 'pass', 'passes'), result('A2', 'fail', 'fails'), result('A3', 'pass', 'old text')]);
      write('app.good.one', criteria.map((c) => result(c.id, 'pass', c.text)));
      write('app.draft.one', [result('A2', 'fail', 'fails')]);
      const p = project(undefined, { root });
      const m = model({ features: [make('app.bad.one', 'implemented'), make('app.good.one', 'implemented'), make('app.none.one', 'implemented'), make('app.draft.one', 'draft')] }, p);
      const found = design(m).filter((i) => i.code === ('criteria_not_accepted' as string));
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ id: 'app.bad.one', severity: 'info' });
      expect(found[0].message).toContain('A2 (failed)');
      expect(found[0].message).toContain('A3 (outdated)');
      expect(found[0].message).not.toContain('A1');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
