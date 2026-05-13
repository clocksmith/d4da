// adapters/web/ocr-provider.js
//
// Production OCR provider for the `ocr.receipt.v0` Compute.Run op. Lazily
// imports the `tesseract.js` package the first time recognize() is called,
// pointing it at the dream-vendored Tesseract WASM core + tessdata under
// `assets/models/tesseract-ocr-v5-eng/`. The vendored manifest's modelHash
// is forwarded as ocrModelHash so the receipt-bound provenance contract
// holds.
//
// If `tesseract.js` isn't installed, recognize() throws a clear actionable
// error rather than silently degrading. Operators run `npm i tesseract.js`
// to enable real OCR; tests use the mock provider in
// tests/compute-ops-phase1b.test.js.

const VENDORED_WASM_PATH = new URL("../../assets/models/tesseract-ocr-v5-eng/tesseract-core-simd.wasm", import.meta.url).href;
const VENDORED_TRAINEDDATA_DIR = new URL("../../assets/models/tesseract-ocr-v5-eng/", import.meta.url).href;
const MODEL_ID = "tesseract-ocr-v5-eng";
const MODEL_HASH_HEX = "baa2f54ef5af43ada4605fd7ae999bde3c6ecc96bfe0d0410b0b4f4a5f9c8b91";

let _workerPromise = null;

async function loadTesseractModule() {
  try {
    return await import(/* @vite-ignore */ "tesseract.js");
  } catch (err) {
    throw new Error(
      "ocr-provider: tesseract.js is not installed. Run `npm i tesseract.js` to enable real OCR. " +
      "The vendored Tesseract WASM core + eng.traineddata are already shipped under assets/models/tesseract-ocr-v5-eng/. " +
      `Underlying load error: ${String(err?.message || err)}`
    );
  }
}

async function ensureWorker() {
  if (_workerPromise) return _workerPromise;
  _workerPromise = (async () => {
    const tesseract = await loadTesseractModule();
    const factory = tesseract.createWorker || tesseract.default?.createWorker;
    if (typeof factory !== "function") {
      throw new Error("ocr-provider: tesseract.js does not expose createWorker");
    }
    const worker = await factory("eng", undefined, {
      corePath: VENDORED_WASM_PATH,
      langPath: VENDORED_TRAINEDDATA_DIR,
      cacheMethod: "none"
    });
    return worker;
  })();
  return _workerPromise;
}

function dataUrlFromBase64(bytesBase64, mime) {
  return `data:${mime || "image/jpeg"};base64,${bytesBase64}`;
}

export function makeBrowserOcrProvider() {
  return {
    async recognize({ bytesBase64, mime, language = "eng" }) {
      if (typeof bytesBase64 !== "string" || !bytesBase64) {
        throw new Error("ocr-provider.recognize: bytesBase64 required");
      }
      const worker = await ensureWorker();
      const url = dataUrlFromBase64(bytesBase64, mime);
      const out = await worker.recognize(url);
      const lines = Array.isArray(out?.data?.lines)
        ? out.data.lines.map((l) => ({ text: String(l?.text || "").trim(), confidence: Number(l?.confidence ?? 0) / 100 }))
        : [];
      return {
        text: String(out?.data?.text || "").trim(),
        lines,
        language,
        ocrModelId: MODEL_ID,
        ocrModelHash: { alg: "sha256", hex: MODEL_HASH_HEX }
      };
    },
    async dispose() {
      if (_workerPromise) {
        try {
          const worker = await _workerPromise;
          if (typeof worker?.terminate === "function") await worker.terminate();
        } catch { /* ignore */ }
        _workerPromise = null;
      }
    }
  };
}
