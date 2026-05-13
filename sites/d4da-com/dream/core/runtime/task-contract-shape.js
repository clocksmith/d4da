import { sha256HexJSON } from "../util/hash.js";
import { isObj } from "../util/helpers.js";

// task-contract-shape.js
//
// Computes a structural fingerprint of a TaskContract — the *skeleton* without
// text, free-form goals, embedding hashes, or revision metadata. Two intents
// that decode to the same frame, capability mask, slot signature, and source
// expectation produce the same shape key. This is the cache-key primitive for
// the in-session graph-reduction layer (see docs/speculative-runtime.md).
//
// Hashing rules — designed for generalization, not exact replay:
//   - frameId, workflowArchetype, domainTags, goalVerbs, objectTypes are kept
//     as-is (these come from the locked task-frame asset, not from intent text)
//   - capabilityRefs are reduced to sorted effectType list + family weights
//   - manifestEnvelopeRefs are reduced to (componentId, version, effectType)
//     tuples sorted, hashes dropped (manifest hashes change per release; we
//     want shape stability across releases for the same component identity)
//   - stateSlots/actionSlots are reduced to (slotId, role, shape, required)
//   - sourceExpectation kind is kept; specific span references are dropped
//   - riskLevel, uxMode, designIntent.archetype are kept
//   - All free text (goal, span text hashes, readout values, span charStarts,
//     query/embed/prompt hashes, contractId, createdAt, revisionRef,
//     provenance) is dropped
//
// The result is a deterministic JSON object you can store and inspect.
// shapeKey is sha256(stableStringify(shapeFingerprint)) so two equal
// fingerprints produce identical keys.

function effectFamily(effectType) {
  const head = String(effectType || "").split(".")[0];
  return head.toLowerCase();
}

function reduceCapabilityRefs(refs) {
  if (!Array.isArray(refs)) return [];
  return refs
    .map((ref) => ({
      effectType: String(ref?.effectType || ""),
      required: !!ref?.required
    }))
    .filter((row) => row.effectType)
    .sort((a, b) => a.effectType.localeCompare(b.effectType));
}

function reduceRequiredCaps(caps) {
  if (!Array.isArray(caps)) return [];
  return caps
    .map((cap) => ({
      family: String(cap?.family || "").toLowerCase(),
      effectTypes: Array.isArray(cap?.effectTypes)
        ? Array.from(new Set(cap.effectTypes.map(String))).sort((a, b) => a.localeCompare(b))
        : []
    }))
    .filter((row) => row.family)
    .sort((a, b) => a.family.localeCompare(b.family));
}

