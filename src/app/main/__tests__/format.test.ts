/**
 * Format Utilities Unit Tests
 *
 * Tests for the formatting functions:
 * - formatValue(): Formats numbers with K/M suffixes
 * - formatDate(): Formats timestamps to readable dates
 */

import { describe, it, expect } from 'vitest';
import { formatValue, formatDate } from '../format';

// =============================================================================
// Tests: formatValue
// =============================================================================

describe('formatValue', () => {
  it('should format millions with M suffix', () => {
    expect(formatValue(1000000)).toBe('1.0M');
    expect(formatValue(2500000)).toBe('2.5M');
    expect(formatValue(10000000)).toBe('10.0M');
    expect(formatValue(1500000)).toBe('1.5M');
  });

  it('should format thousands with K suffix', () => {
    expect(formatValue(1000)).toBe('1.0K');
    expect(formatValue(2500)).toBe('2.5K');
    expect(formatValue(10000)).toBe('10.0K');
    expect(formatValue(999000)).toBe('999.0K');
  });

  it('should format small decimals with 3 decimal places', () => {
    expect(formatValue(0.123)).toBe('0.123');
    expect(formatValue(0.5)).toBe('0.500');
    expect(formatValue(0.001)).toBe('0.001');
    expect(formatValue(0.9999)).toBe('1.000');
  });

  it('should format regular numbers with 1 decimal place', () => {
    expect(formatValue(1)).toBe('1.0');
    expect(formatValue(42.5)).toBe('42.5');
    expect(formatValue(100)).toBe('100.0');
    expect(formatValue(999)).toBe('999.0');
  });

  it('should handle negative millions', () => {
    expect(formatValue(-1000000)).toBe('-1.0M');
    expect(formatValue(-5000000)).toBe('-5.0M');
  });

  it('should handle negative thousands', () => {
    expect(formatValue(-1000)).toBe('-1.0K');
    expect(formatValue(-50000)).toBe('-50.0K');
  });

  it('should handle negative small decimals', () => {
    expect(formatValue(-0.5)).toBe('-0.500');
    expect(formatValue(-0.123)).toBe('-0.123');
  });

  it('should handle negative regular numbers', () => {
    expect(formatValue(-42)).toBe('-42.0');
    expect(formatValue(-999)).toBe('-999.0');
  });

  it('should handle zero', () => {
    expect(formatValue(0)).toBe('0.000');
  });

  it('should handle boundary at 1000', () => {
    expect(formatValue(999)).toBe('999.0');
    expect(formatValue(1000)).toBe('1.0K');
    expect(formatValue(999.9)).toBe('999.9');
  });

  it('should handle boundary at 1000000', () => {
    expect(formatValue(999999)).toBe('1000.0K');
    expect(formatValue(1000000)).toBe('1.0M');
  });

  it('should handle very large numbers', () => {
    expect(formatValue(1000000000)).toBe('1000.0M');
    expect(formatValue(999999999999)).toBe('1000000.0M');
  });

  it('should handle very small decimals', () => {
    expect(formatValue(0.0001)).toBe('0.000');
    expect(formatValue(0.00049)).toBe('0.000');
    expect(formatValue(0.0005)).toBe('0.001');
  });
});

// =============================================================================
// Tests: formatDate
// =============================================================================

