import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createArtifactIntentProjectorProvider } from "../../core/runtime/intent-projector-artifact.js";

const DREAM_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MODEL_DIR = path.join(DREAM_ROOT, "assets", "models", "intent-controls-task-contract-projector-v1");

function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
}

function readJsonWithHash(absPath) {
  const text = readFileSync(absPath, "utf8");
  return {
    value: JSON.parse(text),
    sha256: sha256Hex(text)
  };
}

function assertFileHash(manifest, fileKey, observedSha) {
  const expected = String(manifest?.files?.[fileKey]?.sha256 || "");
  if (!expected) throw new Error(`intent projector manifest.files.${fileKey}.sha256 required`);
  if (expected !== observedSha) {
    throw new Error(`intent projector ${fileKey} hash mismatch`);
  }
}

function loadArtifact() {
  const manifest = readJsonWithHash(path.join(MODEL_DIR, "manifest.json"));
  const weights = readJsonWithHash(path.join(MODEL_DIR, "weights.json"));
  const projectorConfig = readJsonWithHash(path.join(MODEL_DIR, "projector-config.json"));
  assertFileHash(manifest.value, "weights", weights.sha256);
  assertFileHash(manifest.value, "projectorConfig", projectorConfig.sha256);
  return {
    manifest: manifest.value,
    weights: weights.value,
    projectorConfig: projectorConfig.value,
    artifactHashes: {
      manifest: { alg: "sha256", hex: manifest.sha256 },
      weights: { alg: "sha256", hex: weights.sha256 },
      projectorConfig: { alg: "sha256", hex: projectorConfig.sha256 }
    }
  };
}

export function createIntentProjectorProvider({ taskFrameAsset, topK = 2 } = {}) {
  return createArtifactIntentProjectorProvider({
    taskFrameAsset,
    topK,
    ...loadArtifact()
  });
}

export default createIntentProjectorProvider;
