// Phase 4 / intent→UI: in-browser online preference re-ranker.
//
// A small linear model layered ABOVE the UI-EBRM baseline scorer. Takes the
// same UIGraph feature vector that UI-EBRM uses, multiplies by a learned
// weight vector, and returns a scalar bias. The freeze controller blends
// this bias with the UI-EBRM score before picking the top candidate.
//
// Updates happen online: when the user thumbs up or down a rendered UIGraph,
// `recordFeedback` adjusts the weights via a single SGD step against a
// margin-ranking loss between the chosen candidate and a contrast candidate
// (or against the candidate's own EBRM features if no contrast is available).
//
// Storage: pluggable adapter (OPFS in browser, in-memory in tests). Weights
// are persisted per-user so taste accrues across sessions.

import { isObj } from "../util/helpers.js";
import { extractUIGraphFeatures, FEATURE_NAMES, featuresToFloat32 } from "./feature-space.js";

const PREFERENCE_VERSION = 1;
const DEFAULT_LEARNING_RATE = 0.05;
// Cap weights to avoid runaway updates; the preference model is meant to
// gently bias selection, not dominate UI-EBRM.
const WEIGHT_BOUND = 1.0;

function freshWeights() {
  const out = new Float32Array(FEATURE_NAMES.length);
  for (let i = 0; i < out.length; i++) out[i] = 0;
  return out;
}

function clampWeight(w) {
  if (!Number.isFinite(w)) return 0;
  if (w > WEIGHT_BOUND) return WEIGHT_BOUND;
  if (w < -WEIGHT_BOUND) return -WEIGHT_BOUND;
  return w;
}

export function createOnlinePreferenceModel({ storageAdapter, learningRate = DEFAULT_LEARNING_RATE } = {}) {
  if (!isObj(storageAdapter) || typeof storageAdapter.read !== "function" || typeof storageAdapter.write !== "function") {
    throw new Error("online-preference: storageAdapter.read/write required");
  }
  const lr = Number.isFinite(learningRate) && learningRate > 0 ? learningRate : DEFAULT_LEARNING_RATE;

  let weights = null;
  let userIdCached = null;
  let updatesSinceLastWrite = 0;

  async function ensureLoaded(userId) {
    if (weights && userIdCached === userId) return weights;
    const raw = await storageAdapter.read(userId);
    if (!isObj(raw) || raw.version !== PREFERENCE_VERSION || !Array.isArray(raw.weights)) {
      weights = freshWeights();
    } else {
      weights = new Float32Array(FEATURE_NAMES.length);
      for (let i = 0; i < FEATURE_NAMES.length; i++) {
        const v = raw.weights[i];
        weights[i] = Number.isFinite(v) ? clampWeight(v) : 0;
      }
    }
    userIdCached = userId;
    updatesSinceLastWrite = 0;
    return weights;
  }

  async function score({ userId, uiGraph }) {
    if (!isObj(uiGraph)) return 0;
    const w = await ensureLoaded(userId);
    const feats = extractUIGraphFeatures(uiGraph);
    const vec = featuresToFloat32(feats);
    let s = 0;
    for (let i = 0; i < w.length; i++) s += w[i] * vec[i];
    return s;
  }

  async function recordFeedback({ userId, chosen, rejected = null, label }) {
    if (!isObj(chosen)) throw new Error("online-preference.recordFeedback: chosen UIGraph required");
    if (label !== "up" && label !== "down") {
      throw new Error("online-preference.recordFeedback: label must be 'up' or 'down'");
    }
    const w = await ensureLoaded(userId);
    const chosenFeats = featuresToFloat32(extractUIGraphFeatures(chosen));
    const contrastFeats = isObj(rejected)
      ? featuresToFloat32(extractUIGraphFeatures(rejected))
      : null;

    // Margin-ranking SGD step: push chosen up, contrast (if any) down. When
    // there's no explicit contrast the gradient is just the chosen features
    // scaled by the label sign.
    const sign = label === "up" ? 1 : -1;
    for (let i = 0; i < w.length; i++) {
      const grad = sign * (chosenFeats[i] - (contrastFeats ? contrastFeats[i] : 0));
      w[i] = clampWeight(w[i] + lr * grad);
    }
    updatesSinceLastWrite++;
    await flush(userId);
    return { weights: Array.from(w), updates: updatesSinceLastWrite };
  }

  async function flush(userId) {
    if (!weights) return;
    await storageAdapter.write(userId, {
      userId,
      version: PREFERENCE_VERSION,
      weights: Array.from(weights),
      updatedAt: new Date().toISOString()
    });
    updatesSinceLastWrite = 0;
  }

  async function reset(userId) {
    weights = freshWeights();
    userIdCached = userId;
    await storageAdapter.write(userId, null);
  }

  return Object.freeze({ score, recordFeedback, flush, reset, ensureLoaded });
}

// In-memory adapter for tests + Node.
export function createInMemoryPreferenceAdapter() {
  const store = new Map();
  return {
    async read(userId) { return store.get(userId) ?? null; },
    async write(userId, value) {
      if (value == null) store.delete(userId);
      else store.set(userId, value);
    }
  };
}

// OPFS adapter for browsers.
export function createOpfsPreferenceAdapter({ directoryName = "dream-ui-preference" } = {}) {
  const hasOpfs = typeof navigator !== "undefined"
    && navigator?.storage?.getDirectory
    && typeof navigator.storage.getDirectory === "function";
  if (!hasOpfs) return createInMemoryPreferenceAdapter();
  async function getDir() {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(directoryName, { create: true });
  }
  function filenameFor(userId) {
    return `${String(userId).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64)}.json`;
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
        if (value == null) await writable.truncate(0);
        else await writable.write(JSON.stringify(value));
      } finally {
        await writable.close();
      }
    }
  };
}

export { PREFERENCE_VERSION, DEFAULT_LEARNING_RATE };
