import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('bundled snapshot loader', () => {
  beforeEach(() => {
    vi.resetModules();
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
