import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentSettings, DocumentsFile } from '../src/project/documents';
import { resolveDocument, sectionsOf } from '../src/spec/document/profiles';
import { composeDocument } from '../src/spec/document/blocks';
import type { ProjectModel } from '../src/project/model';
import type { Change, Feature } from '../src/types';
import type { CatalogModel } from '../src/validation/model';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { spec: { scopes: [{ id: 'sc-11', name: 'Release 11', tickets: ['SHOP-11'] }, { id: 'web-part', name: 'Web part', components: ['web'] }] } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const files = (): DocumentsFile => ({
  version: 1,
  parties: [
    { id: 'acme', name: 'Acme', details: [{ label: 'Tax', value: '1' }], signatory: { name: 'Ann' } },
    { id: 'globex', name: 'Globex', details: [{ label: 'Tax', value: '2' }], signatory: { name: 'Bob' } },
  ],
  brands: [{ id: 'b', accent: '#224488' }],
  documents: [],
});
const doc = (profile: DocumentSettings['profile'], extra: Partial<DocumentSettings> = {}): DocumentSettings => ({ id: profile, name: profile, profile, language: 'en', ...extra });

/** The fixture with two approved changes of two tickets on the same feature, and goals for the overview */
function model(): CatalogModel {
  const m = fixtureModel();
  const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
  const change = (id: string, requirement: string, text: string): Change => ({
    change: id, name: id, lifecycle: 'approved', tickets: [id],
    entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: { ...create, requirements: [...(create.requirements ?? []), { id: requirement, text }], acceptance: [...(create.acceptance ?? []), { id: `A-${requirement}`, covers: [requirement], text: `${text} works` }] } }],
  });
  m.changes = [...(m.changes ?? []), { data: change('SHOP-11', 'R2', 'A buyer gets a receipt'), component: 'c1' }, { data: change('SHOP-12', 'R3', 'A buyer cancels'), component: 'c1' }];
  m.features.find((f) => f.data.id === 'web.page.show')!.data.goals = ['G1', 'G2'];
  return m;
}
const resolve = (d: DocumentSettings, m = model(), p = project) => resolveDocument(p, m, files(), d);
const ids = (r: ReturnType<typeof resolve>) => r.spec.features.map((f) => f.data.id);

describe('three profiles, three entry sets (spec.profile.resolve A1)', () => {
  it('drafts only in review, approved changes applied only in contract, goals as chapters only in overview', () => {
    const review = resolve(doc('review'));
    const contract = resolve(doc('contract'));
    const overview = resolve(doc('overview'));
    expect(ids(review)).toContain('shop.order.refund');
    expect(review.spec.changes.length).toBeGreaterThan(0);
    expect(ids(contract)).not.toContain('shop.order.refund');
    expect(ids(overview)).not.toContain('shop.order.refund');
    expect(contract.spec.changes).toEqual([]);
    expect(review.spec.features.find((f) => f.data.id === 'shop.order.create')?.data.requirements?.map((r) => r.id)).toEqual(['R1']);
    expect(contract.spec.features.find((f) => f.data.id === 'shop.order.create')?.data.requirements?.map((r) => r.id)).toEqual(['R1', 'R3']);
    expect(ids(overview)).not.toContain('web.page.old');
    const text = (r: ReturnType<typeof resolve>) => composeDocument(r).blocks.filter((b) => b.type === 'heading').map((b) => (b as { content: { text: string } }).content.text);
    expect(text(overview).some((t) => t.includes('Checkout in one minute'))).toBe(true);
    expect(text(review).some((t) => t.includes('Checkout in one minute'))).toBe(false);
    expect(review.sections).not.toEqual(contract.sections);
    expect(contract.sections).toEqual(expect.arrayContaining(['parties', 'control', 'subject', 'acceptance', 'signatures']));
    expect(overview.sections).toContain('goals');
    expect(review.sections).toContain('problems');
    expect(contract.sections).not.toContain('problems');
  });
});

