import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentSettings, DocumentsFile } from '../src/project/documents';
import { translatableTexts } from '../src/project/documentTexts';
import { fingerprint } from '../src/i18n';
import { resolveDocument } from '../src/spec/document/profiles';
import { checkDocument, hasBlockers } from '../src/spec/document/check';
import type { ProjectModel } from '../src/project/model';
import type { Change, Feature } from '../src/types';
import { entryFingerprint } from '../src/change/model';
import type { CatalogModel } from '../src/validation/model';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { spec: { scopes: [{ id: 'sc-11', name: 'Release 11', tickets: ['SHOP-11'] }, { id: 'sc-x', name: 'Missing', tickets: ['NOPE-1'] }, { id: 'sc-mixed', name: 'Mixed', tickets: ['SHOP-11', 'NOPE-1'] }] } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const filesOk = (): DocumentsFile => ({
  version: 1,
  parties: [
    { id: 'acme', name: 'Acme', details: [{ label: 'Tax', value: '1' }], signatory: { name: 'Ann' } },
    { id: 'globex', name: 'Globex', details: [{ label: 'Tax', value: '2' }], signatory: { name: 'Bob' } },
  ],
  brands: [{ id: 'b', accent: '#224488' }],
  documents: [],
});
const docOk = (profile: DocumentSettings['profile'] = 'contract', extra: Partial<DocumentSettings> = {}): DocumentSettings => ({
  id: 'd', name: 'D', profile, language: 'en', scope: 'sc-11', number: '7', version: '1.0', date: '2026-11-30', brand: 'b',
  parties: [{ party: 'acme', role: 'customer' }, { party: 'globex', role: 'contractor' }], ...extra,
});
function modelOk(): CatalogModel {
  const m = fixtureModel();
  const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
  const change: Change = { change: 'SHOP-11', name: 'Receipts', lifecycle: 'approved', tickets: ['SHOP-11'], entries: [{ kind: 'feature', id: create.id, op: 'upsert', base: entryFingerprint(create), data: { ...create, requirements: [...(create.requirements ?? []), { id: 'R2', text: 'A receipt' }], acceptance: [...(create.acceptance ?? []), { id: 'A2', covers: ['R2'], text: 'a receipt is sent' }] } }] };
  m.changes = [{ data: change, component: 'c1' }];
  return m;
}
const check = (d: DocumentSettings, m = modelOk(), files = filesOk(), p = project) => checkDocument(p, files, resolveDocument(p, m, files, d));
const codes = (issues: ReturnType<typeof check>, severity?: string) => issues.filter((i) => !severity || i.severity === severity).map((i) => i.code).sort();

describe('a document that is ready (spec.document.check A2)', () => {
  it('the same valid contract has no issue', () => {
    expect(check(docOk())).toEqual([]);
  });
});

describe('every listed blocker and warning, one by one (spec.document.check A2)', () => {
  const withParty = (patch: Partial<DocumentsFile['parties'][number]>): DocumentsFile => ({ ...filesOk(), parties: [{ ...filesOk().parties[0], ...patch }, filesOk().parties[1]] });
  const cases: [string, string, () => ReturnType<typeof check>][] = [
    ['model_errors', 'blocker', () => check(docOk('contract', { scope: undefined }), (() => { const m = modelOk(); m.features.push({ data: { ...(m.features[0].data as Feature), id: 'shop.x.y', name: 'x', entity: 'x', action: 'y', calls: ['shop.missing.one'] }, component: 'c1' }); return m; })())],
    ['party_missing', 'blocker', () => check(docOk('contract', { parties: [{ party: 'acme', role: 'customer' }] }))],
    ['party_details_missing', 'blocker', () => check(docOk(), modelOk(), withParty({ details: [] }))],
    ['signatory_missing', 'blocker', () => check(docOk(), modelOk(), withParty({ signatory: undefined }))],
    ['number_missing', 'blocker', () => check(docOk('contract', { number: undefined }))],
    ['version_missing', 'blocker', () => check(docOk('contract', { version: undefined }))],
    ['date_missing', 'blocker', () => check(docOk('contract', { date: undefined }))],
    ['open_questions', 'blocker', () => check(docOk(), (() => { const m = modelOk(); (m.changes![0].data.entries[0].data as unknown as Feature).open_questions = [{ id: 'Q1', question: 'x?' }]; return m; })())],
    ['acceptance_missing', 'blocker', () => check(docOk(), (() => { const m = modelOk(); (m.features[0].data as Feature).acceptance = []; const c = m.changes![0].data; (c.entries[0].data as unknown as Feature).acceptance = []; return m; })())],
    ['change_stale', 'blocker', () => check(docOk(), (() => { const m = modelOk(); m.changes![0].data.entries[0].base = 'deadbeef0000'; return m; })())],
    ['change_conflict', 'blocker', () => check(docOk('contract', { scope: undefined }), (() => { const m = modelOk(); m.changes!.push({ data: { ...m.changes![0].data, change: 'SHOP-13', tickets: ['SHOP-13'] }, component: 'c1' }); return m; })())],
    ['labels_missing', 'blocker', () => check(docOk('contract', { language: 'xx' }), modelOk(), filesOk(), fixtureProject(root, { languages: ['en', 'xx'], spec: project.spec }))],
    ['untranslated_text', 'blocker', () => check(docOk('contract', { language: 'ru' }))],
    ['scope_incomplete', 'blocker', () => check(docOk(), (() => { const m = modelOk(); (m.changes![0].data.entries[0].data as unknown as Feature).objects = [{ id: 'later', access: 'read' }]; return m; })())],
    ['scope_empty', 'blocker', () => check(docOk('review', { scope: 'sc-x' }))],
    ['scope_no_match', 'blocker', () => check(docOk('contract', { scope: 'sc-mixed' }))],
    ['scope_no_match', 'warning', () => check(docOk('review', { scope: 'sc-mixed' }))],
    ['logo_missing', 'blocker', () => check(docOk(), modelOk(), withParty({ logo: 'nope.png' }))],
    ['settings_broken', 'blocker', () => checkDocument(project, filesOk(), resolveDocument(project, modelOk(), filesOk(), docOk()), { settingsErrors: [{ field: 'documents[0].profile', message: 'unknown profile' }] })],
    ['drafts_left_out', 'warning', () => check(docOk('contract', { scope: undefined }))],
    ['other_change', 'warning', () => check(docOk(), (() => { const m = modelOk(); m.changes!.push({ data: { ...m.changes![0].data, change: 'SHOP-13', tickets: ['SHOP-13'] }, component: 'c1' }); return m; })())],
    ['nothing_to_build', 'warning', () => check(docOk('contract', { scope: 'sc-11' }), (() => { const m = modelOk(); m.changes = []; m.features[0].data.tickets = ['SHOP-11']; for (const w of m.workflows) w.data.lifecycle = 'implemented'; for (const st of m.streams ?? []) st.data.lifecycle = 'implemented'; return m; })())],
  ];
  it.each(cases)('%s (%s)', (code, severity, run) => {
    const issues = run();
    const hit = issues.find((i) => i.code === code && i.severity === severity);
    expect(hit, JSON.stringify(issues)).toBeTruthy();
    expect(hit?.message.length).toBeGreaterThan(10);
    expect(hit?.target ?? hit?.message).toBeTruthy();
    expect(hasBlockers(issues)).toBe(issues.some((i) => i.severity === 'blocker'));
  });
  it('files: by_size is not an issue: the app exports one PDF per page size', () => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const issues = check(docOk(profile, { diagrams: { files: 'by_size' } }));
      const plain = check(docOk(profile));
      expect(issues.map((i) => i.code).sort()).toEqual(plain.map((i) => i.code).sort());
      expect(issues.some((i) => i.code === 'files_by_size')).toBe(false);
    }
  });
  it('contract-only blockers do not appear in review and overview', () => {
    const broken = filesOk();
    broken.parties = [{ id: 'acme', name: 'Acme' }, filesOk().parties[1]];
    for (const profile of ['review', 'overview'] as const) {
      const issues = check(docOk(profile, { number: undefined, version: undefined, date: undefined, parties: [{ party: 'acme', role: 'other' }] }), modelOk(), broken);
      expect(codes(issues, 'blocker'), profile).toEqual([]);
      expect(codes(issues)).not.toContain('party_missing');
    }
  });
});

