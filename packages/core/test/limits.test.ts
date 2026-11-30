import { afterAll, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import { base, KINDS, type Json } from './fixtures/schemaGen';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';
import { DEFAULT_LIMITS, LIMIT_NAMES, describeReport, entryBytes, jsonBytes, limitsView, resolveLimits, sizeReport, type LimitName, type PlannedEntry, type SizeReport } from '../src/spec/limits';
import { buildWorkPackage, handOver, handOverText, PackageIncompleteError } from '../src/spec/work';
import { generateSpec } from '../src/spec/index';
import { setProblemReporter, type CoreProblem } from '../src/problems';
import type { AgentEntry } from '../src/spec/agent';
import type { Change } from '../src/types';
import type { CatalogModel } from '../src/validation/model';

/**
 * spec.size.check (PRODUCTCREATOR-19-gate): the limits, the report, the gate on every way to get the work, and the
 * measuring of the files of the agent bundle (spec.bundle.generate R7, A7).
 */
const root = makeRoot();
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const project = (limits?: unknown) => fixtureProject(root, limits === undefined ? {} : { limits });

/** An entry of exactly `bytes` bytes of compact JSON, whole and without translations */
function entryOf(_kind: string, id: string, bytes: number): Record<string, unknown> {
  const data: Record<string, unknown> = { id, name: 'n', pad: '' };
  const room = bytes - entryBytes(data);
  expect(room, 'room for the padding').toBeGreaterThanOrEqual(0);
  data.pad = 'x'.repeat(room);
  expect(entryBytes(data)).toBe(bytes);
  return data;
}
const report = (limits: unknown, input: { bytes?: number; entries?: PlannedEntry[]; criteria?: number } = {}): SizeReport => sizeReport(resolveLimits(limits), { bytes: input.bytes ?? 10, entries: input.entries ?? [], criteria: input.criteria ?? 0 });

describe('the limits of the project (R2, R6)', () => {
  it('the defaults are the ones of the plan, warn / block', () => {
    expect(Object.fromEntries(LIMIT_NAMES.map((n) => [n, `${DEFAULT_LIMITS[n].warn}/${DEFAULT_LIMITS[n].block}`]))).toEqual({
      package: '30000/200000', feature: '8000/40000', business_object: '4000/20000', workflow: '4000/20000', stream: '8000/40000', item: '800/4000', criteria: '30/200', chunk: '16000/64000', manifest: '64000/200000',
    });
    expect(resolveLimits(undefined)).toMatchObject({ overridden: [], invalid: [] });
  });

  it('a partial override keeps the rest of the defaults and says what is overridden', () => {
    const r = resolveLimits({ package: { warn: 40_000 }, item: { block: 5_000 }, chunk: {} });
    expect(r.invalid).toEqual([]);
    expect(r.limits.package).toEqual({ warn: 40_000, block: 200_000 });
    expect(r.limits.item).toEqual({ warn: 800, block: 5_000 });
    expect(r.limits.feature).toEqual(DEFAULT_LIMITS.feature);
    expect(r.overridden).toEqual(['package.warn', 'item.block']);
    expect(limitsView(r).inUse.package).toEqual({ warn: 40_000, block: 200_000 });
  });

  it.each([
    ['not a list', 'text', 'limits', 'not_object'],
    ['null', null, 'limits', 'not_object'],
    ['a list', [], 'limits', 'not_object'],
    ['an unknown limit', { pakage: { warn: 1 } }, 'pakage', 'unknown_limit'],
    ['a limit that is a number', { package: 5 }, 'package', 'not_object'],
    ['a limit that is null', { package: null }, 'package', 'not_object'],
    ['an unknown value', { package: { warm: 5 } }, 'package.warm', 'unknown_value'],
    ['a text', { package: { warn: '5000' } }, 'package.warn', 'not_whole'],
    ['zero', { package: { warn: 0 } }, 'package.warn', 'not_whole'],
    ['a negative number', { package: { block: -1 } }, 'package.block', 'not_whole'],
    ['a fraction', { package: { warn: 1.5 } }, 'package.warn', 'not_whole'],
    ['not a number', { package: { warn: Number.NaN } }, 'package.warn', 'not_whole'],
    ['infinity', { package: { block: Infinity } }, 'package.block', 'not_whole'],
    ['a boolean', { package: { warn: true } }, 'package.warn', 'not_whole'],
    ['null as a value', { package: { warn: null } }, 'package.warn', 'not_whole'],
    ['a number beyond safe integers', { package: { warn: 2 ** 60 } }, 'package.warn', 'not_whole'],
    ['warn above block', { package: { warn: 300, block: 200 } }, 'package', 'order'],
    ['warn above the default block', { package: { warn: 250_000 } }, 'package', 'order'],
    ['block below the default warn', { chunk: { block: 100 } }, 'chunk', 'order'],
  ])('%s is invalid and named', (_, value, path, code) => {
    const r = resolveLimits(value);
    expect(r.invalid.map((i) => i.path)).toContain(path);
    expect(r.invalid.every((i) => i.problem.length > 0)).toBe(true);
    expect(r.invalid.find((i) => i.path === path)?.code).toBe(code);
    // the default is not used in its place
    const view = limitsView(r);
    const name = path.split('.')[0] as LimitName;
    if (LIMIT_NAMES.includes(name)) {
      const part = path.split('.')[1];
      if (part === 'warn' || part === 'block') expect(view.inUse[name][part as 'warn' | 'block']).toBeNull();
      else if (!part) expect(view.inUse[name]).toEqual({ warn: null, block: null });
    }
    // every report is no-go and nothing is measured against it
    const rep = sizeReport(r, { bytes: 1, entries: [], criteria: 0 });
    expect(rep.verdict).toBe('no-go');
    expect(rep.invalid?.map((i) => i.path)).toContain(path);
    expect(rep.parts).toEqual([]);
  });

  it('warn equal to block is valid; a valid value next to an invalid one stays in use', () => {
    expect(resolveLimits({ package: { warn: 500, block: 500 } }).invalid).toEqual([]);
    const r = resolveLimits({ package: { warn: 'x', block: 90_000 } });
    expect(r.limits.package.block).toBe(90_000);
    expect(r.overridden).toEqual(['package.block']);
  });
});

describe('sizes at warn and block, and one above (A1)', () => {
  /** each limit with its isolating overrides, so that only the part under test can be over */
  const wide = (name: LimitName, warn: number, block: number) => {
    const huge = Object.fromEntries(LIMIT_NAMES.filter((n) => n !== name).map((n) => [n, { warn: 1_000_000, block: 1_000_000 }]));
    return { ...huge, [name]: { warn, block } };
  };
  const verdicts = (make: (size: number) => SizeReport, warn: number, block: number) => [make(warn).verdict, make(warn + 1).verdict, make(block).verdict, make(block + 1).verdict];

  it('the package, in bytes', () => {
    const limits = wide('package', 1000, 2000);
    expect(verdicts((n) => report(limits, { bytes: n }), 1000, 2000)).toEqual(['go', 'warn', 'warn', 'no-go']);
    expect(report(limits, { bytes: 2001 }).parts).toEqual([expect.objectContaining({ part: 'package', limit: 'package', what: 'package', size: 2001, warn: 1000, block: 2000, level: 'no-go' })]);
  });

  it('the number of criteria', () => {
    const limits = wide('criteria', 3, 5);
    expect(verdicts((n) => report(limits, { criteria: n }), 3, 5)).toEqual(['go', 'warn', 'warn', 'no-go']);
    expect(report(limits, { criteria: 6 }).parts[0]).toMatchObject({ part: 'criteria', unit: 'criteria', size: 6, warn: 3, block: 5 });
  });

  it.each(['feature', 'business_object', 'workflow', 'stream'] as const)('a whole %s entry, without translations and storage dates', (kind) => {
    const limits = wide(kind, 600, 900);
    const make = (n: number) => report(limits, { entries: [{ kind, id: 'a.b', data: entryOf(kind, 'a.b', n) }] });
    expect(verdicts(make, 600, 900)).toEqual(['go', 'warn', 'warn', 'no-go']);
    const parts = make(901).parts;
    expect(parts).toEqual([expect.objectContaining({ part: 'entry', limit: kind, what: `${kind} a.b`, size: 901, level: 'no-go' })]);
    expect(parts[0].advice).toMatch(/Split/);
    // translations and dates are not part of it
    const withExtras = { ...entryOf(kind, 'a.b', 900), i18n: { ru: { name: 'я'.repeat(2000) } }, created: '2026-01-01T00:00:00Z', updated: '2026-01-02T00:00:00Z' };
    expect(report(limits, { entries: [{ kind, id: 'a.b', data: withExtras }] }).verdict).toBe('warn');
  });

  it('an item with an id or a name, at any depth (requirement, criterion, decision, stage, field …)', () => {
    const limits = wide('item', 200, 400);
    const item = (n: number) => entryOf('feature', 'R1', n);
    const inRequirements = (n: number) => report(limits, { entries: [{ kind: 'feature', id: 'f.x.y', data: { id: 'f.x.y', requirements: [item(n)] } }] });
    expect(verdicts(inRequirements, 200, 400)).toEqual(['go', 'warn', 'warn', 'no-go']);
    expect(inRequirements(401).parts[0]).toMatchObject({ part: 'item', limit: 'item', what: 'feature f.x.y, requirements R1', size: 401, level: 'no-go' });
    // nested inside an item, and an item named by `name`
    const nested = report(limits, { entries: [{ kind: 'stream', id: 's.t', data: { stream: 's.t', stages: [{ id: 'ST1', name: 'x', steps: [{ ...entryOf('', 'q', 500), name: 'deep', id: undefined }] }] } }] });
    expect(nested.parts.map((p) => p.what)).toContain('stream s.t, stages ST1, steps deep');
    expect(nested.parts.find((p) => p.what === 'stream s.t, stages ST1')).toBeDefined();
  });

  it('every kind of item of every kind of entry is measured, found from the schemas', () => {
    const limits = wide('item', 300, 600);
    let seen = 0;
    for (const k of KINDS) {
      const data = base(k, `${k.kind}.one`, 0);
      for (const [field, value] of Object.entries(data)) {
        if (!Array.isArray(value) || !value.length || typeof value[0] !== 'object' || value[0] === null) continue;
        const first = value[0] as Json;
        if (typeof first.id !== 'string' && typeof first.name !== 'string') continue;
        const padded = { ...data, [field]: [{ ...first, padding: 'x'.repeat(700) }, ...value.slice(1)] };
        const rep = report(limits, { entries: [{ kind: k.kind, id: `${k.kind}.one`, data: padded }] });
        const key = typeof first.id === 'string' ? first.id : String(first.name);
        expect(rep.parts.map((p) => p.what), `${k.kind}.${field}`).toContain(`${k.kind} ${k.kind}.one, ${field} ${key}`);
        expect(rep.verdict).toBe('no-go');
        seen++;
      }
    }
    expect(seen, 'items were found in the schemas of the kinds').toBeGreaterThan(5);
  });

  it('sizes are UTF-8 bytes: Cyrillic counts two bytes a letter', () => {
    const limits = wide('item', 801, 1001);
    const cyr = (letters: number) => report(limits, { entries: [{ kind: 'feature', id: 'f.x.y', data: { id: 'f.x.y', requirements: [{ id: 'R1', text: 'я'.repeat(letters) }] } }] });
    const size = (letters: number) => jsonBytes({ id: 'R1', text: 'я'.repeat(letters) });
    expect([size(390), size(391), size(490), size(491)]).toEqual([801, 803, 1001, 1003]);
    // 391 letters are 412 characters of text but 803 bytes: above warn
    expect([cyr(390).verdict, cyr(391).verdict, cyr(490).verdict, cyr(491).verdict]).toEqual(['go', 'warn', 'warn', 'no-go']);
    expect(cyr(491).parts[0]).toMatchObject({ size: 1003, block: 1001, unit: 'bytes' });
  });

  it('one part above block is no-go however small the rest; the worst part decides; parts are listed in order', () => {
    const limits = wide('item', 100, 200);
    const small = { kind: 'feature', id: 'f.a.b', data: { id: 'f.a.b', requirements: [{ id: 'R1', text: 'x' }, { id: 'R2', text: 'x'.repeat(150) }, { id: 'R3', text: 'x'.repeat(300) }] } };
    const rep = report(limits, { entries: [small] });
    expect(rep.verdict).toBe('no-go');
    expect(rep.parts.map((p) => [p.what, p.level])).toEqual([['feature f.a.b, requirements R2', 'warn'], ['feature f.a.b, requirements R3', 'no-go']]);
    expect(describeReport(rep)).toContain('feature f.a.b, requirements R3');
    expect(describeReport(rep)).toContain('above block 200');
  });

  it('an incomplete package is always no-go', () => {
    const rep = sizeReport(resolveLimits(undefined), { bytes: 0, entries: [], criteria: 0, incomplete: { entry: 'feature a.b.c', field: 'description', detail: 'the rebuilt value differs' } });
    expect(rep.verdict).toBe('no-go');
    expect(rep.incomplete).toEqual({ entry: 'feature a.b.c', field: 'description', detail: 'the rebuilt value differs' });
  });
});

describe('the gate: nothing hands over the work with no-go (A2)', () => {
  const model = (): CatalogModel => fixtureModel();
  const target = { change: 'SHOP-9' };

  it('go: the package as it is, with no report; warn: the package with the report; no-go: only the report', () => {
    const go = handOver(project(), model(), target);
    expect(go.size.verdict).toBe('go');
    expect(go.package?.size).toBeUndefined();
    expect(go.package?.bytes).toBe(Buffer.byteLength(handOverText(go)));
    const warn = handOver(project({ package: { warn: 100, block: 100_000 } }), model(), target);
    expect(warn.size.verdict).toBe('warn');
    expect(warn.package?.size).toEqual(warn.size);
    expect(warn.package?.bytes).toBe(Buffer.byteLength(handOverText(warn)));
    expect(warn.package?.entries[0].requirements?.added).toEqual([{ id: 'R2', text: 'A buyer gets a receipt' }]);
    const no = handOver(project({ package: { warn: 100, block: 200 } }), model(), target);
    expect(no.size.verdict).toBe('no-go');
    expect(no.package).toBeUndefined();
    const text = handOverText(no);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['size', 'target']);
    for (const content of ['A buyer gets a receipt', 'Receipts', 'shop.order.create', 'pnpm test']) expect(text, content).not.toContain(content);
  });

  it('a feature without a change is gated the same way', () => {
    const no = handOver(project({ feature: { warn: 100, block: 200 } }), model(), { feature: 'shop.order.create' });
    expect(no.size.verdict).toBe('no-go');
    expect(no.package).toBeUndefined();
    expect(no.size.parts[0]).toMatchObject({ part: 'entry', limit: 'feature', what: 'feature shop.order.create' });
    expect(handOver(project(), model(), { feature: 'shop.order.create' }).package).toBeDefined();
  });

  it('the limits are read on every call: raised, or the part made smaller, it works at once', () => {
    const m = model();
    expect(handOver(project({ package: { warn: 100, block: 200 } }), m, target).package).toBeUndefined();
    expect(handOver(project({ package: { warn: 100, block: 200_000 } }), m, target).package).toBeDefined();
    const big = structuredClone(m);
    const change = (big.changes ?? [])[0].data as Change;
    const entry = change.entries[0].data as unknown as { requirements: { id: string; text: string }[] };
    entry.requirements.push({ id: 'R3', text: 'y'.repeat(5000) });
    const limits = { item: { warn: 800, block: 4000 } };
    expect(handOver(project(limits), big, target).package).toBeUndefined();
    entry.requirements[2].text = 'y'.repeat(100);
    expect(handOver(project(limits), big, target).package).toBeDefined();
  });

  it('an invalid limit is no-go and named; the default is not used in its place', () => {
    for (const bad of [{ package: { warn: 'many' } }, 'x', { feature: { block: 0 } }, { pakage: {} }]) {
      const h = handOver(project(bad), model(), target);
      expect(h.size.verdict, JSON.stringify(bad)).toBe('no-go');
      expect(h.package).toBeUndefined();
      expect(h.size.invalid?.length).toBeGreaterThan(0);
      expect(h.size.parts).toEqual([]);
    }
  });

  it('an incomplete package is no-go with the entry and the field, whatever the limits are', () => {
    const broken = () => {
      throw new PackageIncompleteError('feature shop.order.create', 'description', 'the rebuilt value differs from the planned one');
    };
    const h = handOver(project(), model(), target, broken);
    expect(h.size.verdict).toBe('no-go');
    expect(h.size.incomplete).toEqual({ entry: 'feature shop.order.create', field: 'description', detail: 'the rebuilt value differs from the planned one' });
    expect(h.package).toBeUndefined();
    // other errors are not hidden
    expect(() => handOver(project(), model(), target, () => { throw new Error('boom'); })).toThrow('boom');
    expect(() => handOver(project(), model(), { change: 'NOPE-1' })).toThrow(/not found/);
  });

  it('the chunk of the change in the spec has only the report with no-go; the manifest says so; the others are as before', () => {
    const reported: CoreProblem[] = [];
    const previous = setProblemReporter((p) => reported.push(p));
    try {
      const open = generateSpec(project(), model());
      expect(JSON.parse(open.files['agent/changes/SHOP-9.json']).entries[0].requirements.added).toEqual([{ id: 'R2', text: 'A buyer gets a receipt' }]);
      expect(reported).toEqual([]);
      const gated = generateSpec(project({ package: { warn: 100, block: 200 } }), model());
      const chunk = JSON.parse(gated.files['agent/changes/SHOP-9.json']);
      expect(Object.keys(chunk).sort()).toEqual(['change', 'component', 'kind', 'size']);
      expect(chunk.change).toEqual({ change: 'SHOP-9' });
      expect(chunk.size.verdict).toBe('no-go');
      expect(gated.files['agent/changes/SHOP-9.json']).not.toContain('A buyer gets a receipt');
      const entry = (JSON.parse(gated.files['agent/manifest.json']).entries as AgentEntry[]).find((e) => e.id === 'SHOP-9');
      expect(entry).toMatchObject({ overBudget: true, noGo: true });
      expect(gated.overBudget).toEqual([expect.objectContaining({ kind: 'change', count: expect.any(Number) })]);
      // the files written to disk (POST /api/spec, the CLI) are these files
      expect(gated.files['agent/changes/SHOP-10.json']).toBeDefined();
    } finally {
      setProblemReporter(previous);
    }
  });
});

