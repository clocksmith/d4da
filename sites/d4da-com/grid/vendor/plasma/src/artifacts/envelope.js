import { canonicalJsonBytes } from "./canonical.js";
import { hashCanonical } from "./hash.js";

const ARTIFACT_SCHEMA_VERSION = "artifact.v0";

export const ARTIFACT_KINDS = Object.freeze([
  "text",
  "vision",
  "audio",
  "graph",
  "json",
  "tensor",
  "render-spec",
  "effect-plan",
  "receipt",
  "trace",
  "binary",
  "mixed"
]);

export async function createContextualArtifact(value, options = {}) {
  const artifactKind = normalizeArtifactKind(options.artifactKind || inferArtifactKind(value));
  const schemaRef = requireString(options.schemaRef, "schemaRef");
  const role = String(options.role || options.stageSlot || artifactKind);
  const hash = options.hash || await hashCanonical(value);
  const bytes = canonicalJsonBytes(value);
  return {
    schemaVersion: ARTIFACT_SCHEMA_VERSION,
    artifactKind,
    schemaRef,
    dataRef: options.dataRef || `urn:plasma.artifact.${role}.${hash.value}`,
    hash,
    mediaType: options.mediaType || "application/json",
    byteLength: Number.isFinite(options.byteLength) ? options.byteLength : bytes.byteLength,
    metadata: {
      role,
      summary: summarizeValue(value),
      ...(isObj(options.metadata) ? options.metadata : {})
    },
    provenance: normalizeProvenance(options.provenance, {
      createdAt: options.createdAt,
      source: options.source,
      stageSlot: options.stageSlot,
      inputHashes: options.inputHashes,
      policyHash: options.policyHash,
      runtime: options.runtime
    })
  };
}

export function normalizeArtifactKind(value) {
  const kind = String(value || "").trim();
  if (!ARTIFACT_KINDS.includes(kind)) {
    throw new Error(`unsupported artifactKind: ${kind || "<empty>"}`);
  }
  return kind;
}

export function summarizeValue(value) {
  if (value == null) return { kind: "null" };
  if (Array.isArray(value)) return { kind: "array", length: value.length };
  if (isObj(value)) return { kind: "object", keys: Object.keys(value).slice(0, 20) };
  return { kind: typeof value };
}

function inferArtifactKind(value) {
  if (typeof value === "string") return "text";
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return "binary";
  if (isObj(value) && Array.isArray(value.nodes) && Array.isArray(value.edges)) return "graph";
  if (isObj(value) && Array.isArray(value.effects)) return "effect-plan";
  return "json";
}

function normalizeProvenance(provenance, fallback) {
  return {
    ...(isObj(provenance) ? provenance : {}),
    ...(fallback.createdAt ? { createdAt: String(fallback.createdAt) } : {}),
    ...(fallback.source ? { source: String(fallback.source) } : {}),
    ...(fallback.stageSlot ? { stageSlot: String(fallback.stageSlot) } : {}),
    ...(Array.isArray(fallback.inputHashes) ? { inputHashes: fallback.inputHashes } : {}),
    ...(fallback.policyHash ? { policyHash: fallback.policyHash } : {}),
    ...(isObj(fallback.runtime) ? { runtime: fallback.runtime } : {})
  };
}

function requireString(value, label) {
  const out = String(value || "").trim();
  if (!out) throw new Error(`createContextualArtifact: ${label} required`);
  return out;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
