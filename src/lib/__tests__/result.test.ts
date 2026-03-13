/**
 * Result Type Unit Tests
 *
 * Tests for the Result type helpers (ok, err, isOk, isErr, etc.).
 * These are pure unit tests with no external dependencies.
 */

import { describe, it, expect } from 'vitest';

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
// Constructor Tests
// =============================================================================

describe('Constructors', () => {
  it('ok() creates success result', () => {
    const result = ok(42);

    expect(result.ok).toBe(true);
    expect(result.value).toBe(42);
  });

  it('ok() works with different value types', () => {
    const strResult = ok('hello');
    expect(strResult.value).toBe('hello');

    const objResult = ok({ name: 'test' });
    expect(objResult.value.name).toBe('test');

    const arrResult = ok([1, 2, 3]);
    expect(arrResult.value.length).toBe(3);

    const undefinedResult = ok(undefined);
    expect(undefinedResult.value).toBe(undefined);

    const nullResult = ok(null);
    expect(nullResult.value).toBe(null);
  });

  it('err() creates error result', () => {
    const error = new Error('test error');
    const result = err(error);

    expect(result.ok).toBe(false);
    expect(result.error).toBe(error);
  });

  it('err() works with custom error types', () => {
    interface CustomError {
      code: string;
      message: string;
    }

    const customErr: CustomError = { code: 'E001', message: 'Custom error' };
    const result = err<CustomError>(customErr);

    expect(result.ok).toBe(false);
    expect(result.error.code).toBe('E001');
    expect(result.error.message).toBe('Custom error');
  });

  it('err() works with string errors', () => {
    const result = err<string>('simple error');

    expect(result.ok).toBe(false);
    expect(result.error).toBe('simple error');
  });
});

// =============================================================================
// Type Guard Tests
// =============================================================================

describe('Type Guards', () => {
  it('isOk() returns true for Ok result', () => {
    const result = ok(42);
    expect(isOk(result)).toBe(true);
  });

  it('isOk() returns false for Err result', () => {
    const result = err(new Error('test'));
    expect(isOk(result)).toBe(false);
  });

  it('isErr() returns true for Err result', () => {
    const result = err(new Error('test'));
    expect(isErr(result)).toBe(true);
  });

  it('isErr() returns false for Ok result', () => {
    const result = ok(42);
    expect(isErr(result)).toBe(false);
  });

  it('isOk() narrows type correctly', () => {
    const result: Result<number, Error> = ok(42);

    if (isOk(result)) {
      const value: number = result.value;
      expect(value).toBe(42);
    } else {
      throw new Error('Should be Ok');
    }
  });

  it('isErr() narrows type correctly', () => {
    const result: Result<number, Error> = err(new Error('test'));

    if (isErr(result)) {
      const error: Error = result.error;
      expect(error.message).toBe('test');
    } else {
      throw new Error('Should be Err');
    }
  });
});

// =============================================================================
// Utility Function Tests
// =============================================================================

describe('Utility Functions', () => {
  it('unwrap() returns value for Ok', () => {
    const result = ok(42);
    expect(unwrap(result)).toBe(42);
  });

  it('unwrap() throws for Err with Error', () => {
    const result = err(new Error('test error'));
    let threw = false;
    let errorMessage = '';

    try {
      unwrap(result);
    } catch (e) {
      threw = true;
      errorMessage = (e as Error).message;
    }

    expect(threw).toBe(true);
    expect(errorMessage).toBe('test error');
  });

  it('unwrap() throws for Err with non-Error', () => {
    const result = err('string error');
    let threw = false;

    try {
      unwrap(result);
    } catch (e) {
      threw = true;
      expect(e instanceof Error).toBe(true);
    }

    expect(threw).toBe(true);
  });

  it('unwrapOr() returns value for Ok', () => {
    const result = ok(42);
    expect(unwrapOr(result, 0)).toBe(42);
  });

  it('unwrapOr() returns default for Err', () => {
    const result = err(new Error('test'));
    expect(unwrapOr(result, 99)).toBe(99);
  });

  it('map() transforms Ok value', () => {
    const result = ok(5);
    const mapped = map(result, (x) => x * 2);

    expect(isOk(mapped)).toBe(true);
    if (isOk(mapped)) {
      expect(mapped.value).toBe(10);
    }
  });

  it('map() passes through Err unchanged', () => {
    const error = new Error('test');
    const result = err(error);
    const mapped = map(result, (x: number) => x * 2);

    expect(isErr(mapped)).toBe(true);
    if (isErr(mapped)) {
      expect(mapped.error).toBe(error);
    }
  });

  it('mapErr() transforms Err error', () => {
    const result = err(new Error('original'));
    const mapped = mapErr(result, (e) => new Error(`wrapped: ${e.message}`));

    expect(isErr(mapped)).toBe(true);
    if (isErr(mapped)) {
      expect(mapped.error.message).toBe('wrapped: original');
    }
  });

  it('mapErr() passes through Ok unchanged', () => {
    const result = ok(42);
    const mapped = mapErr(result, (e) => new Error('should not happen'));

    expect(isOk(mapped)).toBe(true);
    if (isOk(mapped)) {
      expect(mapped.value).toBe(42);
    }
  });

  it('flatMap() chains Ok results', () => {
    const result = ok(5);
    const chained = flatMap(result, (x) => ok(x * 2));

    expect(isOk(chained)).toBe(true);
    if (isOk(chained)) {
      expect(chained.value).toBe(10);
    }
  });

  it('flatMap() can convert Ok to Err', () => {
    const result = ok(5);
    const chained = flatMap(result, (x) =>
      x < 10 ? err(new Error('too small')) : ok(x)
    );

    expect(isErr(chained)).toBe(true);
    if (isErr(chained)) {
      expect(chained.error.message).toBe('too small');
    }
  });

  it('flatMap() passes through Err unchanged', () => {
    const error = new Error('original');
    const result: Result<number, Error> = err(error);
    const chained = flatMap(result, (x: number) => ok(x * 2));

    expect(isErr(chained)).toBe(true);
    if (isErr(chained)) {
      expect(chained.error).toBe(error);
    }
  });
});