describe('issues with their names (spec.document.check A1)', () => {
  it('a dependency only in another approved change names the entry, what it needs and the change', () => {
    const m = modelOk();
    (m.changes![0].data.entries[0].data as unknown as Feature).calls = ['shop.refund.later'];
    m.changes!.push({ data: { change: 'SHOP-14', name: 'Later', lifecycle: 'approved', tickets: ['SHOP-14'], entries: [{ kind: 'feature', id: 'shop.refund.later', op: 'upsert', component: 'c1', data: { id: 'shop.refund.later', name: 'later', bounded_context: 'shop', entity: 'refund', action: 'later', owner: 'x', lifecycle: 'draft' } }] }, component: 'c1' });
    const issue = check(docOk(), m).find((i) => i.code === 'scope_incomplete');
    expect(issue?.message).toContain('shop.order.create');
    expect(issue?.message).toContain('feature:shop.refund.later');
    expect(issue?.message).toContain('SHOP-14');
  });
  it('an approved change that is not applied, an empty subject, an empty scope and a ticket without matches name their entries', () => {
    const m = modelOk();
    m.changes!.push({ data: { ...m.changes![0].data, change: 'SHOP-15', tickets: ['SHOP-15'] }, component: 'c1' });
    expect(check(docOk(), m).find((i) => i.code === 'other_change')?.message).toMatch(/shop\.order\.create.*SHOP-15/);
    expect(check(docOk('contract', { scope: 'sc-x' })).find((i) => i.code === 'scope_empty')?.message).toContain('sc-x');
    expect(check(docOk('contract', { scope: 'sc-mixed' })).find((i) => i.code === 'scope_no_match')?.message).toContain('NOPE-1');
    const empty = modelOk();
    empty.changes = [];
    empty.features[0].data.tickets = ['SHOP-11'];
    for (const w of empty.workflows) w.data.lifecycle = 'implemented';
    for (const st of empty.streams ?? []) st.data.lifecycle = 'implemented';
    expect(check(docOk(), empty).map((i) => i.code)).toContain('nothing_to_build');
    void path;
  });
});

