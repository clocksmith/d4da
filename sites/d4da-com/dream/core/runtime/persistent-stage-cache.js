import { promises as fs } from "node:fs";
import path from "node:path";
import { isObj } from "../util/helpers.js";
import { sha256HexJSON } from "../util/hash.js";

// persistent-stage-cache.js
//
// JSON-file-backed durable variant of stage-cache. Same lookup/record API
// surface so it's a drop-in replacement, plus:
//   - persistence: every record() debounces a write to disk
//   - provenance: every entry stores the version envelope (model/schema/
//     asset hashes) that produced it; on load, entries whose envelope
//     doesn't match the current envelope are evicted
//   - validateCachedOutput: optional caller-supplied predicate that
//     vetoes a hit (e.g. policy preflight rejected the cached output) —
//     the entry is invalidated and the lookup returns null so the caller
//     re-runs the stage
//
// Schema (v1):
//   {
//     "schemaVersion": 1,
//     "createdAt": iso,
//     "writtenAt": iso,
//     "envelope": { modelVersionsHash, schemaVersionsHash, assetManifestHash, promptContractVersion },
//     "entries": [
//       { key, valueHash, value, provenance, writtenAt }
//     ]
//   }

const SCHEMA_VERSION = 1;
const DEFAULT_CAPACITY = 4096;
const DEFAULT_DEBOUNCE_MS = 50;

function nowMs() {
  return (globalThis.performance && typeof globalThis.performance.now === "function")
    ? globalThis.performance.now()
    : Date.now();
}

function envelopeMatches(a, b) {
  if (!isObj(a) || !isObj(b)) return false;
  return (
    String(a.modelVersionsHash || "") === String(b.modelVersionsHash || "") &&
    String(a.schemaVersionsHash || "") === String(b.schemaVersionsHash || "") &&
    String(a.assetManifestHash || "") === String(b.assetManifestHash || "") &&
    String(a.promptContractVersion || "") === String(b.promptContractVersion || "")
  );
}

export async function createPersistentStageCache({
  filePath,
  capacity = DEFAULT_CAPACITY,
  envelope = null,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  validateCachedOutput = null,
  nowIso = null
} = {}) {
  if (typeof filePath !== "string" || !filePath) {
    throw new Error("createPersistentStageCache: filePath required");
  }
  const cap = Math.max(1, Math.floor(Number(capacity) || DEFAULT_CAPACITY));
  const env = isObj(envelope) ? Object.freeze({ ...envelope }) : Object.freeze({});
  const time = typeof nowIso === "function" ? nowIso : () => new Date().toISOString();

  const map = new Map();
  let hits = 0;
  let misses = 0;
  let writes = 0;
  let evictions = 0;
  let invalidations = 0;
  let envelopeMismatches = 0;
  let pendingTimer = null;
  let lastFlushAt = null;

  // Load existing file if present. Drop entries whose envelope doesn't
  // match — that's the model/schema/asset version invalidation gate.
  try {
    const text = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(text);
    if (parsed && parsed.schemaVersion === SCHEMA_VERSION && Array.isArray(parsed.entries)) {
      for (const row of parsed.entries) {
        if (!isObj(row) || typeof row.key !== "string") continue;
        if (!envelopeMatches(row.envelope, env)) {
          envelopeMismatches += 1;
          continue;
        }
        map.set(row.key, {
          value: row.value,
          valueHash: String(row.valueHash || ""),
          provenance: isObj(row.provenance) ? Object.freeze({ ...row.provenance }) : null,
          envelope: Object.freeze({ ...row.envelope }),
          writtenAt: row.writtenAt || time()
        });
      }
    }
  } catch (err) {
    if (err && err.code !== "ENOENT") throw err;
  }

  function scheduleFlush() {
    if (pendingTimer) return;
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      flush().catch(() => { /* swallowed; caller can call flush() to re-throw */ });
    }, Math.max(1, Math.floor(debounceMs)));
    if (typeof pendingTimer.unref === "function") pendingTimer.unref();
  }

  async function flush() {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const entries = Array.from(map.entries()).map(([key, row]) => ({
      key,
      valueHash: row.valueHash,
      value: row.value,
      provenance: row.provenance,
      envelope: row.envelope,
      writtenAt: row.writtenAt
    }));
    const body = {
      schemaVersion: SCHEMA_VERSION,
      createdAt: lastFlushAt || time(),
      writtenAt: time(),
      envelope: env,
      entries
    };
    const tmp = `${filePath}.tmp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    await fs.writeFile(tmp, JSON.stringify(body, null, 0), "utf8");
    await fs.rename(tmp, filePath);
    lastFlushAt = body.writtenAt;
  }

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
    if (typeof validateCachedOutput === "function") {
      let ok = false;
      try {
        ok = !!validateCachedOutput({
          key,
          value: entry.value,
          valueHash: entry.valueHash,
          provenance: entry.provenance,
          envelope: entry.envelope
        });
      } catch {
        ok = false;
      }
      if (!ok) {
        map.delete(key);
        invalidations += 1;
        misses += 1;
        scheduleFlush();
        return null;
      }
    }
    hits += 1;
    return {
      value: cloneValue(entry.value),
      valueHash: entry.valueHash,
      writtenAt: entry.writtenAt,
      provenance: entry.provenance,
      envelope: entry.envelope,
      hitAt: nowMs()
    };
  }

  function record(key, value, { provenance = null } = {}) {
    if (typeof key !== "string" || !key) {
      throw new Error("persistent-stage-cache.record: key required");
    }
    const valueHash = sha256HexJSON(value);
    const row = {
      value,
      valueHash,
      provenance: provenance ? Object.freeze({ ...provenance }) : null,
      envelope: env,
      writtenAt: time()
    };
    if (map.has(key)) map.delete(key);
    map.set(key, row);
    writes += 1;
    while (map.size > cap) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
      evictions += 1;
    }
    scheduleFlush();
    return { valueHash };
  }

  function invalidate(key) {
    const ok = map.delete(String(key || ""));
    if (ok) {
      invalidations += 1;
      scheduleFlush();
    }
    return ok;
  }

  function clear() {
    map.clear();
    scheduleFlush();
  }

  function has(key) {
    return map.has(String(key || ""));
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
      invalidations,
      envelopeMismatches,
      hitRatio: total ? hits / total : 0,
      filePath,
      envelope: env
    };
  }

  function snapshot() {
    return Array.from(map.entries()).map(([k, v]) => ({
      key: k,
      valueHash: v.valueHash,
      provenance: v.provenance,
      envelope: v.envelope,
      writtenAt: v.writtenAt
    }));
  }

  return Object.freeze({
    lookup,
    record,
    invalidate,
    clear,
    flush,
    has,
    stats,
    snapshot
  });
}

function cloneValue(value) {
  if (value === null || typeof value !== "object") return value;
  if (typeof globalThis.structuredClone === "function") {
    try { return globalThis.structuredClone(value); } catch { /* fall through */ }
  }
  return JSON.parse(JSON.stringify(value));
}

export { SCHEMA_VERSION };
