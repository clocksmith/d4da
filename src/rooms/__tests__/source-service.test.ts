import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomSourceMiddleware } from '../../../server/room-source';
import { SOURCE_IDS, sourceRequest } from '../source-requests';
import { digestBytes } from '../../lib/signed-record';

const servers: Server[] = [];
afterEach(async () => { for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
async function serve(fetcher: typeof fetch) {
  const handler = createRoomSourceMiddleware(fetcher);
  const server = createServer((req, res) => handler(req, res, () => { res.writeHead(404); res.end(); }));
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No server address');
  return 'http://127.0.0.1:' + address.port;
}

describe('Fixed public source service', () => {
  it('serves every configured source, binds exact bytes, and coalesces cached origin work', async () => {
    const raw = new TextEncoder().encode('{"data":"retained bytes"}');
    const upstream = vi.fn<typeof fetch>(async () => new Response(raw, { headers: { 'Content-Type': 'application/json' } }));
    const origin = await serve(upstream);
    for (const id of SOURCE_IDS) {
      const request = sourceRequest(id);
      const replies = await Promise.all([fetch(origin + request.path), fetch(origin + request.path)]);
      for (const reply of replies) {
        expect(reply.status).toBe(200);
        expect(reply.headers.get('X-D4DA-Source-URL')).toBe(request.url);
        expect(reply.headers.get('X-D4DA-Source-Hash')).toBe(await digestBytes(raw));
        expect(new Uint8Array(await reply.arrayBuffer())).toEqual(raw);
      }
    }
    expect(upstream).toHaveBeenCalledTimes(SOURCE_IDS.length);
  });
  it('rejects unknown sources, caller queries, methods, and cross-origin redirects', async () => {
    const upstream = vi.fn<typeof fetch>(async () => new Response('', { status: 302, headers: { Location: 'http://127.0.0.1/private' } }));
    const origin = await serve(upstream);
    expect((await fetch(origin + '/api/room-sources/unconfigured')).status).toBe(404);
    expect((await fetch(origin + '/api/room-sources/weather?url=http://127.0.0.1')).status).toBe(405);
    expect((await fetch(origin + '/api/room-sources/weather', { method: 'POST' })).status).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
    expect((await fetch(origin + '/api/room-sources/weather')).status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it('fails oversized and HTML responses, retains no successful cache, and retries later', async () => {
    let mode = 'oversized';
    const upstream = vi.fn<typeof fetch>(async () => new Response(mode === 'oversized' ? new Uint8Array(2_000_001) : '<html>origin failed</html>', { headers: { 'Content-Type': mode === 'oversized' ? 'application/json' : 'text/html' } }));
    const origin = await serve(upstream);
    expect((await fetch(origin + '/api/room-sources/weather')).status).toBe(502);
    mode = 'html'; expect((await fetch(origin + '/api/room-sources/weather')).status).toBe(502);
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