describe('acceptance criteria of every included feature (spec.document.check R2)', () => {
  const featureOf = (extra: Partial<Feature>) => ({ data: { id: 'shop.cart.read', name: 'cart read', bounded_context: 'shop', entity: 'cart', action: 'read', owner: 'x', lifecycle: 'implemented', ...extra } as Feature, component: 'c1' });
  const acceptance = [{ id: 'A1', text: 'ok', verify: 'pnpm test' }];
  const withCart = (extra: Partial<Feature>): CatalogModel => { const m = modelOk(); m.features = m.features.filter((f) => f.data.id !== 'shop.cart.read'); m.features.push(featureOf(extra)); return m; };
  const all = { scope: undefined };
  it('an in-place feature without criteria blocks', () => {
    const issues = check(docOk('contract', all), withCart({}));
    expect(issues.filter((i) => i.code === 'acceptance_missing').map((i) => i.target)).toContain('shop.cart.read');
  });
  it('a changed feature whose text changed and whose criteria did not does not block', () => {
    const m = withCart({ acceptance, description: 'old' });
    const cart = m.features.find((f) => f.data.id === 'shop.cart.read')!.data as Feature;
    m.changes = [{ data: { change: 'SHOP-21', name: 'x', lifecycle: 'approved', entries: [{ kind: 'feature', id: cart.id, op: 'upsert', base: entryFingerprint(cart), data: { ...cart, description: 'new text' } as unknown as Record<string, unknown> }] }, component: 'c1' }];
    const issues = check(docOk('contract', all), m);
    expect(issues.filter((i) => i.code === 'acceptance_missing' && i.target === 'shop.cart.read')).toEqual([]);
  });
  it('a new feature of an approved change without criteria blocks', () => {
    const m = modelOk();
    m.changes = [{ data: { change: 'SHOP-22', name: 'x', lifecycle: 'approved', entries: [{ kind: 'feature', id: 'shop.new.thing', op: 'upsert', component: 'c1', data: { ...featureOf({ id: 'shop.new.thing', entity: 'new', action: 'thing', lifecycle: 'draft' }).data } as unknown as Record<string, unknown> }] }, component: 'c1' }];
    expect(check(docOk('contract', all), m).filter((i) => i.code === 'acceptance_missing').map((i) => i.target)).toContain('shop.new.thing');
  });
});

