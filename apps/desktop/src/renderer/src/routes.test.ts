import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '@/i18n/en';
import { ru } from '@/i18n/ru';
import { buildCrumbs, matchPage, PAGES } from '@/routes';

/** app.page.navigate A1: every page of the page table has crumbs; a feature page is Features › <context> › <name> */
const translate = (key: MessageKey) => en[key];

describe('breadcrumbs from the page table', () => {
  it('every page but a redirect has crumbs, the last one is not a link and the others are', () => {
    const pages = PAGES.filter((p) => !p.redirect);
    expect(pages.length).toBeGreaterThan(15);
    for (const page of pages) {
      const params = page.path.includes(':id') ? { id: 'some-id' } : {};
      const crumbs = buildCrumbs(page, params, { name: 'Some entry', context: 'ctx' }, translate);
      expect(crumbs.length, page.path).toBeGreaterThan(0);
      expect(crumbs.every((c) => c.text), page.path).toBe(true);
      expect(crumbs[crumbs.length - 1].to, page.path).toBeUndefined();
      expect(crumbs.slice(0, -1).every((c) => c.to), page.path).toBe(true);
    }
    for (const page of PAGES.filter((p) => p.redirect)) expect(page.crumbs).toEqual([]);
  });

  it('a menu page starts with its own menu label', () => {
    for (const page of PAGES.filter((p) => p.menu)) {
      expect(buildCrumbs(page, {}, undefined, translate)[0].text).toBe(en[page.menu!.label]);
    }
  });

  it('a feature page: Features › <context> › <name>', () => {
    const { page, params } = matchPage('/features/catalog.feature.edit');
    expect(page.path).toBe('/features/:id');
    expect(buildCrumbs(page, params, { name: 'Edit a feature', context: 'catalog' }, translate)).toEqual([
      { text: 'Features', to: '/features' },
      { text: 'catalog', to: '/features?context=catalog' },
      { text: 'Edit a feature' },
    ]);
    // while the entry loads: its id
    expect(buildCrumbs(page, params, undefined, translate)).toEqual([{ text: 'Features', to: '/features' }, { text: 'catalog.feature.edit' }]);
  });

  it('entry pages end with the entry name; a new entry is New', () => {
    expect(buildCrumbs(matchPage('/workflows/onboarding').page, { id: 'onboarding' }, { name: 'Onboarding' }, translate)).toEqual([{ text: 'Workflows', to: '/workflows' }, { text: 'Onboarding' }]);
    expect(buildCrumbs(matchPage('/streams/new').page, { id: 'new' }, undefined, translate)).toEqual([{ text: 'Streams', to: '/streams' }, { text: 'New' }]);
    expect(buildCrumbs(matchPage('/changes/PRODUCTCREATOR-50').page, { id: 'PRODUCTCREATOR-50' }, { name: 'Navigation' }, translate).map((c) => c.text)).toEqual(['Changes', 'Navigation']);
  });

  it('matchPage: /features/new wins over /features/:id; an unknown path is the home page', () => {
    expect(matchPage('/features/new').page.path).toBe('/features/new');
    expect(matchPage('/features/x').params).toEqual({ id: 'x' });
    expect(matchPage('/nowhere').page.path).toBe('*');
    expect(buildCrumbs(matchPage('/').page, {}, undefined, translate)).toEqual([{ text: 'Home' }]);
  });

  it('the context crumb opens the features filtered by that context (a key of the saved Features view)', () => {
    expect(PAGES.find((p) => p.path === '/features')?.state).toContain('context');
  });
});

describe('navigation goes through the router (PRODUCTCREATOR-50)', () => {
  // the only places that set the location are the router and the automation of the main process (smoke runs,
  // screenshots), which drives a window without a user and its history
  it('no page sets the location or the history directly: such an entry has no history index and Back does not see it', () => {
    const root = path.resolve(__dirname);
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) && !d.name.includes('.test.') ? [path.join(dir, d.name)] : []));
    const direct = files(root).filter((f) => /location\.(hash|href)\s*=(?!=)|location\.(assign|replace)\(|history\.(pushState|replaceState|go|back|forward)\(|window\.open\(/.test(fs.readFileSync(f, 'utf8')));
    expect(direct.map((f) => path.relative(root, f))).toEqual([]);
  });
});

describe('documents have one menu entry (spec.document.preview A3)', () => {
  const menu = PAGES.filter((p) => p.menu);
  it('the menu has Documents (ru Документы) at /doc and no other entry for documents', () => {
    const docs = menu.filter((p) => /doc/i.test(p.path) || /doc/i.test(p.menu!.label));
    expect(docs.map((p) => [p.path, p.menu!.label])).toEqual([['/doc', 'nav.doc']]);
    expect(en['nav.doc']).toBe('Documents');
    expect(ru['nav.doc']).toBe('Документы');
    expect(Object.keys(en).filter((k) => /^nav\.doc/.test(k))).toEqual(['nav.doc']);
  });
  it('the old page of the settings only redirects to the Settings tab of /doc', () => {
    const old = PAGES.find((p) => p.path === '/documents');
    expect(old?.redirect).toBe(true);
    expect(old?.menu).toBeUndefined();
    expect(matchPage('/doc').page.path).toBe('/doc');
    expect(buildCrumbs(matchPage('/doc').page, {}, undefined, translate).map((c) => c.text)).toEqual(['Documents']);
  });
});
