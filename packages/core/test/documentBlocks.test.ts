import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentSettings, DocumentsFile } from '../src/project/documents';
import { resolveDocument } from '../src/spec/document/profiles';
import { composeDocument, partyViews } from '../src/spec/document/blocks';
import { blockProblems, blocksProblems } from '../src/spec/document/schema';
import type { Block } from '../src/spec/document/types';
import type { ProjectModel } from '../src/project/model';
import type { CatalogModel } from '../src/validation/model';
import type { Feature } from '../src/types';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'] }] } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const four = [
  { id: 'a', name: 'A', details: [{ label: 'Tax', value: '1' }], signatory: { name: 'SA', position: 'Dir' }, logo: 'logo.png' },
  { id: 'b', name: 'B', details: [{ label: 'Tax', value: '2' }], signatory: { name: 'SB' } },
  { id: 'c', name: 'C', details: [], signatory: { name: 'SC' } },
  { id: 'd', name: 'D', details: [], signatory: { name: 'SD' } },
];
const files = (): DocumentsFile => ({ version: 1, parties: four, brands: [{ id: 'b1', accent: '#224488' }], documents: [] });
const doc = (profile: DocumentSettings['profile'], extra: Partial<DocumentSettings> = {}): DocumentSettings => ({ id: 'd', name: 'D', profile, language: 'en', ...extra });
const compose = (d: DocumentSettings, m: CatalogModel = fixtureModel(), f = files()) => composeDocument(resolveDocument(project, m, f, d), { root });
const refs = (n: number) => four.slice(0, n).map((p, i) => ({ party: p.id, role: (['customer', 'contractor', 'other', 'other'] as const)[i] }));

describe('blocks (spec.document.compose A1)', () => {
  it('the blocks of the three profiles match the schema and hold no HTML, colours or coordinates', () => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const blocks = compose(doc(profile, { parties: refs(2) })).blocks;
      expect(blocksProblems(blocks), profile).toEqual([]);
      expect(blocks[0].type).toBe('cover');
      expect(new Set(blocks.map((b) => b.type)).size).toBeGreaterThan(4);
    }
    expect(blockProblems({ type: 'text', placement: 'flow', content: { text: 'x', style: 'color: red' } })).toContain('content.style: a block holds data, not style');
    expect(blockProblems({ type: 'nope' })).toEqual(['unknown type nope']);
    expect(blockProblems({ type: 'text', placement: 'x', content: {} })).toEqual(expect.arrayContaining(['placement must be flow, wide or auto', 'content.text is required']));
  });
  it.each([0, 1, 2, 4])('parties work for %i parties', (n) => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const composed = compose(doc(profile, { parties: refs(n) }));
      expect(blocksProblems(composed.blocks)).toEqual([]);
      const parties = composed.blocks.find((b) => b.type === 'parties');
      const places = composed.blocks.find((b) => b.type === 'signatures');
      if (profile === 'contract') {
        // an empty marked place for a missing customer or contractor
        const views = (parties?.content as { parties: { missing?: boolean; role: string }[] }).parties;
        expect(views.filter((v) => !v.missing).length).toBe(n);
        expect(views.filter((v) => v.missing).map((v) => v.role)).toEqual(['customer', 'contractor'].slice(Math.min(n, 2)));
        expect(places).toBeTruthy();
      } else {
        expect(parties === undefined).toBe(n === 0);
        expect(places).toBeUndefined();
      }
    }
  });
  it('the signatures block has a place per party, is marked to stay whole and keeps the previous block with it', () => {
    const composed = compose(doc('contract', { parties: refs(4) }));
    const sig = composed.blocks.find((b) => b.type === 'signatures') as Extract<Block, { type: 'signatures' }>;
    expect(sig.content.places).toHaveLength(4);
    expect(sig.keep).toMatchObject({ whole: true, withPrevious: true });
    expect(sig.placement).toBe('wide');
    expect(sig.content.places[0].party.signatory).toMatchObject({ name: 'SA', position: 'Dir' });
    expect(Object.keys(sig.content.places[0].labels)).toEqual(['position', 'name', 'basis', 'signature', 'date', 'stamp']);
    // review and overview show parties in short: no signatories
    const review = compose(doc('review', { parties: refs(2) })).blocks.find((b) => b.type === 'parties') as Extract<Block, { type: 'parties' }>;
    expect(review.content.parties.every((p) => !p.signatory && p.details.length === 0)).toBe(true);
  });
  it('<script> in a text stays text, in the catalog and in own texts', () => {
    const m = fixtureModel();
    (m.features[0].data as Feature).description = '<script>alert(1)</script> **bold**';
    const composed = compose(doc('review', { texts: [{ id: 't', place: 'intro', title: 'T <b>', body: 'x <script>y</script>' }] }), m);
    const all = JSON.stringify(composed.blocks);
    expect(all).toContain('<script>alert(1)</script>');
    expect(all).toContain('x <script>y</script>');
    // the blocks are data: a renderer sets them as text, none of them is HTML
    expect(blocksProblems(composed.blocks)).toEqual([]);
    expect(composed.blocks.some((b) => b.type === 'heading' && (b.content as { text: string }).text.includes('<b>'))).toBe(true);
  });
  it('contract places own texts and the parties view of one organisation in two roles', () => {
    const r = resolveDocument(project, fixtureModel(), files(), doc('contract', { parties: [{ party: 'a', role: 'customer' }, { party: 'a', role: 'contractor', label: 'Licensee' }] }));
    expect(partyViews(r).map((v) => [v.role, v.roleLabel])).toEqual([['customer', 'Customer'], ['contractor', 'Licensee']]);
  });
});

