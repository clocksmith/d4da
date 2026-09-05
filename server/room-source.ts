import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';

export const EIA_SOURCE_PATH = '/api/room-sources/eia-storage';
const SOURCE = 'https://ir.eia.gov/ngs/wngsr.json';
const MAX_BYTES = 100_000;
let cached: { bytes: Uint8Array; fetchedAt: string; hash: string } | undefined;
let pending: Promise<NonNullable<typeof cached>> | undefined;

async function acquire() {
  if (cached && Date.now() - Date.parse(cached.fetchedAt) < 60000) return cached;
  if (pending) return pending;
  pending = (async () => {
    const signal = AbortSignal.timeout(15000);
    let url = SOURCE;
    let response = await fetch(url, { signal, redirect: 'manual' });
    for (let hop = 0; [301, 302, 303, 307, 308].includes(response.status); hop++) {
      if (hop >= 2) throw new Error('EIA redirect limit exceeded');
      const location = response.headers.get('location');
      if (!location) throw new Error('EIA redirect has no location');
      const next = new URL(location, url);
      // EIA redirects this public report to a signed CloudFront URL on its
      // own origin. Never follow redirects to another host or resource.
      if (next.origin !== 'https://ir.eia.gov' || next.username || next.password ||
          !['/ngs/wngsr.json', '/secure/ngs/wngsr.json'].includes(next.pathname)) throw new Error('EIA redirect left the permitted source');
      await response.body?.cancel();
      url = next.href; response = await fetch(url, { signal, redirect: 'manual' });
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('EIA response rejected');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      for (;;) {
        const item = await reader.read(); if (item.done) break;
        size += item.value.length;
        if (size > MAX_BYTES) throw new Error('EIA response exceeds byte limit');
        chunks.push(item.value);
      }
    } finally { await reader.cancel(); }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    cached = { bytes, fetchedAt: new Date().toISOString(), hash: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
    return cached;
  })();
  try { return await pending; } finally { pending = undefined; }
}

/** Fixed public source with bounded publisher redirects; no supplied URLs or credentials. */
export function roomSourceMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (req.url?.split('?')[0] !== EIA_SOURCE_PATH) { next(); return; }
  if (req.method !== 'GET' || req.url !== EIA_SOURCE_PATH) { res.writeHead(405); res.end(); return; }
  void acquire().then(source => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': source.bytes.length,
      'Cache-Control': 'no-store', 'X-D4DA-Source-URL': SOURCE, 'X-D4DA-Source-Fetched-At': source.fetchedAt,
      'X-D4DA-Source-Hash': source.hash });
    res.end(source.bytes);
  }).catch(error => {
    res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'EIA source acquisition failed', reason: String(error) }));
  });
}
