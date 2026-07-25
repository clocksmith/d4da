import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface HostingHeader {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

interface HostingTarget {
  target: string;
  headers?: HostingHeader[];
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
});
