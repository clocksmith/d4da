import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  test: {
    include: ['src/**/__tests__/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    environment: 'node',
    globals: false,
    testTimeout: 10000,
  },
});
