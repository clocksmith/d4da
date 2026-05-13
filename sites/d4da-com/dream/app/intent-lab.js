import googleReadonlyProfile from "../assets/policy/profiles/google-readonly.v0.json" with { type: "json" };
import githubReadonlyProfile from "../assets/policy/profiles/github-readonly.v0.json" with { type: "json" };
import slackReadonlyProfile from "../assets/policy/profiles/slack-readonly.v0.json" with { type: "json" };
import dropboxReadonlyProfile from "../assets/policy/profiles/dropbox-readonly.v0.json" with { type: "json" };
import microsoft365ReadonlyProfile from "../assets/policy/profiles/microsoft365-readonly.v0.json" with { type: "json" };
import notionReadonlyProfile from "../assets/policy/profiles/notion-readonly.v0.json" with { type: "json" };
import spotifyReadonlyProfile from "../assets/policy/profiles/spotify-readonly.v0.json" with { type: "json" };
import stripeReadonlyProfile from "../assets/policy/profiles/stripe-readonly.v0.json" with { type: "json" };
import plaidReadonlyProfile from "../assets/policy/profiles/plaid-readonly.v0.json" with { type: "json" };
import linearReadonlyProfile from "../assets/policy/profiles/linear-readonly.v0.json" with { type: "json" };
import { captureFeedbackBundle } from "./feedback-capture-client.js";
import { recordTrainingModeEvent, trainingModeEnabled } from "./training-mode.js";

const INTENT_LAB_STORAGE_KEY = "dream.intent-lab.bundle.v1";
const INTENT_LAB_SCHEMA_VERSION = 2;
const INTENT_LAB_MAX_SAMPLES = 1024;

const POLICY_PROFILE_PRESETS = Object.freeze({
  "google-readonly": googleReadonlyProfile,
  "github-readonly": githubReadonlyProfile,
  "slack-readonly": slackReadonlyProfile,
  "dropbox-readonly": dropboxReadonlyProfile,
  "microsoft365-readonly": microsoft365ReadonlyProfile,
  "notion-readonly": notionReadonlyProfile,
  "spotify-readonly": spotifyReadonlyProfile,
  "stripe-readonly": stripeReadonlyProfile,
  "plaid-readonly": plaidReadonlyProfile,
  "linear-readonly": linearReadonlyProfile
});

let _ui = null;
let _state = null;
let _deps = null;

export function initIntentLab(ui, state, deps) {
  _ui = ui;
  _state = state;
  _deps = deps;
}

export { INTENT_LAB_SCHEMA_VERSION };

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function safeCloneJSON(value) {
  if (value == null) return null;
  try { return JSON.parse(JSON.stringify(value)); } catch { return null; }
}

export function loadIntentLabSamplesFromStorage() {
  try {
    const raw = localStorage.getItem(INTENT_LAB_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!isObj(parsed) || !Array.isArray(parsed.samples)) return [];
    return parsed.samples.slice(0, INTENT_LAB_MAX_SAMPLES);
  } catch { return []; }
}

export function persistIntentLabSamplesToStorage(samples) {
  try {
    localStorage.setItem(INTENT_LAB_STORAGE_KEY, JSON.stringify({
      schemaVersion: INTENT_LAB_SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      sampleCount: Array.isArray(samples) ? samples.length : 0,
      samples: Array.isArray(samples) ? samples : []
    }));
  } catch {}
}

