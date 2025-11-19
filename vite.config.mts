import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { resolve } from 'path';

export default defineConfig({
  plugins: [
    preact(),
    viteStaticCopy({
      targets: [
        {
          src: 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm',
          dest: 'duckdb',
        },
        {
          src: 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js',
          dest: 'duckdb',
        },
        {
          src: 'node_modules/@duckdb/duckdb-wasm/dist/duckdb-eh.wasm',
          dest: 'duckdb',
        },
      ],
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        benchmarks: resolve(__dirname, 'benchmarks/index.html'),
      },
    },
  },
  server: {
    fs: {
      allow: ['..'], // Allow DuckDB wasm files from node_modules
    },
  },
  optimizeDeps: {
    exclude: ['@duckdb/duckdb-wasm'], // Don't try to optimize DuckDB wasm
  },
});
