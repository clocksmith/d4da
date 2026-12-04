import { defineConfig, Plugin, type ViteDevServer, type PreviewServer } from 'vite';
import preact from '@preact/preset-vite';
import { resolve } from 'path';
import { roomSourceMiddleware } from './server/room-source';
import { createRoomNetworkHandler } from './server/room-network.mjs';
import { createReleaseReceiptHandler } from './server/release-receipts.mjs';
import { createReleaseStore } from './server/release-store.mjs';
import { createReleaseVintageHandler } from './server/release-vintages.mjs';
import hostingConfig from './firebase.json';
import { readFileSync } from 'node:fs';

// Dev server rewrites for clean URLs (mirrors firebase.json in production)
function devRewrites(): Plugin {
  const configure = (server: ViteDevServer | PreviewServer) => {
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
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (rewrites[url.pathname]) {
          req.url = rewrites[url.pathname] + url.search;
        }
        next();
      });
  };
  return { name: 'app-rewrites', configureServer: configure, configurePreviewServer: configure };
}

const releaseStore = createReleaseStore();
const receiptHandler = createReleaseReceiptHandler({ store: releaseStore });
const vintageHandler = createReleaseVintageHandler({ store: releaseStore });

export default defineConfig({
  preview: { https: process.env.D4DA_PREVIEW_TLS_CERT && process.env.D4DA_PREVIEW_TLS_KEY ? {
    cert: readFileSync(process.env.D4DA_PREVIEW_TLS_CERT), key: readFileSync(process.env.D4DA_PREVIEW_TLS_KEY),
  } : undefined, headers: Object.fromEntries((hostingConfig.hosting.find(target => target.target === 'app')?.headers ?? [])
    .filter(rule => rule.source === '**').flatMap(rule => rule.headers.map(header => [header.key, header.value]))) },
  worker: { format: 'es' },
  plugins: [
    { name: 'release-receipts', configureServer: server => { server.middlewares.use(receiptHandler); },
      configurePreviewServer: server => { server.middlewares.use(receiptHandler); } },
    { name: 'release-vintages', configureServer: server => { server.middlewares.use(vintageHandler); },
      configurePreviewServer: server => { server.middlewares.use(vintageHandler); } },
    { name: 'room-network', configureServer: server => { server.middlewares.use(createRoomNetworkHandler()); },
      configurePreviewServer: server => { server.middlewares.use(createRoomNetworkHandler()); } },
    { name: 'room-public-source', configureServer: server => { server.middlewares.use(roomSourceMiddleware); },
      configurePreviewServer: server => { server.middlewares.use(roomSourceMiddleware); } },
    devRewrites(),
    preact(),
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
    include: ['doppler-gpu', 'doppler-gpu/pack'],
    exclude: ['@duckdb/duckdb-wasm'], // Don't try to optimize DuckDB wasm
  },
});
