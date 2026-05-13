import { createWebDopplerPipelineFromModelUrl } from "../../adapters/doppler/prefill-pipeline-web.js";
import { DopplerEmbedProvider } from "../../adapters/doppler/embed-provider.js";

import { loadCatalogManifestsFromURL } from "../../core/catalog/load-manifests.js";
import { indexManifests } from "../../core/catalog/catalog.js";
import { ComponentRegistry } from "../../core/catalog/component-registry.js";
import { normalizeCatalogIndex } from "../../core/catalog/catalog-index.js";
import { bytesToBase64 } from "../../core/util/base64.js";
import { stableStringify } from "../../core/util/stable-json.js";

const $ = (id) => document.getElementById(id);

const ui = {
  modelId: $("modelId"),
  modelUrl: $("modelUrl"),
  verifyModelHashes: $("verifyModelHashes"),
  loadModel: $("loadModel"),
  unloadModel: $("unloadModel"),
  modelStatus: $("modelStatus"),
  build: $("build"),
  download: $("download"),
  saveToFolder: $("saveToFolder"),
  stop: $("stop"),
  status: $("status"),
  outText: $("outText"),
  logText: $("logText"),
};

const state = {
  abort: false,
  loadingModel: false,
  building: false,
};

let PIPELINE = null;
let EMBED_PROVIDER = null;
let LAST_INDEX = null;

const DEFAULT_EMBED_MODEL_ID = "google-embeddinggemma-300m-q4k-ehf16-af32";

function setLog(lines) {
  ui.logText.textContent = lines.join("\n");
}

function appendLog(line) {
  const prev = ui.logText.textContent === "—" ? "" : ui.logText.textContent;
  ui.logText.textContent = (prev ? (prev + "\n") : "") + line;
}

function syncControls() {
  const modelLoaded = !!EMBED_PROVIDER;
  ui.loadModel.disabled = state.loadingModel || modelLoaded;
  ui.unloadModel.disabled = state.loadingModel || !modelLoaded;
  ui.build.disabled = state.building || !modelLoaded;
  ui.download.disabled = state.building || !LAST_INDEX;
  ui.saveToFolder.disabled = state.building || !LAST_INDEX;
  ui.stop.disabled = !(state.loadingModel || state.building);
}

async function unloadModel() {
  EMBED_PROVIDER = null;
  try { await PIPELINE?.dispose?.(); } catch {}
  PIPELINE = null;
  ui.modelStatus.textContent = "model: unloaded";
  syncControls();
}

async function loadModel() {
  if (EMBED_PROVIDER) return EMBED_PROVIDER;
  if (state.loadingModel) throw new Error("model load already in progress");
  state.loadingModel = true;
  syncControls();

  try {
    const modelId = String(ui.modelId.value || "").trim() || DEFAULT_EMBED_MODEL_ID;
    const verifyHashes = !!ui.verifyModelHashes.checked;
    const base =
      String(ui.modelUrl.value || "").trim() ||
      `${location.origin}/doppler/models/local/${encodeURIComponent(modelId)}`;

    ui.modelStatus.textContent = "model: loading…";
    appendLog(`[Model] loading from ${base}`);
    PIPELINE = await createWebDopplerPipelineFromModelUrl({
      modelBaseUrl: base,
      verifyHashes,
      runtimeConfigOverride: {
        shared: {
          debug: {
            pipeline: { enabled: true }
          }
        },
        inference: {
          generation: {
            embeddingMode: "mean"
          },
          compute: {
            activationDtype: "f32"
          },
          kvcache: {
            kvDtype: "f32"
          }
        }
      },
      onProgress: (p) => {
        const raw = Number.isFinite(Number(p?.progress)) ? Number(p.progress) : (Number(p?.percent) / 100);
        const cur = Math.max(0, Math.min(1, Number.isFinite(raw) ? raw : 0));
        ui.modelStatus.textContent = `model: loading… ${(cur * 100).toFixed(1)}%`;
      },
    });

    EMBED_PROVIDER = new DopplerEmbedProvider({ dopplerPipeline: PIPELINE });
    await embedWithRetry(EMBED_PROVIDER, "warmup", new Date().toISOString(), "warmup");
    ui.modelStatus.textContent = `model: loaded (${EMBED_PROVIDER.embedModelId})`;
    appendLog(`[Model] loaded modelId=${EMBED_PROVIDER.embedModelId} modelHash=${PIPELINE?.manifest?.modelHash || "?"}`);
    syncControls();
    return EMBED_PROVIDER;
  } finally {
    state.loadingModel = false;
    syncControls();
  }
}

