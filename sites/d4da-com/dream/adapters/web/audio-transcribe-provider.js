// adapters/web/audio-transcribe-provider.js
//
// Production audio transcription provider for the `audio.transcribe.v0`
// Compute.Run op. Wraps the dream-vendored whisper-base.en q5_1 ggml weights
// (`assets/models/whisper-base-en-q5-1/ggml-base.en-q5_1.bin`) via the
// whisper.cpp WASM runtime when present.
//
// Two import paths are tried in order: `@whisper-web/runtime` then
// `whisper-cpp-wasm`. If neither is installed, transcribe() throws a clear
// actionable error so operators know the wire-up is real and the missing
// piece is the runtime package, not the dream-side code.

const VENDORED_WEIGHTS_URL = new URL("../../assets/models/whisper-base-en-q5-1/ggml-base.en-q5_1.bin", import.meta.url).href;
const MODEL_ID = "whisper-base-en-q5-1";
const MODEL_HASH_HEX = "4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f";

let _runtimePromise = null;
let _modelHandlePromise = null;

async function loadRuntime() {
  if (_runtimePromise) return _runtimePromise;
  _runtimePromise = (async () => {
    const candidates = ["@whisper-web/runtime", "whisper-cpp-wasm"];
    let lastErr = null;
    for (const pkg of candidates) {
      try {
        const mod = await import(/* @vite-ignore */ pkg);
        return { pkg, mod };
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(
      "audio-transcribe-provider: no whisper.cpp WASM runtime is installed. " +
      "Run `npm i @whisper-web/runtime` (or any whisper.cpp WASM binding) to enable real transcription. " +
      `The vendored weights are already shipped at ${VENDORED_WEIGHTS_URL}. Underlying load error: ${String(lastErr?.message || lastErr)}`
    );
  })();
  return _runtimePromise;
}

async function ensureModel() {
  if (_modelHandlePromise) return _modelHandlePromise;
  _modelHandlePromise = (async () => {
    const { pkg, mod } = await loadRuntime();
    const factory = mod.createWhisper || mod.loadModel || mod.default?.createWhisper || mod.default?.loadModel;
    if (typeof factory !== "function") {
      throw new Error(`audio-transcribe-provider: package '${pkg}' does not expose a createWhisper / loadModel factory`);
    }
    const res = await fetch(VENDORED_WEIGHTS_URL);
    if (!res.ok) throw new Error(`audio-transcribe-provider: failed to fetch weights (${res.status})`);
    const weights = new Uint8Array(await res.arrayBuffer());
    return factory({ weights });
  })();
  return _modelHandlePromise;
}

export function makeBrowserAudioTranscribeProvider() {
  return {
    async transcribe({ bytesBase64, mime, language = "en" }) {
      if (typeof bytesBase64 !== "string" || !bytesBase64) {
        throw new Error("audio-transcribe-provider.transcribe: bytesBase64 required");
      }
      const model = await ensureModel();
      const fn = model.transcribe || model.run || model.recognize;
      if (typeof fn !== "function") {
        throw new Error("audio-transcribe-provider: loaded whisper runtime does not expose transcribe()");
      }
      const out = await fn.call(model, { bytesBase64, mime, language });
      const segments = Array.isArray(out?.segments)
        ? out.segments.map((s) => ({ start: Number(s?.start ?? 0), end: Number(s?.end ?? 0), text: String(s?.text || "") }))
        : [];
      return {
        text: String(out?.text || ""),
        segments,
        language: String(out?.language || language),
        audioModelId: MODEL_ID,
        audioModelHash: { alg: "sha256", hex: MODEL_HASH_HEX }
      };
    },
    async dispose() {
      _modelHandlePromise = null;
      _runtimePromise = null;
    }
  };
}