describe('contract (spec.profile.resolve A2, A5, A6)', () => {
  it('a changed feature shows its approved version, a new feature of an approved change is included and draft changes are not', () => {
    const r = resolve(doc('contract'));
    // the later change replaces the earlier one on the same entry: the document says so (conflict)
    expect(r.spec.features.find((f) => f.data.id === 'shop.order.create')?.data.requirements?.map((q) => q.text)).toContain('A buyer cancels');
    expect(r.badChanges).toContainEqual({ change: 'SHOP-12', entry: 'feature:shop.order.create', reason: 'conflict' });
    const one = resolve(doc('contract', { scope: 'sc-11' }));
    expect(one.spec.features.find((f) => f.data.id === 'shop.order.create')?.data.requirements?.map((q) => q.text)).toContain('A buyer gets a receipt');
    expect(ids(r)).toContain('shop.order.cancel');
    expect(r.leftOut.draftChanges).toBe(1);
    const draftOnly = composeDocument(r).blocks.map((b) => JSON.stringify(b)).join('\n');
    expect(draftOnly).not.toContain('SHOP-9');
  });
  it('for a scope of one ticket it applies its approved change and not the one of another ticket; each profile builds for the scope', () => {
    const r = resolve(doc('contract', { scope: 'sc-11' }));
    const reqs = r.spec.features.find((f) => f.data.id === 'shop.order.create')?.data.requirements?.map((q) => q.id);
    expect(reqs).toEqual(['R1', 'R2']);
    expect(r.applied).toEqual(['SHOP-11']);
    expect(r.otherChanges).toContainEqual({ entry: 'feature:shop.order.create', change: 'SHOP-12' });
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const built = resolve(doc(profile, { scope: 'sc-11' }));
      expect(built.scope?.errors).toEqual([]);
      expect(composeDocument(built).blocks.length).toBeGreaterThan(3);
    }
  });
  it('an implemented feature with an approved change has its new items in the subject and the others in place; an approved feature is all new, an implemented one without a change all in place', () => {
    const r = resolve(doc('contract'));
    const scoped = resolve(doc('contract', { scope: 'sc-11' }));
    const create = scoped.subject?.entries.get('feature:shop.order.create');
    expect(create?.state).toBe('changed');
    expect(create?.items['requirements.R1']).toBe('in_place');
    expect(create?.items['requirements.R2']).toBe('new');
    expect(create?.items['requirements.R3']).toBeUndefined();
    expect(create?.items['acceptance.A1']).toBe('in_place');
    expect(r.subject?.entries.get('feature:web.page.show')?.state).toBe('new');
    expect(r.subject?.entries.get('feature:shop.cart.read')?.state).toBe('in_place');
    expect(r.subject?.entries.get('feature:shop.order.cancel')?.state).toBe('new');
    // a removal is named with its text
    const gone = resolve(doc('contract'));
    expect(gone.subject?.entries.get('feature:shop.order.legacy')?.removed[0]).toMatchObject({ key: 'shop.order.legacy' });
    const blocks = composeDocument(scoped).blocks;
    const subject = blocks.find((b) => b.type === 'heading' && (b.content as { text: string }).text.includes('Subject of the work'));
    expect(subject).toBeTruthy();
    const items = JSON.stringify(blocks);
    expect(items).toContain('*(new)*');
    expect(items).toContain('in place');
    // acceptance applies to the subject: the in-place criterion is not listed there, the new one is
    expect(items).toContain('shop.order.create#A-R2');
    expect(items).not.toMatch(/"anchors":\[[^\]]*shop\.order\.create#A1"/);
  });
  it('removed items of an approved change are in the subject with their text', () => {
    const m = model();
    const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
    m.changes = [{ data: { change: 'SHOP-20', name: 'x', lifecycle: 'approved', entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: { ...create, requirements: [] } }] }, component: 'c1' }];
    const r = resolve(doc('contract'), m);
    expect(r.subject?.entries.get('feature:shop.order.create')?.removed).toEqual([expect.objectContaining({ field: 'requirements', key: 'R1', text: expect.stringContaining('A buyer creates an order') })]);
  });
  it('A3 (PRODUCTCREATOR-19): a removed requirement and a removed criterion of 5000 characters are complete in the resolved profile', () => {
    const { m, long, longCriterion } = longRemoval();
    const removed = resolve(doc('contract'), m).subject?.entries.get('feature:shop.order.create')?.removed ?? [];
    expect(removed.map((x) => [x.field, x.key])).toEqual([['requirements', 'R1'], ['acceptance', 'A1']]);
    expect(removed[0].text).toContain(long);
    expect(removed[1].text).toContain(longCriterion);
    expect(removed[1].text).not.toContain('verify'); // a field for agents is not read by people
    expect(removed.map((x) => x.text).join('')).not.toMatch(/covers:|priority:|pnpm test orders/); // no raw property names
    expect(removed.every((x) => !x.text?.includes('…'))).toBe(true);
  });
});

