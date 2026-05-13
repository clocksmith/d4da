import { sha256HexJSON, sha256HexString } from "../util/hash.js";
import { isObj, clamp01, toFinite } from "../util/helpers.js";

// TaskContractAdapter: Phase 1 shim. Builds a TaskContract from today's
// IntentPosterior so speculative lanes can depend on the new typed artifact
// without waiting for the multi-head encoder rollout. Phase 2+ swaps the
// underlying producer (multi-head encoder) while keeping the TaskContract
// schema stable; the rest of the speculation layer is unchanged.
//
// Contract: this adapter is a fusion function. It emits a deterministic,
// hash-bound TaskContract from (intentPosterior + policy + envCaps [+ userPrior]).

const ADAPTER_ID = "task-contract-adapter-v0";
const ADAPTER_VERSION = "v0";

const WORKFLOW_HINTS = Object.freeze({
  plan_coordinate_share: ["plan", "coordinate", "share", "rsvp", "invite", "host"],
  collect_transform_present: ["gather", "collect", "show", "list", "dashboard"],
  search_compare_decide: ["compare", "pick", "choose", "decide", "shortlist"],
  summarize_extract_track: ["summarize", "extract", "track", "follow up"],
  monitor_alert: ["monitor", "watch", "alert", "notify me"],
  create_export_handoff: ["create", "draft", "export", "send", "publish"],
  import_analyze_visualize: ["import", "analyze", "chart", "plot", "visualize"],
  provider_read_assist: ["check my", "from my", "calendar", "inbox", "files"],
  local_automation: ["remind me", "save", "schedule locally"],
  multi_step_handoff: ["then", "and then", "handoff"]
});

function toHashObject(hex) {
  return { alg: "sha256", hex: String(hex || "") };
}

function pickArchetype(controls) {
  const layout = String(controls?.layoutBias || "").toLowerCase();
  const density = clamp01(controls?.density);
  if (layout.includes("pipeline")) return "wizard";
  if (layout.includes("focus")) return "viewer";
  if (layout.includes("balanced") && density >= 0.5) return "dashboard";
  return "planner";
}

function inferWorkflowArchetype(intentText, controls) {
  const t = String(intentText || "").toLowerCase();
  let best = { id: "collect_transform_present", score: 0 };
  for (const [id, keywords] of Object.entries(WORKFLOW_HINTS)) {
    let score = 0;
    for (const k of keywords) {
      if (t.includes(k)) score += 1;
    }
    if (score > best.score) best = { id, score };
  }
  // Light controls-based bias when keywords tie at zero.
  if (best.score === 0) {
    const layout = String(controls?.layoutBias || "").toLowerCase();
    if (layout.includes("pipeline")) return "create_export_handoff";
    if (layout.includes("focus")) return "summarize_extract_track";
  }
  return best.id;
}

function inferRiskLevel(controls, policy) {
  const strictness = String(controls?.riskStrictness || "").toLowerCase();
  if (strictness === "strict") return "strict";
  if (strictness === "relaxed") return "relaxed";
  if (policy?.network?.deny) return "strict";
  return "balanced";
}

function inferUxMode(archetype) {
  switch (archetype) {
    case "wizard": return "guided_task";
    case "dashboard": return "streaming_view";
    case "viewer": return "one_shot";
    default: return "interactive_edit";
  }
}

function deriveCapabilities(intentPosterior) {
  const req = Array.isArray(intentPosterior?.capabilityRequirements)
    ? intentPosterior.capabilityRequirements
    : [];
  const required = [];
  const optional = [];
  for (const entry of req) {
    if (!isObj(entry)) continue;
    const family = String(entry.effectType || "").split(".")[0].toLowerCase();
    if (!family) continue;
    const weight = clamp01(entry.weight);
    const record = {
      family,
      weight,
      effectTypes: entry.effectType ? [String(entry.effectType)] : []
    };
    if (entry.required === true) required.push(record);
    else optional.push(record);
  }
  return { required, optional };
}

