import { sha256HexBytes } from "../util/hash.js";
import { stableStringify } from "../util/stable-json.js";
import { bytesToBase64, base64ToBytes } from "../util/base64.js";

function bytesFromFetchOutcome(outcome) {
  if (!outcome || typeof outcome !== "object") return null;
  if (outcome.bytes instanceof Uint8Array) return outcome.bytes;
  if (outcome.arrayBuffer instanceof ArrayBuffer) return new Uint8Array(outcome.arrayBuffer);
  if (typeof outcome.bytesBase64 === "string") return base64ToBytes(outcome.bytesBase64);
  if (typeof outcome.text === "string") return new TextEncoder().encode(outcome.text);
  return null;
}

function mimeFromFetchOutcome(outcome) {
  if (!outcome || typeof outcome !== "object") return "";
  if (typeof outcome.mime === "string" && outcome.mime) return outcome.mime;
  if (typeof outcome.contentType === "string" && outcome.contentType) return outcome.contentType;
  return "";
}

function planSelection({ items, budget }) {
  const b = (budget && typeof budget === "object") ? budget : {};
  const totalMaxBytes = Number.isFinite(b.totalMaxBytes) ? b.totalMaxBytes : null;
  const perItemMaxBytes = Number.isFinite(b.perItemMaxBytes) ? b.perItemMaxBytes : null;
  const maxItems = Number.isFinite(b.maxItems) ? b.maxItems : null;

  if (totalMaxBytes == null) {
    throw new Error("offlinePack: budget.totalMaxBytes required");
  }

  const out = [];
  const dropped = [];
  let total = 0;

  // Stable greedy selection: highest priority first, then original order.
  const ranked = items
    .map((it, i) => ({ it, i, p: Number.isFinite(it.priority) ? it.priority : 0 }))
    .sort((a, b2) => (b2.p - a.p) || (a.i - b2.i));

  for (const r of ranked) {
    const it = r.it;
    if (maxItems != null && out.length >= maxItems) {
      dropped.push({ url: it.url, reason: "max_items" });
      continue;
    }
    if (perItemMaxBytes != null && it.bytes > perItemMaxBytes) {
      dropped.push({ url: it.url, reason: "per_item_budget" });
      continue;
    }
    if (totalMaxBytes != null && (total + it.bytes) > totalMaxBytes) {
      dropped.push({ url: it.url, reason: "total_budget" });
      continue;
    }
    out.push(it);
    total += it.bytes;
  }

  // Restore deterministic output ordering for reading: original order.
  out.sort((a, b2) => a._order - b2._order);
  return { selected: out, dropped, totalSelectedBytes: total, budget: { totalMaxBytes, perItemMaxBytes, maxItems } };
}

function parseExportArtifact(artifact) {
  if (!artifact || typeof artifact !== "object") return null;
  if (typeof artifact.text === "string") {
    try { return JSON.parse(artifact.text); } catch { return null; }
  }
  if (artifact.version && artifact.manifest) return artifact;
  return null;
}