describe('formatDate', () => {
  it('preserves UTC observation dates and years across a multi-year comparison', () => {
    expect(formatDate(Date.parse('2024-09-01T00:00:00Z'))).toBe('Sep 1, 2024');
    expect(formatDate(Date.parse('2026-09-01T00:00:00Z'))).toBe('Sep 1, 2026');
  });
  it('should format timestamp to readable date', () => {
    // January 1, 2024, 00:00:00 UTC
    const ts = new Date('2024-01-01T00:00:00Z').getTime();
    const result = formatDate(ts);

    // Should contain month and day
    expect(result.includes('Jan') || result.includes('1')).toBe(true);
  });

  it('should format various dates correctly', () => {
    const dates = [
      { ts: new Date('2024-03-15T12:00:00Z').getTime(), expectMonth: 'Mar', expectDay: '15' },
      { ts: new Date('2024-07-04T12:00:00Z').getTime(), expectMonth: 'Jul', expectDay: '4' },
      { ts: new Date('2024-12-25T12:00:00Z').getTime(), expectMonth: 'Dec', expectDay: '25' },
    ];

    for (const { ts, expectMonth, expectDay } of dates) {
      const result = formatDate(ts);
      expect(result).toContain(expectMonth);
      expect(result).toContain(expectDay);
    }
  });

  it('should return string', () => {
    const result = formatDate(Date.now());
    expect(typeof result).toBe('string');
  });

  it('should handle epoch', () => {
    const result = formatDate(0);
    // January 1, 1970
    expect(result.includes('Jan') || result.includes('Dec')).toBe(true);
  });

  it('should handle current time', () => {
    const now = Date.now();
    const result = formatDate(now);
    // Should produce a non-empty string
    expect(result.length).toBeGreaterThan(0);
    expect(result.length).toBeLessThan(20);
  });

  it('should produce consistent format', () => {
    const ts = new Date('2024-06-15T12:00:00Z').getTime();
    const result1 = formatDate(ts);
    const result2 = formatDate(ts);

    expect(result1).toBe(result2);
  });

  it('should handle milliseconds', () => {
    const base = new Date('2024-06-15T12:00:00Z').getTime();
    const withMs = base + 500; // Add 500ms

    const result1 = formatDate(base);
    const result2 = formatDate(withMs);

    // Milliseconds shouldn't change the formatted date
    expect(result1).toBe(result2);
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('Edge Cases', () => {
  it('formatValue with NaN', () => {
    const result = formatValue(NaN);
    // Non-finite values return em-dash
    expect(result).toBe('\u2014');
  });

  it('formatValue with Infinity', () => {
    const result = formatValue(Infinity);
    // Non-finite values return em-dash
    expect(result).toBe('\u2014');
  });

  it('formatValue with negative Infinity', () => {
    const result = formatValue(-Infinity);
    // Non-finite values return em-dash
    expect(result).toBe('\u2014');
  });

  it('formatDate with negative timestamp', () => {
    // Before epoch
    const result = formatDate(-86400000); // One day before epoch
    // Should still produce a date string
    expect(result.length).toBeGreaterThan(0);
  });

  it('formatDate with future date', () => {
    const futureTs = new Date('2050-01-01T12:00:00Z').getTime();
    const result = formatDate(futureTs);
    expect(result).toContain('Jan');
  });
});

// =============================================================================
// Tests: Format Consistency
// =============================================================================

describe('Format Consistency', () => {
  it('formatValue endings', () => {
    // All millions should end with 'M'
    expect(formatValue(1000000).endsWith('M')).toBe(true);
    expect(formatValue(50000000).endsWith('M')).toBe(true);

    // All thousands should end with 'K'
    expect(formatValue(1000).endsWith('K')).toBe(true);
    expect(formatValue(500000).endsWith('K')).toBe(true);
  });

  it('formatValue has decimal', () => {
    // All formatted values should have a decimal point
    expect(formatValue(1000000)).toContain('.');
    expect(formatValue(1000)).toContain('.');
    expect(formatValue(100)).toContain('.');
    expect(formatValue(0.5)).toContain('.');
  });

  it('formatDate includes both month and day', () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const ts = new Date('2024-08-20T00:00:00Z').getTime();
    const result = formatDate(ts);

    const hasMonth = months.some((m) => result.includes(m));
    const hasDay = /\d+/.test(result);

    expect(hasMonth).toBe(true);
    expect(hasDay).toBe(true);
  });
});

// =============================================================================
// Tests: Real World Examples
// =============================================================================

describe('Real World Examples', () => {
  it('format crypto prices', () => {
    // BTC price ~$100,000
    expect(formatValue(100000)).toBe('100.0K');

    // ETH price ~$3,500
    expect(formatValue(3500)).toBe('3.5K');

    // Small altcoin ~$0.05
    expect(formatValue(0.05)).toBe('0.050');
  });

  it('format market caps', () => {
    // $1 trillion = 1,000,000 million
    expect(formatValue(1000000000000)).toBe('1000000.0M');

    // $10 billion
    expect(formatValue(10000000000)).toBe('10000.0M');
  });

  it('format percentages as decimals', () => {
    // 95%
    expect(formatValue(0.95)).toBe('0.950');

    // 50%
    expect(formatValue(0.5)).toBe('0.500');

    // 1%
    expect(formatValue(0.01)).toBe('0.010');
  });
});