async function loadComponentRegistry() {
  const baseUrl = `${location.origin}/dream/assets/catalog/generalized`;
  appendLog(`[Registry] loading manifests from ${baseUrl}`);
  const manifests = await loadCatalogManifestsFromURL({ catalogBaseUrl: baseUrl });
  const manifestsByKey = indexManifests(manifests);
  const admitted = ComponentRegistry.admit({ manifests: Array.from(manifestsByKey.values()) });
  if (admitted.rejected.length) {
    throw new Error(`Component registry admission failed (rejected=${admitted.rejected.length}): ${JSON.stringify(admitted.rejected.slice(0, 8), null, 2)}`);
  }
  return new ComponentRegistry({ manifestsByKey: admitted.manifestsByKey });
}

function float32ToBytesLE(f32) {
  if (!(f32 instanceof Float32Array)) throw new Error("float32ToBytesLE: expected Float32Array");
  return new Uint8Array(f32.buffer.slice(f32.byteOffset, f32.byteOffset + f32.byteLength));
}

function firstNonFiniteIndex(vec) {
  for (let i = 0; i < vec.length; i++) {
    if (!Number.isFinite(vec[i])) return i;
  }
  return -1;
}

function assertFiniteEmbedding(vec, label) {
  if (!(vec instanceof Float32Array)) {
    throw new Error(`${label}: expected Float32Array embedding`);
  }
  const bad = firstNonFiniteIndex(vec);
  if (bad >= 0) {
    throw new Error(`${label}: non-finite value at dimIndex=${bad}`);
  }
}

async function embedWithRetry(embedProvider, text, nowIso, label) {
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await embedProvider.embed({ text, nowIso });
      assertFiniteEmbedding(result.embedding, `${label} attempt=${attempt}`);
      return result;
    } catch (e) {
      lastError = e;
      try { embedProvider?.pipeline?.reset?.(); } catch {}
    }
  }
  throw lastError || new Error(`${label}: embedding failed`);
}

function compactCandidateText(candidate) {
  const componentId = String(candidate?.componentId || "");
  const version = String(candidate?.version || "");
  return `${componentId}@${version}`;
}

function relaxedCandidateText(candidate) {
  const componentId = String(candidate?.componentId || "");
  const version = String(candidate?.version || "");
  const raw = `${componentId} ${version}`
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return raw || "component";
}

