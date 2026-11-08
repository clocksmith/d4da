import { describe, expect, it } from 'vitest';
import { deriveCapturedSeries } from '../captured-series';

describe('public capture reductions', () => {
  const start = '2025-01-01', end = '2025-01-02';
  it('keeps a complete quiet Kp day at zero and rejects missing intervals', () => {
    const raw = { datetime: Array.from({ length: 8 }, (_, i) => `2025-01-01T${String(i * 3).padStart(2, '0')}:00:00Z`), Kp: Array(8).fill(0) };
    expect(deriveCapturedSeries('kp-daily-max', raw, start, end).v).toEqual([0]);
    expect(() => deriveCapturedSeries('kp-daily-max', { ...raw, Kp: raw.Kp.slice(1) }, start, end)).toThrow();
  });
  it('counts actual earthquake events and retains zero-count dates in a complete query', () => {
    const raw = { metadata: { status: 200, offset: 1, limit: 20000 }, features: [
      { id: 'a', properties: { time: Date.parse(start), mag: 4.5, type: 'earthquake' } },
      { id: 'b', properties: { time: Date.parse(start) + 1000, mag: 6, type: 'earthquake' } },
    ] };
    expect(deriveCapturedSeries('usgs-daily-count', raw, start, '2025-01-03').v).toEqual([2, 0]);
    expect(() => deriveCapturedSeries('usgs-daily-count', { ...raw, metadata: { ...raw.metadata, offset: 2 } }, start, end)).toThrow('Truncated');
    expect(() => deriveCapturedSeries('usgs-daily-count', { ...raw, features: [raw.features[0], raw.features[0]] }, start, end)).toThrow('Invalid');
  });
  it('does not conflate all-agent traffic with user pageviews or fill missing days', () => {
    const item = { timestamp: '2025010100', views: 120, agent: 'user' };
    expect(deriveCapturedSeries('wikimedia-user', { items: [item] }, start, end)).toEqual({ t: [Date.parse(start)], v: [120] });
    expect(() => deriveCapturedSeries('wikimedia-user', { items: [{ ...item, agent: 'all-agents' }] }, start, end)).toThrow();
    expect(() => deriveCapturedSeries('wikimedia-user', { items: [item] }, start, '2025-01-03')).toThrow('Missing');
  });
});