describe('removed items (spec.change.render A3, PRODUCTCREATOR-19)', () => {
  it('a removed requirement and a removed criterion of 5000 characters are complete in the blocks of the subject of the work', () => {
    const m = fixtureModel();
    const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
    const long = `${'The buyer creates an order. '.repeat(180)}\nSecond line`;
    const criterion = `${'An order exists and is found. '.repeat(170)}\nLast line`;
    const was: Feature = { ...create, requirements: [{ id: 'R1', priority: 'must', text: long }], acceptance: [{ id: 'A1', covers: ['R1'], text: criterion, verify: 'pnpm test orders' }] };
    m.features = m.features.map((f) => (f.data.id === create.id ? { ...f, data: was } : f));
    m.changes = [{ data: { change: 'SHOP-21', name: 'x', lifecycle: 'approved', entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: { ...was, requirements: [], acceptance: [] } }] }, component: 'c1' }];
    const blocks = compose(doc('contract'), m).blocks;
    const subject = blocks.find((b) => b.type === 'items' && (b.content as { items: string[] }).items.some((i) => i.startsWith('Removed:')));
    const lines = (subject?.content as { items: string[] }).items.filter((i) => i.startsWith('Removed:'));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(long.replace('\n', '\n  '));
    expect(lines[1]).toContain(criterion.replace('\n', '\n  '));
    expect(lines.join('')).not.toMatch(/verify|pnpm test orders|covers:|priority:/);
    expect(lines.join('')).not.toContain('…');
  });
});

describe('scope (spec.document.compose A3)', () => {
  it('a document of a scope has the name of the scope and the outside section; the whole project has neither', () => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const part = compose(doc(profile, { scope: 'web-part' }));
      const cover = part.blocks[0].content as { scope?: string };
      expect(cover.scope, profile).toBe('Web part');
      expect(part.blocks.some((b) => b.type === 'heading' && (b.content as { text: string }).text.includes('Outside this scope')), profile).toBe(true);
      const whole = compose(doc(profile));
      expect((whole.blocks[0].content as { scope?: string }).scope).toBeUndefined();
      expect(whole.blocks.some((b) => b.type === 'heading' && (b.content as { text: string }).text.includes('Outside this scope'))).toBe(false);
    }
  });
});

