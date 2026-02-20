/**
 * Result Type Unit Tests
 *
 * Tests for the Result type helpers (ok, err, isOk, isErr, etc.).
 * These are pure unit tests with no external dependencies.
 */

import {
  ok,
  err,
  isOk,
  isErr,
  unwrap,
  unwrapOr,
  map,
  mapErr,
  flatMap,
  tryAsync,
  trySync,
  apiError,
  ApiErrorCode,
  retry,
  retryAsync,
  type Result,
  type ApiError,
} from '../result';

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

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`✓ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`☒ ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

// =============================================================================
// Constructor Tests
// =============================================================================

async function runConstructorTests(): Promise<void> {
  await test('ok() creates success result', () => {
    const result = ok(42);

    assertEqual(result.ok, true);
    assertEqual(result.value, 42);
  });

  await test('ok() works with different value types', () => {
    // String
    const strResult = ok('hello');
    assertEqual(strResult.value, 'hello');

    // Object
    const objResult = ok({ name: 'test' });
    assertEqual(objResult.value.name, 'test');

    // Array
    const arrResult = ok([1, 2, 3]);
    assertEqual(arrResult.value.length, 3);

    // Undefined
    const undefinedResult = ok(undefined);
    assertEqual(undefinedResult.value, undefined);

    // Null
    const nullResult = ok(null);
    assertEqual(nullResult.value, null);
  });

  await test('err() creates error result', () => {
    const error = new Error('test error');
    const result = err(error);

    assertEqual(result.ok, false);
    assertEqual(result.error, error);
  });

  await test('err() works with custom error types', () => {
    interface CustomError {
      code: string;
      message: string;
    }

    const customErr: CustomError = { code: 'E001', message: 'Custom error' };
    const result = err<CustomError>(customErr);

    assertEqual(result.ok, false);
    assertEqual(result.error.code, 'E001');
    assertEqual(result.error.message, 'Custom error');
  });

  await test('err() works with string errors', () => {
    const result = err<string>('simple error');

    assertEqual(result.ok, false);
    assertEqual(result.error, 'simple error');
  });
}

// =============================================================================
// Type Guard Tests
// =============================================================================

async function runTypeGuardTests(): Promise<void> {
  await test('isOk() returns true for Ok result', () => {
    const result = ok(42);
    assertEqual(isOk(result), true);
  });

  await test('isOk() returns false for Err result', () => {
    const result = err(new Error('test'));
    assertEqual(isOk(result), false);
  });

  await test('isErr() returns true for Err result', () => {
    const result = err(new Error('test'));
    assertEqual(isErr(result), true);
  });

  await test('isErr() returns false for Ok result', () => {
    const result = ok(42);
    assertEqual(isErr(result), false);
  });

  await test('isOk() narrows type correctly', () => {
    const result: Result<number, Error> = ok(42);

    if (isOk(result)) {
      // TypeScript should know result.value is number here
      const value: number = result.value;
      assertEqual(value, 42);
    } else {
      throw new Error('Should be Ok');
    }
  });

  await test('isErr() narrows type correctly', () => {
    const result: Result<number, Error> = err(new Error('test'));

    if (isErr(result)) {
      // TypeScript should know result.error is Error here
      const error: Error = result.error;
      assertEqual(error.message, 'test');
    } else {
      throw new Error('Should be Err');
    }
  });
}

// =============================================================================
// Utility Function Tests
// =============================================================================

