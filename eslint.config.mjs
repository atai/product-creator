// ESLint for the desktop app, core and mcp packages
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/out/**', '**/dist/**', 'docs/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/desktop/**/*.{ts,tsx}', 'packages/core/**/*.ts', 'packages/mcp/**/*.ts', 'packages/cli/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // The MCP package reads the catalog only through the HTTP API of the app (PRODUCTCREATOR-66, mcp.links.review R3)
    files: ['packages/mcp/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@pc/core/storage', '@pc/core/storage/*', '@pc/core/catalog/save', '@pc/core/catalog/migrate', '@pc/core/change/write', '@pc/core/repository', '@pc/core/repository/*', '@pc/core/sync', '@pc/core/sync/*', '**/core/src/storage', '**/core/src/catalog/save', '**/core/src/catalog/migrate', '**/core/src/change/write', '**/core/src/repository/**', '**/core/src/sync/**'],
              message: 'The MCP package reads and writes the catalog only through the HTTP API of the app (host.api).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // New in eslint-plugin-react-hooks 7 (came with the eslint 10 upgrade): they fire on the
      // established renderer data-loading pattern at ~20 sites. Downgraded to warnings for the
      // upgrade; the honest fixes (derived state / component hoisting) are separate work.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: { globals: { ...globals.node } },
  }
);
