/**
 * Format Utilities Unit Tests
 *
 * Tests for the formatting functions:
 * - formatValue(): Formats numbers with K/M suffixes
 * - formatDate(): Formats timestamps to readable dates
 */

import { formatValue, formatDate } from '../format';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, duration: performance.now() - start });
  } catch (error) {
    results.push({
      name,
      passed: false,
      error: error instanceof Error ? error.message : String(error),
      duration: performance.now() - start,
    });
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

// =============================================================================
// Tests: formatValue
// =============================================================================

await test('formatValue: should format millions with M suffix', () => {
  assertEqual(formatValue(1000000), '1.0M', '1 million');
  assertEqual(formatValue(2500000), '2.5M', '2.5 million');
  assertEqual(formatValue(10000000), '10.0M', '10 million');
  assertEqual(formatValue(1500000), '1.5M', '1.5 million');
});

await test('formatValue: should format thousands with K suffix', () => {
  assertEqual(formatValue(1000), '1.0K', '1 thousand');
  assertEqual(formatValue(2500), '2.5K', '2.5 thousand');
  assertEqual(formatValue(10000), '10.0K', '10 thousand');
  assertEqual(formatValue(999000), '999.0K', '999 thousand');
});

await test('formatValue: should format small decimals with 3 decimal places', () => {
  assertEqual(formatValue(0.123), '0.123', '0.123');
  assertEqual(formatValue(0.5), '0.500', '0.5');
  assertEqual(formatValue(0.001), '0.001', '0.001');
  assertEqual(formatValue(0.9999), '1.000', '0.9999 rounds to 1.000');
});

await test('formatValue: should format regular numbers with 1 decimal place', () => {
  assertEqual(formatValue(1), '1.0', '1');
  assertEqual(formatValue(42.5), '42.5', '42.5');
  assertEqual(formatValue(100), '100.0', '100');
  assertEqual(formatValue(999), '999.0', '999');
});

await test('formatValue: should handle negative millions', () => {
  assertEqual(formatValue(-1000000), '-1.0M', '-1 million');
  assertEqual(formatValue(-5000000), '-5.0M', '-5 million');
});

await test('formatValue: should handle negative thousands', () => {
  assertEqual(formatValue(-1000), '-1.0K', '-1 thousand');
  assertEqual(formatValue(-50000), '-50.0K', '-50 thousand');
});

await test('formatValue: should handle negative small decimals', () => {
  assertEqual(formatValue(-0.5), '-0.500', '-0.5');
  assertEqual(formatValue(-0.123), '-0.123', '-0.123');
});

await test('formatValue: should handle negative regular numbers', () => {
  assertEqual(formatValue(-42), '-42.0', '-42');
  assertEqual(formatValue(-999), '-999.0', '-999');
});

await test('formatValue: should handle zero', () => {
  assertEqual(formatValue(0), '0.000', '0 (treated as small decimal)');
});

await test('formatValue: should handle boundary at 1000', () => {
  assertEqual(formatValue(999), '999.0', '999 is regular');
  assertEqual(formatValue(1000), '1.0K', '1000 is K');
  assertEqual(formatValue(999.9), '999.9', '999.9 is regular');
});

await test('formatValue: should handle boundary at 1000000', () => {
  assertEqual(formatValue(999999), '1000.0K', '999999 is K');
  assertEqual(formatValue(1000000), '1.0M', '1000000 is M');
});

await test('formatValue: should handle very large numbers', () => {
  assertEqual(formatValue(1000000000), '1000.0M', '1 billion');
  assertEqual(formatValue(999999999999), '999999999.9M', 'near trillion');
});

await test('formatValue: should handle very small decimals', () => {
  assertEqual(formatValue(0.0001), '0.000', '0.0001 rounds to 0.000');
  assertEqual(formatValue(0.00049), '0.000', '0.00049 rounds to 0.000');
  assertEqual(formatValue(0.0005), '0.001', '0.0005 rounds to 0.001');
});

// =============================================================================
// Tests: formatDate
// =============================================================================

await test('formatDate: should format timestamp to readable date', () => {
  // January 1, 2024, 00:00:00 UTC
  const ts = new Date('2024-01-01T00:00:00Z').getTime();
  const result = formatDate(ts);

  // Should contain month and day
  assert(result.includes('Jan') || result.includes('1'), 'Should include month or day');
});

await test('formatDate: should format various dates correctly', () => {
  const dates = [
    { ts: new Date('2024-03-15T12:00:00Z').getTime(), expectMonth: 'Mar', expectDay: '15' },
    { ts: new Date('2024-07-04T00:00:00Z').getTime(), expectMonth: 'Jul', expectDay: '4' },
    { ts: new Date('2024-12-25T00:00:00Z').getTime(), expectMonth: 'Dec', expectDay: '25' },
  ];

  for (const { ts, expectMonth, expectDay } of dates) {
    const result = formatDate(ts);
    assert(result.includes(expectMonth), `Should include ${expectMonth} in ${result}`);
    assert(result.includes(expectDay), `Should include day ${expectDay} in ${result}`);
  }
});

await test('formatDate: should return string', () => {
  const result = formatDate(Date.now());
  assertEqual(typeof result, 'string', 'Should return string');
});

await test('formatDate: should handle epoch', () => {
  const result = formatDate(0);
  // January 1, 1970
  assert(result.includes('Jan') || result.includes('Dec'), 'Should format epoch date');
});

await test('formatDate: should handle current time', () => {
  const now = Date.now();
  const result = formatDate(now);
  // Should produce a non-empty string
  assert(result.length > 0, 'Should produce non-empty string');
  assert(result.length < 20, 'Should be reasonably short');
});

await test('formatDate: should produce consistent format', () => {
  const ts = new Date('2024-06-15T12:00:00Z').getTime();
  const result1 = formatDate(ts);
  const result2 = formatDate(ts);

  assertEqual(result1, result2, 'Should produce consistent output');
});

await test('formatDate: should handle milliseconds', () => {
  const base = new Date('2024-06-15T12:00:00Z').getTime();
  const withMs = base + 500; // Add 500ms

  const result1 = formatDate(base);
  const result2 = formatDate(withMs);

  // Milliseconds shouldn't change the formatted date
  assertEqual(result1, result2, 'Milliseconds should not affect date format');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('Edge case: formatValue with NaN', () => {
  const result = formatValue(NaN);
  // NaN is not >= 1000000, not >= 1000, and not < 1, so falls through to regular formatting
  assertEqual(result, 'NaN', 'Should handle NaN');
});

await test('Edge case: formatValue with Infinity', () => {
  const result = formatValue(Infinity);
  // Infinity >= 1000000 is true
  assertEqual(result, 'InfinityM', 'Should handle Infinity as M');
});

await test('Edge case: formatValue with negative Infinity', () => {
  const result = formatValue(-Infinity);
  // -Infinity abs is Infinity >= 1000000
  assertEqual(result, '-InfinityM', 'Should handle -Infinity as M');
});

await test('Edge case: formatDate with negative timestamp', () => {
  // Before epoch
  const result = formatDate(-86400000); // One day before epoch
  // Should still produce a date string
  assert(result.length > 0, 'Should handle negative timestamp');
});

await test('Edge case: formatDate with future date', () => {
  const futureTs = new Date('2050-01-01T00:00:00Z').getTime();
  const result = formatDate(futureTs);
  assert(result.includes('Jan'), 'Should format future dates');
});

// =============================================================================
// Tests: Format Consistency
// =============================================================================

await test('Format consistency: formatValue endings', () => {
  // All millions should end with 'M'
  assert(formatValue(1000000).endsWith('M'), 'Millions end with M');
  assert(formatValue(50000000).endsWith('M'), 'Millions end with M');

  // All thousands should end with 'K'
  assert(formatValue(1000).endsWith('K'), 'Thousands end with K');
  assert(formatValue(500000).endsWith('K'), 'Thousands end with K');
});

await test('Format consistency: formatValue has decimal', () => {
  // All formatted values should have a decimal point
  assert(formatValue(1000000).includes('.'), 'Millions have decimal');
  assert(formatValue(1000).includes('.'), 'Thousands have decimal');
  assert(formatValue(100).includes('.'), 'Regular have decimal');
  assert(formatValue(0.5).includes('.'), 'Small have decimal');
});

await test('Format consistency: formatDate includes both month and day', () => {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ts = new Date('2024-08-20T00:00:00Z').getTime();
  const result = formatDate(ts);

  const hasMonth = months.some((m) => result.includes(m));
  const hasDay = /\d+/.test(result);

  assert(hasMonth, 'Should include month name');
  assert(hasDay, 'Should include day number');
});

// =============================================================================
// Tests: Real World Examples
// =============================================================================

await test('Real world: format crypto prices', () => {
  // BTC price ~$100,000
  assertEqual(formatValue(100000), '100.0K', 'BTC at $100K');

  // ETH price ~$3,500
  assertEqual(formatValue(3500), '3.5K', 'ETH at $3.5K');

  // Small altcoin ~$0.05
  assertEqual(formatValue(0.05), '0.050', 'Small altcoin at $0.05');
});

await test('Real world: format market caps', () => {
  // $1 trillion = 1,000,000 million
  assertEqual(formatValue(1000000000000), '1000000.0M', 'Trillion market cap');

  // $10 billion
  assertEqual(formatValue(10000000000), '10000.0M', '$10B market cap');
});

await test('Real world: format percentages as decimals', () => {
  // 95%
  assertEqual(formatValue(0.95), '0.950', '95%');

  // 50%
  assertEqual(formatValue(0.5), '0.500', '50%');

  // 1%
  assertEqual(formatValue(0.01), '0.010', '1%');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Format Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter((r) => !r.passed)) {
    console.log(`  [×] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
