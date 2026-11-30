import * as fs from 'fs';
import * as path from 'path';

/** Files of test/fixtures/baseline (made by the generator before PRODUCTCREATOR-19 and -38, with LC_ALL=en_US.UTF-8) */
export function readBaseline(): Record<string, string> {
  const dir = path.join(__dirname, 'baseline');
  const out: Record<string, string> = {};
  const walk = (sub: string) => {
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else out[rel] = fs.readFileSync(path.join(dir, rel), 'utf8');
    }
  };
  walk('');
  return out;
}
