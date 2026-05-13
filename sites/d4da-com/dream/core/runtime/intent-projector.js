import { sha256HexBytes, sha256HexJSON, sha256HexString } from "../util/hash.js";
import { clamp01, isObj } from "../util/helpers.js";
import {
  retrieveTaskFrames,
  taskFrameRefFromRetrieval,
  validateTaskFrameAsset
} from "./task-frame-asset.js";
import { extractIntentSignals } from "./intent-signals.js";

const PROJECTOR_ID = "task-contract-projector.asset-frame-v0";
const PROJECTOR_VERSION = "v0";

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

function queryEmbeddingHash(queryEmbedding) {
  return toHashObject(
    sha256HexBytes(
      new Uint8Array(
        queryEmbedding.buffer.slice(
          queryEmbedding.byteOffset,
          queryEmbedding.byteOffset + queryEmbedding.byteLength
        )
      )
    )
  );
}

function normalizeHash(value, label) {
  if (isObj(value) && value.alg === "sha256" && typeof value.hex === "string") return value;
  if (typeof value === "string" && value) return toHashObject(value);
  throw new Error(`${label}: sha256 hash required`);
}

function normalizeQueryEmbedding(input) {
  const q = input?.queryEmbedding instanceof Float32Array
    ? input.queryEmbedding
    : (input?.embedding instanceof Float32Array ? input.embedding : null);
  if (!(q instanceof Float32Array)) throw new Error("intentProjectorProvider.project: queryEmbedding required");
  for (let i = 0; i < q.length; i++) {
    if (!Number.isFinite(q[i])) throw new Error(`intentProjectorProvider.project: non-finite queryEmbedding at index ${i}`);
  }
  const embedModelId = String(input?.embedModelId || input?.embedding?.embedModelId || "");
  if (!embedModelId) throw new Error("intentProjectorProvider.project: embedModelId required");
  const embedModelHash = normalizeHash(input?.embedModelHash, "intentProjectorProvider.project: embedModelHash");
  const qHash = input?.queryEmbeddingHash
    ? normalizeHash(input.queryEmbeddingHash, "intentProjectorProvider.project: queryEmbeddingHash")
    : queryEmbeddingHash(q);
  return {
    queryEmbedding: q,
    embedModelId,
    embedModelHash,
    queryEmbeddingHash: qHash,
    ...(input?.promptHash ? { promptHash: normalizeHash(input.promptHash, "intentProjectorProvider.project: promptHash") } : {})
  };
}

function readout(kind, value, confidence = null) {
  const hash = toHashObject(sha256HexJSON({ kind, value }));
  return {
    readoutId: `readout:${kind}:${hash.hex.slice(0, 12)}`,
    kind,
    value,
    hash,
    ...(Number.isFinite(confidence) ? { confidence: clamp01(confidence) } : {})
  };
}

function spanPointer({ text, kind, charStart, charEnd, ref = null }) {
  const slice = text.slice(charStart, charEnd);
  return {
    spanId: `span:${kind}:${sha256HexString(`${kind}:${charStart}:${charEnd}:${slice}`).slice(0, 12)}`,
    kind,
    charStart,
    charEnd,
    textHash: toHashObject(sha256HexString(slice)),
    ...(ref ? { ref } : {})
  };
}

function collectRegexSpans({ text, kind, regex, refPrefix = null }) {
  const spans = [];
  for (const match of text.matchAll(regex)) {
    const charStart = match.index ?? -1;
    if (charStart < 0) continue;
    const charEnd = charStart + String(match[0] || "").length;
    spans.push(spanPointer({
      text,
      kind,
      charStart,
      charEnd,
      ref: refPrefix ? `${refPrefix}:${match[0]}` : null
    }));
  }
  return spans;
}

