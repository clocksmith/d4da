import { captureFeedbackBundle } from "./feedback-capture-client.js";
import { recordTrainingModeEvent, trainingModeEnabled } from "./training-mode.js";

const REVIEW_BUNDLE_STORAGE_KEY = "dream.run-review.bundle.v0";
const REVIEW_BUNDLE_SCHEMA_VERSION = 1;
const REVIEW_BUNDLE_MAX_SAMPLES = 512;
const DEFAULT_REVIEW_SUBSET_ID = "full_stack";
const REVIEW_SUBSET_CONFIG = Object.freeze({
  full_stack: Object.freeze({
    subsetId: "full_stack",
    label: "full stack (intent->render)",
    stageRange: Object.freeze({ startStage: "query_embedding", endStage: "hydrate" }),
    trainingTargets: Object.freeze(["intent", "bridge", "synthesis", "compose"])
  }),
  intent: Object.freeze({
    subsetId: "intent",
    label: "intent projector (stages 1-2)",
    stageRange: Object.freeze({ startStage: "query_embedding", endStage: "intent_posterior" }),
    trainingTargets: Object.freeze(["intent"])
  }),
  bridge: Object.freeze({
    subsetId: "bridge",
    label: "bridge (stages 3-4)",
    stageRange: Object.freeze({ startStage: "theme_select", endStage: "selection_priors" }),
    trainingTargets: Object.freeze(["bridge"])
  }),
  synthesis: Object.freeze({
    subsetId: "synthesis",
    label: "synthesis (stages 5-6)",
    stageRange: Object.freeze({ startStage: "component_synthesis", endStage: "component_admission" }),
    trainingTargets: Object.freeze(["synthesis"])
  }),
  compose: Object.freeze({
    subsetId: "compose",
    label: "compose/runtime (stages 7-11)",
    stageRange: Object.freeze({ startStage: "compose", endStage: "hydrate" }),
    trainingTargets: Object.freeze(["compose"])
  })
});

let _ui = null;
let _state = null;
let _deps = null;

export function initReviewPanel(ui, state, deps) {
  _ui = ui;
  _state = state;
  _deps = deps;
}

export { REVIEW_BUNDLE_SCHEMA_VERSION, DEFAULT_REVIEW_SUBSET_ID, REVIEW_SUBSET_CONFIG };

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function safeCloneJSON(value) {
  if (value == null) return null;
  try { return JSON.parse(JSON.stringify(value)); } catch { return null; }
}

function parsePanelJsonText(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw || raw === "—") return null;
  try { return JSON.parse(raw); } catch { return raw; }
}

export function loadReviewSamplesFromStorage() {
  try {
    const raw = localStorage.getItem(REVIEW_BUNDLE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!isObj(parsed) || !Array.isArray(parsed.samples)) return [];
    return parsed.samples.slice(0, REVIEW_BUNDLE_MAX_SAMPLES);
  } catch { return []; }
}

export function persistReviewSamplesToStorage(samples) {
  try {
    localStorage.setItem(REVIEW_BUNDLE_STORAGE_KEY, JSON.stringify({
      schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      sampleCount: Array.isArray(samples) ? samples.length : 0,
      samples: Array.isArray(samples) ? samples : []
    }));
  } catch {}
}

export function normalizeReviewSubsetId(value) {
  const raw = String(value || "").trim().toLowerCase();
  return REVIEW_SUBSET_CONFIG[raw] ? raw : DEFAULT_REVIEW_SUBSET_ID;
}

export function resolveReviewSubsetConfig(value) {
  return REVIEW_SUBSET_CONFIG[normalizeReviewSubsetId(value)] || REVIEW_SUBSET_CONFIG[DEFAULT_REVIEW_SUBSET_ID];
}

export function selectedReviewSubsetId() {
  return normalizeReviewSubsetId(_ui.reviewSubset?.value);
}

export function selectedReviewSubsetConfig() {
  return resolveReviewSubsetConfig(selectedReviewSubsetId());
}

function summarizeReviewSubsetCounts(samples) {
  const counts = {};
  for (const sample of Array.isArray(samples) ? samples : []) {
    const subsetId = normalizeReviewSubsetId(sample?.subsetId || sample?.run?.subset?.subsetId);
    counts[subsetId] = Number(counts[subsetId] || 0) + 1;
  }
  return counts;
}

export function reviewModeEnabled() {
  return !!_ui.reviewMode?.checked;
}

function summarizeReviewLastRun(snapshot) {
  if (!isObj(snapshot)) return "none";
  const decision = String(snapshot.decision || "unknown");
  const pipeline = isObj(snapshot.pipeline)
    ? `${snapshot.pipeline.startStage || "?"}->${snapshot.pipeline.endStage || "?"}`
    : "full";
  const subsetId = normalizeReviewSubsetId(snapshot?.subset?.subsetId || snapshot?.subsetId);
  return `${decision}/${pipeline}/${subsetId}`;
}

