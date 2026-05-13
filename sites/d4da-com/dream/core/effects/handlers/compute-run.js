import {
  ingestDatasetFromText,
  xformAggregate,
  xformDedupe,
  xformFilter,
  xformJoin,
  xformMap,
  xformSchemaMap
} from "../../compute/ops.js";
import { runMarkdownParse } from "../../compute/markdown.js";
import { runHtmlExtract } from "../../compute/html.js";
import { runPdfExtract } from "../../compute/pdf.js";
import { runTextEmbed } from "../../compute/text-embed.js";
import { runTextRerank } from "../../compute/text-rerank.js";
import { runOcrReceipt } from "../../compute/ocr-receipt.js";
import { runAudioTranscribe } from "../../compute/audio-transcribe.js";
import { runAudioDecode } from "../../compute/audio-decode.js";
import { runAudioSpectrum } from "../../compute/audio-spectrum.js";
import { runGeoHaversine } from "../../compute/geo-haversine.js";
import { runWeatherSynth } from "../../compute/weather-synth.js";
import { runWeatherFetch } from "../../compute/weather-fetch.js";

// Compute.Run effect handler.
//
// This is the "general dataflow/compute layer" for Dream v0:
// - Reads upstream effect outcomes via dispatch context (ctx.getOutcome).
// - Executes a named, deterministic op (opId) against those inputs.
// - May write artifacts to KV and/or blob store (explicitly planned in args.plan).
//
// The verification boundary treats Compute.Run as a planned-write effect, using args.plan (not op internals).

const DEFAULT_WORKER_OP_IDS = Object.freeze([
  "ocr.receipt.v0",
  "audio.transcribe.v0",
  "audio.decode.v0"
]);

function readUpstreamOutcome(ctx, sourceEffectId) {
  const src = String(sourceEffectId || "");
  if (!src) return null;
  if (!ctx?.getOutcome) return null;
  const outcome = ctx.getOutcome(src);
  if (!outcome || typeof outcome !== "object") return null;
  // Dispatch shapes: either the bare value or { value: {...} }.
  return outcome.value !== undefined ? outcome.value : outcome;
}

function pickText(value) {
  if (!value || typeof value !== "object") return "";
  if (typeof value.plainText === "string" && value.plainText) return value.plainText;
  if (typeof value.text === "string" && value.text) return value.text;
  return "";
}

async function readPersonalStateValue(personalState, key) {
  const k = String(key || "");
  if (!k || !personalState || typeof personalState.get !== "function") return null;
  return personalState.get(k);
}

function normalizeWorkerOpIds(workerOpIds) {
  const src = Array.isArray(workerOpIds) ? workerOpIds : DEFAULT_WORKER_OP_IDS;
  return new Set(src.map((x) => String(x || "").trim()).filter(Boolean));
}

function shouldUseWorkerTransport({ opId, workerComputeProvider, workerOpIds }) {
  if (!workerComputeProvider || typeof workerComputeProvider.run !== "function") return false;
  return workerOpIds.has(String(opId || ""));
}

async function runViaWorkerTransport({ opId, params, ctx, workerComputeProvider }) {
  const sourceEffectId = String(params?.sourceEffectId || "");
  const upstream = sourceEffectId ? readUpstreamOutcome(ctx, sourceEffectId) : null;
  let out = null;
  try {
    out = await workerComputeProvider.run({
      opId,
      params,
      upstream,
      nowIso: ctx?.nowIso || new Date().toISOString()
    });
  } catch (err) {
    const message = err && typeof err.message === "string" ? err.message : String(err || "unknown worker failure");
    return {
      ok: false,
      viaWorker: true,
      opId,
      error: { code: "compute.worker.failed", message: `Compute.Run worker transport failed: ${message}` }
    };
  }
  if (!out || typeof out !== "object") {
    return { ok: false, viaWorker: true, opId, error: { code: "compute.worker.bad_response", message: "workerComputeProvider returned a non-object response" } };
  }
  return { ...out, viaWorker: true, opId };
}

