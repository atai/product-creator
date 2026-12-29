import { defineConfig } from 'vitest/config';

/** For the child processes of specFreshness: one file, no groups */
export default defineConfig({
  test: {
    include: ['test/helpers/*.child.ts'],
    // Generating this repository's spec (features + changes) needs more than the default 5s.
    testTimeout: 60_000,
  },
});
