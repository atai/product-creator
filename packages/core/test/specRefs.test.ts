import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_FILE, openProject, toStorageEntities, type ProjectModel } from '../src/project/model';
import type { DocumentSettings, DocumentsFile } from '../src/project/documents';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import type { Feature } from '../src/types';
import { validateModel, type CatalogModel, type ValidationIssue } from '../src/validation/model';
import { impactOf, planIssues } from '../src/validation/plan';
import { collectRefs, textRefs } from '../src/validation/specRefs';
import { generateSpec } from '../src/spec/index';
import { resolveDocument } from '../src/spec/document/profiles';
import { composeDocument } from '../src/spec/document/blocks';
import { renderBlocksMarkdown } from '../src/spec/document/markdown';
import { fixtureProject, makeRoot } from './fixtures/specFixture';

/** References to spec items of other features (PRODUCTCREATOR-41, validation.spec_refs.check) */
const feature = (id: string, extra: Partial<Feature> = {}) => {
  const [bounded_context, entity, action] = id.split('.');
  return { id, name: `${entity} ${action}`, bounded_context, entity, action, owner: 't', lifecycle: 'approved', description: 'd', ...extra } as Feature;
};

/** shop.order.create is the target; web.page.show refers to it in every way */
function features(): { data: Feature; component: string }[] {
  const target = feature('shop.order.create', {
    requirements: [
      { id: 'R1', text: 'A buyer creates an order' },
      { id: 'R2', text: 'The order is stored' },
      { id: 'R3', text: 'The order has a number' },
    ],
    acceptance: [{ id: 'A1', covers: ['R1', 'R3'], then: 'an order exists', verify: 'pnpm test' }],
    constraints: [{ id: 'C1', text: 'Under 1 s' }],
    decisions: [
      { id: 'D1', decision: 'Orders are numbered per day' },
      { id: 'D2', decision: 'Orders are numbered per year', status: 'superseded' },
    ],
    open_questions: [{ id: 'Q1', question: 'Partial orders?' }],
  });
  const source = feature('web.page.show', {
    requirements: [
      { id: 'R1', text: 'The page shows what shop.order.create#R1 creates', refines: ['shop.order.create#R1'] },
      { id: 'R2', text: 'Refines a feature that is not there', refines: ['ghost.none.none#R1'] },
      { id: 'R3', text: 'Refines an item that is not there', refines: ['shop.order.create#R9'] },
      { id: 'R4', text: 'Refines an item of the wrong kind', refines: ['shop.order.create#A1'] },
      { id: 'R5', text: 'See `ghost.none.none#R1` in code, and shop.order.create#R7 as a typo' },
    ],
    acceptance: [
      { id: 'A1', covers: ['R1', 'shop.order.create#R2'], then: 'the order is checked, see shop.order.create#C1' },
      { id: 'A2', covers: ['shop.order.create#D1'], then: 'wrong kind' },
      { id: 'A3', covers: ['R1', 'R2', 'R3', 'R4', 'R5'], then: 'covers the rest' },
    ],
    decisions: [
      { id: 'D1', decision: 'Replaces the numbering per day', supersedes: ['shop.order.create#D1'] },
      { id: 'D2', decision: 'Replaces the numbering per year', supersedes: ['shop.order.create#D2'] },
    ],
  });
  return [
    { data: target, component: 'c1' },
    { data: source, component: 'c2' },
  ];
}

const model = (): CatalogModel => ({ features: features(), workflows: [], objects: [] });
const code = (issues: ValidationIssue[], c: string) => issues.filter((i) => i.code === c).map((i) => `${i.id}:${i.field}:${i.severity}`);

