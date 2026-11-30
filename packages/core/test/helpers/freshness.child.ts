import * as fs from 'fs';
import * as path from 'path';
import { it } from 'vitest';
import { readProject, toStorageEntities, PROJECT_FILE } from '../../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../../src/storage';
import { generateSpec } from '../../src/spec/index';
import { selectScope } from '../../src/spec/scope';

/** Run by specFreshness in a process of its own, with another LC_ALL and another project folder (spec.output.check A3) */
it('writes the generated spec of PC_CHILD_PROJECT to PC_CHILD_OUT', async () => {
  const root = process.env.PC_CHILD_PROJECT as string;
  const out = process.env.PC_CHILD_OUT as string;
  const project = readProject(root);
  if (!project) throw new Error('no project');
  await resetStorage();
  configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
  const model = (await getStorage()).modelSnapshot();
  await resetStorage();
  const jobs = [{}, ...(project.components.slice(0, 2).map((c) => ({ scope: { filter: { components: [c.slug] } } })))];
  let n = 0;
  for (const job of jobs) {
    const scope = (job as { scope?: Parameters<typeof selectScope>[2] }).scope;
    const { files } = generateSpec(project, model, scope ? { scope } : {});
    for (const [rel, content] of Object.entries(files)) {
      const file = path.join(out, `${n}`, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    n += 1;
  }
});