async function runUtilityTests(): Promise<void> {
  await test('unwrap() returns value for Ok', () => {
    const result = ok(42);
    assertEqual(unwrap(result), 42);
  });

  await test('unwrap() throws for Err with Error', () => {
    const result = err(new Error('test error'));
    let threw = false;
    let errorMessage = '';

    try {
      unwrap(result);
    } catch (e) {
      threw = true;
      errorMessage = (e as Error).message;
    }

    assert(threw, 'Should throw');
    assertEqual(errorMessage, 'test error');
  });

  await test('unwrap() throws for Err with non-Error', () => {
    const result = err('string error');
    let threw = false;

    try {
      unwrap(result);
    } catch (e) {
      threw = true;
      assert(e instanceof Error, 'Should wrap in Error');
    }

    assert(threw, 'Should throw');
  });

  await test('unwrapOr() returns value for Ok', () => {
    const result = ok(42);
    assertEqual(unwrapOr(result, 0), 42);
  });

  await test('unwrapOr() returns default for Err', () => {
    const result = err(new Error('test'));
    assertEqual(unwrapOr(result, 99), 99);
  });

  await test('map() transforms Ok value', () => {
    const result = ok(5);
    const mapped = map(result, (x) => x * 2);

    assert(isOk(mapped), 'Should be Ok');
    if (isOk(mapped)) {
      assertEqual(mapped.value, 10);
    }
  });

  await test('map() passes through Err unchanged', () => {
    const error = new Error('test');
    const result = err(error);
    const mapped = map(result, (x: number) => x * 2);

    assert(isErr(mapped), 'Should be Err');
    if (isErr(mapped)) {
      assertEqual(mapped.error, error);
    }
  });

  await test('mapErr() transforms Err error', () => {
    const result = err(new Error('original'));
    const mapped = mapErr(result, (e) => new Error(`wrapped: ${e.message}`));

    assert(isErr(mapped), 'Should be Err');
    if (isErr(mapped)) {
      assertEqual(mapped.error.message, 'wrapped: original');
    }
  });

  await test('mapErr() passes through Ok unchanged', () => {
    const result = ok(42);
    const mapped = mapErr(result, (e) => new Error('should not happen'));

    assert(isOk(mapped), 'Should be Ok');
    if (isOk(mapped)) {
      assertEqual(mapped.value, 42);
    }
  });

  await test('flatMap() chains Ok results', () => {
    const result = ok(5);
    const chained = flatMap(result, (x) => ok(x * 2));

    assert(isOk(chained), 'Should be Ok');
    if (isOk(chained)) {
      assertEqual(chained.value, 10);
    }
  });

  await test('flatMap() can convert Ok to Err', () => {
    const result = ok(5);
    const chained = flatMap(result, (x) =>
      x < 10 ? err(new Error('too small')) : ok(x)
    );

    assert(isErr(chained), 'Should be Err');
    if (isErr(chained)) {
      assertEqual(chained.error.message, 'too small');
    }
  });

  await test('flatMap() passes through Err unchanged', () => {
    const error = new Error('original');
    const result: Result<number, Error> = err(error);
    const chained = flatMap(result, (x: number) => ok(x * 2));

    assert(isErr(chained), 'Should be Err');
    if (isErr(chained)) {
      assertEqual(chained.error, error);
    }
  });
}

// =============================================================================
// Try Function Tests
// =============================================================================

async function runTryTests(): Promise<void> {
  await test('trySync() wraps successful execution', () => {
    const result = trySync(() => 42);

    assert(isOk(result), 'Should be Ok');
    if (isOk(result)) {
      assertEqual(result.value, 42);
    }
  });

  await test('trySync() catches thrown Error', () => {
    const result = trySync(() => {
      throw new Error('sync error');
    });

    assert(isErr(result), 'Should be Err');
    if (isErr(result)) {
      assertEqual(result.error.message, 'sync error');
    }
  });

  await test('trySync() wraps non-Error throws', () => {
    const result = trySync(() => {
      throw 'string error';
    });

    assert(isErr(result), 'Should be Err');
    if (isErr(result)) {
      assert(result.error instanceof Error, 'Should wrap in Error');
      assert(result.error.message.includes('string error'), 'Should preserve message');
    }
  });

  await test('tryAsync() wraps successful async execution', async () => {
    const result = await tryAsync(async () => {
      await Promise.resolve();
      return 42;
    });

    assert(isOk(result), 'Should be Ok');
    if (isOk(result)) {
      assertEqual(result.value, 42);
    }
  });

  await test('tryAsync() catches async thrown Error', async () => {
    const result = await tryAsync(async () => {
      await Promise.resolve();
      throw new Error('async error');
    });

    assert(isErr(result), 'Should be Err');
    if (isErr(result)) {
      assertEqual(result.error.message, 'async error');
    }
  });

  await test('tryAsync() catches rejected promise', async () => {
    const result = await tryAsync(async () => {
      return Promise.reject(new Error('rejected'));
    });

    assert(isErr(result), 'Should be Err');
    if (isErr(result)) {
      assertEqual(result.error.message, 'rejected');
    }
  });
}

// =============================================================================
// API Error Tests
// =============================================================================

