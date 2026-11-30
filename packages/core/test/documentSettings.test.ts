import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DOCUMENTS_FILE,
  readDocuments,
  saveDocuments,
  localizedEntry,
  textProblems,
  type DiagramSettings,
  type DocumentsFile,
} from '../src/project/documents';
import { generateSpec } from '../src/spec/index';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import type { ProjectModel } from '../src/project/model';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root, { spec: { scopes: [{ id: 'web-part', name: 'Web part', components: ['web'] }] } });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const file = (): DocumentsFile => ({
  version: 1,
  parties: [
    { id: 'acme', name: 'Acme Ltd', shortName: 'Acme', details: [{ label: 'Tax ID', value: '123' }], signatory: { name: 'Ann Lee', position: 'Director', basis: 'Charter' }, i18n: { ru: { name: 'Акме', 'details.0.value': '123' } } },
    { id: 'globex', name: 'Globex', details: [] },
  ],
  brands: [{ id: 'plain', accent: '#224488', font: 'serif', footer: 'Confidential' }],
  documents: [{ id: 'contract-1', name: 'Contract 1', profile: 'contract', language: 'en', scope: 'web-part', brand: 'plain', parties: [{ party: 'acme', role: 'customer' }, { party: 'globex', role: 'contractor', label: 'Licensee' }, { party: 'globex', role: 'other' }] }],
});
const documentsFile = () => path.join(root, DOCUMENTS_FILE);
const refused = (next: DocumentsFile) => saveDocuments(project, next).errors.map((e) => e.field);

describe('documents settings (spec.document.configure A1)', () => {
  it('without the file there are three built-in documents, review is the default, and nothing is written', () => {
    const r = readDocuments(project);
    expect(r.source).toBe('builtin');
    expect(r.settings.documents.map((d) => [d.id, d.profile])).toEqual([['review', 'review'], ['contract', 'contract'], ['overview', 'overview']]);
    expect(r.settings.documents[0].profile).toBe('review');
    expect(fs.existsSync(documentsFile())).toBe(false);
  });
  it('saving creates the file; settings and translations are read back, with stale marks', () => {
    expect(saveDocuments(project, file())).toEqual({ ok: true, errors: [] });
    const back = readDocuments(project);
    expect(back.source).toBe('file');
    expect(back.settings.parties[0]).toMatchObject({ id: 'acme', signatory: { name: 'Ann Lee' }, i18n: { ru: { name: 'Акме' } } });
    expect(back.settings.documents[0].parties).toEqual(file().documents[0].parties);
    expect(localizedEntry('party', back.settings.parties[0], 'ru', 'en').name).toBe('Акме');
    expect(textProblems('party', back.settings.parties[0], 'ru', 'en').map((p) => `${p.path}:${p.kind}`)).toContain('shortName:untranslated');
    expect(textProblems('party', back.settings.parties[0], 'ru', 'en').map((p) => p.path)).not.toContain('name');
    // the primary text changes: its translation is stale
    const changed = file();
    changed.parties[0] = { ...back.settings.parties[0], name: 'Acme Corp' };
    expect(saveDocuments(project, changed).ok).toBe(true);
    expect(textProblems('party', readDocuments(project).settings.parties[0], 'ru', 'en')).toContainEqual({ language: 'ru', path: 'name', kind: 'stale' });
  });
  it('a broken file is reported with the field and stays byte-identical', () => {
    const broken = 'version: 1\nparties: []\nbrands: []\ndocuments:\n  - { id: d, name: D, profile: nope, language: en }\n';
    fs.writeFileSync(documentsFile(), broken);
    const r = readDocuments(project);
    expect(r.errors).toEqual([{ field: 'documents[0].profile', message: expect.stringContaining('unknown profile') }]);
    expect(saveDocuments(project, file()).ok).toBe(false);
    expect(fs.readFileSync(documentsFile(), 'utf8')).toBe(broken);
    fs.writeFileSync(documentsFile(), 'documents: [unclosed');
    expect(readDocuments(project).errors[0].field).toBe('(file)');
    expect(fs.readFileSync(documentsFile(), 'utf8')).toBe('documents: [unclosed');
  });
  it('deleting a brand a document uses names the documents', () => {
    saveDocuments(project, file());
    const stored = readDocuments(project).settings;
    const res = saveDocuments(project, { ...stored, brands: [] });
    expect(res.ok).toBe(false);
    expect(res.errors.find((e) => e.field === 'brands.plain')?.message).toContain('contract-1');
    expect(readDocuments(project).settings.brands).toHaveLength(1);
  });
  it('a used party removed from the list while documents still name it is refused with the documents', () => {
    saveDocuments(project, file());
    const stored = readDocuments(project).settings;
    // the file still has the document with the party: the refusal comes from the reference and from the usage check
    const res = saveDocuments(project, { ...stored, parties: stored.parties.filter((p) => p.id !== 'globex') });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.message.includes('contract-1') || e.field.startsWith('documents[0].parties'))).toBe(true);
    expect(res.errors.find((e) => e.field === 'parties.globex')?.message).toContain('contract-1');
  });
});