async function buildIndexWithEmbeddings({ catalogProvider, embedProvider } = {}) {
  if (!catalogProvider) throw new Error("buildIndexWithEmbeddings: componentRegistry required");
  if (!embedProvider) throw new Error("buildIndexWithEmbeddings: embedProvider required");

  // Permissive policy to include all candidates; partitioning happens at runtime.
  const { candidates } = catalogProvider.listCandidates({
    policy: { modes: { execution: "interactive", network: "allow" } },
    envCaps: null,
  });

  const base = normalizeCatalogIndex({
    catalogId: "dream.catalog.v0",
    createdAt: new Date().toISOString(),
    candidates,
    partitions: {},
  });

  // Compute embeddings in the exact written candidate order (normalizeCatalogIndex sorts).
  const n = base.candidates.length;
  if (!n) throw new Error("buildIndexWithEmbeddings: no candidates");

  let dim = null;
  let embedModelId = null;
  let embedModelHash = null;

  const embeddings = [];
  const degradedCandidates = [];
  for (let i = 0; i < n; i++) {
    if (state.abort) throw new Error("aborted");
    const c = base.candidates[i];
    ui.status.textContent = `embedding ${i + 1}/${n} (${c.candidateId})…`;

    let r = null;
    try {
      r = await embedWithRetry(
        embedProvider,
        c.candidateText,
        base.createdAt,
        `candidate=${c.candidateId} index=${i + 1}/${n}`
      );
    } catch (primaryErr) {
      const fallbackText = compactCandidateText(c);
      appendLog(
        `[Warn] primary embedding failed for ${c.candidateId}; retrying with compact text "${fallbackText}". cause=${primaryErr?.message || String(primaryErr)}`
      );
      try {
        r = await embedWithRetry(
          embedProvider,
          fallbackText,
          base.createdAt,
          `candidate=${c.candidateId} index=${i + 1}/${n} fallback=compact`
        );
        degradedCandidates.push(c.candidateId);
      } catch (compactErr) {
        const relaxedText = relaxedCandidateText(c);
        appendLog(
          `[Warn] compact fallback failed for ${c.candidateId}; retrying with relaxed text "${relaxedText}". cause=${compactErr?.message || String(compactErr)}`
        );
        try {
          r = await embedWithRetry(
            embedProvider,
            relaxedText,
            base.createdAt,
            `candidate=${c.candidateId} index=${i + 1}/${n} fallback=relaxed`
          );
          degradedCandidates.push(c.candidateId);
        } catch (relaxedErr) {
          throw new Error(
            `${relaxedErr?.message || String(relaxedErr)}. ` +
            `embedding path failed after primary+compact+relaxed retries (candidate=${c.candidateId}).`
          );
        }
      }
    }
    const v = r.embedding;

    if (dim == null) dim = v.length;
    if (v.length !== dim) throw new Error(`embedding dim changed (got ${v.length}, expected ${dim})`);

    if (!embedModelId) embedModelId = String(r.embedModelId || "");
    if (!embedModelHash) embedModelHash = r.embedModelHash || null;

    embeddings.push(v);
  }

  if (!dim || !embedModelId || !embedModelHash?.hex) {
    throw new Error("buildIndexWithEmbeddings: embed provenance missing (embedModelId/embedModelHash)");
  }

  // Pack Float32LE vectors in candidates[] order.
  const packed = new Float32Array(n * dim);
  for (let i = 0; i < n; i++) packed.set(embeddings[i], i * dim);

  const packedBytes = float32ToBytesLE(packed);
  const embeddingsPackedBase64 = bytesToBase64(packedBytes);

  const withEmb = normalizeCatalogIndex({
    ...base,
    embedModelId,
    embedModelHash,
    embeddingDim: dim,
    embeddingsPackedBase64,
  });

  if (degradedCandidates.length > 0) {
    appendLog(`[Warn] compact-text fallback used for ${degradedCandidates.length} candidate(s).`);
  }

  return withEmb;
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveIndexToFolder(index) {
  if (typeof window.showDirectoryPicker !== "function") {
    throw new Error("File System Access API not available (need Chromium)");
  }
  const dir = await window.showDirectoryPicker();
  const handle = await dir.getFileHandle("index.json", { create: true });
  const writable = await handle.createWritable();
  await writable.write(stableStringify(index) + "\n");
  await writable.close();
}

async function onBuild() {
  if (!EMBED_PROVIDER) throw new Error("model not loaded");
  state.abort = false;
  state.building = true;
  LAST_INDEX = null;
  ui.outText.textContent = "—";
  ui.status.textContent = "building…";
  syncControls();

  try {
    setLog([]);
    const catalogProvider = await loadComponentRegistry();
    appendLog(`[Registry] admitted manifests=${catalogProvider.manifestsByKey.size}`);

    const idx = await buildIndexWithEmbeddings({ catalogProvider, embedProvider: EMBED_PROVIDER });
    LAST_INDEX = idx;
    ui.status.textContent = `done (candidates=${idx.candidates.length}, dim=${idx.embeddingDim}, indexHash=${idx.indexHash.hex.slice(0, 16)}…)`;
    ui.outText.textContent = stableStringify({
      catalogId: idx.catalogId,
      candidates: idx.candidates.length,
      embeddingDim: idx.embeddingDim,
      embedModelId: idx.embedModelId,
      embedModelHash: idx.embedModelHash,
      indexHash: idx.indexHash,
      bytesApprox: Math.floor((idx.embeddingsPackedBase64 || "").length * 0.75),
    });
    syncControls();
  } catch (e) {
    ui.status.textContent = `error: ${e?.message || String(e)}`;
    throw e;
  } finally {
    state.building = false;
    syncControls();
  }
}

ui.loadModel.addEventListener("click", async () => {
  try { await loadModel(); }
  catch (e) { ui.status.textContent = `error: ${e?.message || String(e)}`; }
});

ui.unloadModel.addEventListener("click", async () => {
  try { await unloadModel(); }
  catch (e) { ui.status.textContent = `error: ${e?.message || String(e)}`; }
});

ui.build.addEventListener("click", async () => {
  try { await onBuild(); }
  catch (e) { appendLog(`[Error] ${e?.stack || e?.message || String(e)}`); }
});

ui.stop.addEventListener("click", () => {
  state.abort = true;
  ui.status.textContent = "stopping…";
});

ui.download.addEventListener("click", () => {
  if (!LAST_INDEX) return;
  downloadText("index.json", stableStringify(LAST_INDEX) + "\n");
});

ui.saveToFolder.addEventListener("click", async () => {
  try {
    if (!LAST_INDEX) return;
    await saveIndexToFolder(LAST_INDEX);
    ui.status.textContent = "saved index.json (picked folder)";
  } catch (e) {
    ui.status.textContent = `save error: ${e?.message || String(e)}`;
  }
});

// Initialize.
ui.modelStatus.textContent = "model: unloaded";
ui.status.textContent = "ready";
setLog([]);
syncControls();