function summarizeCaptureStatus(snapshot) {
  if (!isObj(snapshot)) return "none";
  if (snapshot.status === "saved") return `saved:${snapshot.relativePath || "repo"}`;
  if (snapshot.status === "error") return `error:${snapshot.message || "unknown"}`;
  return String(snapshot.status || "unknown");
}

export function renderReviewPanel() {
  if (!_ui.reviewStatus || !_ui.reviewBundleText) return;
  const modeLabel = reviewModeEnabled() ? "enabled" : "disabled";
  const sampleCount = Array.isArray(_state.reviewSamples) ? _state.reviewSamples.length : 0;
  const lastRunLabel = summarizeReviewLastRun(_state.reviewLastRun);
  const captureLabel = summarizeCaptureStatus(_state.reviewCaptureLast);
  const subset = selectedReviewSubsetConfig();
  _ui.reviewStatus.textContent = `review: ${modeLabel} • subset=${subset.subsetId} • samples=${sampleCount} • last=${lastRunLabel} • capture=${captureLabel}`;
  _ui.reviewBundleText.textContent = JSON.stringify({
    schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
    mode: modeLabel,
    activeSubset: {
      subsetId: subset.subsetId, label: subset.label,
      stageRange: subset.stageRange, trainingTargets: subset.trainingTargets
    },
    sampleCount,
    subsetCounts: summarizeReviewSubsetCounts(_state.reviewSamples),
    lastRun: isObj(_state.reviewLastRun) ? {
      runId: _state.reviewLastRun.runId, capturedAt: _state.reviewLastRun.capturedAt,
      decision: _state.reviewLastRun.decision,
      pipeline: _state.reviewLastRun.pipeline || null, subset: _state.reviewLastRun.subset || null
    } : null,
    capture: isObj(_state.reviewCaptureLast) ? _state.reviewCaptureLast : null,
    recent: _state.reviewSamples.slice(-5).map((s) => ({
      sampleId: s.sampleId, capturedAt: s.capturedAt, label: s.label,
      subsetId: normalizeReviewSubsetId(s?.subsetId || s?.run?.subset?.subsetId),
      dataSource: s.dataSource || null, weakReason: s.weakReason || null,
      reason: s.reason || null, decision: s?.run?.decision || null, pipeline: s?.run?.pipeline || null
    }))
  }, null, 2);
}

async function captureReviewBundleToServer({ samples = null } = {}) {
  const payload = buildReviewBundleExport({ samples });
  try {
    const result = await captureFeedbackBundle({ bundleType: "run_review", payload });
    _state.reviewCaptureLast = {
      status: "saved",
      capturedAt: new Date().toISOString(),
      relativePath: result?.capture?.relativePath || null,
      sampleCount: result?.capture?.sampleCount || payload.sampleCount || 0,
      watcher: result?.feedbackWatcher || null
    };
    renderReviewPanel();
    return true;
  } catch (err) {
    _state.reviewCaptureLast = {
      status: "error",
      capturedAt: new Date().toISOString(),
      message: err?.message || String(err)
    };
    renderReviewPanel();
    return false;
  }
}

export function captureReviewRunSnapshot({
  source = "run", intentText = "", nowIso = null, composeEngine = null,
  runtimeMode = null, pipelineRange = null, result = null, error = null
} = {}) {
  const subset = selectedReviewSubsetConfig();
  _state.reviewLastRun = {
    schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
    runId: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: new Date().toISOString(),
    source: String(source || "run"),
    nowIso: nowIso || null,
    intentText: String(intentText || ""),
    statusText: String(_ui.status?.textContent || ""),
    composeEngine: composeEngine ? String(composeEngine) : String(_ui.composeEngine?.value || ""),
    runtimeMode: runtimeMode ? String(runtimeMode) : null,
    stageBackend: _deps.resolveStageBackend(),
    subset: {
      subsetId: subset.subsetId, label: subset.label,
      stageRange: { startStage: subset.stageRange.startStage, endStage: subset.stageRange.endStage },
      trainingTargets: subset.trainingTargets.slice()
    },
    pipeline: safeCloneJSON(result?.pipeline || pipelineRange || null),
    decision: result?.decision?.kind || (result?.aborted ? "aborted" : (error ? "error" : null)),
    error: error ? String(error?.message || error || "unknown error") : null,
    boundary: parsePanelJsonText(_ui.boundaryText?.textContent),
    outcomes: parsePanelJsonText(_ui.outcomesText?.textContent),
    audit: parsePanelJsonText(_ui.auditText?.textContent),
    timeline: parsePanelJsonText(_ui.pipelineTimelineText?.textContent),
    result: safeCloneJSON(result)
  };
  renderReviewPanel();
  void recordTrainingModeEvent({
    eventType: "run_observed",
    targetFamilies: ["intent_projector", "bridge", "synthesis", "compose", "ui_ebrm"],
    payload: {
      run: safeCloneJSON(_state.reviewLastRun)
    }
  });
}

