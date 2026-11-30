import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { IMPLEMENTER_ROLE, implementBrief, REPORT_FORM, sealBrief } from '../src/skill';
import { checkBrief, makePackage, roleScript } from './briefCheck';

const project = { slug: 'shop', name: 'Shop' };
const briefOf = (opts: Parameters<typeof makePackage>[0]) => implementBrief(makePackage(opts), project);

const small = briefOf({ entries: 2, criteria: 3 });
const smallRu = briefOf({ entries: 1, criteria: 2, cyrillic: true, words: 20 });
const feature = briefOf({ entries: 1, criteria: 2, feature: true });
const warned = briefOf({ entries: 1, criteria: 2, warn: true, cyrillic: true });
const large = briefOf({ entries: 3, criteria: 12, cyrillic: true, words: 6000 });

describe('the proof of the brief (PRODUCTCREATOR-19-skill, mcp.skill.serve R11, A11)', () => {
  it('states the size in UTF-8 bytes, the counts and a code, and ends with the same code', () => {
    for (const brief of [small, smallRu, feature, warned, large]) {
      const lines = brief.split('\n');
      const m = /^Brief proof: size=(\d+) entries=(\d+) criteria=(\d+) code=([0-9a-f]{16})$/.exec(lines[0] ?? '');
      expect(m, lines[0]).not.toBeNull();
      expect(lines[lines.length - 1]).toBe('');
      expect(lines[lines.length - 2]).toBe(`End of the brief: code=${m?.[4]}`);
      // the size covers the whole text from the first character to the end of the last line, in bytes
      expect(Number(m?.[1])).toBe(Buffer.byteLength(brief.replace(/\n+$/, ''), 'utf8'));
      expect(checkBrief(brief)).toMatchObject({ ok: true, differs: [] });
    }
    // Cyrillic is two bytes a letter: the size is not the number of characters
    const text = smallRu.replace(/\n+$/, '');
    expect(Buffer.byteLength(text)).toBeGreaterThan(text.length);
    expect(Number(/size=(\d+)/.exec(smallRu)?.[1])).toBe(Buffer.byteLength(text));
    // counts: the stated numbers are those of the package
    expect(small.split('\n')[0]).toMatch(/entries=2 criteria=3 code=/);
    expect(feature.split('\n').filter((l) => l.startsWith('- entry: '))).toEqual(['- entry: feature shop.order.create0 (upsert)']);
    expect(feature.split('\n').filter((l) => l.startsWith('  verify: '))).toHaveLength(2);
    // the target is a change or a feature; a warn package carries its report
    expect(small).toContain('implement the change SHOP-7');
    expect(feature).toContain('implement the feature shop.order.create0');
    expect(warned).toContain('"size":{"verdict":"warn"');
  });

  it('is the same for the same package and a different one for any change of it, of the role or of the report form', () => {
    expect(briefOf({ entries: 2, criteria: 3 })).toBe(small);
    const code = (b: string) => /code=(\S+)/.exec(b)?.[1];
    const other = new Set([small, briefOf({ entries: 2, criteria: 4 }), briefOf({ entries: 3, criteria: 3 }), briefOf({ entries: 2, criteria: 3, cyrillic: true }), briefOf({ entries: 2, criteria: 3, words: 1 })].map(code));
    expect(other.size).toBe(5);
    // the same length, one letter changed in each part: the size is the same, the code is not
    const change = (text: string, from: string, to: string) => {
      expect(from.length).toBe(to.length);
      expect(text.split(from).length, from).toBeGreaterThan(1);
      return text.replace(from, to);
    };
    const bodyOf = (b: string) => b.split('\n').slice(2, -3).join('\n'); // between the proof lines
    const rebuilt = (b: string) => sealBrief(bodyOf(b), 2, 3);
    expect(rebuilt(small)).toBe(small);
    for (const [part, from, to] of [
      ['the role', 'Never change the plan', 'Never charge the plan'],
      ['the report form', 'Gaps of the plan', 'Gaps of the plam'],
    ] as const) expect(rebuilt(change(small, from, to)), part).not.toBe(small);
    expect(rebuilt(small.replace('Tickets: SHOP-7', 'Tickets: SHOP-8'))).not.toBe(small);
    expect(rebuilt(small.replace('"id":"A1"', '"id":"A9"'))).not.toBe(small);
    expect(rebuilt(small.replace('D1', 'D2'))).not.toBe(small);
    // the code is the hash of the text, not of the body alone: changing the stated counts changes it
    expect(sealBrief(bodyOf(small), 3, 3)).not.toBe(small);
    expect(code(sealBrief(bodyOf(small), 2, 3))).toBe(code(small));
    // text of a brief cannot hold a second code that would be taken for the proof
    expect(sealBrief('x', 0, 0).split('\n')).toHaveLength(6);
    expect(IMPLEMENTER_ROLE).toContain('Brief proof:');
    expect(REPORT_FORM).toContain('Brief proof:');
  });

  it('a change of the brief of the same size is found by the code (the role, the report form, the package, the checklist, the first line)', () => {
    const swaps: [string, string, string][] = [
      ['the role', 'Never change the plan', 'Never charge the plan'],
      ['the report form', '**Gaps of the plan**', '**Gaps of the plam**'],
      ['the package', '"id":"A1"', '"id":"A7"'],
      ['the checklist', 'The total is lowered 0', 'The total is lowered 1'],
      ['the description', 'Покупатели', 'Покупатеаи'],
      ['the verify of the package', 'pnpm test discounts0', 'pnpm test discounts9'],
    ];
    for (const [part, from, to] of swaps) {
      const cut = small.includes(from) ? small.replace(from, to) : smallRu.replace(from, to);
      const base = small.includes(from) ? small : smallRu;
      expect(cut, part).not.toBe(base);
      expect(Buffer.byteLength(cut), part).toBe(Buffer.byteLength(base));
      expect(checkBrief(cut).differs, part).toEqual(['hash']);
    }
    // the stated counts changed (same length): the count and the hash differ
    expect(checkBrief(small.replace('entries=2', 'entries=3')).differs).toEqual(expect.arrayContaining(['entries', 'hash']));
    expect(checkBrief(small.replace('criteria=3', 'criteria=4')).differs).toEqual(expect.arrayContaining(['criteria', 'hash']));
    // the code of the end line is another one
    const lines = small.split('\n');
    lines[lines.length - 2] = 'End of the brief: code=0123456789abcdef';
    expect(checkBrief(lines.join('\n')).differs).toContain('last');
    // a wrong size
    expect(checkBrief(small.replace(/size=\d+/, 'size=1')).differs).toEqual(expect.arrayContaining(['size', 'hash']));
    // size counted in characters, not bytes, is a wrong size for a Cyrillic brief
    const chars = smallRu.replace(/\n+$/, '').length;
    expect(checkBrief(smallRu.replace(/size=\d+/, `size=${chars}`)).differs).toContain('size');
  });

  it('a brief cut at EVERY byte is found; only the line break at the very end can be missing (the content is whole then)', () => {
    for (const [name, brief] of [['small', small], ['cyrillic', smallRu], ['feature', feature], ['warn', warned]] as const) {
      const bytes = Buffer.from(brief, 'utf8');
      expect(brief.endsWith('\n'), name).toBe(true);
      for (let keep = 0; keep <= bytes.length; keep++) {
        const got = checkBrief(bytes.subarray(0, keep));
        // keep = length - 1: only the final line break is lost: all of the content arrived
        expect(got.ok, `${name} cut to ${keep} of ${bytes.length}`).toBe(keep >= bytes.length - 1);
      }
      // more line breaks at the end do not matter either
      expect(checkBrief(`${brief}\n\n`).ok).toBe(true);
    }
  });

  it('a large Cyrillic brief is cut at the start, the end (the last 300 bytes, every one) and many places in between', () => {
    const bytes = Buffer.from(large, 'utf8');
    expect(bytes.length).toBeGreaterThan(60_000);
    const places = new Set<number>();
    for (let k = 0; k < 400; k++) places.add(k);
    for (let k = 0; k <= 300; k++) places.add(bytes.length - k);
    for (let k = 0; k < bytes.length; k += 199) places.add(k); // a stride that meets every kind of byte
    for (const keep of places) expect(checkBrief(bytes.subarray(0, keep)).ok, `cut to ${keep} of ${bytes.length}`).toBe(keep >= bytes.length - 1);
    // characters, not bytes: cut at a character (the cut text is valid UTF-8)
    for (let c = 0; c < large.length; c += 997) expect(checkBrief(large.slice(0, c)).ok).toBe(false);
    expect(checkBrief(large).ok).toBe(true);
  });

  it('text lost from the middle (the beginning and the last line are whole) is found by the size', () => {
    for (const brief of [small, smallRu, warned, large]) {
      const bytes = Buffer.from(brief, 'utf8');
      const size = Number(/size=(\d+)/.exec(brief)?.[1]);
      let tried = 0;
      for (const at of [120, 200, 777, Math.floor(bytes.length / 2), bytes.length - 400, bytes.length - 90]) {
        for (const lost of [1, 2, 3, 40, 500, 5000]) {
          if (at + lost >= bytes.length - 80 || at < 100) continue;
          const cut = Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + lost)]);
          const got = checkBrief(cut);
          // the first line and the last line are intact, and the cut text is shorter than it says
          expect(got.first).toBe(brief.split('\n')[0]);
          expect(got.last).toBe(brief.split('\n').at(-2));
          expect(got.differs, `lost ${lost} bytes at ${at}`).toContain('size');
          expect(got.differs).toContain('hash');
          expect(got.ok).toBe(false);
          expect(cut.length - 1).toBeLessThan(size);
          tried++;
        }
      }
      expect(tried).toBeGreaterThan(8);
    }
    // a whole line of the list of entries or criteria lost from the middle: also the counts differ
    const lost = small.split('\n').filter((l) => l !== '- entry: feature shop.order.create1 (upsert)').join('\n');
    expect(checkBrief(lost).differs).toEqual(expect.arrayContaining(['size', 'entries', 'hash']));
    const noVerify = small.replace('  verify: `pnpm test discounts2`\n', '');
    expect(checkBrief(noVerify).differs).toEqual(expect.arrayContaining(['size', 'criteria', 'hash']));
  });

  it('only the first part is not enough: the code at the top does not make the rest of the check pass', () => {
    const lines = small.split('\n');
    const top = lines.slice(0, 12).join('\n');
    expect(checkBrief(top).ok).toBe(false);
    // even an agent that adds an end line with the code from the top: the size, the counts and the hash show the cut
    const code = /code=(\S+)/.exec(lines[0] ?? '')?.[1];
    const faked = `${top}\n\nEnd of the brief: code=${code}\n`;
    const got = checkBrief(faked);
    expect(got.ok).toBe(false);
    expect(got.differs).toEqual(expect.arrayContaining(['size', 'entries', 'criteria', 'hash']));
    expect(got.differs).not.toContain('last'); // the end line alone would pass: it is the rest that shows the cut
  });

  const haveShell = process.platform !== 'win32';
  const hashTool = (() => {
    for (const tool of ['shasum -a 256', 'sha256sum']) {
      try {
        execFileSync('sh', ['-c', `echo x | ${tool}`], { stdio: 'ignore', timeout: 10_000 });
        return tool;
      } catch { /* try the next */ }
    }
    return undefined;
  })();

  it.skipIf(!haveShell || !hashTool)('the script of the role, run for real, passes a whole brief and shows each kind of cut', () => {
    const script = roleScript().replace('shasum -a 256', hashTool ?? 'shasum -a 256');
    expect(script).toContain('wc -c');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-brief-'));
    try {
      const run = (content: Buffer) => {
        fs.writeFileSync(path.join(dir, 'brief.md'), content);
        let out: string;
        try {
          out = execFileSync('sh', ['-c', script], { cwd: dir, timeout: 20_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        } catch {
          return { first: '', made: 'a command failed', last: '', ok: false }; // the role says: a failing command is a stop
        }
        const [first, made, last] = out.trimEnd().split('\n');
        return { first, made, last, ok: first === made && last === `End of the brief: code=${/code=(\S+)/.exec(first ?? '')?.[1]}` };
      };
      for (const brief of [small, smallRu, feature, warned]) {
        const bytes = Buffer.from(brief, 'utf8');
        const whole = run(bytes);
        expect(whole.ok).toBe(true);
        expect(whole.made).toBe(checkBrief(bytes).made); // the function of the test does what the script does
        expect(run(bytes.subarray(0, bytes.length - 1)).ok).toBe(true); // the final line break only
        expect(run(bytes.subarray(0, bytes.length - 2)).ok).toBe(false);
        expect(run(bytes.subarray(0, Math.floor(bytes.length / 2))).ok).toBe(false);
        expect(run(bytes.subarray(0, 200)).ok).toBe(false);
        expect(run(Buffer.concat([bytes.subarray(0, 900), bytes.subarray(1400)])).ok).toBe(false); // lost in the middle
        expect(run(Buffer.from('')).ok).toBe(false);
        // a cut inside a Cyrillic letter (one byte of two)
        const at = bytes.indexOf(Buffer.from('к'), 100);
        if (at > 0) expect(run(bytes.subarray(0, at + 1)).ok).toBe(false);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
