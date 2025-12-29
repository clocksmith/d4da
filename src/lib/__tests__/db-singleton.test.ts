/**
 * Database Singleton Unit Tests
 *
 * Tests for the database singleton pattern:
 * - getDatabaseService() returns same instance
 * - isDatabaseReady() reflects state correctly
 */

import { getDatabaseService, isDatabaseReady } from '../db-singleton';
import { DatabaseService } from '../db';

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

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertExists<T>(value: T | null | undefined, message: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`${message}: value is ${value}`);
  }
}

function assertInstanceOf<T>(value: unknown, constructor: new (...args: unknown[]) => T, message: string): void {
  if (!(value instanceof constructor)) {
    throw new Error(`${message}: value is not an instance of ${constructor.name}`);
  }
}

// =============================================================================
// Tests: getDatabaseService
// =============================================================================

await test('getDatabaseService: should return DatabaseService instance', () => {
  const service = getDatabaseService();
  assertExists(service, 'Should return a service');
  assertInstanceOf(service, DatabaseService, 'Should be DatabaseService instance');
});

await test('getDatabaseService: should return same instance on multiple calls', () => {
  const service1 = getDatabaseService();
  const service2 = getDatabaseService();
  const service3 = getDatabaseService();

  assertEqual(service1, service2, 'First and second calls should return same instance');
  assertEqual(service2, service3, 'Second and third calls should return same instance');
});

await test('getDatabaseService: instance should be stable across test runs', () => {
  // Store reference
  const firstRef = getDatabaseService();

  // Simulate some time passing
  for (let i = 0; i < 100; i++) {
    const ref = getDatabaseService();
    assertEqual(ref, firstRef, `Call ${i} should return same instance`);
  }
});

// =============================================================================
// Tests: isDatabaseReady
// =============================================================================

await test('isDatabaseReady: should return true after getDatabaseService called', () => {
  // Ensure we've called getDatabaseService at least once
  getDatabaseService();

  const ready = isDatabaseReady();
  assertEqual(ready, true, 'Should be ready after getting service');
});

await test('isDatabaseReady: should return boolean', () => {
  const ready = isDatabaseReady();
  assertEqual(typeof ready, 'boolean', 'Should return boolean');
});

// =============================================================================
// Tests: Singleton Pattern Integrity
// =============================================================================

await test('Singleton: DatabaseService methods should be accessible', () => {
  const service = getDatabaseService();

  // Check that common methods exist
  assert(typeof service.init === 'function', 'Should have init method');
  assert(typeof service.insertPoints === 'function', 'Should have insertPoints method');
  assert(typeof service.querySeries === 'function', 'Should have querySeries method');
});

await test('Singleton: should maintain state across calls', () => {
  const service1 = getDatabaseService();
  const service2 = getDatabaseService();

  // Both references should share the same internal state
  // This is a structural test - actual state would require DB operations
  assert(service1 === service2, 'References should be identical');
});

// =============================================================================
// Test Summary
// =============================================================================

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

console.log('\n' + '='.repeat(60));
console.log('Database Singleton Tests Summary');
console.log('='.repeat(60));
console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
console.log(`Duration: ${totalDuration.toFixed(2)}ms`);
console.log('='.repeat(60));

if (failed > 0) {
  console.log('\nFailed Tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  [x] ${result.name}`);
    console.log(`      Error: ${result.error}`);
  }
}

// Export for test runner
export { results };