describe('a feature that a no-go change proposes is no-go too (A2, R4)', () => {
  const BIG = 'y'.repeat(5000); // an item above block (4000)
  const feature = (id: string) => {
    const [bounded_context, entity, action] = id.split('.');
    return { id, name: id, bounded_context, entity, action, owner: 't', lifecycle: 'draft', requirements: [{ id: 'R1', text: 'Fresh requirement' }] };
  };
  /** SHOP-9 (draft, shop.order.create) with a huge item; GATE-N (draft) with a new feature and, in another entry, a huge item */
  const model = (): CatalogModel => {
    const m = fixtureModel();
    const nine = (m.changes ?? []).find((c) => c.data.change === 'SHOP-9')!.data;
    (nine.entries[0].data as unknown as { requirements: { id: string; text: string }[] }).requirements.push({ id: 'R3', text: BIG });
    m.changes = [
      ...(m.changes ?? []),
      { component: 'c1', data: { change: 'GATE-N', name: 'New and big', lifecycle: 'draft', entries: [
        { kind: 'feature', id: 'shop.gate.fresh', op: 'upsert', component: 'c1', data: feature('shop.gate.fresh') },
        { kind: 'feature', id: 'shop.gate.huge', op: 'upsert', component: 'c1', data: { ...feature('shop.gate.huge'), requirements: [{ id: 'R1', text: BIG }] } },
      ] } },
    ];
    return m;
  };
  const withoutBig = (m: CatalogModel) => {
    const next = structuredClone(m);
    for (const c of next.changes ?? []) for (const e of c.data.entries) {
      const reqs = (e.data as { requirements?: { text: string }[] } | undefined)?.requirements;
      reqs?.forEach((r) => { if (r.text === BIG) r.text = 'short'; });
    }
    return next;
  };
  const noGo = (h: ReturnType<typeof handOver>, by: string[]) => {
    expect(h.size.verdict).toBe('no-go');
    expect(h.package).toBeUndefined();
    expect(h.size.blockedBy?.map((b) => b.change)).toEqual(by);
    expect(handOverText(h)).not.toContain('Fresh requirement');
    expect(handOverText(h)).not.toContain('A buyer gets a receipt');
    expect(Object.keys(JSON.parse(handOverText(h))).sort()).toEqual(['size', 'target']);
  };

  it('a new feature in a no-go change, the no-go caused by another entry of the change', () => {
    const h = handOver(project(), model(), { feature: 'shop.gate.fresh' });
    noGo(h, ['GATE-N']);
    expect(h.size.blockedBy?.[0].size.parts.map((p) => p.what)).toEqual(['feature shop.gate.huge, requirements R1']);
    expect(describeReport(h.size)).toContain('proposed by change GATE-N');
    expect(describeReport(h.size)).toContain('feature shop.gate.huge, requirements R1');
  });

  it('a changed, implemented feature in a no-go change', () => {
    noGo(handOver(project(), model(), { feature: 'shop.order.create' }), ['SHOP-9']);
  });

  it('a feature outside the change, and context only, is handed over; so is a feature of a change that is only warn', () => {
    expect(handOver(project(), model(), { feature: 'shop.cart.read' }).package).toBeDefined();
    // shop.order.refund uses the object `order`, which the no-go change does not propose
    expect(handOver(project(), model(), { feature: 'shop.order.refund' }).package).toBeDefined();
    const warn = handOver(project({ package: { warn: 100, block: 200_000 } }), withoutBig(model()), { feature: 'shop.order.create' });
    expect(warn.package).toBeDefined();
    expect(warn.size.blockedBy).toBeUndefined();
  });

  it('two changes propose the same feature, one of them no-go: blocked by that one only', () => {
    const m = model();
    m.changes = [...(m.changes ?? []), { component: 'c1', data: { change: 'GATE-2', name: 'Small', lifecycle: 'approved', entries: [{ kind: 'feature', id: 'shop.order.create', op: 'upsert', data: { ...(m.features[0].data as object), description: 'Second proposal' } as never }] } }];
    noGo(handOver(project(), m, { feature: 'shop.order.create' }), ['SHOP-9']);
  });

  it('a no-go change does not block a feature it does not propose', () => {
    const h = handOver(project(), model(), { feature: 'web.page.show' });
    expect(h.package).toBeDefined();
  });

  it('works again at once: the limit raised, the change made smaller, dropped or implemented', () => {
    const t = { feature: 'shop.order.create' };
    expect(handOver(project(), model(), t).package).toBeUndefined();
    expect(handOver(project({ item: { warn: 800, block: 6_000 } }), model(), t).package).toBeDefined(); // raised
    const smaller = model();
    expect((smaller.changes ?? []).find((c) => c.data.change === 'SHOP-9')!.data.entries[0].data).toBeDefined();
    expect(handOver(project(), withoutBig(smaller), t).package).toBeDefined(); // made smaller
    for (const lifecycle of ['removed', 'implemented'] as const) {
      const m = model();
      (m.changes ?? []).find((c) => c.data.change === 'SHOP-9')!.data.lifecycle = lifecycle;
      expect(handOver(project(), m, t).package, lifecycle).toBeDefined();
    }
    // the change itself keeps its own report
    const own = handOver(project(), model(), { change: 'SHOP-9' });
    expect(own.size.verdict).toBe('no-go');
    expect(own.size.blockedBy).toBeUndefined();
  });
});

