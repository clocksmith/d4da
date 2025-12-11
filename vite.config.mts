import { defineConfig, Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { resolve } from 'path';

// Dev server rewrites for clean URLs (mirrors firebase.json in production)
function devRewrites(): Plugin {
  return {
    name: 'dev-rewrites',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const rewrites: Record<string, string> = {
          '/': '/apps/main/index.html',
          '/dash': '/apps/dash/index.html',
          '/dash/': '/apps/dash/index.html',
          '/bench': '/apps/bench/index.html',
          '/bench/': '/apps/bench/index.html',
          '/d4da': '/apps/d4da/index.html',
          '/d4da/': '/apps/d4da/index.html',
        };
        if (req.url && rewrites[req.url]) {
          req.url = rewrites[req.url];
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    devRewrites(),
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
        main: resolve(__dirname, 'apps/main/index.html'),
        dash: resolve(__dirname, 'apps/dash/index.html'),
        bench: resolve(__dirname, 'apps/bench/index.html'),
        d4da: resolve(__dirname, 'apps/d4da/index.html'),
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
