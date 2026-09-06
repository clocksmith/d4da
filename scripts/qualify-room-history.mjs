import { createServer } from 'vite';

// Load the same TypeScript/ESM owners as the application. Poolday's pinned
// package deliberately exposes ESM; a CJS transpiler cannot validate its records.
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
try { await (await server.ssrLoadModule('/scripts/qualify-room-history.ts')).qualifyHistory(); }
finally { await server.close(); }