export async function offlinePackBuild({ args, ctx, kv, blobs }) {
  const a = (args && typeof args === "object") ? args : {};
  const packId = String(a.packId || "");
  if (!packId) throw new Error("offlinePackBuild: packId required");

  const createdAt = String(a.createdAt || new Date().toISOString());
  const sources = Array.isArray(a.sources) ? a.sources : null;
  if (!sources || !sources.length) throw new Error("offlinePackBuild: sources[] required");

  const outs = a.outputs && typeof a.outputs === "object" ? a.outputs : {};
  const manifestOut = outs.manifest;
  const exportOut = outs.export;
  if (!manifestOut?.namespace || !manifestOut?.key || !Number.isFinite(manifestOut?.maxBytes)) {
    throw new Error("offlinePackBuild: outputs.manifest.{namespace,key,maxBytes} required");
  }
  if (!exportOut?.namespace || !exportOut?.key || !Number.isFinite(exportOut?.maxBytes)) {
    throw new Error("offlinePackBuild: outputs.export.{namespace,key,maxBytes} required");
  }

  // Build candidate items from fetch outcomes.
  const candidates = [];
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    const fetchEffectId = String(s?.fetchEffectId || "");
    const url = String(s?.url || "");
    if (!fetchEffectId) throw new Error("offlinePackBuild: sources[].fetchEffectId required");
    if (!url) throw new Error("offlinePackBuild: sources[].url required");
    const outcome = ctx?.getOutcome ? ctx.getOutcome(fetchEffectId) : null;
    const bytes = bytesFromFetchOutcome(outcome);
    if (!bytes) throw new Error(`offlinePackBuild: missing/unsupported Net.Fetch outcome for ${fetchEffectId}`);
    const mime = String(s?.mime || mimeFromFetchOutcome(outcome) || "application/octet-stream");
    const title = s?.title != null ? String(s.title) : url;
    const priority = Number.isFinite(s?.priority) ? s.priority : 0;
    candidates.push({ _order: i, fetchEffectId, url, title, mime, priority, bytes });
  }

  const itemsWithSizes = candidates.map((c) => ({ ...c, bytes: c.bytes.length }));
  const { selected, dropped, totalSelectedBytes, budget: normalizedBudget } = planSelection({
    items: itemsWithSizes,
    budget: a.budget
  });

  // Persist selected blobs and build manifest items.
  const manifestItems = [];
  const blobsByHex = new Map(); // hex -> { mime, bytes }
  for (const it of selected) {
    const raw = candidates[it._order].bytes;
    const hex = sha256HexBytes(raw);
    await blobs.put({ hex, bytes: raw });
    if (!blobsByHex.has(hex)) blobsByHex.set(hex, { mime: it.mime, bytes: raw });
    manifestItems.push({
      title: it.title,
      url: it.url,
      mime: it.mime,
      bytes: it.bytes,
      blobHash: { alg: "sha256", hex }
    });
  }

  const manifest = {
    version: "dream.offline.pack.v0",
    packId,
    createdAt,
    budget: {
      ...(normalizedBudget.totalMaxBytes != null ? { totalMaxBytes: normalizedBudget.totalMaxBytes } : {}),
      ...(normalizedBudget.perItemMaxBytes != null ? { perItemMaxBytes: normalizedBudget.perItemMaxBytes } : {}),
      ...(normalizedBudget.maxItems != null ? { maxItems: normalizedBudget.maxItems } : {})
    },
    totalBytes: totalSelectedBytes,
    items: manifestItems,
    ...(dropped.length ? { dropped } : {})
  };

  const manifestText = stableStringify(manifest);
  if (manifestText.length > manifestOut.maxBytes) {
    throw new Error(`offlinePackBuild: manifest exceeds maxBytes (${manifestText.length} > ${manifestOut.maxBytes})`);
  }

  const exportPayload = {
    version: "dream.offline.pack.export.v0",
    packId,
    createdAt,
    manifest,
    blobs: Array.from(blobsByHex.entries()).map(([hex, b]) => ({
      hash: { alg: "sha256", hex },
      mime: b.mime,
      bytes: b.bytes.length,
      base64: bytesToBase64(b.bytes)
    }))
  };

  const exportText = stableStringify(exportPayload);
  if (exportText.length > exportOut.maxBytes) {
    throw new Error(`offlinePackBuild: export exceeds maxBytes (${exportText.length} > ${exportOut.maxBytes})`);
  }

  await kv.set({ namespace: String(manifestOut.namespace), key: String(manifestOut.key), value: manifest });
  await kv.set({
    namespace: String(exportOut.namespace),
    key: String(exportOut.key),
    value: {
      mime: String(exportOut.mime || "application/dream-pack+json; charset=utf-8"),
      filename: String(exportOut.filename || `dream_pack_${packId}.dreampack.json`),
      text: exportText
    }
  });

  return {
    ok: true,
    packId,
    createdAt,
    selected: selected.length,
    dropped: dropped.length,
    totalBytes: totalSelectedBytes,
    writes: [
      { namespace: String(manifestOut.namespace), key: String(manifestOut.key), bytes: manifestText.length },
      { namespace: String(exportOut.namespace), key: String(exportOut.key), bytes: exportText.length }
    ]
  };
}

