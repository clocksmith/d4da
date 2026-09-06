import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { SOURCE_IDS, SOURCE_POLL_MS, sourceRequest } from '../src/rooms/source-requests.ts';
export { EIA_SOURCE_PATH } from '../src/rooms/source-requests.ts';

type Acquired = { bytes: Uint8Array; fetchedAt: string; hash: string; url: string; through: string | null; contentType: string };

/** One bounded cache per compiled source; callers cannot choose an origin or query. */
export function createRoomSourceMiddleware(fetcher: typeof fetch = fetch) {
  const cached = new Map<string, Acquired>();
  const pending = new Map<string, Promise<Acquired>>();
  async function acquire(id: string): Promise<Acquired> {
    const prior = cached.get(id);
    if (prior && Date.now() - Date.parse(prior.fetchedAt) < SOURCE_POLL_MS) return prior;
    const active = pending.get(id); if (active) return active;
    const job = (async () => {
      const startedAt = Date.now();
      const request = sourceRequest(id, startedAt);
      const signal = AbortSignal.timeout(15000);
      let url = request.url;
      let response = await fetcher(url, { signal, redirect: 'manual', headers: { 'User-Agent': 'D4DA/1.0 (https://data.d4da.com)' } });
      for (let hop = 0; [301, 302, 303, 307, 308].includes(response.status); hop++) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (hop >= 2 || !location) throw new Error('Source redirect rejected');
        const next = new URL(location, url), original = new URL(request.url);
        // EIA's signed redirect stays on its origin. Other providers may only
        // redirect within the exact configured resource, never to another host.
        if (next.origin !== original.origin || next.username || next.password ||
            (id === 'eia' ? !['/ngs/wngsr.json', '/secure/ngs/wngsr.json'].includes(next.pathname) : next.pathname !== original.pathname)) throw new Error('Source redirect left the permitted resource');
        url = next.href;
        response = await fetcher(url, { signal, redirect: 'manual' });
      }
      if (!response.ok || !response.body || Number(response.headers.get('content-length')) > request.maxBytes) {
        await response.body?.cancel(); throw new Error('Source response rejected: HTTP ' + response.status);
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!/(?:json|csv|text\/plain)/i.test(contentType)) { await response.body.cancel(); throw new Error('Unexpected source content type'); }
      const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
      try {
        for (;;) {
          const item = await reader.read(); if (item.done) break;
          size += item.value.length;
          if (size > request.maxBytes) throw new Error('Source response exceeds byte limit');
          chunks.push(item.value);
        }
      } finally { await reader.cancel(); }
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const acquired = { bytes, fetchedAt: new Date(startedAt).toISOString(), hash: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
        url: request.url, through: request.through, contentType };
      cached.set(id, acquired); return acquired;
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
  }
  return function roomSourceMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const pathname = req.url?.split('?')[0];
    if (!pathname?.startsWith('/api/room-sources/')) { next(); return; }
    const id = SOURCE_IDS.find(id => sourceRequest(id).path === pathname);
    if (!id) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Unknown public source' })); return; }
    if (req.method !== 'GET' || req.url !== pathname) { res.writeHead(405, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Only the fixed GET source request is supported' })); return; }
    void acquire(id).then(source => {
      res.writeHead(200, { 'Content-Type': source.contentType, 'Content-Length': source.bytes.length,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-D4DA-Source-URL': source.url, 'X-D4DA-Source-Fetched-At': source.fetchedAt,
        'X-D4DA-Source-Hash': source.hash, ...(source.through ? { 'X-D4DA-Source-Through': source.through } : {}) });
      res.end(source.bytes);
    }).catch(error => {
      res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Source acquisition failed', reason: String(error).slice(0, 500) }));
    });
  };
}
export const roomSourceMiddleware = createRoomSourceMiddleware();