describe('what is refused (spec.document.configure A2, A3)', () => {
  it('keeps roles, own labels and several parties per role', () => {
    saveDocuments(project, file());
    const doc = readDocuments(project).settings.documents[0];
    expect(doc.parties?.map((p) => [p.party, p.role, p.label])).toEqual([['acme', 'customer', undefined], ['globex', 'contractor', 'Licensee'], ['globex', 'other', undefined]]);
    // the same organisation is the customer in one document and the contractor in another
    const two = file();
    two.documents.push({ id: 'second', name: 'Second', profile: 'review', language: 'en', parties: [{ party: 'acme', role: 'contractor' }, { party: 'globex', role: 'customer' }, { party: 'acme', role: 'customer' }] });
    expect(saveDocuments(project, two).ok).toBe(true);
  });
  const doc = (change: Partial<DocumentsFile['documents'][number]>): DocumentsFile => ({ ...file(), documents: [{ ...file().documents[0], ...change }] });
  it.each([
    ['an unknown profile', doc({ profile: 'x' as 'review' }), 'documents[0].profile'],
    ['an unknown language', doc({ language: 'de' }), 'documents[0].language'],
    ['an unknown scope', doc({ scope: 'nope' }), 'documents[0].scope'],
    ['an unknown party', doc({ parties: [{ party: 'nobody', role: 'customer' }] }), 'documents[0].parties[0].party'],
    ['an unknown role', doc({ parties: [{ party: 'acme', role: 'boss' as 'other' }] }), 'documents[0].parties[0].role'],
    ['an unknown brand', doc({ brand: 'nope' }), 'documents[0].brand'],
    ['an unknown section', doc({ sections: { nope: true } }), 'documents[0].sections.nope'],
    ['a required section switched off', doc({ sections: { signatures: false } }), 'documents[0].sections.signatures'],
    ['columns narrower than 80 mm (A4 portrait, two columns, binding 30)', doc({ page: { columns: 2, bindingMm: 30 } }), 'documents[0].page.columns'],
    ['a binding of 31 mm', doc({ page: { bindingMm: 31 } }), 'documents[0].page.bindingMm'],
    ['a duplicate document id', { ...file(), documents: [file().documents[0], file().documents[0]] }, 'documents[1].id'],
    ['an invalid accent', { ...file(), brands: [{ id: 'plain', accent: 'blue' }] }, 'brands[0].accent'],
    ['HTML in an own text', doc({ texts: [{ id: 't', place: 'intro', title: 'T', body: '<b>x</b>' }] }), 'documents[0].texts[0].body'],
  ])('%s is refused with the field', (_name, next, field) => {
    const before = fs.existsSync(documentsFile());
    expect(refused(next)).toContain(field);
    expect(fs.existsSync(documentsFile())).toBe(before);
  });
  it('two columns fit on a landscape A4 and a column of 80 mm is the limit', () => {
    expect(saveDocuments(project, doc({ page: { columns: 2, orientation: 'landscape', bindingMm: 0 } })).ok).toBe(true);
  });
  it('a logo: PNG, JPEG or SVG up to 2 MB inside the project, also after symlinks', () => {
    fs.writeFileSync(path.join(root, 'logo.png'), 'png');
    fs.writeFileSync(path.join(root, 'logo.txt'), 'x');
    fs.writeFileSync(path.join(root, 'big.png'), Buffer.alloc(2 * 1024 * 1024 + 1));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-outside-'));
    fs.writeFileSync(path.join(outside, 'secret.png'), 'png');
    fs.symlinkSync(path.join(outside, 'secret.png'), path.join(root, 'link.png'));
    fs.symlinkSync(outside, path.join(root, 'linkdir'));
    const withLogo = (logo: string): DocumentsFile => ({ ...file(), parties: [{ id: 'acme', name: 'Acme', logo }] , documents: []});
    expect(saveDocuments(project, withLogo('logo.png')).ok).toBe(true);
    for (const bad of ['logo.txt', 'big.png', 'missing.png', '../x.png', 'link.png', 'linkdir/secret.png', '/etc/x.png']) expect(refused(withLogo(bad)), bad).toEqual(['parties[0].logo']);
    expect(refused({ ...file(), brands: [{ id: 'b', logo: 'link.png' }], documents: [] })).toEqual(['brands[0].logo']);
    fs.rmSync(outside, { recursive: true, force: true });
  });
  it('diagram print settings are saved and read back; A0, and A3 in a Letter document, are refused with the field', () => {
    const diagrams: DiagramSettings = { overview: 'both', details: ['stream', 'workflow', 'links', 'data'], place: 'inline', overviewSheet: 'A1', detailSheet: 'A3', orientation: 'landscape', maxSheet: 'A2', files: 'by_size' };
    expect(saveDocuments(project, doc({ diagrams: { ...diagrams } })).ok).toBe(true);
    expect(readDocuments(project).settings.documents[0].diagrams).toEqual(diagrams);
    expect(refused(doc({ diagrams: { overviewSheet: 'A0' as 'A1' } }))).toEqual(['documents[0].diagrams.overviewSheet']);
    expect(refused(doc({ diagrams: { maxSheet: 'A0' as 'A1' } }))).toEqual(['documents[0].diagrams.maxSheet']);
    expect(refused(doc({ page: { size: 'Letter' }, diagrams: { detailSheet: 'A3' } }))).toEqual(['documents[0].diagrams.detailSheet']);
    expect(saveDocuments(project, doc({ page: { size: 'Letter' }, diagrams: { detailSheet: 'Tabloid', maxSheet: 'ANSI D' } })).ok).toBe(true);
    expect(refused(doc({ diagrams: { detailSheet: 'Tabloid' } }))).toEqual(['documents[0].diagrams.detailSheet']);
  });
});