function parseIntentLabExpectedEffects(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return [];
  const unique = new Set();
  for (const token of raw.split(/[\s,]+/)) {
    const effectType = String(token || "").trim();
    if (!effectType) continue;
    unique.add(effectType);
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

function parseIntentLabExpectedSpans(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf(":");
    if (sep <= 0) {
      out.push({ kind: "any", text: trimmed });
      continue;
    }
    const kind = trimmed.slice(0, sep).trim();
    const text = trimmed.slice(sep + 1).trim();
    if (kind && text) out.push({ kind, text });
  }
  return out;
}

export function intentLabExpectedConfigFromUi() {
  const normalizeExpected = (value) => {
    const raw = String(value || "").trim().toLowerCase();
    return raw || "any";
  };
  return {
    primaryFrameId: String(_ui.intentLabExpectedPrimaryFrame?.value || "").trim(),
    sourceExpectation: normalizeExpected(_ui.intentLabExpectedSource?.value),
    requiredEffects: parseIntentLabExpectedEffects(_ui.intentLabExpectedEffects?.value),
    spans: parseIntentLabExpectedSpans(_ui.intentLabExpectedSpans?.value)
  };
}

export function resolveIntentLabPolicyContext({ preset = "demo_allowlist", origin }) {
  const profile = POLICY_PROFILE_PRESETS[String(preset || "")];
  if (profile) return safeCloneJSON(profile);
  const base = _deps.demoPolicyForOrigin(origin);
  if (String(preset || "") !== "deny_network") return base;
  return {
    ...base,
    policyId: "dream-intent-lab-deny-network.v0",
    modes: { ...base.modes, network: "deny" }
  };
}

export function resolveIntentLabEnvContext({ preset = "browser_full" } = {}) {
  const allEffects = _deps.resolveSupportedEffectTypes();
  if (String(preset || "") !== "offline_minimal") {
    return {
      supportedEffectTypes: allEffects,
      supportsWebGPU: !!navigator.gpu,
      supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory),
      supportsFilePicker: typeof window.showOpenFilePicker === "function"
    };
  }
  const offlineEffects = allEffects.filter((effectType) => ![
    "Net.Fetch", "Auth.Token.Resolve", "Provider.Read", "Share.Handoff"
  ].includes(effectType));
  return {
    supportedEffectTypes: offlineEffects,
    supportsWebGPU: false, supportsOPFS: false, supportsFilePicker: false
  };
}

function requiredEffectSetFromTaskContract(taskContract) {
  const out = new Set();
  for (const ref of Array.isArray(taskContract?.capabilityRefs) ? taskContract.capabilityRefs : []) {
    const effectType = String(ref?.effectType || "").trim();
    if (effectType && ref?.required !== false) out.add(effectType);
  }
  for (const ref of Array.isArray(taskContract?.manifestEnvelopeRefs) ? taskContract.manifestEnvelopeRefs : []) {
    const effectType = String(ref?.effectType || "").trim();
    if (effectType && ref?.required !== false) out.add(effectType);
  }
  for (const cap of Array.isArray(taskContract?.requiredCaps) ? taskContract.requiredCaps : []) {
    for (const effectTypeRaw of Array.isArray(cap?.effectTypes) ? cap.effectTypes : []) {
      const effectType = String(effectTypeRaw || "").trim();
      if (effectType) out.add(effectType);
    }
  }
  return out;
}

function actualSpanText(intentText, span) {
  const text = String(intentText || "");
  const start = Number(span?.charStart);
  const end = Number(span?.charEnd);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) return "";
  return text.slice(start, end);
}

export function evaluateIntentLabExpectations({ taskContract, expected, intentText = "" }) {
  const mismatches = [];
  const expectedFrameId = String(expected?.primaryFrameId || "").trim();
  const actualFrameId = String(taskContract?.frameRefs?.primary?.frameId || "").trim();
  if (expectedFrameId && actualFrameId !== expectedFrameId) {
    mismatches.push({
      type: "frame_ref",
      field: "primary",
      expected: expectedFrameId,
      actual: actualFrameId || "(missing)"
    });
  }

  const expectedSource = String(expected?.sourceExpectation || "").trim().toLowerCase();
  const actualSource = String(taskContract?.sourceExpectation?.kind || "").trim().toLowerCase();
  if (expectedSource && expectedSource !== "any" && actualSource !== expectedSource) {
    mismatches.push({
      type: "source_expectation",
      expected: expectedSource,
      actual: actualSource || "(missing)"
    });
  }

  const requiredActual = requiredEffectSetFromTaskContract(taskContract);
  const expectedEffects = Array.isArray(expected?.requiredEffects) ? expected.requiredEffects.map(String).filter(Boolean) : [];
  for (const effectType of expectedEffects) {
    if (!requiredActual.has(effectType)) {
      mismatches.push({ type: "required_effect", expected: effectType, actual: "missing" });
    }
  }

  const actualSpans = Array.isArray(taskContract?.spans) ? taskContract.spans : [];
  for (const expectedSpan of Array.isArray(expected?.spans) ? expected.spans : []) {
    const expectedKind = String(expectedSpan?.kind || "").trim();
    const expectedText = String(expectedSpan?.text || "").trim();
    if (!expectedText) continue;
    const matched = actualSpans.some((span) => {
      const kind = String(span?.kind || "").trim();
      if (expectedKind && expectedKind !== "any" && kind !== expectedKind) return false;
      return actualSpanText(intentText, span) === expectedText;
    });
    if (!matched) {
      mismatches.push({
        type: "span_pointer",
        expected: expectedKind && expectedKind !== "any" ? `${expectedKind}:${expectedText}` : expectedText,
        actual: "missing"
      });
    }
  }

  return {
    pass: mismatches.length === 0,
    mismatches,
    actualPrimaryFrameId: actualFrameId || null,
    actualSourceExpectation: actualSource || null,
    actualRequiredEffects: Array.from(requiredActual).sort((a, b) => a.localeCompare(b)),
    actualSpanKinds: Array.from(new Set(actualSpans.map((span) => String(span?.kind || "")).filter(Boolean))).sort((a, b) => a.localeCompare(b))
  };
}

