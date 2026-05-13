import { stableStringify } from "../util/stable-json.js";
import { sha256HexString } from "../util/hash.js";

function asArray(x) {
  return Array.isArray(x) ? x : [];
}

function safeStr(x) {
  return typeof x === "string" ? x : "";
}

function sortedStrings(arr) {
  return arr.map(String).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function summarizePorts(manifest) {
  const ports = asArray(manifest?.ports)
    .map((p) => ({
      portId: safeStr(p?.portId),
      direction: safeStr(p?.direction),
      type: safeStr(p?.type)
    }))
    .filter((p) => p.portId && p.direction && p.type)
    .sort((a, b) => (a.portId.localeCompare(b.portId)) || (a.direction.localeCompare(b.direction)) || (a.type.localeCompare(b.type)));

  // Compact but deterministic: one port per token-ish segment.
  // Example: "in rows:dataset.v0" / "out patch:ui.patch.v0".
  return ports.map((p) => `${p.direction} ${p.portId}:${p.type}`);
}

function summarizeEnvelope(manifest) {
  return sortedStrings(asArray(manifest?.effects?.envelope));
}

function summarizeTags(manifest) {
  return sortedStrings(asArray(manifest?.tags));
}

function summarizeParts(manifest) {
  return sortedStrings(asArray(manifest?.partsCovered));
}

// Deterministic "CandidateText" used for retrieval/rerank.
// Keep it compact; stable ordering is more important than prose quality.
export function buildCandidateTextFromManifest(manifest) {
  const componentId = safeStr(manifest?.componentId);
  const version = safeStr(manifest?.version);
  const displayName = safeStr(manifest?.displayName || manifest?.name || "");
  const description = safeStr(manifest?.description || "");

  const tags = summarizeTags(manifest);
  const partsCovered = summarizeParts(manifest);
  const envelope = summarizeEnvelope(manifest);
  const ports = summarizePorts(manifest);

  // Use a stable JSON-like block to prevent accidental formatting drift.
  const obj = {
    id: componentId && version ? `${componentId}@${version}` : componentId || "",
    ...(displayName ? { name: displayName } : {}),
    ...(description ? { desc: description } : {}),
    ...(tags.length ? { tags } : {}),
    ...(partsCovered.length ? { partsCovered } : {}),
    ...(envelope.length ? { effects: envelope } : {}),
    ...(ports.length ? { ports } : {})
  };

  return stableStringify(obj);
}

export function candidateTextHash(manifest) {
  const text = buildCandidateTextFromManifest(manifest);
  return { alg: "sha256", hex: sha256HexString(text) };
}
