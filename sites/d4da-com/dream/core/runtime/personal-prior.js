import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { isObj, clamp01 } from "../util/helpers.js";

// PersonalPrior (Phase 4): per-user signal that biases TaskContract
// construction without changing admissibility. Captures which intent types
// and UX archetypes the user has historically accepted and interacted with,
// plus a low-dim tag vector over catalog namespaces.
//
// Storage is opaque and pluggable: the adapter provides `read()` / `write()`
// handlers. In the browser, these go to OPFS; in tests they're in-memory maps.
// The prior never leaves the device. It is conditioning only: it never
// expands or contracts the admissible component set.
//
// Opt-out: if adapter.read returns null, the prior object carries neutral
// (uniform) weights and a marker so downstream consumers can skip
// personalization telemetry.

const PRIOR_VERSION = 1;
const DEFAULT_DECAY = 0.9; // exponential decay per commit; keeps prior nimble.

export function createPersonalPrior({ storageAdapter } = {}) {
  if (!isObj(storageAdapter) || typeof storageAdapter.read !== "function" || typeof storageAdapter.write !== "function") {
    throw new Error("personal-prior: storageAdapter.read/write required");
  }

  async function load({ userId }) {
    if (typeof userId !== "string" || !userId) {
      throw new Error("personal-prior: userId required");
    }
    const raw = await storageAdapter.read(userId);
    if (raw == null) return neutralPrior(userId);
    return normalize(raw, userId);
  }

  async function recordCommit({ userId, intentTypeId, uxArchetype, catalogNamespaces, accepted }) {
    if (typeof userId !== "string" || !userId) throw new Error("personal-prior: userId required");
    const current = await load({ userId });
    const next = bump(current, { intentTypeId, uxArchetype, catalogNamespaces, accepted: accepted !== false });
    await storageAdapter.write(userId, serialize(next));
    return next;
  }

  async function clear({ userId }) {
    if (typeof userId !== "string" || !userId) throw new Error("personal-prior: userId required");
    await storageAdapter.write(userId, null);
    return neutralPrior(userId);
  }

  return Object.freeze({ load, recordCommit, clear });
}

function neutralPrior(userId) {
  const body = {
    userId,
    version: PRIOR_VERSION,
    neutral: true,
    intentTypeWeights: {},
    uxArchetypeWeights: {},
    catalogNamespaceWeights: {},
    recentCommits: 0
  };
  return Object.freeze({
    ...body,
    userPriorHash: { alg: "sha256", hex: sha256HexJSON(body) }
  });
}

function normalize(raw, userId) {
  const intentTypeWeights = coerceWeights(raw.intentTypeWeights);
  const uxArchetypeWeights = coerceWeights(raw.uxArchetypeWeights);
  const catalogNamespaceWeights = coerceWeights(raw.catalogNamespaceWeights);
  const body = {
    userId,
    version: PRIOR_VERSION,
    neutral: false,
    intentTypeWeights,
    uxArchetypeWeights,
    catalogNamespaceWeights,
    recentCommits: Number.isFinite(raw.recentCommits) ? Math.max(0, raw.recentCommits | 0) : 0
  };
  return Object.freeze({
    ...body,
    userPriorHash: { alg: "sha256", hex: sha256HexJSON(body) }
  });
}

function serialize(prior) {
  return {
    userId: prior.userId,
    version: prior.version,
    intentTypeWeights: prior.intentTypeWeights,
    uxArchetypeWeights: prior.uxArchetypeWeights,
    catalogNamespaceWeights: prior.catalogNamespaceWeights,
    recentCommits: prior.recentCommits
  };
}

function coerceWeights(value) {
  if (!isObj(value)) return {};
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof k !== "string" || !k) continue;
    out[k] = clamp01(v);
  }
  return out;
}

function bump(current, { intentTypeId, uxArchetype, catalogNamespaces, accepted }) {
  const next = {
    userId: current.userId,
    version: PRIOR_VERSION,
    neutral: false,
    intentTypeWeights: decay(current.intentTypeWeights),
    uxArchetypeWeights: decay(current.uxArchetypeWeights),
    catalogNamespaceWeights: decay(current.catalogNamespaceWeights),
    recentCommits: current.recentCommits + 1
  };
  const delta = accepted ? 0.1 : -0.05;
  if (typeof intentTypeId === "string" && intentTypeId) {
    next.intentTypeWeights[intentTypeId] = clamp01((next.intentTypeWeights[intentTypeId] || 0) + delta);
  }
  if (typeof uxArchetype === "string" && uxArchetype) {
    next.uxArchetypeWeights[uxArchetype] = clamp01((next.uxArchetypeWeights[uxArchetype] || 0) + delta);
  }
  if (Array.isArray(catalogNamespaces)) {
    for (const ns of catalogNamespaces) {
      if (typeof ns !== "string" || !ns) continue;
      next.catalogNamespaceWeights[ns] = clamp01((next.catalogNamespaceWeights[ns] || 0) + delta);
    }
  }
  return Object.freeze({
    ...next,
    userPriorHash: { alg: "sha256", hex: sha256HexJSON(next) }
  });
}

function decay(weights) {
  const out = {};
  for (const [k, v] of Object.entries(weights || {})) {
    const next = clamp01(v * DEFAULT_DECAY);
    if (next > 0.005) out[k] = next;
  }
  return out;
}

// In-memory storage adapter suitable for tests.
export function createInMemoryPriorAdapter() {
  const store = new Map();
  return {
    async read(userId) { return store.get(userId) ?? null; },
    async write(userId, value) {
      if (value == null) store.delete(userId);
      else store.set(userId, value);
    }
  };
}

// OPFS storage adapter for browsers. Guarded: returns a no-op adapter in
// environments without OPFS, so tests and Node importers don't crash.
export function createOpfsPriorAdapter({ directoryName = "dream-personal-prior" } = {}) {
  const hasOpfs = typeof navigator !== "undefined"
    && navigator?.storage?.getDirectory
    && typeof navigator.storage.getDirectory === "function";
  if (!hasOpfs) {
    return createInMemoryPriorAdapter();
  }
  async function getDir() {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(directoryName, { create: true });
  }
  function filenameFor(userId) {
    return `${sha256HexString(userId).slice(0, 32)}.json`;
  }
  return {
    async read(userId) {
      try {
        const dir = await getDir();
        const handle = await dir.getFileHandle(filenameFor(userId), { create: false });
        const file = await handle.getFile();
        const text = await file.text();
        return text ? JSON.parse(text) : null;
      } catch {
        return null;
      }
    },
    async write(userId, value) {
      const dir = await getDir();
      const handle = await dir.getFileHandle(filenameFor(userId), { create: true });
      const writable = await handle.createWritable();
      try {
        if (value == null) {
          await writable.truncate(0);
        } else {
          await writable.write(JSON.stringify(value));
        }
      } finally {
        await writable.close();
      }
    }
  };
}

export { PRIOR_VERSION };
