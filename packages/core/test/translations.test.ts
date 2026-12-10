import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_FILE, openProject, readProject, toStorageEntities, updateProject, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { dispatch } from '../src/http/router';
import { generateSpec } from '../src/spec/index';
import { listTranslations, translationRows, TranslationLanguageError, type TranslationList } from '../src/i18n/list';
import { setAt } from '../src/i18n/text';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

/** Texts that are not translated (PRODUCTCREATOR-57, catalog.translation.list) */
describe('the missing texts of a language are the untranslated texts of its spec (catalog.translation.list A1)', () => {
  let root: string;
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('on the fixture with every kind of entry, also with pending changes', () => {
    root = makeRoot();
    const project = fixtureProject(root);
    const model = fixtureModel();
    const rows = translationRows(project, model, 'ru');
    const spec = generateSpec(project, model, { languages: ['ru'] }).languages[0];
    expect(rows.filter((r) => r.state === 'missing')).toHaveLength(spec.untranslated);
    expect(new Set(rows.map((r) => `${r.kind}:${r.id}:${r.path}`)).size).toBe(rows.length);
    for (const r of rows) expect(r.path).toMatch(/^i18n\.ru\./);
  });

  it('pages and filters by state; the totals cover the whole project', () => {
    root = makeRoot();
    const project = fixtureProject(root);
    const model = fixtureModel();
    const all = listTranslations(project, model, 'ru');
    expect(all.total).toBe(all.missing + all.stale);
    const page = listTranslations(project, model, 'ru', { state: 'missing', limit: 3, offset: 1 });
    expect(page.rows).toHaveLength(3);
    expect(page.rows).toEqual(translationRows(project, model, 'ru').filter((r) => r.state === 'missing').slice(1, 4));
    expect([page.total, page.missing, page.stale]).toEqual([all.missing, all.missing, all.stale]);
  });
});

describe('GET /api/translations (catalog.translation.list A1)', () => {
  let root: string;
  let project: ProjectModel;
  let component: string;
  const entries: Record<string, Record<string, unknown>> = {};

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-translations-'));
    process.env.PC_LOG_DIR = path.join(root, '.logs-outside');
    fs.mkdirSync(path.join(root, 'svc'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', private: true }));
    fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), 'packages:\n  - svc\n');
    fs.writeFileSync(path.join(root, 'svc/package.json'), JSON.stringify({ name: 'svc' }));
    openProject(root);
    updateProject(root, { languages: ['en', 'ru'], goals: [{ id: 'G1', name: 'Checkout in one minute' }] });
    project = readProject(root) as ProjectModel;
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
    await getStorage();
    component = project.components[0].id;
  });
  afterAll(async () => {
    await resetStorage();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const apply = async (kind: string, data: Record<string, unknown>) => {
    const res = await dispatch(new Request('http://pc.local/api/apply-plan', { method: 'POST', body: JSON.stringify({ changes: [{ kind, op: 'upsert', data, component }] }) }));
    expect(res.status).toBe(200);
    entries[`${kind}:${data.id}`] = data;
  };
  const get = async (query: string) => {
    const res = await dispatch(new Request(`http://pc.local/api/translations?project=${project.id}&${query}`));
    return { status: res.status, body: (await res.json()) as TranslationList & { error?: string; languages?: string[] } };
  };

  it('lists two missing and one stale text, matches the spec, and is empty once the paths are written', async () => {
    // a feature with an untranslated requirement (its name and description are translated)
    await apply('feature', {
      id: 'shop.order.create', name: 'Create order', bounded_context: 'shop', entity: 'order', action: 'create', owner: 't', lifecycle: 'draft', description: 'A buyer creates an order', goals: ['G1'],
      requirements: [{ id: 'R1', text: 'The buyer sees the total' }],
      i18n: { ru: { name: 'Создать заказ', description: 'Покупатель создаёт заказ' } },
    });
    // an object whose field description was translated and then changed
    const order = { id: 'order', name: 'Order', owner: 't', lifecycle: 'draft', fields: [{ name: 'total', type: 'decimal', description: 'Sum' }], i18n: { ru: { name: 'Заказ', fields: { total: { description: 'Сумма' } } } } };
    await apply('business_object', order);
    // the stored card keeps the fingerprints of the texts that were translated (_source), so a changed primary text shows the translation stale
    const stored = (await getStorage()).modelSnapshot().objects.find((o) => o.data.id === 'order')?.data;
    await apply('business_object', { ...(stored as unknown as Record<string, unknown>), fields: [{ name: 'total', type: 'decimal', description: 'Sum with taxes' }] });
    const listed = await get('language=ru');
    expect(listed.status).toBe(200);
    const rows = listed.body.rows.map((r) => [r.kind, r.id, r.state, r.path, r.text, r.translation]);
    expect(rows).toEqual([
      ['project', project.slug, 'missing', 'i18n.ru.goals.G1.name', 'Checkout in one minute', undefined],
      ['feature', 'shop.order.create', 'missing', 'i18n.ru.requirements.R1.text', 'The buyer sees the total', undefined],
      ['business_object', 'order', 'stale', 'i18n.ru.fields.total.description', 'Sum with taxes', 'Сумма'],
    ]);
    expect([listed.body.missing, listed.body.stale, listed.body.total]).toEqual([2, 1, 3]);
    expect((await get('language=ru&state=missing')).body.rows).toHaveLength(2);
    expect((await get('language=ru&state=stale')).body.rows.map((r) => r.id)).toEqual(['order']);
    expect((await get('language=ru&limit=1&offset=1')).body).toMatchObject({ total: 3, limit: 1, offset: 1, rows: [{ id: 'shop.order.create' }] });

    // the same count as the spec in ru
    const storage = await getStorage();
    const spec = generateSpec(readProject(root) as ProjectModel, storage.modelSnapshot(), { languages: ['ru'] }).languages[0];
    expect(listed.body.missing).toBe(spec.untranslated);

    // write every path as apply_plan and update_project do
    for (const r of listed.body.rows) {
      if (r.kind === 'project') updateProject(root, { i18n: { ru: { goals: { G1: { name: 'Оформление за минуту' } } } } });
      else {
        const key = `${r.kind}:${r.id}`;
        const data = JSON.parse(JSON.stringify(entries[key])) as Record<string, unknown>;
        setAt(data, r.path.split('.'), r.state === 'stale' ? 'Сумма с налогом' : 'Покупатель видит сумму');
        await apply(r.kind, data);
      }
    }
    const done = await get('language=ru');
    expect(done.body.rows).toEqual([]);
    expect([done.body.missing, done.body.stale, done.body.total]).toEqual([0, 0, 0]);
  });

  it('refuses the primary language, a language the project does not have, and a call without a language', async () => {
    for (const language of ['en', 'de']) {
      const res = await get(`language=${language}`);
      expect(res.status).toBe(400);
      expect(res.body.languages).toEqual(['ru']);
      expect(res.body.error).toContain('ru');
    }
    expect((await get('')).status).toBe(400);
    expect((await get('language=ru&state=done')).status).toBe(400);
    expect((await get('language=ru&limit=x')).status).toBe(400);
    expect(() => translationRows(readProject(root) as ProjectModel, { features: [], objects: [], workflows: [] }, 'de')).toThrow(TranslationLanguageError);
  });
});
