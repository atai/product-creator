import { defineConfig } from 'vitest/config';

/** For the child processes of specFreshness: one file, no groups */
export default defineConfig({ test: { include: ['test/helpers/*.child.ts'] } });
