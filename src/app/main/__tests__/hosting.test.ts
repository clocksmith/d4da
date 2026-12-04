import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface HostingHeader {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

interface HostingTarget {
  target: string;
  headers?: HostingHeader[];
  rewrites?: Array<{
    source?: string;
    regex?: string;
    run?: { serviceId: string; region: string; pinTag: boolean };
    destination?: string;
  }>;
}

const firebase = JSON.parse(
  readFileSync(new URL('../../../../firebase.json', import.meta.url), 'utf8'),
) as { hosting: HostingTarget[] };

const cacheControlFor = (target: HostingTarget, source: string): string | undefined =>
  target.headers
    ?.find((entry) => entry.source === source)
    ?.headers.find((header) => header.key === 'Cache-Control')
    ?.value;

describe('app hosting cache contract', () => {
  const app = firebase.hosting.find((entry) => entry.target === 'app');
  const globalHeaders = app?.headers?.find((entry) => entry.source === '**')?.headers ?? [];

  it('revalidates the rewritten root document while caching hashed assets immutably', () => {
    expect(app).toBeDefined();
    expect(cacheControlFor(app!, '/')).toBe('no-cache');
    expect(cacheControlFor(app!, '/assets/**')).toBe(
      'public, max-age=31536000, immutable',
    );
  });

  it('permits the configured Firebase Analytics loader without relaxing other script origins', () => {
    const policy = globalHeaders.find((header) => header.key === 'Content-Security-Policy')?.value;
    expect(policy).toContain(
      "script-src 'self' 'wasm-unsafe-eval' https://www.gstatic.com https://www.googletagmanager.com",
    );
    expect(policy).toContain("object-src 'none'");
  });

  it('pins the exact room API paths once before the application fallback', () => {
    const rewrites = app?.rewrites ?? [];
    const room = rewrites.filter(rule => rule.run?.serviceId === 'd4da-room-source');
    // The CLI tags each rewrite concurrently; duplicate service entries race
    // on the same Cloud Run resource version during a fresh revision deploy.
    expect(room).toHaveLength(1);
    expect(room[0].run).toEqual({ serviceId: 'd4da-room-source', region: 'us-central1', pinTag: true });
    expect(room[0].regex).toBe('^/api/(room-network|room-sources/(eia-storage|fed-rate|wti|eur-usd|weather|ai-attention|bitcoin-attention)|release-receipts(/public-key|/[0-9a-f]{16})?|vintages/eia-natgas(/capture)?)$');
    const pattern = new RegExp(room[0].regex!);
    for (const route of [
      '/api/room-network',
      '/api/release-receipts',
      '/api/release-receipts/public-key',
      '/api/release-receipts/0123456789abcdef',
      '/api/vintages/eia-natgas',
      '/api/vintages/eia-natgas/capture',
      ...['eia-storage', 'fed-rate', 'wti', 'eur-usd', 'weather', 'ai-attention', 'bitcoin-attention'].map(id => '/api/room-sources/' + id),
    ]) expect(pattern.test(route)).toBe(true);
    for (const route of [
      '/api/other',
      '/api/room-network/extra',
      '/api/room-sources/eia-storage-extra',
      '/prefix/api/room-network',
      '/api/release-receipts/',
      '/api/release-receipts/xyz',
      '/api/vintages/other',
    ]) {
      expect(pattern.test(route)).toBe(false);
    }
    expect(rewrites.indexOf(room[0])).toBeLessThan(rewrites.findIndex(rule => rule.source === '**'));
  });
});