export function makeComputeRunHandler({
  kv,
  blobs,
  embedProvider = null,
  ocrProvider = null,
  audioTranscribeProvider = null,
  audioDecodeProvider = null,
  personalState = null,
  workerComputeProvider = null,
  workerOpIds = DEFAULT_WORKER_OP_IDS
} = {}) {
  if (!kv) throw new Error("makeComputeRunHandler: kv required");
  if (!blobs) throw new Error("makeComputeRunHandler: blobs required");
  const normalizedWorkerOpIds = normalizeWorkerOpIds(workerOpIds);

  return async (eff, ctx) => {
    const a = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const opId = String(a.opId || "");
    if (!opId) throw new Error("Compute.Run: args.opId required");
    const params = (a.params && typeof a.params === "object") ? a.params : {};
    if (shouldUseWorkerTransport({ opId, workerComputeProvider, workerOpIds: normalizedWorkerOpIds })) {
      return runViaWorkerTransport({ opId, params, ctx, workerComputeProvider });
    }

    // ---------------------------------------------------------------------
    // Pure dataflow ops (no writes).
    // ---------------------------------------------------------------------
    if (opId === "data.ingest.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) throw new Error("Compute.Run data.ingest.v0: params.sourceEffectId required");
      const outcome = ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const value = outcome?.value ?? outcome;

      // Support Net.Fetch-like outcomes: { text, mime, bytesBase64 }.
      let text = null;
      let mime = null;
      let key = null;
      if (value && typeof value === "object") {
        if (typeof value.text === "string") text = value.text;
        if (typeof value.mime === "string") mime = value.mime;
        if (typeof value.key === "string") key = value.key;
      }
      if (text == null) {
        throw new Error("Compute.Run data.ingest.v0: source outcome missing text");
      }

      const res = ingestDatasetFromText({
        text,
        format: params.format || "auto",
        mime,
        key,
        maxRows: params.maxRows ?? 2000
      });
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, dataset: res.dataset };
    }

    if (opId === "xform.map.v0") {
      const src = String(params.sourceEffectId || "");
      const outcome = src && ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const ds = outcome?.dataset ?? outcome;
      return { ok: true, dataset: xformMap({ dataset: ds, select: params.select ?? null }) };
    }
    if (opId === "xform.filter.v0") {
      const src = String(params.sourceEffectId || "");
      const outcome = src && ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const ds = outcome?.dataset ?? outcome;
      return { ok: true, dataset: xformFilter({ dataset: ds, where: params.where ?? null }) };
    }
    if (opId === "xform.dedupe.v0") {
      const src = String(params.sourceEffectId || "");
      const outcome = src && ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const ds = outcome?.dataset ?? outcome;
      return { ok: true, dataset: xformDedupe({ dataset: ds, keyField: params.keyField }) };
    }
    if (opId === "xform.schema_map.v0") {
      const src = String(params.sourceEffectId || "");
      const outcome = src && ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const ds = outcome?.dataset ?? outcome;
      return { ok: true, dataset: xformSchemaMap({ dataset: ds, fields: params.fields }) };
    }
    if (opId === "xform.join.v0") {
      const leftId = String(params.leftEffectId || "");
      const rightId = String(params.rightEffectId || "");
      const leftOut = leftId && ctx?.getOutcome ? ctx.getOutcome(leftId) : null;
      const rightOut = rightId && ctx?.getOutcome ? ctx.getOutcome(rightId) : null;
      const left = leftOut?.dataset ?? leftOut;
      const right = rightOut?.dataset ?? rightOut;
      return { ok: true, dataset: xformJoin({ left, right, on: params.on, how: params.how, suffixes: params.suffixes }) };
    }
    if (opId === "xform.aggregate.v0") {
      const src = String(params.sourceEffectId || "");
      const outcome = src && ctx?.getOutcome ? ctx.getOutcome(src) : null;
      const ds = outcome?.dataset ?? outcome;
      return { ok: true, dataset: xformAggregate({ dataset: ds, groupBy: params.groupBy, metrics: params.metrics }) };
    }

    // ---------------------------------------------------------------------
    // Phase 1A: zero-asset Compute.Run ops.
    // ---------------------------------------------------------------------

    if (opId === "markdown.parse.v0") {
      let text = typeof params.text === "string" ? params.text : "";
      if (!text && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        text = pickText(v);
      }
      if (!text) {
        return { ok: false, error: { code: "markdown.parse.no_input", message: "markdown.parse.v0: no text or sourceEffectId resolved" } };
      }
      return runMarkdownParse({ text });
    }

    if (opId === "html.extract.v0") {
      let text = typeof params.text === "string" ? params.text : "";
      if (!text && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        if (v && typeof v === "object") {
          if (typeof v.text === "string") text = v.text;
          else if (typeof v.html === "string") text = v.html;
        }
      }
      if (!text) {
        return { ok: false, error: { code: "html.extract.no_input", message: "html.extract.v0: no text or sourceEffectId resolved" } };
      }
      return runHtmlExtract({ text });
    }

    if (opId === "pdf.extract.v0") {
      const srcId = String(params.sourceEffectId || "");
      if (!srcId) {
        return { ok: false, error: { code: "pdf.extract.no_source", message: "pdf.extract.v0: params.sourceEffectId required" } };
      }
      const v = readUpstreamOutcome(ctx, srcId);
      if (!v || typeof v !== "object") {
        return { ok: false, error: { code: "pdf.extract.no_source", message: "pdf.extract.v0: upstream outcome missing" } };
      }
      // File.Pick outcome: { files: [{ name, mime, bytesBase64 }] }.
      // Net.Fetch outcome: { mime, bytesBase64, text }.
      let bytesBase64 = "";
      let mime = "";
      if (Array.isArray(v.files) && v.files.length > 0) {
        const f = v.files[0];
        bytesBase64 = String(f?.bytesBase64 || "");
        mime = String(f?.mime || "");
      } else if (typeof v.bytesBase64 === "string") {
        bytesBase64 = v.bytesBase64;
        mime = String(v.mime || "");
      }
      if (!bytesBase64) {
        return { ok: false, error: { code: "pdf.extract.no_source", message: "pdf.extract.v0: upstream outcome missing bytesBase64" } };
      }
      return runPdfExtract({ bytesBase64, mime, maxPages: params.maxPages });
    }

    if (opId === "text.embed.v0") {
      let text = typeof params.text === "string" ? params.text : "";
      if (!text && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        text = pickText(v);
      }
      if (!text) {
        return { ok: false, error: { code: "text.embed.no_input", message: "text.embed.v0: no text or sourceEffectId resolved" } };
      }
      return runTextEmbed({ text, nowIso: ctx?.nowIso, embedProvider });
    }

    if (opId === "text.rerank.v0") {
      const query = String(params.query || "");
      const candidates = Array.isArray(params.candidates) ? params.candidates : null;
      return runTextRerank({ query, candidates, topK: params.topK, nowIso: ctx?.nowIso, embedProvider });
    }

    // ---------------------------------------------------------------------
    // Phase 1B: model-bearing Compute.Run ops.
    // ---------------------------------------------------------------------

    if (opId === "ocr.receipt.v0") {
      let bytesBase64 = typeof params.bytesBase64 === "string" ? params.bytesBase64 : "";
      let mime = typeof params.mime === "string" ? params.mime : "";
      if (!bytesBase64 && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        if (v && typeof v === "object") {
          if (typeof v.bytesBase64 === "string") {
            bytesBase64 = v.bytesBase64;
            if (!mime && typeof v.mime === "string") mime = v.mime;
          } else if (Array.isArray(v.files) && v.files.length > 0) {
            const f = v.files[0];
            bytesBase64 = String(f?.bytesBase64 || "");
            if (!mime) mime = String(f?.mime || "");
          }
        }
      }
      if (!bytesBase64) {
        return { ok: false, error: { code: "ocr.receipt.no_input", message: "ocr.receipt.v0: no bytesBase64 or sourceEffectId resolved" } };
      }
      return runOcrReceipt({
        bytesBase64,
        mime,
        language: typeof params.language === "string" ? params.language : "eng",
        ocrProvider,
        nowIso: ctx?.nowIso
      });
    }

    if (opId === "audio.transcribe.v0") {
      let bytesBase64 = typeof params.bytesBase64 === "string" ? params.bytesBase64 : "";
      let mime = typeof params.mime === "string" ? params.mime : "";
      if (!bytesBase64 && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        if (v && typeof v === "object") {
          if (typeof v.bytesBase64 === "string") {
            bytesBase64 = v.bytesBase64;
            if (!mime && typeof v.mime === "string") mime = v.mime;
          } else if (Array.isArray(v.files) && v.files.length > 0) {
            const f = v.files[0];
            bytesBase64 = String(f?.bytesBase64 || "");
            if (!mime) mime = String(f?.mime || "");
          }
        }
      }
      if (!bytesBase64) {
        return { ok: false, error: { code: "audio.transcribe.no_input", message: "audio.transcribe.v0: no bytesBase64 or sourceEffectId resolved" } };
      }
      return runAudioTranscribe({
        bytesBase64,
        mime,
        language: typeof params.language === "string" ? params.language : "en",
        audioTranscribeProvider,
        nowIso: ctx?.nowIso
      });
    }

    if (opId === "audio.decode.v0") {
      let bytesBase64 = typeof params.bytesBase64 === "string" ? params.bytesBase64 : "";
      let mime = typeof params.mime === "string" ? params.mime : "";
      if (!bytesBase64 && params.sourceEffectId) {
        const v = readUpstreamOutcome(ctx, params.sourceEffectId);
        if (v && typeof v === "object") {
          if (typeof v.bytesBase64 === "string") {
            bytesBase64 = v.bytesBase64;
            if (!mime && typeof v.mime === "string") mime = v.mime;
          } else if (Array.isArray(v.files) && v.files.length > 0) {
            const f = v.files[0];
            bytesBase64 = String(f?.bytesBase64 || "");
            if (!mime) mime = String(f?.mime || "");
          }
        }
      }
      if (!bytesBase64) {
        return { ok: false, error: { code: "audio.decode.no_input", message: "audio.decode.v0: no bytesBase64 or sourceEffectId resolved" } };
      }
      return runAudioDecode({
        bytesBase64,
        mime,
        audioDecodeProvider,
        nowIso: ctx?.nowIso
      });
    }

    // ---------------------------------------------------------------------
    // Phase 1C: pure-JS sensor-derived ops.
    // ---------------------------------------------------------------------

    if (opId === "audio.spectrum.v0") {
      const sourceEffectId = String(params.sourceEffectId || params.decodeEffectId || "");
      const decodedAudio = sourceEffectId ? readUpstreamOutcome(ctx, sourceEffectId) : null;
      if (!decodedAudio) {
        return { ok: false, error: { code: "audio.spectrum.no_decode", message: "audio.spectrum.v0: decoded audio sourceEffectId required" } };
      }
      return runAudioSpectrum({ decodedAudio, nowIso: ctx?.nowIso });
    }

    if (opId === "geo.haversine.v0") {
      let sourceCoords = null;
      if (params.sourceEffectId) {
        sourceCoords = readUpstreamOutcome(ctx, params.sourceEffectId);
      }
      const personalKey = String(params.personalKey || "");
      const personalLocation = personalKey ? await readPersonalStateValue(personalState, personalKey) : null;
      const targetLat = typeof params.targetLat === "number"
        ? params.targetLat
        : (typeof personalLocation?.lat === "number" ? personalLocation.lat : undefined);
      const targetLon = typeof params.targetLon === "number"
        ? params.targetLon
        : (typeof personalLocation?.lon === "number" ? personalLocation.lon : undefined);
      const label = typeof params.label === "string" && params.label
        ? params.label
        : (typeof personalLocation?.label === "string" ? personalLocation.label : "");
      return runGeoHaversine({
        lat: typeof params.lat === "number" ? params.lat : undefined,
        lon: typeof params.lon === "number" ? params.lon : undefined,
        sourceCoords,
        targetLat,
        targetLon,
        label,
        nowIso: ctx?.nowIso
      });
    }

    if (opId === "weather.synth.v0") {
      let sourceCoords = null;
      if (params.sourceEffectId) {
        sourceCoords = readUpstreamOutcome(ctx, params.sourceEffectId);
      }
      return runWeatherSynth({
        lat: typeof params.lat === "number" ? params.lat : undefined,
        lon: typeof params.lon === "number" ? params.lon : undefined,
        sourceCoords,
        nowIso: ctx?.nowIso
      });
    }

    // ---------------------------------------------------------------------
    // Phase 1D: parser ops that consume upstream Net.Fetch responses built
    // via the urlTemplate / urlTemplateBindings surface.
    // ---------------------------------------------------------------------

    if (opId === "weather.fetch.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) {
        return { ok: false, error: { code: "weather.fetch.no_source", message: "weather.fetch.v0: params.sourceEffectId required" } };
      }
      const value = readUpstreamOutcome(ctx, src);
      const responseText = (value && typeof value === "object" && typeof value.text === "string") ? value.text : "";
      return runWeatherFetch({ responseText });
    }

    throw new Error(`Compute.Run: unknown opId ${opId}`);
  };
}
