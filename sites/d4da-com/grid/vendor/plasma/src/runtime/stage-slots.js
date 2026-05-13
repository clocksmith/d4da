export const PLASMA_STAGE_SLOTS = Object.freeze([
  "context.perceive",
  "intent.project",
  "semantic.decompose",
  "candidate.select",
  "graph.compose",
  "style.condition",
  "target.materialize",
  "target.validate",
  "target.execute",
  "target.render"
]);

const STAGE_SLOT_INDEX = Object.freeze(
  Object.fromEntries(PLASMA_STAGE_SLOTS.map((slot, index) => [slot, index]))
);

export function normalizeStageSlot(stageSlot) {
  const normalized = String(stageSlot || "").trim();
  if (!PLASMA_STAGE_SLOTS.includes(normalized)) {
    throw new Error(`unsupported Plasma stage slot: ${normalized || "<empty>"}`);
  }
  return normalized;
}

export const assertStageSlot = normalizeStageSlot;

export function stageSlotIndex(stageSlot) {
  return STAGE_SLOT_INDEX[normalizeStageSlot(stageSlot)];
}

export function artifactBoundaryRef(artifact, role = "") {
  if (!isObj(artifact) || artifact.schemaVersion !== "artifact.v0") {
    throw new Error("artifactBoundaryRef: ContextualArtifact required");
  }
  if (!isObj(artifact.hash) || !artifact.hash.value || !artifact.hash.algorithm) {
    throw new Error("artifactBoundaryRef: artifact hash required");
  }
  return {
    role: String(role || artifact.metadata?.role || artifact.provenance?.stageSlot || artifact.artifactKind || "artifact"),
    artifactKind: String(artifact.artifactKind || ""),
    schemaRef: String(artifact.schemaRef || ""),
    dataRef: String(artifact.dataRef || ""),
    hash: artifact.hash
  };
}

export function createStageBoundaryTrace({
  stageSlot,
  stageId = "",
  implementationRef = "",
  inputArtifacts = [],
  outputArtifacts = [],
  outputArtifact = null,
  decision = "accept",
  reasons = [],
  createdAt = "",
  metrics = null,
  metadata = null
} = {}) {
  const normalizedSlot = normalizeStageSlot(stageSlot);
  const outputs = outputArtifact ? [...outputArtifacts, outputArtifact] : outputArtifacts;
  const normalizedDecision = normalizeDecision(decision);
  return {
    schemaVersion: "pipeline-stage.v0",
    stageSlot: normalizedSlot,
    stageId: String(stageId || normalizedSlot),
    ...(implementationRef ? { implementationRef: String(implementationRef) } : {}),
    inputArtifacts: normalizeArtifactList(inputArtifacts, "input"),
    outputArtifacts: normalizeArtifactList(outputs, "output"),
    decision: normalizedDecision,
    reasons: Array.isArray(reasons) ? reasons.map(String).filter(Boolean) : [],
    ...(isObj(metrics) ? { metrics } : {}),
    provenance: {
      ...(createdAt ? { createdAt: String(createdAt) } : {}),
      ...(isObj(metadata) ? { metadata } : {})
    }
  };
}

function normalizeArtifactList(artifacts, prefix) {
  if (!Array.isArray(artifacts)) {
    throw new Error(`createStageBoundaryTrace: ${prefix}Artifacts must be an array`);
  }
  return artifacts.map((artifact, index) => artifactBoundaryRef(artifact, `${prefix}:${index}`));
}

function normalizeDecision(decision) {
  const normalized = String(decision || "").trim();
  if (!["accept", "reject", "error"].includes(normalized)) {
    throw new Error(`unsupported Plasma stage decision: ${normalized || "<empty>"}`);
  }
  return normalized;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