/** An approved change that removes the requirement R1 and the criterion A1 of 5000 characters each (new lines kept) */
function longRemoval() {
  const m = model();
  const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
  const long = `${'The buyer creates an order. '.repeat(180)}\nSecond line | with a pipe`;
  const longCriterion = `${'An order exists and is found. '.repeat(170)}\nLast line`;
  expect(long.length).toBeGreaterThan(5000);
  expect(longCriterion.length).toBeGreaterThan(5000);
  const was: Feature = { ...create, requirements: [{ id: 'R1', priority: 'must', text: long }], acceptance: [{ id: 'A1', covers: ['R1'], text: longCriterion, verify: 'pnpm test orders' }] };
  m.features = m.features.map((f) => (f.data.id === create.id ? { ...f, data: was } : f));
  m.changes = [{ data: { change: 'SHOP-21', name: 'x', lifecycle: 'approved', entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: { ...was, requirements: [], acceptance: [] } }] }, component: 'c1' }];
  return { m, long, longCriterion };
}

describe('overview (spec.profile.resolve A3)', () => {
  it('a feature of two goals is told once and linked once, and features without a goal come last', () => {
    const r = resolve(doc('overview'));
    const blocks = composeDocument(r).blocks;
    const texts = blocks.filter((b) => b.type === 'text').map((b) => (b.content as { text: string }).text);
    expect(texts.filter((t) => t.startsWith('**page show.**')).length).toBe(1);
    expect(texts.filter((t) => t.includes('(#feature-web.page.show)')).length).toBe(1);
    const headings = blocks.filter((b) => b.type === 'heading').map((b) => (b.content as { text: string }).text);
    expect(headings[headings.length - 1]).toMatch(/Features without a goal/);
    expect(JSON.stringify(blocks)).not.toContain('requirements');
    // ids only on the overview diagram: none in the text
    expect(texts.join('\n')).not.toContain('`web.page.show`');
  });
});

describe('overrides (spec.profile.resolve A4)', () => {
  it('page and section overrides are applied and a required section cannot be switched off', () => {
    const r = resolve(doc('review', { page: { columns: 1, orientation: 'portrait' }, sections: { data: false, workflows: false } }));
    expect(r.page).toEqual({ size: 'A4', orientation: 'portrait', columns: 1, bindingMm: 0 });
    expect(r.sections).not.toContain('data');
    expect(r.sections).toContain('streams');
    const headings = composeDocument(r).blocks.filter((b) => b.type === 'heading').map((b) => (b.content as { text: string }).text);
    expect(headings.some((h) => h.includes('Data'))).toBe(false);
    expect(sectionsOf('contract', { signatures: false, parties: false }, false)).toEqual(expect.arrayContaining(['signatures', 'parties']));
    expect(sectionsOf('contract', { subject: false }, false)).not.toContain('subject');
  });
  it('all profiles resolve for both orientations, with and without a brand', () => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        for (const brand of [undefined, 'b']) {
          const r = resolve(doc(profile, { page: { orientation, columns: 1 }, brand, parties: [{ party: 'acme', role: 'customer' }, { party: 'globex', role: 'contractor' }] }));
          expect(r.page.orientation).toBe(orientation);
          expect(Boolean(r.brand)).toBe(Boolean(brand));
          expect(composeDocument(r).blocks.length).toBeGreaterThan(2);
        }
      }
    }
  });
});