export async function offlinePackImport({ args, kv, blobs }) {
  const a = (args && typeof args === "object") ? args : {};
  const contentId = String(a.contentId || "");
  if (!contentId) throw new Error("offlinePackImport: contentId required");

  // Convention: import reads from imports/ by default (staged inbound artifacts).
  // Callers may override via args.source.namespace.
  const src = a.source && typeof a.source === "object" ? a.source : { namespace: "imports" };
  const srcNamespace = String(src.namespace || "imports");
  const artifact = await kv.get({ namespace: srcNamespace, key: contentId });
  if (!artifact) throw new Error(`offlinePackImport: missing export artifact ${srcNamespace}/${contentId}`);

  const payload = parseExportArtifact(artifact);
  if (!payload || payload.version !== "dream.offline.pack.export.v0") {
    throw new Error("offlinePackImport: unsupported export payload (expected dream.offline.pack.export.v0)");
  }

  const manifest = payload.manifest;
  if (!manifest || manifest.version !== "dream.offline.pack.v0") {
    throw new Error("offlinePackImport: missing/unsupported manifest (expected dream.offline.pack.v0)");
  }

  const outs = a.outputs && typeof a.outputs === "object" ? a.outputs : {};
  const manifestOut = outs.manifest;
  if (!manifestOut?.namespace || !manifestOut?.key || !Number.isFinite(manifestOut?.maxBytes)) {
    throw new Error("offlinePackImport: outputs.manifest.{namespace,key,maxBytes} required");
  }

  const budget = a.budget && typeof a.budget === "object" ? a.budget : null;
  const totalMaxBytes = Number.isFinite(budget?.totalMaxBytes) ? budget.totalMaxBytes : null;
  if (totalMaxBytes == null) {
    throw new Error("offlinePackImport: budget.totalMaxBytes required");
  }

  const manifestText = stableStringify(manifest);
  if (manifestText.length > manifestOut.maxBytes) {
    throw new Error(`offlinePackImport: manifest exceeds maxBytes (${manifestText.length} > ${manifestOut.maxBytes})`);
  }

  const blobsArr = Array.isArray(payload.blobs) ? payload.blobs : [];
  let imported = 0;
  let deduped = 0;
  let totalBytes = 0;

  for (const b of blobsArr) {
    const hex = String(b?.hash?.hex || "");
    if (!hex) throw new Error("offlinePackImport: blob missing hash.hex");
    const bytes = base64ToBytes(String(b?.base64 || ""));
    const computed = sha256HexBytes(bytes);
    if (computed !== hex) throw new Error(`offlinePackImport: blob hash mismatch for ${hex} (got ${computed})`);

    const already = await blobs.has({ hex });
    await blobs.put({ hex, bytes });
    totalBytes += bytes.length;
    if (totalBytes > totalMaxBytes) {
      throw new Error(`offlinePackImport: exceeds budget.totalMaxBytes (${totalBytes} > ${totalMaxBytes})`);
    }
    if (already) deduped += 1;
    else imported += 1;
  }

  await kv.set({ namespace: String(manifestOut.namespace), key: String(manifestOut.key), value: manifest });

  return {
    ok: true,
    packId: String(payload.packId || manifest.packId || ""),
    installed: { namespace: String(manifestOut.namespace), key: String(manifestOut.key) },
    blobs: { imported, deduped, totalBytes }
  };
}