function summarizeIntentLabLastRun(snapshot) {
  if (!isObj(snapshot)) return "none";
  if (snapshot.error) return "error";
  return snapshot.pass ? "pass" : "fail";
}

function summarizeCaptureStatus(snapshot) {
  if (!isObj(snapshot)) return "none";
  if (snapshot.status === "saved") return `saved:${snapshot.relativePath || "repo"}`;
  if (snapshot.status === "error") return `error:${snapshot.message || "unknown"}`;
  return String(snapshot.status || "unknown");
}

export function renderIntentLabPanel() {
  if (!_ui || !_state || !_ui.intentLabView || !_ui.intentLabText) return;
  const sampleCount = Array.isArray(_state.intentLabSamples) ? _state.intentLabSamples.length : 0;
  const lastLabel = summarizeIntentLabLastRun(_state.intentLabLastRun);
  const captureLabel = summarizeCaptureStatus(_state.intentLabCaptureLast);
  const inFlight = !!_state.intentLabRunInFlight;
  _ui.intentLabView.textContent = `intent lab: ${inFlight ? "running" : "idle"} • samples=${sampleCount} • last=${lastLabel} • capture=${captureLabel}`;

  const last = isObj(_state.intentLabLastRun) ? {
    runId: _state.intentLabLastRun.runId, capturedAt: _state.intentLabLastRun.capturedAt,
    policyPreset: _state.intentLabLastRun.policyPreset, envPreset: _state.intentLabLastRun.envPreset,
    artifactKind: _state.intentLabLastRun.artifactKind || "task_contract",
    pass: !!_state.intentLabLastRun.pass,
    mismatchCount: Array.isArray(_state.intentLabLastRun.mismatches) ? _state.intentLabLastRun.mismatches.length : 0,
    observed: _state.intentLabLastRun.observed ? {
      contractId: _state.intentLabLastRun.observed.taskContract?.contractId || null,
      primaryFrameId: _state.intentLabLastRun.observed.taskContract?.frameRefs?.primary?.frameId || null,
      sourceExpectation: _state.intentLabLastRun.observed.taskContract?.sourceExpectation?.kind || null,
      requiredEffects: _state.intentLabLastRun.observed.requiredEffects || [],
      readoutKinds: _state.intentLabLastRun.observed.readoutKinds || []
    } : null,
    mismatches: _state.intentLabLastRun.mismatches || [],
    error: _state.intentLabLastRun.error || null
  } : null;
  _ui.intentLabText.textContent = JSON.stringify({
    schemaVersion: INTENT_LAB_SCHEMA_VERSION, sampleCount, inFlight, last,
    capture: isObj(_state.intentLabCaptureLast) ? _state.intentLabCaptureLast : null,
    recent: (Array.isArray(_state.intentLabSamples) ? _state.intentLabSamples : [])
      .slice(-5).map((sample) => ({
        sampleId: sample.sampleId, capturedAt: sample.capturedAt, label: sample.label,
        pass: !!sample.pass,
        mismatchCount: Array.isArray(sample.mismatches) ? sample.mismatches.length : 0,
        reason: sample.reason || null
      }))
  }, null, 2);

  const canLabelLast = isObj(_state.intentLabLastRun) && !_state.intentLabLastRun.error;
  if (_ui.intentLabRun) _ui.intentLabRun.disabled = !!_state.runInFlight || !!_state.modelLoading || !!_state.intentLabRunInFlight;
  if (_ui.intentLabMarkGood) _ui.intentLabMarkGood.disabled = !canLabelLast || !!_state.intentLabRunInFlight;
  if (_ui.intentLabMarkWeak) _ui.intentLabMarkWeak.disabled = !canLabelLast || !!_state.intentLabRunInFlight;
  if (_ui.intentLabMarkBad) _ui.intentLabMarkBad.disabled = !canLabelLast || !!_state.intentLabRunInFlight;
  if (_ui.intentLabDownload) _ui.intentLabDownload.disabled = sampleCount <= 0;
  if (_ui.intentLabClear) _ui.intentLabClear.disabled = sampleCount <= 0;
}

