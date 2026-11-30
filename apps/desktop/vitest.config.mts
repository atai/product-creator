import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';

// Renderer modules (the page table, the screen state) are tested with the aliases of electron.vite.config.ts
const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer/src'),
      'next/navigation': resolve(__dirname, 'src/renderer/src/shims/navigation.ts'),
      'next/link': resolve(__dirname, 'src/renderer/src/shims/link.tsx'),
    },
  },
});
