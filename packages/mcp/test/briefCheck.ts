import { createHash } from 'node:crypto';
import type { WorkPackage } from '@pc/core/spec/work';
import { IMPLEMENTER_ROLE } from '../src/skill';

/**
 * What the implementer role tells an implementer to do with the brief (step 1), done on bytes: the same four things
 * as the shell script of the role (first line, size / entries / criteria / hash made from the text, last line).
 * The size is the number of bytes of the brief as handed over, with the line break at the end (`wc -c` of the file).
 * The text is handled as bytes (latin1), so a cut inside a letter of two bytes is a cut of one byte, as in `wc -c`.
 */
export interface BriefCheck {
  first: string;
  made: string;
  last: string;
  /** The second line equals the first, and the last line is the end line with the same code */
  ok: boolean;
  /** What differs: size, entries, criteria, hash, last (the end line) */
  differs: string[];
}

export function checkBrief(brief: Buffer | string): BriefCheck {
  const raw = (Buffer.isBuffer(brief) ? brief : Buffer.from(brief, 'utf8')).toString('latin1');
  const lines = raw.split('\n');
  const first = lines[0] ?? ''; // head -n 1
  const last = lines.filter((l) => l !== '').at(-1) ?? ''; // grep . | tail -n 1
  const code = first.replace(/.*code=/, '');
  const text = raw.replace(/\n+$/, ''); // "$(cat file)" drops the line breaks at the end: the hash is over the content
  const zero = '0'.repeat(16);
  const fix = (line: string) => (code ? line.replace(code, zero) : line);
  const zeroed = (() => {
    const all = text.split('\n');
    all[0] = fix(all[0] ?? '');
    all[all.length - 1] = fix(all[all.length - 1] ?? '');
    return all.join('\n');
  })();
  const hash = createHash('sha256').update(Buffer.from(zeroed, 'latin1')).digest('hex').slice(0, 16);
  const count = (prefix: string) => raw.split('\n').filter((l) => l.startsWith(prefix)).length;
  const made = `Brief proof: size=${raw.length} entries=${count('- entry: ')} criteria=${count('  verify: ')} code=${hash}`;
  const stated = /^Brief proof: size=(\d+) entries=(\d+) criteria=(\d+) code=(\S*)$/.exec(first);
  const madeParts = /^Brief proof: size=(\d+) entries=(\d+) criteria=(\d+) code=(\S*)$/.exec(made);
  const differs: string[] = [];
  (['size', 'entries', 'criteria', 'hash'] as const).forEach((name, i) => {
    if (!stated || !madeParts || stated[i + 1] !== madeParts[i + 1]) differs.push(name);
  });
  if (last !== `End of the brief: code=${code}`) differs.push('last');
  return { first, made, last, ok: made === first && last === `End of the brief: code=${code}`, differs };
}

/** The shell script of the role (the first code block), as the implementer would run it */
export function roleScript(): string {
  const block = /```sh\n([\s\S]+?)\n\s*```/.exec(IMPLEMENTER_ROLE)?.[1] ?? '';
  return block.split('\n').map((l) => l.replace(/^ {3}/, '')).join('\n');
}

const base = (target: { change: string } | { feature: string }, over: Partial<WorkPackage> = {}): WorkPackage => ({
  target,
  name: 'Скидки для покупателей',
  lifecycle: 'approved',
  description: 'Покупатели платят меньше.\nВторая строка.',
  tickets: ['SHOP-7'],
  update: { docs: 'docs', languages: ['en', 'ru'] },
  entries: [],
  context: { goals: [{ id: 'G1', name: 'Быстрая касса' }], objects: [], calls: [], code: [] },
  checklist: [],
  issues: [],
  bytes: 0,
  ...over,
});

/** A package with n entries and m criteria; `cyrillic` makes the texts Cyrillic; `words` makes it as large as asked */
export function makePackage(opts: { entries: number; criteria: number; cyrillic?: boolean; feature?: boolean; words?: number; warn?: boolean }): WorkPackage {
  const t = (en: string, ru: string) => (opts.cyrillic ? ru : en);
  const filler = Array.from({ length: opts.words ?? 0 }, (_, i) => t(`word${i}`, `слово${i}`)).join(' ');
  const entries: WorkPackage['entries'] = Array.from({ length: opts.entries }, (_, i) => ({
    kind: 'feature' as const,
    id: `shop.order.create${i}`,
    op: 'upsert' as const,
    name: t('Create an order', 'Создать заказ'),
    decisions: { added: [{ id: 'D1', decision: t('Before taxes', 'До налогов'), reason: filler }], changed: [], removed: [] },
  }));
  const checklist = Array.from({ length: opts.criteria }, (_, i) => ({ entry: `shop.order.create${i % Math.max(1, opts.entries)}`, id: `A${i + 1}`, text: t(`The total is lowered ${i}`, `Итог снижен ${i}`), verify: `pnpm test discounts${i}` }));
  const pkg = base(opts.feature ? { feature: 'shop.order.create0' } : { change: 'SHOP-7' }, { entries, checklist });
  if (opts.warn) {
    pkg.size = { verdict: 'warn', bytes: 9000, criteria: opts.criteria, parts: [{ part: 'entry', limit: 'feature', what: 'feature shop.order.create0', size: 9635, unit: 'bytes', warn: 8000, block: 40000, level: 'warn', advice: 'Split feature shop.order.create0 into smaller entries' }] };
  }
  return pkg;
}
