import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

const packImportPatterns = [
  {
    regex: String.raw`(^|/)(\.{1,2}/)*core/(?!sdk(?:/|$))`,
    message:
      'Packs may import from the platform only through api/src/core/sdk.',
  },
  {
    regex: String.raw`(^|/)(\.{1,2}/)*agents/[^./]`,
    message: 'Packs must not import from another pack.',
  },
];

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'web/dist/**',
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
    // Plain scripts that the tests start with node.
    files: ['**/test/**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: [
      'api/src/agents/**/*.{ts,tsx}',
      'api/test/fixtures/lint-boundary/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: packImportPatterns }],
    },
  },
  {
    files: ['api/src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`(^|/)(\.{1,2}/)*agents/`,
              message: 'Core code must not import agent packs.',
            },
          ],
        },
      ],
    },
  },
);