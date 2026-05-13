// core/compute/audio-transcribe.js
//
// Wrapper around the runtime audioTranscribeProvider for the
// `audio.transcribe.v0` Compute.Run op. Emits modelId + modelHashHex
// provenance from the provider's response so receipts can prove which
// speech recognizer ran.
//
// The injected audioTranscribeProvider is the seam: production wiring
// loads the whisper-base-en-q5-1 vendored model in the browser via the
// whisper.cpp WASM binding; tests inject a deterministic mock that returns
// canned transcription so the op contract is validated without touching
// the real WASM binary.

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function readProvenance(res) {
  const modelId = String(res?.audioModelId || "");
  const modelHashHex = String(res?.audioModelHash?.hex || "");
  if (!modelId) throw new Error("audio.transcribe.v0: provider response missing audioModelId");
  if (!modelHashHex) throw new Error("audio.transcribe.v0: provider response missing audioModelHash.hex");
  return { modelId, modelHashHex };
}

function normalizeSegments(segments) {
  if (!Array.isArray(segments)) return [];
  const out = [];
  for (const s of segments) {
    if (!s || typeof s !== "object") continue;
    const t = typeof s.text === "string" ? s.text : "";
    const start = isFiniteNumber(s.start) ? s.start : null;
    const end = isFiniteNumber(s.end) ? s.end : null;
    if (!t) continue;
    out.push({ start, end, text: t });
  }
  return out;
}

export async function runAudioTranscribe({ bytesBase64, mime, language, audioTranscribeProvider, nowIso } = {}) {
  if (!audioTranscribeProvider || typeof audioTranscribeProvider.transcribe !== "function") {
    return { ok: false, error: { code: "audio.transcribe.provider_missing", message: "audio.transcribe.v0: audioTranscribeProvider not configured" } };
  }
  const bytes = String(bytesBase64 || "");
  if (!bytes) {
    return { ok: false, error: { code: "audio.transcribe.no_input", message: "audio.transcribe.v0: bytesBase64 required" } };
  }
  let res;
  try {
    res = await audioTranscribeProvider.transcribe({
      bytesBase64: bytes,
      mime: String(mime || ""),
      language: String(language || "en"),
      nowIso: String(nowIso || new Date().toISOString())
    });
  } catch (err) {
    return { ok: false, error: { code: "audio.transcribe.recognize_failed", message: `audio.transcribe.v0: ${String(err?.message || err)}` } };
  }
  try {
    const text = typeof res?.text === "string" ? res.text : "";
    const segments = normalizeSegments(res?.segments);
    if (!text && segments.length === 0) {
      return { ok: false, error: { code: "audio.transcribe.empty_result", message: "audio.transcribe.v0: provider returned no text or segments" } };
    }
    const { modelId, modelHashHex } = readProvenance(res);
    return {
      ok: true,
      text,
      segments,
      language: String(res?.language || language || "en"),
      modelId,
      modelHashHex
    };
  } catch (err) {
    return { ok: false, error: { code: "audio.transcribe.recognize_failed", message: `audio.transcribe.v0: ${String(err?.message || err)}` } };
  }
}
