import { defineConfig } from 'vitest/config';

/**
 * Two groups (PRODUCTCREATOR-58): the unit tests in parallel, then the file-watcher tests on their own — they wait
 * for file system events, which arrive late when many test files run at once. Name filters
 * (`pnpm --filter @pc/core test changes`) work across both groups.
 */
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/**/*.test.ts'], exclude: ['test/watcher.test.ts'], sequence: { groupOrder: 0 } } },
      { test: { name: 'watcher', include: ['test/watcher.test.ts'], sequence: { groupOrder: 1 } } },
    ],
  },
});
