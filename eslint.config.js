import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'public/**',
      'contracts/**',
      // Pinned copy of vanilla-web-starter; checked by hash (npm run verify:vanilla-starter), changed upstream.
      'src/vendor/**',
      '*.config.js',
      '*.config.mjs',
      '*.config.mts',
    ],
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    rules: {
      // TypeScript handles these
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],

      // Allow explicit any for migration
      '@typescript-eslint/no-explicit-any': 'warn',

      // Enforce no emoji (per EMOJI.md)
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/[\\u{1F300}-\\u{1F9FF}]/u]',
          message: 'Emoji are not allowed. Use Unicode symbols from EMOJI.md instead.',
        },
      ],

      // Security: no eval
      'no-eval': 'error',

      // Prefer const
      'prefer-const': 'warn',

      // No console.log in production (warn only)
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    // Relaxed rules for test files
    files: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  }
);
