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
import type { Change, Feature } from '../src/types';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import { generateSpec } from '../src/spec/index';
import { LITERAL_MARK, markdownOf, plainOf, markPipes } from '../src/spec/document/escape';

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

describe('print text (spec.document.compose A5, PRODUCTCREATOR-19, -38)', () => {
  const withCriteria = (): CatalogModel => {
    const m = fixtureModel();
    // a feature with criteria of its own, new in the subject, and one without any
    const pay = { id: 'shop.order.pay', name: 'Pay | order', bounded_context: 'shop', entity: 'order', action: 'pay', owner: 'x', lifecycle: 'implemented', requirements: [{ id: 'R1', text: 'Pay' }], acceptance: [{ id: 'A1', text: 'Paid' }, { id: 'A2', text: 'Receipt' }] } as Feature;
    const change: Change = { change: 'SHOP-30', name: 'Pay', lifecycle: 'approved', entries: [{ kind: 'feature', id: pay.id, op: 'upsert', component: 'c1', data: { ...pay } }] };
    m.changes = [...(m.changes ?? []), { data: change, component: 'c1' }];
    return m;
  };
  it.each(['en', 'ru'])('contract (%s) groups criteria under the feature, leaves out one without any, and keeps ids and marks', (language) => {
    const blocks = compose(doc('contract', { language, parties: refs(2) }), withCriteria()).blocks;
    const at = blocks.findIndex((b) => b.type === 'heading' && b.anchor === 'acceptance');
    const rest = blocks.slice(at);
    const heads = rest.filter((b) => b.type === 'heading' && b.anchor?.startsWith('acceptance-')).map((b) => b.anchor);
    expect(heads).toEqual(['acceptance-shop.order.pay']);
    expect((rest.find((b) => b.anchor === 'acceptance-shop.order.pay') as Extract<Block, { type: 'heading' }>).content.text.replace(new RegExp(LITERAL_MARK, 'g'), '')).toMatch(/^Pay \| order( \[EN\])? \(`shop.order.pay`\)$/);
    // the list after a feature's heading holds only its criteria, with their ids and marks
    const lists = rest.filter((b) => b.type === 'items') as Extract<Block, { type: 'items' }>[];
    for (const list of lists) {
      const id = list.content.anchors?.[0]?.split('#')[0];
      if (id) expect(list.content.items.every((x, i) => x.includes(list.content.anchors?.[i] as string) && /\*\(.+\)\*/.test(x))).toBe(true);
    }
    expect(JSON.stringify(rest)).not.toContain('"shop.cart.read#');
  });
  it.each(['review', 'contract', 'overview'] as const)('%s: each number in the contents is the number of its heading; no number for a heading without one', (profile) => {
    for (const extra of [{}, { texts: [{ id: 't', place: 'intro' as const, title: 'Own', body: 'x' }, { id: 'u', place: 'before_signatures' as const, title: 'Last', body: 'y' }] }, { sections: { signatures: true } }]) {
      const blocks = compose(doc(profile, { parties: refs(2), ...extra })).blocks;
      const contents = blocks.find((b) => b.type === 'contents') as Extract<Block, { type: 'contents' }>;
      for (const item of contents.content.items) {
        const head = blocks.find((b) => b.anchor === item.anchor && (b.type === 'heading' || b.type === 'signatures'));
        const text = head?.type === 'heading' ? head.content.text : undefined;
        const own = text ? /^(\d+)\.\s/.exec(text)?.[1] : undefined;
        expect(item.number, `${profile} ${item.text}`).toBe(own);
      }
      const numbers = contents.content.items.map((i) => i.number).filter(Boolean);
      expect(numbers).toEqual(numbers.map((_, i) => String(i + 1)));
    }
    const noOptional = compose(doc(profile, { parties: refs(2), sections: { drafts: false, changes: false, problems: false, glossary: false } as never })).blocks;
    const items = (noOptional.find((b) => b.type === 'contents') as Extract<Block, { type: 'contents' }>).content.items;
    expect(items.map((i) => i.number).filter(Boolean)).toEqual(items.map((i) => i.number).filter(Boolean).map((_, i) => String(i + 1)));
  });
  it('a pipe prints as a pipe, an author’s backslash stays, and the Markdown escapes the pipe as it always did', () => {
    const m = fixtureModel();
    (m.features[0].data as Feature).requirements = [{ id: 'R1', text: 'enum<draft|approved> and a\\b and c\\|d' }];
    const print = JSON.stringify(compose(doc('contract'), m).blocks);
    expect(print).toContain('enum<draft|approved> and a\\\\b and c\\\\|d');
    expect(print).not.toContain('\\\\|approved');
    expect(print).not.toContain(String.fromCharCode(0xfdd0)); // no mark is left in a print document; the former mark was');
    const review = compose(doc('review'), m).blocks;
    expect(JSON.stringify(review)).toContain('enum<draft|approved>');
    // the Markdown: the same text, the pipe escaped (and the author's pipe after a backslash gets another)
    const md = generateSpec(project, m).files['en/spec.md'];
    expect(md).toContain('enum<draft\\|approved> and a\\b and c\\\\|d');
  });
  it.each([
    ['U+E000 (the former mark)', String.fromCharCode(0xe000)],
    ['U+FDD0 (the mark)', String.fromCharCode(0xfdd0)],
    ['U+FDD1 followed by a digit (the escape)', `${String.fromCharCode(0xfdd1)}0`],
  ])('a text with %s is printed as written, and the Markdown is what it was before the marks', (_, odd) => {
    const m = fixtureModel();
    const written = `a${odd}b | c ${odd}| d \\| e`;
    (m.features[0].data as Feature).requirements = [{ id: 'R1', text: written }];
    const printed = JSON.stringify(compose(doc('contract'), m).blocks);
    expect(printed).toContain(JSON.stringify(written).slice(1, -1));
    // the Markdown before the marks escaped the pipes with a backslash and changed nothing else
    const md = generateSpec(project, m).files['en/spec.md'];
    expect(md).toContain(written.replace(/\|/g, '\\|'));
  });
  it('a literal mark that an author wrote comes as two marks in a print document and stays one in the Markdown', () => {
    const mark = String.fromCharCode(0xfdd2);
    const written = `a${mark}*b* c`;
    expect(plainOf(markPipes(written))).toBe(`a${mark}${mark}*b* c`);
    expect(markdownOf(markPipes(written))).toBe(written);
    const m = fixtureModel();
    (m.features[0].data as Feature).requirements = [{ id: 'R1', text: written }];
    expect(JSON.stringify(compose(doc('contract'), m).blocks)).toContain(`a${mark}${mark}*b* c`);
    expect(generateSpec(project, m).files['en/spec.md']).toContain(written);
  });
  it('the name of a feature and its description are two words apart in the overview (a space after the bold name)', () => {
    const m = fixtureModel();
    for (const f of m.features) (f.data as Feature).description = `Describes ${f.data.id}.`;
    const paragraphs = compose(doc('overview'), m).blocks.filter((b) => b.type === 'text').map((b) => (b.content as { text: string }).text).filter((t) => /^\*\*[^*]+\.\*\*/.test(t));
    expect(paragraphs.filter((t) => t.includes('Describes ')).length).toBeGreaterThan(0);
    expect(paragraphs.filter((t) => !/^\*\*[^*]+\.\*\*( \S.*)?$/s.test(t))).toEqual([]);
  });
  it('names of entries are marked as plain text in headings and cells, and the Markdown does not change', () => {
    const m = fixtureModel();
    const name = 'Order [x] (y) *z* `c` ~d~';
    const marked = name.replace(/[[\]()*`~]/g, (c) => `${LITERAL_MARK}${c}`);
    m.objects[0].data.name = name;
    // the two composers of print blocks: the review and overview profiles (human.ts) and the contract (blocks.ts)
    for (const profile of ['review', 'contract'] as const) {
      const blocks = compose(doc(profile), m).blocks;
      const head = blocks.find((b) => b.type === 'heading' && b.anchor === `object-${m.objects[0].data.id}`) as Extract<Block, { type: 'heading' }>;
      expect(head?.content.text.startsWith(marked), profile).toBe(true);
      expect(markdownOf(head.content.text).startsWith(name), profile).toBe(true);
    }
    expect(generateSpec(project, m).files['en/spec.md']).toContain(`### ${name} (\`${m.objects[0].data.id}\`)`);
  });
  it('kinds of constraints are in the language of the document; the Markdown keeps the id of the kind', () => {
    const m = fixtureModel();
    const text = (language: string) => JSON.stringify(compose(doc('review', { language }), m).blocks);
    expect(text('en')).toContain('*performance*');
    expect(text('ru')).toContain('*производительность*');
    expect(text('ru')).not.toContain('*performance*');
    expect(generateSpec(project, m).files['ru/spec.md']).toContain('*performance*');
  });
  it('a feature told under a second goal is one link with its name', () => {
    const m = fixtureModel();
    m.features.find((f) => f.data.id === 'shop.order.create')!.data.goals = ['G1', 'G2'];
    const blocks = compose(doc('overview'), m).blocks;
    const texts = blocks.filter((b) => b.type === 'text').map((b) => (b.content as { text: string }).text);
    expect(texts.some((t) => / → /.test(t))).toBe(false);
    expect(texts.filter((t) => /^\[[^\]]+\]\(#feature-shop\.order\.create\)$/.test(t)).length).toBe(1);
  });
  it('a feature told elsewhere keeps a name with brackets and Markdown characters as the text of one link; its Markdown is unchanged', () => {
    const m = fixtureModel();
    const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data;
    create.name = 'Link [EN] (x) *a* `c` ~d~ | e \\ f';
    create.goals = ['G1', 'G2'];
    const texts = compose(doc('overview'), m).blocks.filter((b) => b.type === 'text').map((b) => (b.content as { text: string }).text);
    const link = texts.find((t) => t.endsWith('](#feature-shop.order.create)'));
    expect(link).toBeTruthy();
    const mark = String.fromCharCode(0xfdd2);
    // every character that Markdown would read has the literal mark in front of it, inside the link text
    expect(link).toContain(`Link ${mark}[EN${mark}] ${mark}(x${mark}) ${mark}*a${mark}* ${mark}\`c${mark}\` ${mark}~d${mark}~ | e \\ f`);
    // the Markdown renderer drops the marks: the line is what it was before
    expect(markdownOf(link as string)).toBe('[Link [EN] (x) *a* `c` ~d~ | e \\ f](#feature-shop.order.create)'.replace(' | ', ' | '));
  });
  it('headings, labels and the lines under them are marked to stay with what follows', () => {
    const blocks = compose(doc('review')).blocks;
    const requirements = blocks.findIndex((b) => b.type === 'text' && (b.content as { text: string }).text === '**Requirements**');
    expect(blocks[requirements].keep?.withNext).toBe(true);
    const meta = blocks.filter((b) => b.type === 'meta');
    expect(meta.length).toBeGreaterThan(0);
    expect(meta.every((b) => b.keep?.withNext)).toBe(true);
  });
});
