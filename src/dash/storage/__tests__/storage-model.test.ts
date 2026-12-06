import { describe, expect, it } from 'vitest';
import { DAY_MS, readRetentionDays, retentionCutoff, summarizeStorage, usagePercent } from '../storage-model';

describe('storage retention', () => {
  it('reads a whole number of days from 1 to 365 exactly as typed', () => {
    expect(readRetentionDays('7')).toBe(7);
    expect(readRetentionDays(' 365 ')).toBe(365);
    expect(readRetentionDays('1')).toBe(1);
  });

  it('never substitutes a value: out of range, fractional, empty and exponent text are all refused', () => {
    for (const text of ['', ' ', '0', '366', '500', '-3', '7.5', '1e2', 'abc', '7 days']) {
      expect(readRetentionDays(text), JSON.stringify(text)).toBeNull();
    }
  });

  it('puts the cutoff the typed number of days before now', () => {
    const now = Date.UTC(2026, 11, 6, 12);
    expect(retentionCutoff(now, 7)).toBe(now - 7 * DAY_MS);
    expect(retentionCutoff(now, 365)).toBe(now - 365 * DAY_MS);
  });

  it('totals the estimated table sizes with the measured receipt size', () => {
    const info = summarizeStorage({ total: 3, settled: 1, unsettled: 2, totalSizeBytes: 1000 }, { networkStats: 10, peerHistory: 4, transferLog: 2 }, 5);
    expect(info.total.sizeBytes).toBe(10 * 200 + 4 * 150 + 2 * 250 + 1000);
    expect(info.networkStats.newestTimestamp).toBe(5);
    expect(usagePercent(info)).toBeCloseTo((info.total.sizeBytes / (500 * 1024 * 1024)) * 100);
  });
});