function deriveSlots(intentPosterior) {
  const atoms = Array.isArray(intentPosterior?.atoms) ? intentPosterior.atoms : [];
  const stateSlots = [];
  const actionSlots = [];
  for (const atom of atoms) {
    if (!isObj(atom)) continue;
    const id = String(atom.atomId || "").toLowerCase();
    if (!id) continue;
    if (id.startsWith("action.") || id.startsWith("verb.")) {
      actionSlots.push({ slotId: id, role: "action" });
    } else {
      stateSlots.push({ slotId: id, role: "state" });
    }
  }
  return { stateSlots, actionSlots };
}

function deriveConfidence(intentPosterior) {
  const overall = toFinite(intentPosterior?.uncertainty?.overall, 0.5);
  return clamp01(1 - overall);
}

function cleanAtomPart(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function pushAtom(rows, seen, atomId, probability) {
  const id = String(atomId || "").trim();
  if (!id || seen.has(id)) return;
  seen.add(id);
  rows.push({ atomId: id, probability: clamp01(probability) });
}

function intentPosteriorAtomsFromTaskContract(taskContract) {
  const confidence = clamp01(taskContract?.confidence ?? 0.5);
  const rows = [];
  const seen = new Set();
  for (const verb of taskContract?.goalVerbs || []) {
    const clean = cleanAtomPart(verb);
    if (clean) pushAtom(rows, seen, `verb.${clean}`, confidence);
  }
  for (const obj of taskContract?.objectTypes || []) {
    const clean = cleanAtomPart(obj);
    if (clean) pushAtom(rows, seen, `object.${clean}`, confidence);
  }
  for (const slot of [...(taskContract?.stateSlots || []), ...(taskContract?.actionSlots || [])]) {
    if (slot?.slotId) pushAtom(rows, seen, String(slot.slotId), confidence * 0.9);
  }
  if (taskContract?.frameRefs?.primary?.frameId) {
    pushAtom(rows, seen, `frame.${cleanAtomPart(taskContract.frameRefs.primary.frameId)}`, confidence);
  }
  rows.sort((a, b) => (b.probability - a.probability) || a.atomId.localeCompare(b.atomId));
  return rows.length ? rows : [{ atomId: "task.open_intent", probability: confidence }];
}

// Mood vocabulary → tone preset. The vocabulary is shipped in
// `core/runtime/intent-signals.js`. We map the categorical mood into the
// existing controls.tone string so theme-selector + downstream bundles can
// consume it without schema changes.
const MOOD_TO_TONE = {
  eerie: "muted",
  peaceful: "warm",
  epic: "vibrant",
  magical: "warm",
  cozy: "warm",
  ancient: "muted",
  futuristic: "vibrant",
  medieval: "muted",
  apocalyptic: "muted",
  vibrant: "vibrant",
  austere: "muted",
  urgent: "alert",
  focused: "neutral",
  energetic: "vibrant"
};

function applyIntentSignalsToControls(base, taskContract) {
  const signals = isObj(taskContract?.intentSignals) ? taskContract.intentSignals : null;
  if (!signals) return base;
  const out = { ...base };

  // density: explicit dense/sparse overrides the design default. "Normal"
  // leaves whatever designIntent.density already set.
  const density = String(signals.density || "normal");
  if (density === "dense") out.density = clamp01(Math.max(out.density ?? 0.5, 0.78));
  else if (density === "sparse") out.density = clamp01(Math.min(out.density ?? 0.5, 0.32));

  // mood: pick the first mood that maps to a tone preset. Multiple moods
  // intentionally collapse to the FIRST detected — order in
  // intent-signals.js is roughly emotional-saturation high to low so the
  // strongest signal wins.
  const moods = Array.isArray(signals.mood) ? signals.mood : [];
  for (const m of moods) {
    const tone = MOOD_TO_TONE[String(m).toLowerCase()];
    if (tone) {
      out.tone = tone;
      break;
    }
  }

  // viewScope: compact/detailed/overhead/focal → interactionLevel +
  // layoutBias hints. These are read by theme-selector and bundle
  // paramDefaults to vary list size + layout.
  const mode = String(signals.viewScope?.mode || "default");
  if (mode === "compact") {
    out.interactionLevel = "low";
    out.density = clamp01(Math.min(out.density ?? 0.5, 0.4));
  } else if (mode === "detailed") {
    out.interactionLevel = "high";
    out.density = clamp01(Math.max(out.density ?? 0.5, 0.7));
  } else if (mode === "overhead") {
    out.layoutBias = "dashboard";
    out.density = clamp01(Math.max(out.density ?? 0.5, 0.65));
  } else if (mode === "focal") {
    out.layoutBias = "viewer";
  }

  return out;
}

function controlsFromTaskContract(taskContract) {
  const design = isObj(taskContract?.designIntent) ? taskContract.designIntent : {};
  const risk = String(taskContract?.riskLevel || "balanced");
  const uxMode = String(taskContract?.uxMode || "");
  const interactionLevel = uxMode === "streaming_view" || uxMode === "interactive_edit" || uxMode === "decision_board"
    ? "high"
    : (uxMode === "one_shot" ? "low" : "medium");
  const uncertainty = clamp01(taskContract?.uncertainty?.overall ?? (1 - clamp01(taskContract?.confidence ?? 0.5)));
  const base = {
    density: clamp01(design.density ?? 0.5),
    layoutBias: String(design.layoutBias || design.archetype || "balanced"),
    tone: String(design.tone || "neutral"),
    interactionLevel,
    latencyBudgetMs: Math.max(250, Math.min(4000, Math.floor(500 + uncertainty * 2500))),
    riskStrictness: risk === "strict" ? "strict" : (risk === "relaxed" ? "relaxed" : "balanced")
  };
  return applyIntentSignalsToControls(base, taskContract);
}

function capabilityRequirementsFromTaskContract(taskContract) {
  const rows = [];
  const seen = new Set();
  const push = (effectType, required, weight) => {
    const id = String(effectType || "").trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    rows.push({ effectType: id, required: !!required, weight: clamp01(weight ?? 0.5) });
  };
  for (const ref of taskContract?.capabilityRefs || []) {
    push(ref.effectType, ref.required !== false, ref.weight ?? 0.8);
  }
  for (const ref of taskContract?.manifestEnvelopeRefs || []) {
    push(ref.effectType, ref.required !== false, ref.weight ?? 0.7);
  }
  for (const cap of taskContract?.requiredCaps || []) {
    for (const effectType of cap?.effectTypes || []) push(effectType, true, cap.weight ?? 0.8);
  }
  for (const cap of taskContract?.optionalCaps || []) {
    for (const effectType of cap?.effectTypes || []) push(effectType, false, cap.weight ?? 0.4);
  }
  rows.sort((a, b) => a.effectType.localeCompare(b.effectType));
  return rows;
}

function l2norm(vec) {
  if (!(vec instanceof Float32Array)) return 0;
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}

function embeddingPrefix(vec, maxDim = 16) {
  if (!(vec instanceof Float32Array)) return [];
  const n = Math.max(0, Math.min(maxDim, vec.length));
  const out = [];
  for (let i = 0; i < n; i++) out.push(Number(vec[i].toFixed(6)));
  return out;
}

function normalizeEmbeddingState(input, label) {
  if (!isObj(input)) throw new Error(`${label}: query embedding state required`);
  const queryEmbedding = input.queryEmbedding instanceof Float32Array
    ? input.queryEmbedding
    : (Array.isArray(input.queryEmbedding) ? new Float32Array(input.queryEmbedding.map(Number)) : null);
  if (!(queryEmbedding instanceof Float32Array)) throw new Error(`${label}: queryEmbedding Float32Array required`);
  for (let i = 0; i < queryEmbedding.length; i++) {
    if (!Number.isFinite(queryEmbedding[i])) throw new Error(`${label}: non-finite queryEmbedding at index ${i}`);
  }
  const embedModelId = String(input.embedModelId || "");
  if (!embedModelId) throw new Error(`${label}: embedModelId required`);
  const embedModelHash = isObj(input.embedModelHash) ? input.embedModelHash : null;
  if (!embedModelHash?.hex) throw new Error(`${label}: embedModelHash required`);
  const queryEmbeddingHash = isObj(input.queryEmbeddingHash)
    ? input.queryEmbeddingHash
    : toHashObject(sha256HexJSON(Array.from(queryEmbedding)));
  return {
    queryEmbedding,
    embedModelId,
    embedModelHash,
    queryEmbeddingHash,
    dim: queryEmbedding.length,
    ...(isObj(input.promptHash) ? { promptHash: input.promptHash } : {})
  };
}

export function buildTaskContract({
  intentPosterior,
  revisionRef,
  policy,
  envCaps,
  userPriorHash,
  nowIso
} = {}) {
  if (!isObj(intentPosterior)) {
    throw new Error("task-contract-adapter: intentPosterior required");
  }
  if (!isObj(revisionRef)) {
    throw new Error("task-contract-adapter: revisionRef required");
  }
  const now = typeof nowIso === "function"
    ? nowIso()
    : (typeof nowIso === "string" ? nowIso : new Date().toISOString());

  const controls = isObj(intentPosterior.controls) ? intentPosterior.controls : {};
  const intentText = String(intentPosterior?.intentText
    || intentPosterior?.provenance?.intentText
    || "");
  const archetype = pickArchetype(controls);
  const workflowArchetype = inferWorkflowArchetype(intentText, controls);
  const riskLevel = inferRiskLevel(controls, policy);
  const uxMode = inferUxMode(archetype);
  const { required, optional } = deriveCapabilities(intentPosterior);
  const { stateSlots, actionSlots } = deriveSlots(intentPosterior);

  const designIntent = {
    archetype,
    density: clamp01(controls.density ?? 0.5),
    layoutBias: String(controls.layoutBias || "balanced"),
    tone: String(controls.tone || "neutral"),
    primaryAction: actionSlots[0]?.slotId || "run",
    secondaryActions: actionSlots.slice(1).map((s) => s.slotId)
  };

  const contractBody = {
    revisionRef: { sessionId: revisionRef.sessionId, revision: revisionRef.revision },
    createdAt: now,
    goal: intentText || "",
    workflowArchetype,
    domainTags: [],
    requiredCaps: required,
    optionalCaps: optional,
    stateSlots,
    actionSlots,
    dataDeps: [],
    riskLevel,
    uxMode,
    designIntent,
    confidence: deriveConfidence(intentPosterior),
    uncertainty: isObj(intentPosterior.uncertainty) ? intentPosterior.uncertainty : undefined
  };

  const sources = [
    {
      kind: "intent-posterior",
      id: intentPosterior.posteriorId,
      hash: toHashObject(sha256HexJSON(intentPosterior))
    }
  ];
  if (userPriorHash) {
    sources.push({
      kind: "user-prior",
      hash: typeof userPriorHash === "string" ? toHashObject(userPriorHash) : userPriorHash
    });
  }

  const outputHash = toHashObject(sha256HexJSON(contractBody));
  const contractId = `tc_${sha256HexString(`${revisionRef.sessionId}:${revisionRef.revision}:${outputHash.hex}`).slice(0, 16)}`;

  const contract = {
    contractId,
    ...contractBody,
    provenance: {
      sources,
      outputHash,
      adapterId: ADAPTER_ID,
      adapterVersion: ADAPTER_VERSION
    }
  };
  if (userPriorHash) {
    contract.userPriorRef = {
      userPriorHash: typeof userPriorHash === "string"
        ? toHashObject(userPriorHash)
        : userPriorHash
    };
  }
  return Object.freeze(contract);
}

export function buildIntentPosteriorFromTaskContract({
  taskContract,
  queryEmbeddingState,
  intentText = null,
  nowIso
} = {}) {
  if (!isObj(taskContract)) {
    throw new Error("task-contract-adapter: taskContract required");
  }
  const embedding = normalizeEmbeddingState(
    queryEmbeddingState || {},
    "task-contract-adapter: queryEmbeddingState"
  );
  const createdAt = typeof nowIso === "function"
    ? nowIso()
    : (typeof nowIso === "string" ? nowIso : String(taskContract.createdAt || new Date().toISOString()));
  const goal = String(intentText || taskContract.goal || "");
  if (!goal.trim()) throw new Error("task-contract-adapter: taskContract.goal required");

  const controls = controlsFromTaskContract(taskContract);
  const atoms = intentPosteriorAtomsFromTaskContract(taskContract);
  const capabilityRequirements = capabilityRequirementsFromTaskContract(taskContract);
  const uncertainty = isObj(taskContract.uncertainty)
    ? {
        intent: clamp01(taskContract.uncertainty.intent),
        capability: clamp01(taskContract.uncertainty.capability),
        overall: clamp01(taskContract.uncertainty.overall)
      }
    : {
        intent: clamp01(1 - clamp01(taskContract.confidence ?? 0.5)),
        capability: clamp01(1 - clamp01(taskContract.confidence ?? 0.5)),
        overall: clamp01(1 - clamp01(taskContract.confidence ?? 0.5))
      };
  const promptHash = toHashObject(sha256HexString(goal));
  const posteriorId = `intent_${sha256HexJSON({
    createdAt,
    contractId: taskContract.contractId,
    queryEmbeddingHash: embedding.queryEmbeddingHash.hex,
    promptHash: promptHash.hex
  }).slice(0, 12)}`;

  return Object.freeze({
    posteriorId,
    createdAt,
    intentTextHash: promptHash,
    atoms,
    controls,
    uncertainty,
    capabilityRequirements,
    semanticFeatures: {
      dim: embedding.queryEmbedding.length,
      norm: Number(l2norm(embedding.queryEmbedding).toFixed(6)),
      embeddingPrefix: embeddingPrefix(embedding.queryEmbedding, 16)
    },
    embedding: {
      embedModelId: embedding.embedModelId,
      embedModelHash: embedding.embedModelHash,
      queryEmbeddingHash: embedding.queryEmbeddingHash,
      dim: embedding.queryEmbedding.length,
      ...(embedding.promptHash ? { promptHash: embedding.promptHash } : {})
    },
    provenance: {
      intentPosteriorVersion: "dream.intent-posterior.compat.task-contract.v0",
      iphSchemaVersion: 1,
      iphModelId: "task-contract-projector-compat-v0",
      promptHash
    },
    intentText: goal,
    taskContractRef: {
      contractId: taskContract.contractId,
      hash: taskContract.provenance?.outputHash || toHashObject(sha256HexJSON(taskContract))
    },
    queryEmbedding: embedding.queryEmbedding
  });
}

// Public projection: TaskContract -> IntentControls-shaped object suitable for
// downstream stages whose internal scorers still consume `{schemaVersion, controls,
// controlModelId}`. Replaces the legacy `controlsFromIntentPosterior` read for
// canonical-path callers (theme_select, component_synthesis, compose) while the
// dual-artifact migration is in flight.
export function intentControlsFromTaskContract(taskContract) {
  if (!isObj(taskContract)) {
    throw new Error("intentControlsFromTaskContract: taskContract object required");
  }
  return {
    schemaVersion: 1,
    controls: controlsFromTaskContract(taskContract),
    controlModelId: "task-contract-projector"
  };
}

export { ADAPTER_ID, ADAPTER_VERSION };
