import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import { packBoundary } from './eslint-rules/pack-boundary.mjs';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'web/dist/**',
      // Wrong on purpose: lint-boundary.spec.ts checks them.
      '**/test/fixtures/lint-boundary/**',
    ],
  },
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // A name that starts with _ is unused on purpose.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests may import any code: pack tests run against the real store and services.
    ignores: ['**/*.{spec,int-spec}.ts'],
    plugins: { local: { rules: { 'pack-boundary': packBoundary } } },
    rules: { 'local/pack-boundary': 'error' },
  },
);