describe('a small ru contract without blockers (spec.document.check A3, PRODUCTCREATOR-19)', () => {
  // one feature, no calls, objects or screens, every text of it and of the project translated into ru: the check has nothing to find
  const small = () => {
    const ruProject: ProjectModel = {
      ...project,
      components: [project.components[0]],
      goals: [{ id: 'G1', name: 'Checkout in one minute', description: 'From cart to order' }],
      actors: [],
      systems: [],
      glossary: [],
      i18n: { ru: { description: 'Небольшой магазин', vision: 'Продавать', goals: { G1: { name: 'Оформление за минуту', description: 'От корзины до заказа' } } } },
    };
    const base: Feature = {
      id: 'shop.order.create', name: 'Create an order', bounded_context: 'shop', entity: 'order', action: 'create', owner: 'team-x', lifecycle: 'implemented', tickets: ['SHOP-1'],
      requirements: [{ id: 'R1', text: 'A buyer creates an order' }],
      acceptance: [{ id: 'A1', covers: ['R1'], given: 'a cart', when: 'the buyer pays', then: 'an order exists', verify: 'pnpm test -- orders' }],
      i18n: { ru: { name: 'Создать заказ', requirements: { R1: { text: 'Покупатель создаёт заказ' } }, acceptance: { A1: { given: 'корзина', when: 'покупатель платит', then: 'заказ есть' } } } },
    };
    const proposed: Feature = {
      ...base,
      requirements: [...(base.requirements ?? []), { id: 'R2', text: 'A receipt' }],
      acceptance: [...(base.acceptance ?? []), { id: 'A2', covers: ['R2'], given: 'a paid order', when: 'it is shipped', then: 'a receipt is sent' }],
      i18n: { ru: { name: 'Создать заказ', requirements: { R1: { text: 'Покупатель создаёт заказ' }, R2: { text: 'Квитанция' } }, acceptance: { A1: { given: 'корзина', when: 'покупатель платит', then: 'заказ есть' }, A2: { given: 'оплаченный заказ', when: 'он отправлен', then: 'квитанция отправлена' } } } },
    };
    const change: Change = { change: 'SHOP-11', name: 'Receipts', lifecycle: 'approved', tickets: ['SHOP-11'], entries: [{ kind: 'feature', id: base.id, op: 'upsert', base: entryFingerprint(base), data: { ...proposed } }] };
    const model: CatalogModel = { features: [{ data: base, component: 'c1' }], workflows: [], objects: [], streams: [], changes: [{ data: change, component: 'c1' }] };
    // every text of a party in ru, with the fingerprint of its primary text, as the catalog stamps a translation on save
    const ruOf: Record<string, string> = { Acme: 'Акме', Globex: 'Глобекс', Tax: 'ИНН' };
    const translated = (p: DocumentsFile['parties'][number]) => {
      const texts = translatableTexts('party', p);
      const ru: Record<string, unknown> = Object.fromEntries(Object.entries(texts).map(([path, primary]) => [path, ruOf[primary] ?? primary]));
      ru._source = Object.fromEntries(Object.entries(texts).map(([path, primary]) => [path, fingerprint(primary)]));
      return { ...p, i18n: { ru } };
    };
    const files: DocumentsFile = { ...filesOk(), parties: filesOk().parties.map(translated) };
    return { ruProject, model, files };
  };
  it('a small, fully translated ru contract has no blocker, so its print has neither the watermark nor an issue', () => {
    const { ruProject, model, files } = small();
    const issues = check(docOk('contract', { language: 'ru' }), model, files, ruProject);
    expect(issues).toEqual([]);
    expect(hasBlockers(issues)).toBe(false);
  });
  it('the same contract with one text left untranslated has exactly that blocker, so the mark and the issue come', () => {
    const { ruProject, model, files } = small();
    // the agreed version of the feature has a new requirement that has no ru text yet
    const entry = model.changes![0].data.entries[0].data as unknown as Feature;
    entry.requirements = [...(entry.requirements ?? []), { id: 'R3', text: 'Pays by card' }];
    const issues = check(docOk('contract', { language: 'ru' }), model, files, ruProject);
    expect(issues.filter((i) => i.severity === 'blocker').map((i) => i.code)).toEqual(['untranslated_text']);
    expect(hasBlockers(issues)).toBe(true);
  });
});
