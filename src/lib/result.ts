/**
 * Result Type for Explicit Error Handling
 *
 * Provides a type-safe way to handle success/failure without exceptions.
 * Inspired by Rust's Result type.
 */

// =============================================================================
// Types
// =============================================================================

/** Success variant */
export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}

/** Error variant */
export interface Err<E = Error> {
  readonly ok: false;
  readonly error: E;
}

/** Result is either Ok or Err */
export type Result<T, E = Error> = Ok<T> | Err<E>;

// =============================================================================
// Constructors
// =============================================================================

/** Create a success result */
export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

/** Create an error result */
export function err<E = Error>(error: E): Err<E> {
  return { ok: false, error };
}

// =============================================================================
// Type Guards
// =============================================================================

/** Check if result is Ok */
export function isOk<T, E>(result: Result<T, E>): result is Ok<T> {
  return result.ok === true;
}

/** Check if result is Err */
export function isErr<T, E>(result: Result<T, E>): result is Err<E> {
  return result.ok === false;
}

// =============================================================================
// Utilities
// =============================================================================

/** Unwrap a result or throw */
export function unwrap<T, E>(result: Result<T, E>): T {
  if (result.ok) {
    return result.value;
  }
  throw result.error instanceof Error ? result.error : new Error(String(result.error));
}

/** Unwrap a result or return a default */
export function unwrapOr<T, E>(result: Result<T, E>, defaultValue: T): T {
  return result.ok ? result.value : defaultValue;
}

/** Map a success value */
export function map<T, U, E>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

/** Map an error value */
export function mapErr<T, E, F>(result: Result<T, E>, fn: (error: E) => F): Result<T, F> {
  return result.ok ? result : err(fn(result.error));
}

/** Flat map (chain) a result */
export function flatMap<T, U, E>(result: Result<T, E>, fn: (value: T) => Result<U, E>): Result<U, E> {
  return result.ok ? fn(result.value) : result;
}

/** Try an async operation and wrap result */
export async function tryAsync<T>(fn: () => Promise<T>): Promise<Result<T, Error>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

