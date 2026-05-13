// core/compute/ocr-receipt.js
//
// Wrapper around the runtime ocrProvider for the `ocr.receipt.v0`
// Compute.Run op. Emits modelId + modelHashHex provenance from the
// provider's response so receipts can prove which OCR engine ran.
//
// The injected ocrProvider is the seam: production wiring loads the
// tesseract-ocr-v5-eng vendored model in the browser via the tesseract.js
// runtime; tests inject a deterministic mock that returns a canned
// transcription so the op contract is validated without touching the real
// WASM binaries.

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function readProvenance(res) {
  const modelId = String(res?.ocrModelId || "");
  const modelHashHex = String(res?.ocrModelHash?.hex || "");
  if (!modelId) throw new Error("ocr.receipt.v0: provider response missing ocrModelId");
  if (!modelHashHex) throw new Error("ocr.receipt.v0: provider response missing ocrModelHash.hex");
  return { modelId, modelHashHex };
}

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  const out = [];
  for (const ln of lines) {
    if (!ln || typeof ln !== "object") continue;
    const t = typeof ln.text === "string" ? ln.text : "";
    const c = isFiniteNumber(ln.confidence) ? ln.confidence : null;
    if (!t) continue;
    out.push({ text: t, confidence: c });
  }
  return out;
}

export async function runOcrReceipt({ bytesBase64, mime, language, ocrProvider, nowIso } = {}) {
  if (!ocrProvider || typeof ocrProvider.recognize !== "function") {
    return { ok: false, error: { code: "ocr.receipt.provider_missing", message: "ocr.receipt.v0: ocrProvider not configured" } };
  }
  const bytes = String(bytesBase64 || "");
  if (!bytes) {
    return { ok: false, error: { code: "ocr.receipt.no_input", message: "ocr.receipt.v0: bytesBase64 required" } };
  }
  let res;
  try {
    res = await ocrProvider.recognize({
      bytesBase64: bytes,
      mime: String(mime || ""),
      language: String(language || "eng"),
      nowIso: String(nowIso || new Date().toISOString())
    });
  } catch (err) {
    return { ok: false, error: { code: "ocr.receipt.recognize_failed", message: `ocr.receipt.v0: ${String(err?.message || err)}` } };
  }
  try {
    const text = typeof res?.text === "string" ? res.text : "";
    if (!text && !(Array.isArray(res?.lines) && res.lines.length)) {
      return { ok: false, error: { code: "ocr.receipt.empty_result", message: "ocr.receipt.v0: provider returned no text or lines" } };
    }
    const { modelId, modelHashHex } = readProvenance(res);
    const lines = normalizeLines(res?.lines);
    return {
      ok: true,
      text,
      lines,
      language: String(res?.language || language || "eng"),
      modelId,
      modelHashHex
    };
  } catch (err) {
    return { ok: false, error: { code: "ocr.receipt.recognize_failed", message: `ocr.receipt.v0: ${String(err?.message || err)}` } };
  }
}