// =============================================================================
// Try Function Tests
// =============================================================================

describe('Try Functions', () => {
  it('trySync() wraps successful execution', () => {
    const result = trySync(() => 42);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(42);
    }
  });

  it('trySync() catches thrown Error', () => {
    const result = trySync(() => {
      throw new Error('sync error');
    });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message).toBe('sync error');
    }
  });

  it('trySync() wraps non-Error throws', () => {
    const result = trySync(() => {
      throw 'string error';
    });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error instanceof Error).toBe(true);
      expect(result.error.message).toContain('string error');
    }
  });

  it('tryAsync() wraps successful async execution', async () => {
    const result = await tryAsync(async () => {
      await Promise.resolve();
      return 42;
    });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(42);
    }
  });

  it('tryAsync() catches async thrown Error', async () => {
    const result = await tryAsync(async () => {
      await Promise.resolve();
      throw new Error('async error');
    });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message).toBe('async error');
    }
  });

  it('tryAsync() catches rejected promise', async () => {
    const result = await tryAsync(async () => {
      return Promise.reject(new Error('rejected'));
    });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message).toBe('rejected');
    }
  });
});

// =============================================================================
// API Error Tests
// =============================================================================

describe('API Errors', () => {
  it('apiError() creates error with required fields', () => {
    const error = apiError('TEST_CODE', 'Test message');

    expect(error.code).toBe('TEST_CODE');
    expect(error.message).toBe('Test message');
    expect(error.retryable).toBe(false);
    expect(error.status).toBe(undefined);
  });

  it('apiError() accepts options', () => {
    const error = apiError('RATE_LIMITED', 'Too many requests', {
      status: 429,
      retryable: true,
      details: { retryAfter: 60 },
    });

    expect(error.code).toBe('RATE_LIMITED');
    expect(error.status).toBe(429);
    expect(error.retryable).toBe(true);
    expect((error.details as any).retryAfter).toBe(60);
  });

  it('ApiErrorCode constants are defined', () => {
    expect(ApiErrorCode.NETWORK_ERROR).toBe('NETWORK_ERROR');
    expect(ApiErrorCode.TIMEOUT).toBe('TIMEOUT');
    expect(ApiErrorCode.RATE_LIMITED).toBe('RATE_LIMITED');
    expect(ApiErrorCode.NOT_FOUND).toBe('NOT_FOUND');
    expect(ApiErrorCode.UNAUTHORIZED).toBe('UNAUTHORIZED');
    expect(ApiErrorCode.INVALID_RESPONSE).toBe('INVALID_RESPONSE');
    expect(ApiErrorCode.PARSE_ERROR).toBe('PARSE_ERROR');
    expect(ApiErrorCode.UNKNOWN).toBe('UNKNOWN');
  });
});

// =============================================================================
// Retry Tests
// =============================================================================

describe('Retry', () => {
  it('retry() returns immediately on success', async () => {
    let attempts = 0;

    const result = await retry(async () => {
      attempts++;
      return ok(42);
    });

    expect(isOk(result)).toBe(true);
    expect(attempts).toBe(1);
    if (isOk(result)) {
      expect(result.value).toBe(42);
    }
  });

  it('retry() does not retry non-retryable errors', async () => {
    let attempts = 0;

    const result = await retry(async () => {
      attempts++;
      return err(apiError('NOT_FOUND', 'Not found', { retryable: false }));
    });

    expect(isErr(result)).toBe(true);
    expect(attempts).toBe(1);
  });

  it('retry() retries retryable errors', async () => {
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

    expect(isOk(result)).toBe(true);
    expect(attempts).toBe(3);
  });

  it('retry() stops after maxAttempts', async () => {
    let attempts = 0;

    const result = await retry(
      async () => {
        attempts++;
        return err(apiError('NETWORK_ERROR', 'Always fails', { retryable: true }));
      },
      { maxAttempts: 3, initialDelayMs: 1 }
    );

    expect(isErr(result)).toBe(true);
    expect(attempts).toBe(3);
  });

  it('retry() calls onRetry callback', async () => {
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

    expect(retryCallCount).toBe(2);
    expect(lastAttempt).toBe(2);
  });

  it('retryAsync() wraps throwing function', async () => {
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

    expect(isOk(result)).toBe(true);
    expect(attempts).toBe(2);
    if (isOk(result)) {
      expect(result.value).toBe(42);
    }
  });

  it('retryAsync() respects isRetryable', async () => {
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

    expect(isErr(result)).toBe(true);
    expect(attempts).toBe(1);
  });
});
