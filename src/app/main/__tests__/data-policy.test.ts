import { describe, expect, it } from 'vitest';
import { shouldPersistFetchedSeries } from '../data-policy';

describe('series persistence policy', () => {
  it('keeps bundled snapshots outside the archive cache', () => {
    expect(shouldPersistFetchedSeries('demo')).toBe(false);
  });

  it.each(['api', 'p2p', 'cache'] as const)('allows %s data in the archive cache', (route) => {
    expect(shouldPersistFetchedSeries(route)).toBe(true);
  });
});
