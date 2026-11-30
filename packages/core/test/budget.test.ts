import * as path from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { PROJECT_FILE, readProject, toStorageEntities } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { generateSpec } from '../src/spec/index';
import { CHUNK_BUDGET_BYTES, MANIFEST_BUDGET_BYTES } from '../src/spec/agent';

/**
 * spec.bundle.generate (PRODUCTCREATOR-62): the agent spec of this repository's own catalog stays within its
 * budgets. A chunk or the manifest over the budget fails the build here, before a release.
 */
const repo = path.resolve(__dirname, '../../..');

afterAll(async () => resetStorage());

describe('agent spec of this repository within budget', () => {
  it('every chunk within 16 KB, the manifest within 64 KB', async () => {
    const project = readProject(repo);
    expect(project, 'product-creator.yml of the repository').toBeTruthy();
    if (!project) return;
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([project]), source: PROJECT_FILE }, watch: false });
    const { files, overBudget } = generateSpec(project, (await getStorage()).modelSnapshot(), { languages: [project.languages?.[0] ?? 'en'] });
    const sizes = Object.entries(files)
      .filter(([file]) => file.startsWith('agent/'))
      .map(([file, content]) => ({ file, bytes: Buffer.byteLength(content), budget: file === 'agent/manifest.json' ? MANIFEST_BUDGET_BYTES : CHUNK_BUDGET_BYTES }));
    expect(sizes.length, 'the catalog of the repository was read').toBeGreaterThan(50);
    expect(sizes.filter((s) => s.bytes > s.budget)).toEqual([]);
    expect(overBudget).toEqual([]);
  });
});
