import { clamp01, isObj } from "../util/helpers.js";

// coverage-telemetry.js
//
// Tracks the deterministic-ratio metric across runs and per-shape-class.
// "Coverage" answers: of the expensive stages this run had to perform, what
// fraction were served from cache without invoking the LLM/diffusion model?
//
// The 90% deterministic target referenced in the architecture is a global
// hitRatio threshold — once observed across enough runs, we know the
// graph-reduction layer is actually carrying its weight.

function freshShapeBucket() {
  return {
    runs: 0,
    stages: 0,
    hits: 0,
    misses: 0,
    lastRunAt: null,
    perStage: new Map() // stageName -> { hits, misses, runs }
  };
}

function freshGlobalBucket() {
  return {
    runs: 0,
    stages: 0,
    hits: 0,
    misses: 0,
    perStage: new Map()
  };
}

function computeRatio(hits, misses) {
  const total = hits + misses;
  return total ? hits / total : 0;
}

function snapshotPerStage(perStageMap) {
  const out = {};
  for (const [stage, row] of perStageMap.entries()) {
    out[stage] = {
      hits: row.hits,
      misses: row.misses,
      runs: row.runs,
      ratio: computeRatio(row.hits, row.misses)
    };
  }
  return out;
}

export function createCoverageTelemetry({ nowIso = null } = {}) {
  const time = typeof nowIso === "function"
    ? nowIso
    : () => new Date().toISOString();
  const byShape = new Map(); // shapeKey -> bucket
  const global = freshGlobalBucket();
  const recentEvents = [];
  const RECENT_LIMIT = 256;

  function getShape(shapeKey) {
    const k = String(shapeKey || "");
    if (!k) return null;
    let b = byShape.get(k);
    if (!b) {
      b = freshShapeBucket();
      byShape.set(k, b);
    }
    return b;
  }

  function pushEvent(event) {
    recentEvents.push(Object.freeze({ ...event, at: time() }));
    while (recentEvents.length > RECENT_LIMIT) recentEvents.shift();
  }

  function bumpStage(perStageMap, stageName, field) {
    const stage = String(stageName || "");
    if (!stage) return;
    let row = perStageMap.get(stage);
    if (!row) {
      row = { hits: 0, misses: 0, runs: 0 };
      perStageMap.set(stage, row);
    }
    row[field] += 1;
  }

  function observeHit({ shapeKey = null, stage = "", key = null, valueHash = null } = {}) {
    const bucket = getShape(shapeKey);
    if (bucket) {
      bucket.hits += 1;
      bucket.stages += 1;
      bumpStage(bucket.perStage, stage, "hits");
    }
    global.hits += 1;
    global.stages += 1;
    bumpStage(global.perStage, stage, "hits");
    pushEvent({ kind: "hit", shapeKey, stage, key, valueHash });
  }

  function observeMiss({ shapeKey = null, stage = "", key = null, reason = null } = {}) {
    const bucket = getShape(shapeKey);
    if (bucket) {
      bucket.misses += 1;
      bucket.stages += 1;
      bumpStage(bucket.perStage, stage, "misses");
    }
    global.misses += 1;
    global.stages += 1;
    bumpStage(global.perStage, stage, "misses");
    pushEvent({ kind: "miss", shapeKey, stage, key, reason });
  }

  function recordRun({ shapeKey = null, stagesRun = 0, stagesHit = 0, runtimeMs = null } = {}) {
    const bucket = getShape(shapeKey);
    const at = time();
    if (bucket) {
      bucket.runs += 1;
      bucket.lastRunAt = at;
      // Per-stage `runs` counter tracks how many runs touched each stage.
      const stagesTouched = new Set();
      for (const ev of recentEvents.slice(-Math.max(0, Number(stagesRun) || 0))) {
        if (!ev || ev.shapeKey !== shapeKey) continue;
        if (ev.stage) stagesTouched.add(ev.stage);
      }
      for (const stage of stagesTouched) bumpStage(bucket.perStage, stage, "runs");
    }
    global.runs += 1;
    pushEvent({
      kind: "run",
      shapeKey,
      stagesRun,
      stagesHit,
      runtimeMs: Number.isFinite(runtimeMs) ? runtimeMs : null
    });
  }

  function coverageForShape(shapeKey) {
    const b = byShape.get(String(shapeKey || ""));
    if (!b) return null;
    return {
      shapeKey: String(shapeKey),
      runs: b.runs,
      stages: b.stages,
      hits: b.hits,
      misses: b.misses,
      ratio: computeRatio(b.hits, b.misses),
      lastRunAt: b.lastRunAt,
      perStage: snapshotPerStage(b.perStage)
    };
  }

  function globalCoverage() {
    return {
      runs: global.runs,
      stages: global.stages,
      hits: global.hits,
      misses: global.misses,
      ratio: computeRatio(global.hits, global.misses),
      perStage: snapshotPerStage(global.perStage),
      uniqueShapes: byShape.size
    };
  }

  function topShapes({ limit = 10, sortBy = "runs" } = {}) {
    const cap = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 10)));
    const rows = Array.from(byShape.entries()).map(([k, b]) => ({
      shapeKey: k,
      runs: b.runs,
      hits: b.hits,
      misses: b.misses,
      ratio: computeRatio(b.hits, b.misses),
      lastRunAt: b.lastRunAt
    }));
    const key = ["runs", "hits", "ratio"].includes(sortBy) ? sortBy : "runs";
    rows.sort((a, b) => (b[key] - a[key]) || a.shapeKey.localeCompare(b.shapeKey));
    return rows.slice(0, cap);
  }

  function isAtTarget({ targetRatio = 0.9, minStages = 100 } = {}) {
    const target = clamp01(Number(targetRatio));
    const min = Math.max(1, Math.floor(Number(minStages) || 100));
    if (global.stages < min) return false;
    return computeRatio(global.hits, global.misses) >= target;
  }

  function recent({ limit = 32 } = {}) {
    const cap = Math.max(1, Math.min(RECENT_LIMIT, Math.floor(Number(limit) || 32)));
    return recentEvents.slice(-cap);
  }

  function reset() {
    byShape.clear();
    global.runs = 0;
    global.stages = 0;
    global.hits = 0;
    global.misses = 0;
    global.perStage = new Map();
    recentEvents.length = 0;
  }

  return Object.freeze({
    observeHit,
    observeMiss,
    recordRun,
    coverageForShape,
    globalCoverage,
    topShapes,
    isAtTarget,
    recent,
    reset
  });
}

export function bindTelemetryToShape(telemetry, shapeKey) {
  if (!isObj(telemetry)) {
    throw new Error("bindTelemetryToShape: telemetry required");
  }
  const sk = String(shapeKey || "");
  return Object.freeze({
    observeHit: ({ stage, key, valueHash } = {}) =>
      telemetry.observeHit({ shapeKey: sk, stage, key, valueHash }),
    observeMiss: ({ stage, key, reason } = {}) =>
      telemetry.observeMiss({ shapeKey: sk, stage, key, reason }),
    recordRun: ({ stagesRun, stagesHit, runtimeMs } = {}) =>
      telemetry.recordRun({ shapeKey: sk, stagesRun, stagesHit, runtimeMs })
  });
}
