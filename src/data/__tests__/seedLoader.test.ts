import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSeedFile } from '../seedLoader';
import { buildDataSources } from '../source-registry';
import { getBootstrapFeeds } from '../bootstrap';

describe('bundled snapshot loader', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('admits the shipped captured data under the actual catalog IDs', () => {
    const seed = parseSeedFile(JSON.parse(readFileSync(new URL('../../../public/data/seed.json', import.meta.url), 'utf8')));
    const ids = new Set(buildDataSources(getBootstrapFeeds()).map(source => source.id));
    expect(seed?.series.length).toBeGreaterThan(1);
    expect(seed?.series.every(entry => ids.has(entry.id))).toBe(true);
  });

  it.each([
    { t: [1, 2], v: [10] },
    { t: [2, 1], v: [10, 20] },
    { t: [1, 1], v: [10, 20] },
    { t: [1, 2], v: [10, null] },
    { t: [], v: [] },
  ])('rejects malformed snapshot arrays: %j', entry => {
    expect(parseSeedFile({ version: 1, generated: '2026-01-01', series: [{ id: 'bad', ...entry }] })).toBeNull();
  });

  it('caches the read while keeping availability specific to each source', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      version: 1, generated: '2026-01-01', series: [{ id: 'ready', t: [1], v: [10] }],
    }))));
    const { getBundledSnapshots, getBundledSnapshot } = await import('../seedLoader');
    const [all, missing] = await Promise.all([getBundledSnapshots(), getBundledSnapshot('absent')]);
    expect(all.map(entry => entry.id)).toEqual(['ready']);
    expect(missing).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reads a snapshot without requiring a database write', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      version: 1,
      generated: '2026-01-01T00:00:00.000Z',
      series: [{ id: 'example', t: [1, 2], v: [10, 20] }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const { getBundledSnapshot } = await import('../seedLoader');
    const snapshot = await getBundledSnapshot('example');

    expect(snapshot).toEqual({ id: 'example', t: [1, 2], v: [10, 20] });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