export function recordReviewSample(label) {
  if (!reviewModeEnabled()) {
    _deps.showErrorModal("Review Capture Disabled", "Enable review capture first, then run and label.");
    return;
  }
  if (!isObj(_state.reviewLastRun)) {
    _deps.showErrorModal("No Run To Label", "Run once first, then mark the run as good, weak, or bad.");
    return;
  }
  const normalizedLabel = String(label || "").trim().toLowerCase();
  if (!["good", "weak", "bad"].includes(normalizedLabel)) {
    throw new Error(`recordReviewSample: unsupported label "${label}"`);
  }
  const weakReasonRaw = String(_ui.reviewWeakReason?.value || "").trim();
  const weakReason = normalizedLabel === "weak" ? (weakReasonRaw || null) : null;
  const dataSourceRaw = String(_ui.reviewDataSource?.value || "").trim().toLowerCase();
  const dataSource = ["real", "fixture", "mixed", "unknown"].includes(dataSourceRaw) ? dataSourceRaw : "mixed";
  const subset = selectedReviewSubsetConfig();
  const notesRaw = String(_ui.reviewNotes?.value || "").trim();
  const sample = {
    schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
    sampleId: `sample_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: new Date().toISOString(),
    label: normalizedLabel, dataSource, weakReason,
    reason: notesRaw || null,
    subsetId: subset.subsetId, subsetLabel: subset.label,
    subsetStageRange: { startStage: subset.stageRange.startStage, endStage: subset.stageRange.endStage },
    subsetTrainingTargets: subset.trainingTargets.slice(),
    run: safeCloneJSON(_state.reviewLastRun)
  };
  _state.reviewSamples.push(sample);
  if (_state.reviewSamples.length > REVIEW_BUNDLE_MAX_SAMPLES) {
    _state.reviewSamples = _state.reviewSamples.slice(-REVIEW_BUNDLE_MAX_SAMPLES);
  }
  persistReviewSamplesToStorage(_state.reviewSamples);
  if (_ui.reviewNotes) _ui.reviewNotes.value = "";
  renderReviewPanel();
  void recordTrainingModeEvent({
    eventType: "review_label",
    targetFamilies: sample.subsetTrainingTargets.concat(["ui_ebrm"]),
    payload: {
      sample: safeCloneJSON(sample)
    }
  });
  if (trainingModeEnabled()) void captureReviewBundleToServer({ samples: [sample] });
}

export function clearReviewSamples() {
  _state.reviewSamples = [];
  persistReviewSamplesToStorage(_state.reviewSamples);
  renderReviewPanel();
}

export function buildReviewBundleExport({ samples = null } = {}) {
  const sourceSamples = Array.isArray(samples) ? samples : (Array.isArray(_state.reviewSamples) ? _state.reviewSamples : []);
  const normalizedSamples = sourceSamples.map((sample) => {
    const rawDataSource = String(sample?.dataSource || "").trim().toLowerCase();
    const dataSource = ["real", "fixture", "mixed", "unknown"].includes(rawDataSource) ? rawDataSource : "unknown";
    const subsetConfig = resolveReviewSubsetConfig(sample?.subsetId || sample?.run?.subset?.subsetId);
    const sampleClone = safeCloneJSON(sample);
    sampleClone.subsetId = subsetConfig.subsetId;
    sampleClone.subsetLabel = subsetConfig.label;
    sampleClone.subsetStageRange = {
      startStage: subsetConfig.stageRange.startStage, endStage: subsetConfig.stageRange.endStage
    };
    sampleClone.subsetTrainingTargets = subsetConfig.trainingTargets.slice();
    return { ...sampleClone, dataSource };
  });
  const activeSubset = selectedReviewSubsetConfig();
  return {
    schemaVersion: REVIEW_BUNDLE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sampleCount: normalizedSamples.length,
    app: {
      url: location.href,
      stageBackend: _deps.resolveStageBackend(),
      composeEngine: String(_ui.composeEngine?.value || "")
    },
    activeSubset: {
      subsetId: activeSubset.subsetId, label: activeSubset.label,
      stageRange: activeSubset.stageRange, trainingTargets: activeSubset.trainingTargets
    },
    subsetCounts: summarizeReviewSubsetCounts(normalizedSamples),
    samples: normalizedSamples
  };
}

function downloadReviewBundlePayload(payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const now = new Date();
  const stamp = [
    now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"), String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"), String(now.getSeconds()).padStart(2, "0")
  ].join("");
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `dream-run-review.${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadReviewBundle() {
  if (!Array.isArray(_state.reviewSamples) || _state.reviewSamples.length === 0) {
    _deps.showErrorModal("No Review Samples", "Capture at least one labeled run before saving.");
    return;
  }
  const payload = buildReviewBundleExport();
  const saved = await captureReviewBundleToServer();
  if (!saved) downloadReviewBundlePayload(payload);
}
