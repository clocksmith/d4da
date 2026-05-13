import { isObj } from "../util/helpers.js";
import { sha256HexJSON } from "../util/hash.js";

// stage-cache.js
//
// In-memory subgraph cache for the in-session graph-reduction layer. Stage
// outputs (intent posterior, selection priors, synthesis proposal, compose
// CG, ...) are cached by stage-output keys produced from
// task-contract-shape.js. On a cache hit, the expensive stage (LLM,
// diffusion model, retrieval) can be skipped entirely.
//
// Coverage telemetry is emitted as side data so callers can track the
// "deterministic ratio" — % of stages on a given run served from cache.
//
// LRU eviction with a default capacity bounded so a long-running session
// doesn't grow unboundedly. Values must be JSON-serializable so we can
// hash them on insert and detect cross-process replay drift.

const DEFAULT_CAPACITY = 4096;

function nowMs() {
  return (globalThis.performance && typeof globalThis.performance.now === "function")
    ? globalThis.performance.now()
    : Date.now();
}

export function createStageCache({ capacity = DEFAULT_CAPACITY } = {}) {
  const cap = Math.max(1, Math.floor(Number(capacity) || DEFAULT_CAPACITY));
  const map = new Map();
  let hits = 0;
  let misses = 0;
  let evictions = 0;
  let writes = 0;

  function touch(key) {
    const entry = map.get(key);
    if (!entry) return null;
    map.delete(key);
    map.set(key, entry);
    return entry;
  }

  function lookup(key) {
    if (typeof key !== "string" || !key) {
      misses += 1;
      return null;
    }
    const entry = touch(key);
    if (!entry) {
      misses += 1;
      return null;
    }
    hits += 1;
    return {
      value: cloneCachedValue(entry.value),
      valueHash: entry.valueHash,
      writtenAt: entry.writtenAt,
      hitAt: nowMs()
    };
  }

  function record(key, value, { provenance = null } = {}) {
    if (typeof key !== "string" || !key) {
      throw new Error("stage-cache.record: key required");
    }
    const valueHash = sha256HexJSON(value);
    const entry = {
      value,
      valueHash,
      provenance: provenance ? Object.freeze({ ...provenance }) : null,
      writtenAt: nowMs()
    };
    if (map.has(key)) map.delete(key);
    map.set(key, entry);
    writes += 1;
    while (map.size > cap) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
      evictions += 1;
    }
    return { valueHash };
  }

  function invalidate(key) {
    return map.delete(String(key || ""));
  }

  function clear() {
    map.clear();
  }

  function stats() {
    const total = hits + misses;
    return {
      entries: map.size,
      capacity: cap,
      hits,
      misses,
      writes,
      evictions,
      hitRatio: total ? hits / total : 0
    };
  }

  function snapshot() {
    return Array.from(map.entries()).map(([k, v]) => ({
      key: k,
      valueHash: v.valueHash,
      provenance: v.provenance,
      writtenAt: v.writtenAt
    }));
  }

  function has(key) {
    return map.has(String(key || ""));
  }

  return Object.freeze({
    lookup,
    record,
    invalidate,
    clear,
    stats,
    snapshot,
    has
  });
}

// withStageCache — wraps a stage provider so its expensive work is skipped
// on cache hit. The wrapper expects the underlying provider to be an object
// with a single async function (e.g. `project`, `synthesize`, `compose`),
// and calls `keyFor(input)` to build the cache key from the input
// (typically a task-contract shape key). Returns the same shape as the
// underlying provider so it's a drop-in replacement.
export function withStageCache({
  cache,
  stageName,
  methodName = "run",
  keyFor,
  provenance = null,
  telemetry = null
}) {
  if (!isObj(cache) || typeof cache.lookup !== "function") {
    throw new Error("withStageCache: cache instance required");
  }
  if (typeof keyFor !== "function") {
    throw new Error("withStageCache: keyFor(input) required");
  }
  const stage = String(stageName || "");
  if (!stage) throw new Error("withStageCache: stageName required");

  return function wrap(provider) {
    if (!isObj(provider)) throw new Error("withStageCache: provider required");
    const inner = provider[methodName];
    if (typeof inner !== "function") {
      throw new Error(`withStageCache: provider.${methodName} not callable`);
    }
    return Object.freeze({
      ...provider,
      [methodName]: async function cached(input = {}) {
        const key = keyFor(input);
        if (typeof key !== "string" || !key) {
          telemetry?.observeMiss?.({ stage, reason: "no_key" });
          return inner.call(provider, input);
        }
        const hit = cache.lookup(key);
        if (hit) {
          telemetry?.observeHit?.({ stage, key, valueHash: hit.valueHash });
          return hit.value;
        }
        telemetry?.observeMiss?.({ stage, key });
        const value = await inner.call(provider, input);
        cache.record(key, value, {
          stage,
          ...(provenance || {})
        });
        return value;
      }
    });
  };
}

// Cached values are cloned on read so callers can mutate freely without
// poisoning the cache entry. Stage outputs are JSON-shaped throughout the
// runtime, so structuredClone (or JSON round-trip fallback) is sufficient.
function cloneCachedValue(value) {
  if (value === null || typeof value !== "object") return value;
  if (typeof globalThis.structuredClone === "function") {
    try {
      return globalThis.structuredClone(value);
    } catch {
      // Fall through to JSON clone for values containing non-cloneables.
    }
  }
  return JSON.parse(JSON.stringify(value));
}