describe('files of the bundle: warn, block, once, compact (spec.bundle.generate A7)', () => {
  const base = (): CatalogModel => fixtureModel();
  /** the compact size of a file of the bundle, from the manifest */
  const sizeOf = (limits: unknown, id: string, model = base()) => {
    const g = generateSpec(project(limits), model);
    return { g, entry: (JSON.parse(g.files['agent/manifest.json']).entries as AgentEntry[]).find((e) => e.id === id) as AgentEntry };
  };
  const manifestBase = (g: ReturnType<typeof generateSpec>): number => {
    const m = JSON.parse(g.files['agent/manifest.json']);
    delete m.overBudget;
    delete m.noGo;
    return jsonBytes(m);
  };

  it.each(['chunk', 'package'] as const)('a %s file: at warn not flagged, one byte more flagged; at block not reported, one byte more reported once with kind, size and limit', (limit) => {
    // the largest file of its limit alone goes over: the others stay below
    const g0 = generateSpec(project(), base());
    const entries = (JSON.parse(g0.files['agent/manifest.json']).entries as AgentEntry[]).filter((e) => (limit === 'package' ? e.kind === 'change' : e.kind !== 'change'));
    // a change is measured by its file and by the size of its package: the larger decides
    const sizes = new Map(entries.map((e) => [e.id, limit === 'package' ? Math.max(e.bytes, handOver(project(), base(), { change: e.id }).size.bytes) : e.bytes]));
    const [id, n] = [...sizes].sort((a, b) => b[1] - a[1])[0];
    expect([...sizes.values()].filter((v) => v === n), 'one largest file').toHaveLength(1);
    const kind = limit === 'package' ? 'change' : entries.find((e) => e.id === id)?.kind;
    const reported: CoreProblem[] = [];
    const previous = setProblemReporter((p) => reported.push(p));
    try {
      const second = Math.max(...[...sizes].filter(([i]) => i !== id).map(([, v]) => v), 0);
      expect(second, 'the next file is smaller').toBeLessThan(n);
      // everything else stays within huge limits; the second largest is below the limit under test
      const others = Object.fromEntries(LIMIT_NAMES.filter((x) => x !== limit).map((x) => [x, { warn: 1_000_000, block: 1_000_000 }]));
      const at = (warn: number, block: number) => ({ ...others, [limit]: { warn, block } });
      const find = (limits: unknown) => sizeOf(limits, id).entry;
      expect(find(at(n, n + 100)).overBudget, 'at warn').toBeUndefined();
      expect(find(at(n - 1, n + 100))).toMatchObject({ overBudget: true });
      expect(find(at(n - 1, n + 100)).noGo).toBeUndefined();
      const atBlock = sizeOf(at(second, n), id);
      expect(atBlock.entry.noGo, 'at block').toBeUndefined();
      expect(atBlock.g.overBudget).toEqual([]);
      expect(reported).toEqual([]);
      const over = sizeOf(at(second, n - 1), id);
      expect(over.entry).toMatchObject({ overBudget: true, noGo: true });
      expect(over.g.overBudget).toEqual([{ kind, bytes: n, budget: n - 1, count: 1 }]);
      expect(reported).toEqual([{ code: 'agent_spec_over_budget', kind, bytes: n, budget: n - 1, count: 1 }]);
    } finally {
      setProblemReporter(previous);
    }
  });

  it('the manifest: at warn not flagged, one byte more flagged; at block not reported, one byte more reported once', () => {
    const n = manifestBase(generateSpec(project(), base()));
    const reported: CoreProblem[] = [];
    const previous = setProblemReporter((p) => reported.push(p));
    try {
      const flag = (limits: unknown) => {
        const g = generateSpec(project(limits), base());
        return { g, manifest: JSON.parse(g.files['agent/manifest.json']) as { overBudget?: boolean; noGo?: boolean } };
      };
      // the limits are part of the manifest: its size is measured with them, so measure again with the limits in place
      const withLimits = (warn: number, block: number) => ({ manifest: { warn, block } });
      const size = (warn: number, block: number) => manifestBase(flag(withLimits(warn, block)).g);
      const m = size(n, n + 1000);
      expect(flag(withLimits(m, m + 1000)).manifest.overBudget, 'at warn').toBeUndefined();
      const m1 = size(m - 1, m + 1000);
      expect(m1).toBe(m); // same digits: the limits do not change the size here
      expect(flag(withLimits(m - 1, m + 1000)).manifest.overBudget).toBe(true);
      expect(flag(withLimits(m - 10, m)).manifest.noGo, 'at block').toBeUndefined();
      expect(reported).toEqual([]);
      const over = flag(withLimits(m - 10, m - 1));
      expect(over.manifest).toMatchObject({ overBudget: true, noGo: true });
      expect(over.g.overBudget).toEqual([{ kind: 'manifest', bytes: m, budget: m - 1, count: 1 }]);
      expect(reported).toHaveLength(1);
    } finally {
      setProblemReporter(previous);
    }
  });

  it('the default limits apply to chunk, package and manifest with no limits in the project', () => {
    const { g } = sizeOf(undefined, 'shop.cart.read');
    const m = JSON.parse(g.files['agent/manifest.json']);
    expect(m.limits).toEqual({ chunk: { warn: 16_000, block: 64_000 }, package: { warn: 30_000, block: 200_000 }, manifest: { warn: 64_000, block: 200_000 } });
    // a chunk of exactly 16000 bytes is not flagged, 16001 is (compact bytes, whatever the indentation of the file)
    const pad = (target: number) => {
      const make = (len: number) => {
        const m2 = base();
        m2.features[1] = { ...m2.features[1], data: { ...m2.features[1].data, description: 'd'.repeat(len) } };
        return sizeOf(undefined, 'shop.cart.read', m2);
      };
      const first = make(100).entry.bytes;
      return make(100 + target - first);
    };
    const at = pad(16_000);
    expect(at.entry.bytes).toBe(16_000);
    expect(at.entry.overBudget).toBeUndefined();
    const one = pad(16_001);
    expect(one.entry.bytes).toBe(16_001);
    expect(one.entry.overBudget).toBe(true);
    expect(one.g.overBudget).toEqual([]);
    const file = one.g.files['agent/features/shop.cart.read.json'];
    expect(Buffer.byteLength(file), 'the file is indented, larger than its compact size').toBeGreaterThan(16_001);
    const blocked = pad(64_001);
    expect(blocked.g.overBudget).toEqual([expect.objectContaining({ kind: 'feature', bytes: 64_001, budget: 64_000, count: 1 })]);
  });

  it('files stay indented; an invalid limit that governs a file makes it no-go and is shown in the manifest', () => {
    const g = generateSpec(project({ chunk: { warn: 'x' } }), base());
    const m = JSON.parse(g.files['agent/manifest.json']);
    expect(m.limitsInvalid).toEqual([expect.objectContaining({ path: 'chunk.warn' })]);
    expect(m.entries.filter((e: AgentEntry) => e.kind === 'feature').every((e: AgentEntry) => e.noGo)).toBe(true);
    expect(g.files['agent/features/shop.cart.read.json']).toContain('\n  ');
    expect(g.overBudget, 'nothing could be measured: not reported as a size').toEqual([]);
    expect(g.sizes.some((s) => s.level === 'no-go' && s.unmeasured)).toBe(true);
  });
});

describe('buildWorkPackage', () => {
  it('stays complete and unlimited: the gate is handOver', () => {
    const pkg = buildWorkPackage(project({ package: { warn: 1, block: 2 } }), fixtureModel(), { change: 'SHOP-9' });
    expect(pkg.entries[0].requirements?.added).toEqual([{ id: 'R2', text: 'A buyer gets a receipt' }]);
  });
});