/** Try a sync operation and wrap result */
export function trySync<T>(fn: () => T): Result<T, Error> {
  try {
    return ok(fn());
  } catch (e) {
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

// =============================================================================
// API Error Types
// =============================================================================

/** Structured API error */
export interface ApiError {
  code: string;
  message: string;
  status?: number;
  retryable: boolean;
  details?: Record<string, unknown>;
}

/** Create an API error */
export function apiError(
  code: string,
  message: string,
  options?: { status?: number; retryable?: boolean; details?: Record<string, unknown> }
): ApiError {
  return {
    code,
    message,
    status: options?.status,
    retryable: options?.retryable ?? false,
    details: options?.details,
  };
}

/** Common API error codes */
export const ApiErrorCode = {
  NETWORK_ERROR: 'NETWORK_ERROR',
  TIMEOUT: 'TIMEOUT',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
  PARSE_ERROR: 'PARSE_ERROR',
  UNKNOWN: 'UNKNOWN',
} as const;

// =============================================================================
// Retry Logic with Exponential Backoff
// =============================================================================

/** Retry configuration options */
export interface RetryOptions {
  /** Maximum number of retry attempts (default: 3) */
  maxAttempts?: number;
  /** Initial delay in milliseconds (default: 1000) */
  initialDelayMs?: number;
  /** Maximum delay in milliseconds (default: 30000) */
  maxDelayMs?: number;
  /** Backoff multiplier (default: 2) */
  backoffMultiplier?: number;
  /** Jitter factor (0-1, default: 0.1) */
  jitterFactor?: number;
  /** Function to determine if error is retryable (default: checks ApiError.retryable) */
  isRetryable?: (error: ApiError) => boolean;
  /** Callback for retry attempts (for logging/monitoring) */
  onRetry?: (attempt: number, error: ApiError, delayMs: number) => void;
}

/** Default retry options */
const DEFAULT_RETRY_OPTIONS: Required<Omit<RetryOptions, 'onRetry' | 'isRetryable'>> = {
  maxAttempts: 3,
  initialDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
  jitterFactor: 0.1,
};

/**
 * Calculate delay with exponential backoff and jitter.
 */
function calculateDelay(
  attempt: number,
  initialDelayMs: number,
  maxDelayMs: number,
  backoffMultiplier: number,
  jitterFactor: number
): number {
  // Exponential backoff: initialDelay * multiplier^attempt
  const exponentialDelay = initialDelayMs * Math.pow(backoffMultiplier, attempt);

  // Cap at max delay
  const cappedDelay = Math.min(exponentialDelay, maxDelayMs);

  // Add jitter to prevent thundering herd
  const jitter = cappedDelay * jitterFactor * (Math.random() * 2 - 1);

  return Math.max(0, Math.round(cappedDelay + jitter));
}

/**
 * Sleep for the specified duration.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retry an async operation with exponential backoff.
 * Only retries if the error is marked as retryable.
 *
 * @example
 * ```ts
 * const result = await retry(
 *   () => fetcher.getCandles('BTC-USD'),
 *   { maxAttempts: 5, onRetry: (attempt, err) => console.log(`Retry ${attempt}`, err) }
 * );
 * ```
 */
export async function retry<T>(
  fn: () => Promise<Result<T, ApiError>>,
  options: RetryOptions = {}
): Promise<Result<T, ApiError>> {
  const {
    maxAttempts = DEFAULT_RETRY_OPTIONS.maxAttempts,
    initialDelayMs = DEFAULT_RETRY_OPTIONS.initialDelayMs,
    maxDelayMs = DEFAULT_RETRY_OPTIONS.maxDelayMs,
    backoffMultiplier = DEFAULT_RETRY_OPTIONS.backoffMultiplier,
    jitterFactor = DEFAULT_RETRY_OPTIONS.jitterFactor,
    isRetryable = (e: ApiError) => e.retryable,
    onRetry,
  } = options;

  let lastError: ApiError | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await fn();

    // Success - return immediately
    if (result.ok) {
      return result;
    }

    lastError = result.error;

    // Check if we should retry
    if (!isRetryable(result.error)) {
      return result;
    }

    // Check if we have more attempts
    if (attempt + 1 >= maxAttempts) {
      return result;
    }

    // Calculate delay and wait
    const delayMs = calculateDelay(attempt, initialDelayMs, maxDelayMs, backoffMultiplier, jitterFactor);

    // Notify about retry
    onRetry?.(attempt + 1, result.error, delayMs);

    await sleep(delayMs);
  }

  // Should never reach here, but TypeScript needs this
  return err(lastError ?? apiError(ApiErrorCode.UNKNOWN, 'Retry failed'));
}

/**
 * Retry an async operation that throws exceptions with exponential backoff.
 * Useful for wrapping external APIs that don't use Result types.
 *
 * @example
 * ```ts
 * const result = await retryAsync(
 *   () => fetch('https://api.example.com/data'),
 *   { maxAttempts: 3 }
 * );
 * ```
 */
export async function retryAsync<T>(
  fn: () => Promise<T>,
  options: Omit<RetryOptions, 'isRetryable'> & {
    isRetryable?: (error: Error) => boolean;
  } = {}
): Promise<Result<T, ApiError>> {
  const {
    maxAttempts = DEFAULT_RETRY_OPTIONS.maxAttempts,
    initialDelayMs = DEFAULT_RETRY_OPTIONS.initialDelayMs,
    maxDelayMs = DEFAULT_RETRY_OPTIONS.maxDelayMs,
    backoffMultiplier = DEFAULT_RETRY_OPTIONS.backoffMultiplier,
    jitterFactor = DEFAULT_RETRY_OPTIONS.jitterFactor,
    isRetryable = (e: Error) => e instanceof TypeError, // Network errors
    onRetry,
  } = options;

  let lastError: ApiError | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const value = await fn();
      return ok(value);
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e));
      const isNetworkError = error instanceof TypeError;

      lastError = apiError(
        isNetworkError ? ApiErrorCode.NETWORK_ERROR : ApiErrorCode.UNKNOWN,
        error.message,
        { retryable: isRetryable(error) }
      );

      // Check if we should retry
      if (!isRetryable(error)) {
        return err(lastError);
      }

      // Check if we have more attempts
      if (attempt + 1 >= maxAttempts) {
        return err(lastError);
      }

      // Calculate delay and wait
      const delayMs = calculateDelay(attempt, initialDelayMs, maxDelayMs, backoffMultiplier, jitterFactor);

      // Notify about retry
      onRetry?.(attempt + 1, lastError, delayMs);

      await sleep(delayMs);
    }
  }

  // Should never reach here, but TypeScript needs this
  return err(lastError ?? apiError(ApiErrorCode.UNKNOWN, 'Retry failed'));
}
