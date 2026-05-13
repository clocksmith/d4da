import { sha256HexJSON } from "../../core/util/hash.js";

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function normalizeHashHex(value) {
  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }
  if (isObj(value) && typeof value.hex === "string" && value.hex.trim()) {
    return value.hex.trim();
  }
  return "";
}

export function cloneModelSource(source) {
  if (!isObj(source)) return null;
  return {
    sourceKind: String(source.sourceKind || ""),
    transport: String(source.transport || ""),
    modelId: String(source.modelId || ""),
    modelBaseUrl: String(source.modelBaseUrl || ""),
    manifestUrl: String(source.manifestUrl || ""),
    cacheState: String(source.cacheState || ""),
    verifyHashes: Boolean(source.verifyHashes),
    refreshPolicy: String(source.refreshPolicy || ""),
  };
}

export function buildPromptHashHex(parts) {
  return sha256HexJSON(parts);
}

