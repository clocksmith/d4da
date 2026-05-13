// core/effects/retry-policy.js
//
// Effect retry policy: a retryable handler outcome (ok=false with an error
// code in the retryable set) is retried with exponential backoff up to
// maxRetries. Per-effect overrides come from args.retryPolicy; falling
// back to a global default.
//
// The dispatcher consults this module on every handler return; truly
// non-retryable errors short-circuit. Successful outcomes pass through
// unchanged.

export const DEFAULT_RETRY_POLICY = Object.freeze({
  maxRetries: 0,
  baseBackoffMs: 250,
  maxBackoffMs: 4_000,
  jitter: 0.25,
  retryableCodes: ["net.timeout", "net.transient", "stream_open.connect_failed", "audio.transcribe.recognize_failed", "ocr.receipt.recognize_failed", "worker_run.failed", "worker_run.timeout", "sync_periodic.unavailable", "push_subscribe.unavailable"]
});

function clampOrDefault(n, min, max, defaultValue) {
  const v = Number(n);
  if (!Number.isFinite(v)) return defaultValue;
  return Math.max(min, Math.min(max, v));
}

export function normalizeRetryPolicy(input) {
  const src = input && typeof input === "object" ? input : {};
  return {
    maxRetries: clampOrDefault(src.maxRetries, 0, 10, 0),
    baseBackoffMs: clampOrDefault(src.baseBackoffMs, 1, 60_000, DEFAULT_RETRY_POLICY.baseBackoffMs),
    maxBackoffMs: clampOrDefault(src.maxBackoffMs, 1, 600_000, DEFAULT_RETRY_POLICY.maxBackoffMs),
    jitter: clampOrDefault(src.jitter, 0, 1, 0),
    retryableCodes: Array.isArray(src.retryableCodes) ? Array.from(new Set(src.retryableCodes.map(String))) : DEFAULT_RETRY_POLICY.retryableCodes.slice()
  };
}

export function pickRetryPolicy({ effect, defaultPolicy }) {
  const merged = { ...DEFAULT_RETRY_POLICY, ...(defaultPolicy || {}) };
  const args = effect?.args && typeof effect.args === "object" ? effect.args : {};
  if (args.retryPolicy && typeof args.retryPolicy === "object") {
    return normalizeRetryPolicy({ ...merged, ...args.retryPolicy });
  }
  return normalizeRetryPolicy(merged);
}

export function computeBackoffMs(attempt, policy) {
  const base = Number(policy.baseBackoffMs) || DEFAULT_RETRY_POLICY.baseBackoffMs;
  const max = Number(policy.maxBackoffMs) || DEFAULT_RETRY_POLICY.maxBackoffMs;
  const jitter = Number(policy.jitter) || 0;
  const exp = Math.min(max, base * Math.pow(2, Math.max(0, attempt - 1)));
  if (jitter <= 0) return exp;
  const spread = exp * jitter;
  return Math.max(0, exp + (Math.random() * 2 - 1) * spread);
}

export function isRetryableOutcome(outcome, policy) {
  if (!outcome || outcome.ok !== false) return false;
  const code = String(outcome?.error?.code || "");
  if (!code) return false;
  return policy.retryableCodes.includes(code);
}