async function runApiErrorTests(): Promise<void> {
  await test('apiError() creates error with required fields', () => {
    const error = apiError('TEST_CODE', 'Test message');

    assertEqual(error.code, 'TEST_CODE');
    assertEqual(error.message, 'Test message');
    assertEqual(error.retryable, false);
    assertEqual(error.status, undefined);
  });

  await test('apiError() accepts options', () => {
    const error = apiError('RATE_LIMITED', 'Too many requests', {
      status: 429,
      retryable: true,
      details: { retryAfter: 60 },
    });

    assertEqual(error.code, 'RATE_LIMITED');
    assertEqual(error.status, 429);
    assertEqual(error.retryable, true);
    assertEqual((error.details as any).retryAfter, 60);
  });

  await test('ApiErrorCode constants are defined', () => {
    assertEqual(ApiErrorCode.NETWORK_ERROR, 'NETWORK_ERROR');
    assertEqual(ApiErrorCode.TIMEOUT, 'TIMEOUT');
    assertEqual(ApiErrorCode.RATE_LIMITED, 'RATE_LIMITED');
    assertEqual(ApiErrorCode.NOT_FOUND, 'NOT_FOUND');
    assertEqual(ApiErrorCode.UNAUTHORIZED, 'UNAUTHORIZED');
    assertEqual(ApiErrorCode.INVALID_RESPONSE, 'INVALID_RESPONSE');
    assertEqual(ApiErrorCode.PARSE_ERROR, 'PARSE_ERROR');
    assertEqual(ApiErrorCode.UNKNOWN, 'UNKNOWN');
  });
}

// =============================================================================
// Retry Tests
// =============================================================================

async function runRetryTests(): Promise<void> {
  await test('retry() returns immediately on success', async () => {
    let attempts = 0;

    const result = await retry(async () => {
      attempts++;
      return ok(42);
    });

    assert(isOk(result), 'Should be Ok');
    assertEqual(attempts, 1);
    if (isOk(result)) {
      assertEqual(result.value, 42);
    }
  });

  await test('retry() does not retry non-retryable errors', async () => {
    let attempts = 0;

    const result = await retry(async () => {
      attempts++;
      return err(apiError('NOT_FOUND', 'Not found', { retryable: false }));
    });

    assert(isErr(result), 'Should be Err');
    assertEqual(attempts, 1);
  });

  await test('retry() retries retryable errors', async () => {
    let attempts = 0;

    const result = await retry(
      async () => {
        attempts++;
        if (attempts < 3) {
          return err(apiError('NETWORK_ERROR', 'Network error', { retryable: true }));
        }
        return ok(42);
      },
      { maxAttempts: 5, initialDelayMs: 1, backoffMultiplier: 1 }
    );

    assert(isOk(result), 'Should succeed after retries');
    assertEqual(attempts, 3);
  });

  await test('retry() stops after maxAttempts', async () => {
    let attempts = 0;

    const result = await retry(
      async () => {
        attempts++;
        return err(apiError('NETWORK_ERROR', 'Always fails', { retryable: true }));
      },
      { maxAttempts: 3, initialDelayMs: 1 }
    );

    assert(isErr(result), 'Should be Err');
    assertEqual(attempts, 3);
  });

  await test('retry() calls onRetry callback', async () => {
    let retryCallCount = 0;
    let lastAttempt = 0;

    await retry(
      async () => {
        return err(apiError('NETWORK_ERROR', 'Fails', { retryable: true }));
      },
      {
        maxAttempts: 3,
        initialDelayMs: 1,
        onRetry: (attempt, _error, _delay) => {
          retryCallCount++;
          lastAttempt = attempt;
        },
      }
    );

    assertEqual(retryCallCount, 2); // 2 retries after first attempt
    assertEqual(lastAttempt, 2);
  });

  await test('retryAsync() wraps throwing function', async () => {
    let attempts = 0;

    const result = await retryAsync(
      async () => {
        attempts++;
        if (attempts < 2) {
          throw new TypeError('Network failure');
        }
        return 42;
      },
      { maxAttempts: 3, initialDelayMs: 1 }
    );

    assert(isOk(result), 'Should succeed');
    assertEqual(attempts, 2);
    if (isOk(result)) {
      assertEqual(result.value, 42);
    }
  });

  await test('retryAsync() respects isRetryable', async () => {
    let attempts = 0;

    const result = await retryAsync(
      async () => {
        attempts++;
        throw new Error('Non-retryable');
      },
      {
        maxAttempts: 3,
        initialDelayMs: 1,
        isRetryable: () => false,
      }
    );

    assert(isErr(result), 'Should be Err');
    assertEqual(attempts, 1);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllResultTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Result Type Tests ===\n');

  console.log('--- Constructor Tests ---');
  await runConstructorTests();

  console.log('\n--- Type Guard Tests ---');
  await runTypeGuardTests();

  console.log('\n--- Utility Function Tests ---');
  await runUtilityTests();

  console.log('\n--- Try Function Tests ---');
  await runTryTests();

  console.log('\n--- API Error Tests ---');
  await runApiErrorTests();

  console.log('\n--- Retry Tests ---');
  await runRetryTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runResultTests = runAllResultTests;
}
