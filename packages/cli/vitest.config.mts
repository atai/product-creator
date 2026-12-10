import { defineConfig } from 'vitest/config';

// The packed package is installed from npm into a temporary folder: slow, so long time limits
export default defineConfig({ test: { testTimeout: 180_000, hookTimeout: 240_000, fileParallelism: false } });
