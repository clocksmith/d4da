import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

// Emoji by default, pictographs, and the emoji presentation selector; emoji.json lists approved symbols.
const EMOJI = '/[\\p{Emoji_Presentation}\\u{1F000}-\\u{1FAFF}\\u{FE0F}]/u';
const noEmoji = (selector) => ({
  selector,
  message: 'Emoji are not allowed. Use Unicode symbols from emoji.json instead.',
});

const NO_EMOJI = [
  noEmoji(`Literal[value=${EMOJI}]`),
  noEmoji(`TemplateElement[value.raw=${EMOJI}]`),
  noEmoji(`JSXText[value=${EMOJI}]`),
];

// AGENTS.md: parameterize SQL. A statement first stored in a variable is not seen.
const BOUND_SQL = {
  selector: 'CallExpression[callee.property.name=/^(?:query|prepare|send|executeQuery)$/] > TemplateLiteral.arguments:first-child[expressions.length>0]',
  message: 'Bind values with ? instead of writing them into the SQL text.',
};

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
    // The eval rules only recognise globals they are told about.
    languageOptions: {
      globals: { window: 'readonly', globalThis: 'readonly', self: 'readonly', setTimeout: 'readonly', setInterval: 'readonly' },
    },
    rules: {
      // TypeScript handles these
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],

      // Allow explicit any for migration
      '@typescript-eslint/no-explicit-any': 'warn',

      // Enforce no emoji (per emoji.json)
      'no-restricted-syntax': [
        'error',
        ...NO_EMOJI,
        BOUND_SQL,
        // no-restricted-imports below does not see dynamic imports.
        ...['Literal[value=DUCKDB]', 'TemplateLiteral > TemplateElement:first-child[value.raw=DUCKDB]'].map((source) => ({
          selector: `ImportExpression > ${source.replace('DUCKDB', '/^@duckdb\\u002fduckdb-wasm(?![\\w-])/')}`,
          message: 'Only src/lib/db_internal.ts may load DuckDB.',
        })),
      ],

      // Security: no eval, under any of its names
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',

      // Prefer const
      'prefer-const': 'warn',

      // No console.log in production (warn only)
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    // DuckDB stays in a worker (AGENTS.md). Everything else asks src/lib/db.ts.
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: ['src/lib/db_internal.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@duckdb/duckdb-wasm', '@duckdb/duckdb-wasm/*'], message: 'Only src/lib/db_internal.ts may load DuckDB.' }] }],
    },
  },
  {
    files: ['src/lib/db_internal.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NO_EMOJI, BOUND_SQL] },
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