describe('references are checked (validation.spec_refs.check A1)', () => {
  const issues = validateModel(model());

  it('finds references in texts and in the fields', () => {
    expect(textRefs('See shop.order.create#R1, and `a.b.c#R2`; also a.b.c#D12.')).toMatchObject([{ feature: 'shop.order.create', item: 'R1' }, { feature: 'a.b.c', item: 'D12' }]);
    expect(textRefs('x.y.z#R1a and file.ts#R1 and x.y#R1')).toEqual([]);
    const refs = collectRefs(features().map((f) => f.data));
    expect(refs.filter((r) => r.via === 'refines')).toHaveLength(4);
    expect(refs.filter((r) => r.via === 'covers' && r.raw.includes('#'))).toHaveLength(2);
    expect(refs.filter((r) => r.via === 'supersedes')).toHaveLength(2);
  });

  it('a valid reference gives no issue; a missing feature, a missing item and a wrong kind give unknown_spec_ref: an error in a field, a warning in a text', () => {
    expect(code(issues, 'unknown_spec_ref').sort()).toEqual(
      [
        'web.page.show:requirements[1].refines[0]:error', // missing feature
        'web.page.show:requirements[2].refines[0]:error', // missing item
        'web.page.show:requirements[3].refines[0]:error', // wrong kind
        'web.page.show:acceptance[1].covers[0]:error', // wrong kind
        'web.page.show:requirements[4].text:warning', // a typo in a text; the code span is left alone
      ].sort()
    );
    // R1 of web.page.show, A1 covers and the text of A1 are valid: nothing for them
    expect(issues.filter((i) => i.code === 'unknown_spec_ref' && /requirements\[0\]|acceptance\[0\]/.test(i.field ?? ''))).toEqual([]);
    expect(issues.filter((i) => i.code === 'unknown_requirement')).toEqual([]);
  });

  it('a decision replaced by an accepted decision that is not marked superseded gives superseded_not_marked', () => {
    expect(code(issues, 'superseded_not_marked')).toEqual(['shop.order.create:decisions[0].status:warning']);
  });

  it('a requirement covered only from another feature has no requirement_not_covered', () => {
    const project: ProjectModel = { id: 'p', slug: 'p', name: 'P', catalogRoot: 'docs/product', root: '/repo', components: [{ id: 'c1', slug: 'c1', name: 'C1', kind: 'service', path: 'c1', catalog: 'c1' }, { id: 'c2', slug: 'c2', name: 'C2', kind: 'service', path: 'c2', catalog: 'c2' }] };
    const m: CatalogModel = { ...model(), context: { projects: [project], exists: () => true } };
    const gaps = validateModel(m).filter((i) => i.code === 'requirement_not_covered' && i.id === 'shop.order.create');
    // R1 and R3 are covered by its own criterion, R2 only from web.page.show
    expect(gaps).toEqual([]);
    const without = { ...m, features: m.features.map((f) => (f.data.id === 'web.page.show' ? { ...f, data: { ...f.data, acceptance: [] } } : f)) };
    expect(validateModel(without).filter((i) => i.code === 'requirement_not_covered' && i.id === 'shop.order.create').map((i) => i.field)).toEqual(['requirements[1]']);
  });
});

describe('the impact lists the referring items (validation.spec_refs.check A2)', () => {
  it('per item of the feature, the items of other features that refer to it, by field or text', () => {
    const impact = impactOf(model(), 'feature', 'shop.order.create');
    const byItem = Object.fromEntries(impact.spec_refs.map((r) => [r.item, r.referredBy.map((x) => `${x.feature}#${x.item}:${x.via}`)]));
    expect(byItem.R1).toEqual(['web.page.show#R1:refines', 'web.page.show#R1:text']);
    expect(byItem.R2).toEqual(['web.page.show#A1:covers']);
    expect(byItem.C1).toEqual(['web.page.show#A1:text']);
    expect(byItem.D1).toEqual(['web.page.show#A2:covers', 'web.page.show#D1:supersedes']);
    expect(byItem.R3).toBeUndefined();
    expect(impactOf(model(), 'feature', 'web.page.show').spec_refs).toEqual([]);
  });

  it('a change that removes or edits a referred requirement names the items that refer to it', () => {
    const m = model();
    const target = m.features[0].data;
    const removed = planIssues(m, [{ kind: 'feature', op: 'upsert', data: { ...target, requirements: target.requirements?.filter((r) => r.id !== 'R2') } }]);
    expect(removed.spec_refs).toMatchObject([{ feature: 'shop.order.create', item: 'R2', change: 'removed', referredBy: [{ feature: 'web.page.show', item: 'A1', via: 'covers' }] }]);
    expect(removed.introduced.filter((i) => i.code === 'unknown_spec_ref').map((i) => `${i.id}:${i.field}`)).toEqual(['web.page.show:acceptance[0].covers[1]']);
    const edited = planIssues(m, [{ kind: 'feature', op: 'upsert', data: { ...target, requirements: target.requirements?.map((r) => (r.id === 'R1' ? { ...r, text: 'Changed' } : r)) } }]);
    expect(edited.spec_refs).toMatchObject([{ item: 'R1', change: 'edited', referredBy: [{ feature: 'web.page.show', item: 'R1', via: 'refines' }, { feature: 'web.page.show', item: 'R1', via: 'text' }] }]);
    const gone = planIssues(m, [{ kind: 'feature', op: 'delete', id: 'shop.order.create' }]);
    expect(gone.spec_refs?.map((r) => r.item)).toEqual(expect.arrayContaining(['R1', 'R2', 'C1', 'D1']));
  });
});

describe('GET /api/spec-refs (validation.spec_refs.check A2)', () => {
  let root: string;
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-specrefs-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.mkdirSync(path.join(root, 'svc'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true }));
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n');
    fs.writeFileSync(path.join(root, 'svc/package.json'), JSON.stringify({ name: 'svc' }));
    const project = openProject(root).project;
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
    const storage = await getStorage();
    const component = path.join(root, project.components[0].catalog);
    for (const f of features()) await storage.saveFeature({ ...f.data, lifecycle: 'draft' } as never, component);
  });
  afterAll(async () => {
    await resetStorage();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const get = async (query: string) => {
    const res = await dispatch(new Request(`http://pc.local/api/spec-refs?${query}`));
    return { status: res.status, body: (await res.json()) as { feature: string; exists: boolean; items: { item: string; refers: { feature: string; item: string; exists: boolean; name?: string }[]; referredBy: { feature: string; item: string; via: string }[] }[] } };
  };

  it('returns the references of the items, resolved, and the items that refer to them', async () => {
    const target = await get('feature=shop.order.create');
    expect(target.status).toBe(200);
    expect(target.body.items.find((i) => i.item === 'R1')?.referredBy).toMatchObject([{ feature: 'web.page.show', item: 'R1', via: 'refines' }, { via: 'text' }]);
    const source = await get('feature=web.page.show');
    const r1 = source.body.items.find((i) => i.item === 'R1');
    expect(r1?.refers).toMatchObject([{ feature: 'shop.order.create', item: 'R1', exists: true, name: 'order create', via: 'refines' }, { via: 'text' }]);
    expect(source.body.items.find((i) => i.item === 'R2')?.refers).toMatchObject([{ feature: 'ghost.none.none', exists: false }]);
  });

  it('400 without a feature', async () => {
    expect((await get('')).status).toBe(400);
  });
});

