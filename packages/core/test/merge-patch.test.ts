import { describe, expect, it } from 'vitest';
import { mergePatch } from '../src/utils/merge-patch';
import { mergeProjectPatch, type ProductContext } from '../src/project/model';

describe('JSON merge patch (RFC 7386, PRODUCTCREATOR-45)', () => {
  it('merges objects per key, removes on null, replaces lists and leaves the arguments alone', () => {
    const target = { name: 'A', i18n: { ru: { name: 'А', requirements: { R1: { text: 'один' }, R2: { text: 'два' } } }, de: { name: 'A' } }, tags: ['x', 'y'], owner: 'me' };
    const patch = { i18n: { ru: { requirements: { R1: { text: 'первый' } } } }, tags: ['z'], owner: null };
    const before = JSON.stringify(target);
    expect(mergePatch(target, patch)).toEqual({
      name: 'A',
      i18n: { ru: { name: 'А', requirements: { R1: { text: 'первый' }, R2: { text: 'два' } } }, de: { name: 'A' } },
      tags: ['z'],
    });
    expect(JSON.stringify(target)).toBe(before);
  });

  it('follows the RFC examples: a non-object patch replaces, an object replaces a non-object', () => {
    expect(mergePatch({ a: 'b' }, ['c'])).toEqual(['c']);
    expect(mergePatch({ a: ['b'] }, { a: 'c' })).toEqual({ a: 'c' });
    expect(mergePatch({ a: 'foo' }, { a: { b: 'c' } })).toEqual({ a: { b: 'c' } });
    expect(mergePatch({ e: null }, { a: 1 })).toEqual({ e: null, a: 1 });
    expect(mergePatch({}, { a: { bb: { ccc: null } } })).toEqual({ a: { bb: {} } });
  });
});

describe('mergeProjectPatch (project.context.edit R10)', () => {
  const current: ProductContext = {
    actors: [{ id: 'developer', name: 'Developer' }, { id: 'ai_agent', name: 'AI agent' }],
    systems: [{ id: 'glitchtip', name: 'GlitchTip', emits: ['glitchtip.issue.created'] }],
    glossary: [{ term: 'Feature', definition: 'A business capability' }],
    i18n: { ru: { actors: { developer: { name: 'Разработчик' }, ai_agent: { name: 'ИИ-агент' } }, systems: { glitchtip: { name: 'GlitchTip' } } } },
  };

  it('upserts and removes items by id and keeps the others', () => {
    const patch = mergeProjectPatch(current, { upsert: { actors: [{ id: 'developer', description: 'Writes code' }, { id: 'owner', name: 'Owner' }] }, remove: { glossary: ['Feature'] } });
    expect(patch.actors).toEqual([{ id: 'developer', name: 'Developer', description: 'Writes code' }, { id: 'ai_agent', name: 'AI agent' }, { id: 'owner', name: 'Owner' }]);
    expect(patch.glossary).toEqual([]);
    expect(patch.systems).toBeUndefined();
  });

  it('merges i18n per language and item; removed items lose their translations', () => {
    const patch = mergeProjectPatch(current, { i18n: { ru: { systems: { glitchtip: { description: 'Трекер ошибок' } } } }, remove: { actors: ['ai_agent'] } });
    expect(patch.i18n).toEqual({ ru: { actors: { developer: { name: 'Разработчик' } }, systems: { glitchtip: { name: 'GlitchTip', description: 'Трекер ошибок' } } } });
    // the stored translations are not changed
    expect((current.i18n?.ru as { actors: Record<string, unknown> }).actors.ai_agent).toBeDefined();
    expect(mergeProjectPatch(current, { i18n: null }).i18n).toBeNull();
  });

  it('rejects a whole list together with item operations, an unknown id and an upsert without id', () => {
    expect(() => mergeProjectPatch(current, { actors: [], upsert: { actors: [{ id: 'x', name: 'X' }] } })).toThrow(/not both/);
    expect(() => mergeProjectPatch(current, { remove: { actors: ['nobody'] } })).toThrow(/"nobody" is not in actors/);
    expect(() => mergeProjectPatch(current, { upsert: { goals: [{ text: 'no id' }] } })).toThrow(/Goal id is required/);
  });
});