async function captureIntentLabBundleToServer({ samples = null } = {}) {
  const payload = buildIntentLabBundleExport({ samples });
  try {
    const result = await captureFeedbackBundle({ bundleType: "intent_lab", payload });
    _state.intentLabCaptureLast = {
      status: "saved",
      capturedAt: new Date().toISOString(),
      relativePath: result?.capture?.relativePath || null,
      sampleCount: result?.capture?.sampleCount || payload.sampleCount || 0,
      watcher: result?.feedbackWatcher || null
    };
    renderIntentLabPanel();
    return true;
  } catch (err) {
    _state.intentLabCaptureLast = {
      status: "error",
      capturedAt: new Date().toISOString(),
      message: err?.message || String(err)
    };
    renderIntentLabPanel();
    return false;
  }
}

export function pushIntentLabSample({ label }) {
  if (!isObj(_state.intentLabLastRun) || _state.intentLabLastRun.error) {
    _deps.showErrorModal("No Intent Test To Label", "Run Intent Test first.");
    return;
  }
  const normalizedLabel = String(label || "").trim().toLowerCase();
  if (!["good", "weak", "bad"].includes(normalizedLabel)) {
    throw new Error(`pushIntentLabSample: unsupported label "${label}"`);
  }
  const reasonRaw = String(_ui.intentLabNotes?.value || "").trim();
  const sample = {
    schemaVersion: INTENT_LAB_SCHEMA_VERSION,
    sampleId: `intent_sample_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: new Date().toISOString(),
    label: normalizedLabel,
    reason: reasonRaw || null,
    ...safeCloneJSON(_state.intentLabLastRun)
  };
  _state.intentLabSamples.push(sample);
  if (_state.intentLabSamples.length > INTENT_LAB_MAX_SAMPLES) {
    _state.intentLabSamples = _state.intentLabSamples.slice(-INTENT_LAB_MAX_SAMPLES);
  }
  persistIntentLabSamplesToStorage(_state.intentLabSamples);
  renderIntentLabPanel();
  void recordTrainingModeEvent({
    eventType: "intent_lab_label",
    targetFamilies: ["intent_projector"],
    payload: {
      sample: safeCloneJSON(sample)
    }
  });
  if (trainingModeEnabled()) void captureIntentLabBundleToServer({ samples: [sample] });
}

export function buildIntentLabBundleExport({ samples = null } = {}) {
  const sourceSamples = Array.isArray(samples) ? samples : (Array.isArray(_state.intentLabSamples) ? _state.intentLabSamples : []);
  return {
    schemaVersion: INTENT_LAB_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: {
      url: location.href,
      stageBackend: _deps.resolveStageBackend(),
      embedModelId: String(_deps.getEmbedProvider()?.embedModelId || "")
    },
    sampleCount: sourceSamples.length,
    samples: safeCloneJSON(sourceSamples)
  };
}

function downloadIntentLabBundlePayload(payload) {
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
  link.download = `dream-intent-lab.${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function downloadIntentLabBundle() {
  if (!Array.isArray(_state.intentLabSamples) || _state.intentLabSamples.length === 0) {
    _deps.showErrorModal("No Intent Lab Samples", "Capture at least one labeled intent test before saving.");
    return;
  }
  const payload = buildIntentLabBundleExport();
  const saved = await captureIntentLabBundleToServer();
  if (!saved) downloadIntentLabBundlePayload(payload);
}

export function clearIntentLabSamples() {
  _state.intentLabSamples = [];
  persistIntentLabSamplesToStorage(_state.intentLabSamples);
  renderIntentLabPanel();
}