describe('references in the spec, the documents and the agent bundle (validation.spec_refs.check A3)', () => {
  let root: string;
  beforeEach(() => {
    root = makeRoot();
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = () => fixtureProject(root, { components: [{ id: 'c1', slug: 'api', name: 'API', kind: 'service', path: 'api', catalog: 'docs/product/api' }, { id: 'c2', slug: 'web', name: 'Web', kind: 'service', path: 'web', catalog: 'docs/product/web' }], spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'] }] } });
  const whole = () => ({ ...model(), features: features().map((f) => ({ ...f, data: { ...f.data, lifecycle: 'implemented' as const } })) });

  it('the Markdown spec links each referred item to its anchor, which is in the text', () => {
    const md = generateSpec(project(), whole()).files['en/spec.md'];
    expect(md).toContain('[shop.order.create#R1](#shop.order.create#R1)');
    expect(md).toContain('see [shop.order.create#C1](#shop.order.create#C1)');
    expect(md).toContain('(covers R1, [shop.order.create#R2](#shop.order.create#R2))');
    expect(md).toContain('*(refines [shop.order.create#R1](#shop.order.create#R1))*');
    expect(md).toContain('*(supersedes [shop.order.create#D1](#shop.order.create#D1))*');
    for (const item of ['R1', 'R2', 'C1', 'D1']) expect(md).toContain(`<a id="shop.order.create#${item}"></a>`);
    // not referred to: no anchor; in code and unknown: as written
    expect(md).not.toContain('<a id="shop.order.create#R3"></a>');
    expect(md).toContain('`ghost.none.none#R1`');
    expect(md).toContain('shop.order.create#R7 as a typo');
  });

  it('a spec of a scope without the target shows the name of the feature as text', () => {
    const { files, spec } = generateSpec(project(), whole(), { scope: { filter: { components: ['web'] } } });
    const md = files['en/spec.md'];
    expect(spec.features.map((f) => f.data.id)).toEqual(['web.page.show']);
    expect(md).toContain('The page shows what order create R1 creates');
    expect(md).toContain('*(refines order create R1)*');
    expect(md).not.toContain('](#shop.order.create');
  });

  it('a document of a scope without the target shows the name of the feature as text; the whole project links', () => {
    const settings: DocumentSettings = { id: 'd', name: 'D', profile: 'review', language: 'en', scope: 'web-part' };
    const files: DocumentsFile = { version: 1, parties: [], brands: [], documents: [] };
    const compose = (s: DocumentSettings) => renderBlocksMarkdown(composeDocument(resolveDocument(project(), whole(), files, s), { root }).blocks);
    const scoped = compose(settings);
    expect(scoped).toContain('order create R1');
    expect(scoped).not.toContain('](#shop.order.create');
    const all = compose({ ...settings, scope: undefined });
    expect(all).toContain('[shop.order.create#R1](#shop.order.create#R1)');
    const blocks = composeDocument(resolveDocument(project(), whole(), files, { ...settings, scope: undefined }), { root }).blocks;
    const list = blocks.find((b) => b.type === 'items' && b.content.anchors?.includes('shop.order.create#R1'));
    expect(list).toBeDefined();
  });

  it('the agent bundle item lists its resolved references and the items that refer to it', () => {
    const { files } = generateSpec(project(), whole());
    const source = JSON.parse(files['agent/features/web.page.show.json']) as { references: Record<string, { refers: { feature: string; item: string; name?: string; exists: boolean; via: string }[]; referredBy: unknown[] }> };
    expect(source.references.R1.refers).toMatchObject([{ feature: 'shop.order.create', name: 'order create', item: 'R1', exists: true, via: 'refines' }, { via: 'text' }]);
    expect(source.references.R2.refers).toMatchObject([{ feature: 'ghost.none.none', exists: false }]);
    const target = JSON.parse(files['agent/features/shop.order.create.json']) as { references: Record<string, { referredBy: { feature: string; item: string; via: string }[] }> };
    expect(target.references.R1.referredBy).toMatchObject([{ feature: 'web.page.show', item: 'R1', via: 'refines' }, { via: 'text' }]);
    expect(target.references.C1.referredBy).toMatchObject([{ feature: 'web.page.show', item: 'A1', via: 'text' }]);
    expect(target.references.R3).toBeUndefined();
  });
});
