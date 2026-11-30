import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DocumentSettings, DocumentsFile } from '../src/project/documents';
import { composeDocument } from '../src/spec/document/blocks';
import { renderBlocksMarkdown } from '../src/spec/document/markdown';
import { resolveDocument } from '../src/spec/document/profiles';
import { forAudience } from '../src/spec/audience';
import { generateSpec } from '../src/spec/index';
import { messagesFor } from '../src/spec/messages';
import type { Change, Feature } from '../src/types';
import { catalogSchemas } from '../src/validation/schemas';
import type { CatalogModel } from '../src/validation/model';
import { base, KINDS, skipped } from './fixtures/schemaGen';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

/**
 * PRODUCTCREATOR-19, spec.change.render R5 and R6 with spec.document.render R3: every value of a change that is meant
 * for people is in the spec and in the contract, in full; fields marked `x-audience: agent` (top level and nested) are not,
 * whether the item is new, changed or removed.
 */
let root: string;
beforeEach(() => {
  root = makeRoot();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const files = (): DocumentsFile => ({ version: 1, parties: [{ id: 'a', name: 'A', details: [], signatory: { name: 'SA' } }, { id: 'b', name: 'B', details: [], signatory: { name: 'SB' } }], brands: [], documents: [] });
const contract = (language: string): DocumentSettings => ({ id: 'c', name: 'C', profile: 'contract', language });

const MARKERS = ['SRC-MARKER', 'CODEREF-MARKER', 'ROLE-MARKER', 'VERIFY-CHANGED-MARKER', 'VERIFY-NEW-MARKER', 'VERIFY-REMOVED-MARKER', 'SRC-ONLY-MARKER', 'VERIFY-ONLY-MARKER'];

/** The fixture plus changes that touch fields for agents in every way: new, changed, removed, and only them */
function model(): { m: CatalogModel; create: Feature } {
  const m = fixtureModel();
  const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
  const cart = m.features.find((f) => f.data.id === 'shop.cart.read')!.data as Feature;
  const cartWas = { ...cart, acceptance: [{ id: 'A1', covers: ['R1'], text: 'x', verify: 'pnpm old' }] };
  const refs = [{ component: 'web', file: 'CODEREF-MARKER', role: 'ROLE-MARKER' }];
  const fresh: Feature = {
    ...create,
    id: 'shop.order.fresh',
    name: 'Fresh order',
    entity: 'order',
    action: 'fresh',
    lifecycle: 'draft',
    description: 'A brand new capability',
    source_file: 'SRC-MARKER-new.ts',
    calls: ['admin.user.list'],
    code_refs: refs,
    requirements: [{ id: 'R1', priority: 'must', text: 'The buyer starts a fresh order' }],
    acceptance: [{ id: 'A1', covers: ['R1'], given: 'a cart', when: 'the buyer starts', then: 'a fresh order exists', verify: 'VERIFY-NEW-MARKER' }],
    i18n: undefined,
  };
  m.features = m.features.map((f) => (f.data.id === cart.id ? { ...f, data: { ...cart, acceptance: [{ id: 'A1', covers: ['R1'], text: 'x', verify: 'pnpm old' }] } } : f));
  const approved = (id: string, name: string, data: Feature): Change => ({ change: id, name, lifecycle: 'approved', tickets: [id], entries: [{ kind: 'feature', id: data.id, op: 'upsert', data: data as unknown as Record<string, unknown> }] });
  m.changes = [
    {
      data: {
        change: 'AUD-1',
        name: 'Agent fields everywhere',
        lifecycle: 'draft',
        entries: [
          {
            kind: 'feature',
            id: create.id,
            op: 'upsert',
            data: {
              ...create,
              i18n: undefined,
              source_file: 'SRC-MARKER.ts',
              calls: ['shop.cart.read', 'admin.user.list'],
              code_refs: refs,
              requirements: [{ id: 'R1', text: 'A buyer creates and pays an order' }],
              acceptance: [{ id: 'A1', covers: ['R1'], given: 'a cart', when: 'the buyer pays', then: 'an order exists and is paid', verify: 'VERIFY-CHANGED-MARKER' }],
            },
          },
          { kind: 'feature', id: cart.id, op: 'upsert', data: { ...cartWas, source_file: 'SRC-ONLY-MARKER.ts', acceptance: [{ id: 'A1', covers: ['R1'], text: 'x', verify: 'VERIFY-ONLY-MARKER' }] } },
          { kind: 'feature', id: fresh.id, op: 'upsert', component: 'c1', data: fresh as unknown as Record<string, unknown> },
        ],
      },
      component: 'c1',
    },
    // an approved change that removes the requirement and the criterion (with its verify) of the feature
    { data: approved('AUD-2', 'Remove', { ...create, requirements: [], acceptance: [] }), component: 'c1' },
    // an approved change of agent fields only: nothing for a client to agree
    { data: approved('AUD-5', 'Only agent', { ...cartWas, source_file: 'SRC-ONLY-MARKER.ts', acceptance: [{ id: 'A1', covers: ['R1'], text: 'x', verify: 'VERIFY-ONLY-MARKER' }] }), component: 'c1' },
  ];
  m.features = m.features.map((f) => (f.data.id === create.id ? { ...f, data: { ...create, acceptance: [{ ...create.acceptance![0], verify: 'VERIFY-REMOVED-MARKER' }] } } : f));
  return { m, create };
}

function outputs(m: CatalogModel, language: string): { spec: string; contractMd: string; contractJson: string } {
  const project = fixtureProject(root);
  const spec = generateSpec(project, m, { languages: ['en', 'ru'] }).files[`${language}/spec.md`];
  const resolved = composeDocument(resolveDocument(project, m, files(), contract(language)), { root });
  return { spec, contractMd: renderBlocksMarkdown(resolved.blocks), contractJson: JSON.stringify(resolved.blocks) };
}

describe('fields for agents are not read by people (spec.change.render R5, R6)', () => {
  it.each(['en', 'ru'])('%s: no agent value anywhere in the spec or the contract; the human values next to them are complete', (language) => {
    const { m } = model();
    const out = outputs(m, language);
    for (const [name, text] of Object.entries(out)) {
      for (const marker of [...MARKERS, 'pnpm test -- orders']) expect(text, `${name} has ${marker}`).not.toContain(marker);
      expect(text, `${name} has a verify`).not.toMatch(/verify:|`source_file`|`code_refs`|`calls`/);
    }
    // changed: the human fields next to the agent ones are shown in full
    const section = out.spec.slice(out.spec.indexOf('### AUD-1'));
    expect(section).toContain('A buyer creates and pays an order');
    expect(section).toContain('an order exists and is paid');
    // new: every human value of the new entry
    expect(section).toContain('A brand new capability');
    expect(section).toContain('The buyer starts a fresh order');
    expect(section).toContain('a fresh order exists');
    // an entry that changes only agent fields has no value lines
    const only = section.slice(section.indexOf('(`shop.cart.read`)'), section.indexOf('(`shop.order.fresh`)'));
    expect(only.trim().split('\n').filter((l) => l.startsWith('- '))).toEqual([]);
    // a change of agent fields only is not in the subject of the work
    const subject = resolveDocument(fixtureProject(root), m, files(), contract(language)).subject?.entries.get('feature:shop.cart.read');
    expect(subject?.state).toBe('in_place');
    expect(Object.values(subject?.items ?? {}).filter((x) => x !== 'in_place')).toEqual([]);
    // removed (contract): the criterion as the contract shows current ones, with the labels of the language
    const labels = messagesFor(language).messages;
    expect(out.contractMd).toContain(`${labels.removedItems}`.length ? labels.given : '');
    expect(out.contractMd).toContain(`**${labels.given}** a cart; **${labels.when}** the buyer pays; **${labels.then}** an order exists`);
    expect(out.contractMd).toContain('A buyer creates an order');
    expect(out.contractMd).not.toMatch(/covers:|priority:|given:|when:|then:/);
  });

  it('a field for agents is filtered by its mark in the schema, with no code change', () => {
    type Node = { properties: Record<string, object> };
    const feature = catalogSchemas.feature as Node;
    const requirement = (feature.properties.requirements as { items: Node }).items;
    feature.properties.extra_agent = { type: 'string', 'x-audience': 'agent' };
    requirement.properties.extra_nested = { type: 'string', 'x-audience': 'agent' };
    try {
      const { m } = model();
      const create = m.features.find((f) => f.data.id === 'shop.order.create')!.data as Feature;
      const next = { ...create, extra_agent: 'EXTRA-MARKER-TOP', requirements: [{ id: 'R1', text: 'A buyer creates an order', extra_nested: 'EXTRA-MARKER-NESTED' }, { id: 'R9', text: 'A human requirement', extra_nested: 'EXTRA-MARKER-NESTED-2' }] };
      m.changes = [{ data: { change: 'AUD-3', name: 'Extra', lifecycle: 'draft', entries: [{ kind: 'feature', id: create.id, op: 'upsert', data: next as unknown as Record<string, unknown> }] }, component: 'c1' }];
      const spec = generateSpec(fixtureProject(root), m, { languages: ['en'] }).files['en/spec.md'];
      expect(spec).toContain('A human requirement');
      expect(spec).not.toContain('EXTRA-MARKER');
      // the same output without the mark shows the values: the filter reads the schema, nothing else
      delete feature.properties.extra_agent;
      delete requirement.properties.extra_nested;
      const open = generateSpec(fixtureProject(root), m, { languages: ['en'] }).files['en/spec.md'];
      expect(open).toContain('EXTRA-MARKER');
    } finally {
      delete feature.properties.extra_agent;
      delete requirement.properties.extra_nested;
    }
  });
});

describe('a new entry of every kind shows every value for people (spec.change.render R5)', () => {
  it.each(['en', 'ru'])('%s: the fields come from the schema; none for agents', (language) => {
    const m = fixtureModel();
    const entries = KINDS.map((k) => ({ kind: k.kind, id: `gen.${k.kind}.new`.replace(/[^a-z.]/g, '.'), op: 'upsert' as const, component: 'c1', data: base(k, `gen.${k.kind}.new`.replace(/[^a-z.]/g, '.'), 1) }));
    m.changes = [{ data: { change: 'AUD-4', name: 'Every kind', lifecycle: 'draft', entries } as Change, component: 'c1' }];
    const md = generateSpec(fixtureProject(root), m, { languages: ['en', 'ru'] }).files[`${language}/spec.md`];
    for (const [i, k] of KINDS.entries()) {
      const schema = catalogSchemas[k.kind] as { properties: Record<string, { 'x-audience'?: string }> };
      const start = md.indexOf(`(\`${entries[i].id}\`) — `);
      const end = i + 1 < KINDS.length ? md.indexOf(`(\`${entries[i + 1].id}\`) — `) : md.indexOf('\n## ', start);
      const section = md.slice(start, end);
      const data = entries[i].data as Record<string, unknown>;
      const own = new Set([k.idKey, 'name', 'description', ...skipped]);
      const human = Object.keys(schema.properties).filter((f) => schema.properties[f]['x-audience'] !== 'agent' && !own.has(f) && f in data);
      const agent = Object.keys(schema.properties).filter((f) => schema.properties[f]['x-audience'] === 'agent' && f in data);
      expect(human.length, `${k.kind} has human fields`).toBeGreaterThan(3);
      for (const f of human) expect(section, `${k.kind}.${f}`).toContain(`\`${f}\` `);
      for (const f of agent) expect(section, `${k.kind}.${f}`).not.toContain(`\`${f}\` `);
      // the values: every string of a human field is there whole (a pipe is escaped, a new line continues the item)
      // an item continues its lines under it, so indentation is not compared
      const flat = (s: string) => s.replace(/\n +/g, '\n');
      const shown = (s: string) => flat(s.replace(/\|/g, '\\|'));
      const sectionFlat = flat(section);
      const leaves = (v: unknown, out: string[] = []): string[] => {
        if (typeof v === 'string') out.push(v);
        else if (Array.isArray(v)) v.forEach((x) => leaves(x, out));
        else if (v && typeof v === 'object') Object.values(v).forEach((x) => leaves(x, out));
        return out;
      };
      const humanLeaves = new Set(human.flatMap((f) => leaves(forAudience(data[f], schema.properties[f], 'human'))));
      for (const leaf of humanLeaves) if (leaf.length > 20) expect(sectionFlat, `${k.kind}: ${leaf.slice(0, 30)}`).toContain(shown(leaf));
      const agentLeaves = [...agent.flatMap((f) => leaves(data[f])), ...human.flatMap((f) => leaves(data[f]))];
      for (const leaf of agentLeaves) if (!humanLeaves.has(leaf)) expect(sectionFlat, `${k.kind}: agent value ${leaf.slice(0, 30)}`).not.toContain(shown(leaf).slice(0, 40));
    }
  });
});