function extractSpans(text) {
  const spans = [
    ...collectRegexSpans({
      text,
      kind: "url",
      regex: /https?:\/\/[^\s<>"')]+/g,
      refPrefix: "url"
    }),
    ...collectRegexSpans({
      text,
      kind: "file_ref",
      regex: /\b[A-Za-z0-9_.-]+\.(?:csv|json|txt|md)\b/g,
      refPrefix: "file"
    }),
    ...collectRegexSpans({
      text,
      kind: "date_ref",
      regex: /\b(?:\d{4}-\d{2}-\d{2}|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
      refPrefix: "date"
    }),
    ...collectRegexSpans({
      text,
      kind: "provider_ref",
      regex: /\b(?:my\s+(?:calendar|contacts|inbox|files|docs)|from\s+my\s+(?:calendar|contacts|inbox|files|docs))\b/gi,
      refPrefix: "provider"
    }),
    ...collectRegexSpans({
      text,
      kind: "negation",
      regex: /\b(?:no|not|without|except|skip|avoid|hate|hated)\s+([A-Za-z][A-Za-z-]{1,32}(?:\s+[A-Za-z][A-Za-z-]{1,32}){0,2})\b/gi,
      refPrefix: "negation"
    })
  ];

  const quoted = [
    ...collectRegexSpans({ text, kind: "quoted_text", regex: /"[^"\n]{2,240}"/g }),
    ...collectRegexSpans({ text, kind: "quoted_text", regex: /'[^'\n]{2,240}'/g })
  ];
  spans.push(...quoted);

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1 && text.length >= 80) {
    const firstBreak = text.search(/\r?\n/);
    if (firstBreak >= 0 && firstBreak + 1 < text.length) {
      spans.push(spanPointer({
        text,
        kind: "selected_text",
        charStart: firstBreak + 1,
        charEnd: text.length
      }));
    }
  }

  const seen = new Set();
  return spans.filter((span) => {
    const key = `${span.kind}:${span.charStart}:${span.charEnd}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return span.charEnd > span.charStart;
  }).sort((a, b) => (a.charStart - b.charStart) || a.kind.localeCompare(b.kind));
}

function modelFrameRow(readoutModel, frameId) {
  const rows = readoutModel?.frameRowsById;
  return isObj(rows) ? rows[String(frameId || "")] || null : null;
}

function sourceExpectation({ spans, frame, readoutModel = null }) {
  const byKind = new Map(spans.map((span) => [span.kind, span]));
  if (byKind.has("file_ref")) {
    return { kind: "imported_file", required: true, references: [byKind.get("file_ref").spanId] };
  }
  if (byKind.has("url")) {
    return { kind: "external_url", required: true, references: [byKind.get("url").spanId] };
  }
  if (byKind.has("selected_text")) {
    return { kind: "selected_text", required: false, references: [byKind.get("selected_text").spanId] };
  }
  if (byKind.has("provider_ref")) {
    return { kind: "provider_read", required: true, references: [byKind.get("provider_ref").spanId] };
  }
  const modelSource = modelFrameRow(readoutModel, frame?.frameId)?.sourceExpectation;
  if (isObj(modelSource) && modelSource.kind) {
    return {
      kind: String(modelSource.kind),
      required: !!modelSource.required,
      ...(Array.isArray(modelSource.references) && modelSource.references.length
        ? { references: modelSource.references.map(String) }
        : {})
    };
  }
  const effectTypes = new Set(frame.effectTypes || []);
  if (effectTypes.has("Provider.Read")) return { kind: "provider_read", required: true };
  return { kind: "self_contained", required: false };
}

function riskLevel(frame) {
  const risk = String(frame?.riskClass || "").toLowerCase();
  if (risk === "high") return "strict";
  if (risk === "low") return "relaxed";
  return "balanced";
}

function uxMode(frame) {
  const ux = new Set((frame?.uxArchetypes || []).map((v) => String(v).toLowerCase()));
  if (ux.has("dashboard") || ux.has("feed")) return "streaming_view";
  if (ux.has("viewer")) return "one_shot";
  if (ux.has("decision_board")) return "decision_board";
  if (ux.has("wizard") || ux.has("planner")) return "guided_task";
  return "interactive_edit";
}

function designArchetype(frame) {
  const allowed = new Set(["planner", "feed", "viewer", "editor", "transactor", "decision_board", "dashboard", "wizard"]);
  for (const ux of frame?.uxArchetypes || []) {
    const id = String(ux || "");
    if (allowed.has(id)) return id;
  }
  return "planner";
}

function densityForFrame(frame, readoutModel = null) {
  const modelDensity = modelFrameRow(readoutModel, frame?.frameId)?.controls?.density;
  if (Number.isFinite(Number(modelDensity))) return clamp01(modelDensity);
  const archetype = designArchetype(frame);
  if (archetype === "dashboard" || archetype === "feed") return 0.72;
  if (archetype === "viewer") return 0.44;
  if (archetype === "wizard") return 0.52;
  if (archetype === "decision_board") return 0.62;
  return 0.56;
}

function capabilityRows(frame, readoutId, readoutModel = null) {
  const seen = new Set();
  const refs = [];
  const allowedEffectTypes = new Set(
    Array.isArray(modelFrameRow(readoutModel, frame?.frameId)?.effectTypes)
      ? modelFrameRow(readoutModel, frame?.frameId).effectTypes.map(String)
      : []
  );
  for (const ref of frame.manifestEnvelopeRefs || []) {
    const effectType = String(ref.effectType || "");
    if (!effectType || seen.has(effectType)) continue;
    if (allowedEffectTypes.size && !allowedEffectTypes.has(effectType)) continue;
    seen.add(effectType);
    refs.push({
      capabilityRefId: `cap:${effectType}`,
      effectType,
      required: true,
      weight: 1,
      readoutId
    });
  }
  refs.sort((a, b) => a.effectType.localeCompare(b.effectType));
  return refs;
}

function compatibilityCaps(capabilityRefs) {
  const byFamily = new Map();
  for (const ref of capabilityRefs) {
    const family = String(ref.effectType || "").split(".")[0].toLowerCase();
    if (!family) continue;
    const row = byFamily.get(family) || { family, weight: 0, effectTypes: [] };
    row.weight = Math.max(row.weight, clamp01(ref.weight ?? 0.5));
    if (!row.effectTypes.includes(ref.effectType)) row.effectTypes.push(ref.effectType);
    byFamily.set(family, row);
  }
  return Array.from(byFamily.values())
    .map((row) => ({ ...row, effectTypes: row.effectTypes.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

function slotComponentBase(slotId) {
  const id = String(slotId || "");
  const at = id.indexOf("@");
  return at > 0 ? id.slice(0, at) : id.split(":")[0];
}

function slotRelevanceScore(slot, frame) {
  const componentBase = slotComponentBase(slot.slotId);
  const objectTypes = (frame.objectTypes || []).map((t) => String(t).toLowerCase());
  const goalVerbs = (frame.goalVerbs || []).map((v) => String(v).toLowerCase());
  const families = (frame.requiredCapabilityFamilies || []).map((v) => String(v).toLowerCase());
  let score = 0;
  for (const obj of objectTypes) {
    if (componentBase.toLowerCase().includes(obj)) { score += 4; break; }
  }
  for (const verb of goalVerbs) {
    if (componentBase.toLowerCase().includes(verb)) { score += 2; break; }
  }
  for (const fam of families) {
    if (componentBase.toLowerCase().includes(fam)) { score += 1; break; }
  }
  return score;
}

function sortSlots(slots, frame) {
  return slots.slice().sort((a, b) => {
    const sa = slotRelevanceScore(a, frame);
    const sb = slotRelevanceScore(b, frame);
    if (sa !== sb) return sb - sa;
    if (a.required !== b.required) return a.required ? -1 : 1;
    return String(a.slotId).localeCompare(String(b.slotId));
  });
}

function slotRows(frame) {
  const stateSlots = [];
  const actionSlots = [];
  const actionComponents = new Set(
    (frame.componentRefs || [])
      .filter((ref) => String(ref.componentId || "").includes(".action."))
      .map((ref) => ref.componentId)
  );
  for (const slot of frame.slotSchemas || []) {
    const row = {
      slotId: String(slot.slotId || ""),
      role: String(slot.role || "state"),
      shape: String(slot.shape || "unknown.v0"),
      required: !!slot.required
    };
    if (!row.slotId) continue;
    if (actionComponents.has(slot.componentId) || row.role === "event_out") actionSlots.push(row);
    else stateSlots.push(row);
  }
  return {
    stateSlots: sortSlots(stateSlots, frame).slice(0, 24),
    actionSlots: sortSlots(actionSlots, frame).slice(0, 12)
  };
}

function uncertaintyFromRetrieval(primary, secondary, readoutModel = null) {
  const modelUncertainty = modelFrameRow(readoutModel, primary?.frame?.frameId)?.uncertainty;
  if (isObj(modelUncertainty)) {
    const intent = clamp01(modelUncertainty.intent ?? modelUncertainty.overall ?? 0.25);
    const capability = clamp01(modelUncertainty.capability ?? modelUncertainty.overall ?? 0.25);
    const overall = clamp01(modelUncertainty.overall ?? Math.max(intent, capability));
    return { intent, capability, overall };
  }
  const primaryScore = clamp01(primary?.score ?? 0);
  const margin = secondary ? Math.max(0, primaryScore - clamp01(secondary.score)) : primaryScore;
  const overall = clamp01(1 - ((primaryScore * 0.7) + (margin * 0.3)));
  return {
    intent: overall,
    capability: clamp01(overall * 0.8),
    overall
  };
}

function applyFrameRankerModel(retrieved, readoutModel) {
  const biasByFrameId = readoutModel?.frameRanker?.biasByFrameId;
  if (!isObj(biasByFrameId)) return retrieved;
  return retrieved
    .map((row) => {
      const bias = Number(biasByFrameId[String(row?.frame?.frameId || "")] || 0);
      return {
        ...row,
        score: clamp01(row.score + (Number.isFinite(bias) ? bias : 0))
      };
    })
    .sort((a, b) => (b.score - a.score) || String(a.frame.frameId).localeCompare(String(b.frame.frameId)))
    .map((row, rank) => ({ ...row, rank }));
}

export function projectTaskContract({
  intentText,
  policy = null,
  envCaps = null,
  revisionRef,
  queryEmbedding,
  embedModelId,
  embedModelHash,
  queryEmbeddingHash: queryHash = null,
  promptHash = null,
  taskFrameAsset,
  nowIso,
  topK = 2,
  readoutModel = null,
  projectorId = PROJECTOR_ID,
  projectorVersion = PROJECTOR_VERSION,
  projectorSource = null
} = {}) {
  const text = String(intentText || "");
  if (!text.trim()) throw new Error("intentProjectorProvider.project: intentText required");
  if (!isObj(revisionRef) || typeof revisionRef.sessionId !== "string" || !Number.isInteger(revisionRef.revision)) {
    throw new Error("intentProjectorProvider.project: revisionRef required");
  }
  validateTaskFrameAsset(taskFrameAsset);
  const embedding = normalizeQueryEmbedding({
    queryEmbedding,
    embedModelId,
    embedModelHash,
    queryEmbeddingHash: queryHash,
    promptHash
  });

  const retrievedRaw = retrieveTaskFrames({
    taskFrameAsset,
    queryEmbedding: embedding.queryEmbedding,
    embedModelId: embedding.embedModelId,
    embedModelHash: embedding.embedModelHash,
    topK
  });
  const retrieved = applyFrameRankerModel(retrievedRaw, readoutModel).slice(0, Math.max(1, Math.floor(Number(topK) || 1)));
  const primary = retrieved[0];
  const secondary = retrieved.slice(1);
  const frame = primary.frame;
  const spans = extractSpans(text);
  const intentSignals = extractIntentSignals(text);
  const srcExpectation = sourceExpectation({ spans, frame, readoutModel });
  const frameReadout = readout("frame.primary", {
    frameId: frame.frameId,
    score: primary.score
  }, primary.score);
  const secondaryReadout = readout("frame.secondary", secondary.map((row) => ({
    frameId: row.frame.frameId,
    score: row.score
  })), secondary[0]?.score ?? null);
  const capabilityReadout = readout("capability.mask", uniqueEffectTypes(frame, readoutModel), primary.score);
  const capabilityRefs = capabilityRows(frame, capabilityReadout.readoutId, readoutModel);
  const sourceReadout = readout("source.expectation", srcExpectation, primary.score);
  const controlsReadout = readout("controls", {
    density: densityForFrame(frame, readoutModel),
    riskLevel: riskLevel(frame),
    uxMode: uxMode(frame),
    designArchetype: designArchetype(frame)
  }, primary.score);
  const uncertainty = uncertaintyFromRetrieval(primary, secondary[0] || null, readoutModel);
  const uncertaintyReadout = readout("uncertainty", uncertainty, clamp01(1 - uncertainty.overall));
  const spanReadout = readout("spans", spans.map((span) => ({
    spanId: span.spanId,
    kind: span.kind,
    charStart: span.charStart,
    charEnd: span.charEnd
  })), primary.score);
  const moodReadout = readout("intent.mood", intentSignals.mood, primary.score);
  const densityReadout = readout("intent.density", intentSignals.density, primary.score);
  const colorReadout = readout("intent.color", intentSignals.colors, primary.score);
  const viewScopeReadout = readout("intent.viewScope", intentSignals.viewScope, primary.score);
  const readouts = [
    frameReadout,
    secondaryReadout,
    capabilityReadout,
    sourceReadout,
    controlsReadout,
    uncertaintyReadout,
    spanReadout,
    moodReadout,
    densityReadout,
    colorReadout,
    viewScopeReadout
  ];
  const requiredCaps = compatibilityCaps(capabilityRefs);
  const { stateSlots, actionSlots } = slotRows(frame);
  const createdAt = String(nowIso || new Date().toISOString());
  const frameRefs = {
    primary: taskFrameRefFromRetrieval(primary, taskFrameAsset),
    ...(secondary.length
      ? { secondary: secondary.map((row) => taskFrameRefFromRetrieval(row, taskFrameAsset)) }
      : {})
  };
  const manifestEnvelopeRefs = (frame.manifestEnvelopeRefs || []).map((ref) => ({
    refId: ref.refId,
    effectType: ref.effectType,
    frameId: frame.frameId,
    componentId: ref.componentId,
    version: ref.version,
    manifestHash: ref.manifestHash,
    envelopeHash: ref.envelopeHash,
    required: ref.required !== false,
    weight: clamp01(ref.weight ?? 1)
  }));
  const designIntent = {
    archetype: designArchetype(frame),
    density: densityForFrame(frame, readoutModel),
    layoutBias: designArchetype(frame),
    tone: "neutral",
    primaryAction: actionSlots[0]?.slotId || "run",
    secondaryActions: actionSlots.slice(1, 4).map((slot) => slot.slotId)
  };
  const dataDeps = srcExpectation.required
    ? [{
        depId: `source:${srcExpectation.kind}`,
        shape: srcExpectation.kind,
        required: true
      }]
    : [];
  const body = {
    revisionRef: { sessionId: revisionRef.sessionId, revision: revisionRef.revision },
    createdAt,
    goal: text,
    workflowArchetype: frame.workflowArchetype,
    domainTags: frame.domain ? [frame.domain] : [],
    goalVerbs: frame.goalVerbs || [],
    objectTypes: frame.objectTypes || [],
    frameRefs,
    requiredCaps,
    optionalCaps: [],
    capabilityRefs,
    manifestEnvelopeRefs,
    stateSlots,
    actionSlots,
    dataDeps,
    sourceExpectation: srcExpectation,
    spans,
    riskLevel: riskLevel(frame),
    uxMode: uxMode(frame),
    designIntent,
    confidence: clamp01(primary.score),
    readouts,
    uncertainty,
    intentSignals: {
      mood: intentSignals.mood,
      density: intentSignals.density,
      color: intentSignals.color,
      colors: intentSignals.colors,
      viewScope: intentSignals.viewScope
    }
  };
  const outputHash = toHashObject(sha256HexJSON(body));
  const contractId = `tc_${sha256HexJSON({
    sessionId: revisionRef.sessionId,
    revision: revisionRef.revision,
    outputHash: outputHash.hex
  }).slice(0, 16)}`;
  const taskContract = Object.freeze({
    contractId,
    ...body,
    provenance: {
      sources: [
        { kind: "query-embedding", id: embedding.embedModelId, hash: embedding.queryEmbeddingHash },
        { kind: "task-frame-asset", id: taskFrameAsset.frameAssetId, hash: taskFrameAsset.assetHash },
        {
          kind: "projector",
          id: projectorId,
          hash: projectorSource?.hash || toHashObject(sha256HexJSON(readouts)),
          ...(projectorSource?.weightsHash ? { weightsHash: projectorSource.weightsHash } : {}),
          ...(projectorSource?.projectorConfigHash ? { projectorConfigHash: projectorSource.projectorConfigHash } : {})
        },
        ...(policy ? [{ kind: "policy", hash: toHashObject(sha256HexJSON(policy)) }] : []),
        ...(envCaps ? [{ kind: "env-caps", hash: toHashObject(sha256HexJSON(envCaps)) }] : [])
      ],
      outputHash,
      adapterId: projectorId,
      adapterVersion: projectorVersion
    }
  });
  return {
    taskContract,
    readoutSet: {
      projectorId,
      projectorVersion,
      decodeMode: "bounded_readouts",
      maxReadouts: 16,
      readouts,
      outputHash: toHashObject(sha256HexJSON(readouts))
    },
    provenance: taskContract.provenance
  };
}

function uniqueEffectTypes(frame, readoutModel = null) {
  const modelEffectTypes = modelFrameRow(readoutModel, frame?.frameId)?.effectTypes;
  if (Array.isArray(modelEffectTypes) && modelEffectTypes.length) {
    return Array.from(new Set(modelEffectTypes.map(String).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  }
  return Array.from(new Set((frame.manifestEnvelopeRefs || []).map((ref) => String(ref.effectType || "")).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));
}

export function createIntentProjectorProvider({
  taskFrameAsset,
  topK = 2,
  readoutModel = null,
  projectorId = PROJECTOR_ID,
  projectorVersion = PROJECTOR_VERSION,
  projectorSource = null
} = {}) {
  validateTaskFrameAsset(taskFrameAsset);
  return Object.freeze({
    projectorId,
    projectorVersion,
    async project(input = {}) {
      return projectTaskContract({
        ...input,
        taskFrameAsset,
        topK,
        readoutModel,
        projectorId,
        projectorVersion,
        projectorSource
      });
    }
  });
}

export { PROJECTOR_ID, PROJECTOR_VERSION };