function reduceManifestEnvelopeRefs(refs) {
  if (!Array.isArray(refs)) return [];
  const seen = new Set();
  const out = [];
  for (const ref of refs) {
    const componentId = String(ref?.componentId || "");
    const version = String(ref?.version || "");
    const effectType = String(ref?.effectType || "");
    if (!componentId) continue;
    const key = `${componentId}@${version}|${effectType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ componentId, version, effectType, required: !!ref?.required });
  }
  out.sort((a, b) =>
    a.componentId.localeCompare(b.componentId)
    || a.version.localeCompare(b.version)
    || a.effectType.localeCompare(b.effectType));
  return out;
}

function reduceSlots(slots) {
  if (!Array.isArray(slots)) return [];
  return slots
    .map((slot) => ({
      slotId: String(slot?.slotId || ""),
      role: String(slot?.role || ""),
      shape: String(slot?.shape || ""),
      required: !!slot?.required
    }))
    .filter((row) => row.slotId)
    .sort((a, b) => a.slotId.localeCompare(b.slotId));
}

function reduceDataDeps(deps) {
  if (!Array.isArray(deps)) return [];
  return deps
    .map((dep) => ({
      shape: String(dep?.shape || ""),
      required: !!dep?.required
    }))
    .filter((row) => row.shape)
    .sort((a, b) => a.shape.localeCompare(b.shape));
}

function reduceSourceExpectation(src) {
  if (!isObj(src)) return null;
  return {
    kind: String(src.kind || "self_contained"),
    required: !!src.required
  };
}

function reduceDesignIntent(d) {
  if (!isObj(d)) return null;
  return {
    archetype: String(d.archetype || ""),
    layoutBias: String(d.layoutBias || ""),
    primaryAction: typeof d.primaryAction === "string" ? slotShape(d.primaryAction) : ""
  };
}

function slotShape(slotId) {
  const id = String(slotId || "");
  const at = id.indexOf("@");
  return at > 0 ? id.slice(0, at) : id.split(":")[0];
}

function reduceFrameRefs(frameRefs) {
  if (!isObj(frameRefs)) return null;
  const primary = isObj(frameRefs.primary) ? String(frameRefs.primary.frameId || "") : "";
  const secondary = Array.isArray(frameRefs.secondary)
    ? frameRefs.secondary.map((row) => String(row?.frameId || "")).filter(Boolean).sort()
    : [];
  if (!primary && !secondary.length) return null;
  return { primary, ...(secondary.length ? { secondary } : {}) };
}

function reduceIntentSignals(signals) {
  if (!isObj(signals)) return null;
  // Mood, density, and view-scope mode are structural — they shape the
  // emitted CG (theme, list count, layout). Color is text-derived and
  // intentionally noisy: same shape with different color tints should
  // share the cache entry, with color applied as a post-hoc tint.
  return {
    mood: Array.isArray(signals.mood)
      ? Array.from(new Set(signals.mood.map(String))).sort()
      : [],
    density: String(signals.density || "normal"),
    viewScope: isObj(signals.viewScope)
      ? { mode: String(signals.viewScope.mode || "default") }
      : null
  };
}

export function taskContractShapeFingerprint(taskContract) {
  if (!isObj(taskContract)) {
    throw new Error("taskContractShapeFingerprint: taskContract must be an object");
  }
  return Object.freeze({
    workflowArchetype: String(taskContract.workflowArchetype || ""),
    domainTags: Array.isArray(taskContract.domainTags)
      ? taskContract.domainTags.map(String).sort()
      : [],
    goalVerbs: Array.isArray(taskContract.goalVerbs)
      ? Array.from(new Set(taskContract.goalVerbs.map((v) => String(v).toLowerCase()))).sort()
      : [],
    objectTypes: Array.isArray(taskContract.objectTypes)
      ? Array.from(new Set(taskContract.objectTypes.map((v) => String(v).toLowerCase()))).sort()
      : [],
    frameRefs: reduceFrameRefs(taskContract.frameRefs),
    riskLevel: String(taskContract.riskLevel || ""),
    uxMode: String(taskContract.uxMode || ""),
    designIntent: reduceDesignIntent(taskContract.designIntent),
    requiredCaps: reduceRequiredCaps(taskContract.requiredCaps),
    capabilityRefs: reduceCapabilityRefs(taskContract.capabilityRefs),
    manifestEnvelopeRefs: reduceManifestEnvelopeRefs(taskContract.manifestEnvelopeRefs),
    stateSlots: reduceSlots(taskContract.stateSlots),
    actionSlots: reduceSlots(taskContract.actionSlots),
    dataDeps: reduceDataDeps(taskContract.dataDeps),
    sourceExpectation: reduceSourceExpectation(taskContract.sourceExpectation),
    intentSignals: reduceIntentSignals(taskContract.intentSignals)
  });
}

export function taskContractShapeKey(taskContract) {
  const fp = taskContractShapeFingerprint(taskContract);
  return sha256HexJSON(fp);
}

// Per-component shape key. Uses the manifestEnvelopeRefs entry for this
// componentId plus the global structural context (frame + capability mask)
// that determines how the component is parameterized at compile time. Two
// CGs that selected the same component for the same task-frame slot produce
// the same component shape key, even when the surrounding bundles differ.
export function componentShapeKey(taskContract, componentId) {
  if (!isObj(taskContract)) {
    throw new Error("componentShapeKey: taskContract required");
  }
  const id = String(componentId || "");
  if (!id) throw new Error("componentShapeKey: componentId required");
  const refs = reduceManifestEnvelopeRefs(taskContract.manifestEnvelopeRefs)
    .filter((row) => row.componentId === id);
  const fp = taskContractShapeFingerprint(taskContract);
  return sha256HexJSON({
    componentId: id,
    componentRefs: refs,
    frameId: fp.frameRefs?.primary || "",
    workflowArchetype: fp.workflowArchetype,
    requiredCaps: fp.requiredCaps,
    riskLevel: fp.riskLevel,
    uxMode: fp.uxMode
  });
}

// situationWindowKey hashes the local-state context (today's weather, recent
// activity, calendar window summary) at a coarse resolution so cache lookups
// generalize across "right now" — e.g. two friday-night plans on adjacent
// minutes share the same window key. Resolution defaults to 15 minutes.
export function situationWindowKey(situationFrame, { resolutionMinutes = 15 } = {}) {
  if (!isObj(situationFrame)) return sha256HexJSON({ kind: "empty" });
  const tBucket = (() => {
    const t = situationFrame.timestamp || situationFrame.nowIso || null;
    if (!t) return null;
    const ms = Date.parse(t);
    if (!Number.isFinite(ms)) return null;
    const bucketMs = Math.max(1, Math.floor(resolutionMinutes)) * 60 * 1000;
    return Math.floor(ms / bucketMs);
  })();
  const reduced = {
    timezoneId: String(situationFrame.timezoneId || situationFrame.timezone || ""),
    timeBucket: tBucket,
    domain: String(situationFrame.domain || ""),
    activeArtifactKinds: Array.isArray(situationFrame.activeArtifacts)
      ? situationFrame.activeArtifacts
          .map((a) => String(a?.kind || ""))
          .filter(Boolean)
          .sort()
      : [],
    opportunityIds: Array.isArray(situationFrame.opportunities)
      ? situationFrame.opportunities
          .map((o) => String(o?.id || o?.opportunityId || ""))
          .filter(Boolean)
          .sort()
      : []
  };
  return sha256HexJSON(reduced);
}

// stageOutputKey produces a per-stage cache key. The stage name (e.g.
// "component_synthesis", "compose", "selection_priors") is part of the key
// so different stages don't collide. The shapeKey carries the structural
// context, and the optional contextKey lets stages add stage-specific
// scoping (e.g. policy hash, env-caps hash, situation window).
export function stageOutputKey({ stageName, shapeKey, contextKey = null }) {
  const stage = String(stageName || "");
  if (!stage) throw new Error("stageOutputKey: stageName required");
  const shape = String(shapeKey || "");
  if (!shape) throw new Error("stageOutputKey: shapeKey required");
  return sha256HexJSON({
    stage,
    shape,
    ...(contextKey ? { contextKey: String(contextKey) } : {})
  });
}
