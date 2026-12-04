/**
 * Typed failures for the D4DA vanilla release workbench.
 * Keeps operational errors explicit and user-recoverable without hiding causes.
 */

export type FailureKind =
  | 'network'
  | 'cutoff-passed'
  | 'integrity'
  | 'validation'
  | 'unavailable'
  | 'unknown';

export interface AppFailure {
  readonly kind: FailureKind;
  readonly message: string;
  readonly retryable: boolean;
  readonly detail?: string;
}

export class FailureError extends Error {
  readonly failure: AppFailure;

  constructor(failure: AppFailure, options?: ErrorOptions) {
    super(failure.message, options);
    this.name = 'FailureError';
    this.failure = failure;
  }
}

export function createFailure(
  kind: FailureKind,
  message: string,
  options?: { retryable?: boolean; detail?: string; cause?: unknown },
): FailureError {
  return new FailureError(
    {
      kind,
      message,
      retryable: options?.retryable ?? (kind === 'network' || kind === 'unavailable'),
      detail: options?.detail,
    },
    options?.cause !== undefined ? { cause: options.cause } : undefined,
  );
}

export function isAppFailure(value: unknown): value is AppFailure {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<AppFailure>;
  return (
    typeof candidate.kind === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.retryable === 'boolean'
  );
}

export function toAppFailure(error: unknown, fallbackKind: FailureKind = 'unknown'): AppFailure {
  if (error instanceof FailureError) return error.failure;
  if (isAppFailure(error)) return error;
  if (error instanceof Error) {
    return {
      kind: fallbackKind,
      message: error.message || 'Unexpected error',
      retryable: fallbackKind === 'network' || fallbackKind === 'unavailable',
      detail: error.name !== 'Error' ? error.name : undefined,
    };
  }
  return {
    kind: fallbackKind,
    message: typeof error === 'string' && error ? error : 'Unexpected error',
    retryable: fallbackKind === 'network' || fallbackKind === 'unavailable',
  };
}

export function formatFailure(error: unknown): string {
  const failure = toAppFailure(error);
  return failure.detail ? `${failure.message} (${failure.detail})` : failure.message;
}