describe('anchors, fingerprint and empty sections (spec.document.compose A4)', () => {
  it('anchors of requirements stay when a feature is inserted before them', () => {
    const anchors = (m: CatalogModel) => compose(doc('contract'), m).blocks.flatMap((b) => (b.type === 'items' ? (b.content as { anchors?: string[] }).anchors ?? [] : [])).filter((a) => a.startsWith('shop.order.create#'));
    const before = anchors(fixtureModel());
    expect(before).toContain('shop.order.create#R1');
    const m = fixtureModel();
    m.features.unshift({ data: { id: 'aaa.first.one', name: 'first', bounded_context: 'aaa', entity: 'first', action: 'one', owner: 'x', lifecycle: 'implemented', requirements: [{ id: 'R1', text: 'x' }] }, component: 'c1' });
    expect(anchors(m)).toEqual(before);
    // the clause number moved, the anchor did not
    const clause = (mm: CatalogModel) => JSON.stringify(compose(doc('contract'), mm).blocks).match(/\*\*(\d+\.\d+)\.1\*\* A buyer creates an order/)?.[1];
    expect(clause(m)).not.toBe(clause(fixtureModel()));
  });
  it('the fingerprint is the same for equal input and differs for each listed change', () => {
    fs.writeFileSync(path.join(root, 'logo.png'), 'one');
    const base = (): DocumentSettings => doc('contract', { parties: refs(2), brand: 'b1', number: '1', version: '1', date: '2026-01-01' });
    const fp = (d = base(), m = fixtureModel(), f = files()) => compose(d, m, f).fingerprint;
    const reference = fp();
    expect(fp()).toBe(reference);
    expect(reference).toMatch(/^[0-9a-f]{12}$/);
    const changed: Record<string, string> = {
      text: fp(base(), (() => { const m = fixtureModel(); (m.features[0].data as Feature).description = 'changed'; return m; })()),
      party: fp(base(), fixtureModel(), (() => { const f = files(); f.parties[0] = { ...f.parties[0], name: 'Other' }; return f; })()),
      brand: fp(base(), fixtureModel(), (() => { const f = files(); f.brands[0] = { ...f.brands[0], accent: '#000000' }; return f; })()),
      page: fp({ ...base(), page: { bindingMm: 12 } }),
      diagrams: fp({ ...base(), diagrams: { overviewSheet: 'A2' } }),
      version: fp({ ...base(), version: '2' }),
    };
    for (const [what, value] of Object.entries(changed)) expect(value, what).not.toBe(reference);
    // a logo: the party has a logo file, its content changes the fingerprint
    const withLogo = (): DocumentsFile => { const f = files(); return f; };
    const a = fp(base(), fixtureModel(), withLogo());
    fs.writeFileSync(path.join(root, 'logo.png'), 'two');
    expect(fp(base(), fixtureModel(), withLogo())).not.toBe(a);
    expect(new Set(Object.values(changed)).size).toBe(Object.keys(changed).length);
  });
  it('empty optional sections are absent, with their heading and contents line', () => {
    const noDrafts = fixtureModel();
    noDrafts.features = noDrafts.features.filter((f) => f.data.lifecycle !== 'draft');
    noDrafts.changes = [];
    const composed = compose(doc('review'), noDrafts);
    const headings = composed.blocks.filter((b) => b.type === 'heading').map((b) => (b.content as { text: string }).text);
    expect(headings.some((h) => /Drafts|Changes/.test(h))).toBe(false);
    const contents = composed.blocks.find((b) => b.type === 'contents') as Extract<Block, { type: 'contents' }>;
    expect(contents.content.items.some((i) => /Drafts|Changes/.test(i.text))).toBe(false);
    const withDrafts = compose(doc('review'));
    expect((withDrafts.blocks.find((b) => b.type === 'contents') as Extract<Block, { type: 'contents' }>).content.items.some((i) => /Drafts/.test(i.text))).toBe(true);
    // contract: no objects, no data section
    const bare = fixtureModel();
    bare.objects = [];
    expect(JSON.stringify(compose(doc('contract'), bare).blocks)).not.toContain('"text":"4. Data"');
  });
});