describe('parties never reach agents (spec.document.configure A4)', () => {
  it('no marker of parties or signatories is in the bundle or in a settings error', () => {
    const marker = { name: 'MARKER-PARTY-7731', person: 'MARKER-PERSON-4417', tax: 'MARKER-TAX-9902' };
    const next = file();
    next.parties[0] = { id: 'acme', name: marker.name, details: [{ label: 'Tax', value: marker.tax }], signatory: { name: marker.person, position: 'MARKER-POS' } };
    expect(saveDocuments(project, next).ok).toBe(true);
    const { files } = generateSpec(project, fixtureModel());
    for (const [name, content] of Object.entries(files)) for (const v of [...Object.values(marker), 'MARKER-POS']) expect(content, `${name} has ${v}`).not.toContain(v);
    // a settings error names the field, never the value
    const broken = { ...next, documents: [{ ...next.documents[0], parties: [{ party: marker.person, role: marker.name as 'other' }], scope: marker.tax }] };
    const errors = JSON.stringify(saveDocuments(project, broken).errors);
    expect(errors).toContain('documents[0].scope');
    for (const v of Object.values(marker)) expect(errors).not.toContain(v);
    fs.writeFileSync(documentsFile(), `documents:\n  - { id: x, name: "${marker.name}", profile: "${marker.person}", language: "${marker.tax}" }\n`);
    const read = JSON.stringify(readDocuments(project).errors);
    for (const v of Object.values(marker)) expect(read).not.toContain(v);
  });
});
