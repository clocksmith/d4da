import { sha256HexJSON } from "../../core/util/hash.js";

function isObj(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function normalizeHash(value, label) {
  if (typeof value === "string" && value) {
    return { alg: "sha256", hex: String(value) };
  }
  if (isObj(value) && typeof value.hex === "string" && value.hex) {
    return { alg: "sha256", hex: String(value.hex) };
  }
  throw new Error(`${label}: expected sha256 hash string/object`);
}

function parseJSONObjectEnvelope(rawText) {
  const raw = String(rawText || "");
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("structured decode: empty response");

  try {
    return JSON.parse(trimmed);
  } catch {}

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }

  const i = trimmed.indexOf("{");
  const j = trimmed.lastIndexOf("}");
  if (i >= 0 && j > i) {
    const candidate = trimmed.slice(i, j + 1);
    try {
      return JSON.parse(candidate);
    } catch {}
  }

  const truncStart = trimmed.indexOf("{");
  if (truncStart >= 0) {
    let partial = trimmed.slice(truncStart).replace(/,\s*$/, "");
    const openBraces = (partial.match(/\{/g) || []).length;
    const closeBraces = (partial.match(/\}/g) || []).length;
    const openBrackets = (partial.match(/\[/g) || []).length;
    const closeBrackets = (partial.match(/\]/g) || []).length;
    if (openBraces > closeBraces || openBrackets > closeBrackets) {
      partial += "]".repeat(Math.max(0, openBrackets - closeBrackets));
      partial += "}".repeat(Math.max(0, openBraces - closeBraces));
      try {
        const recovered = JSON.parse(partial);
        if (isObj(recovered)) return recovered;
      } catch {}
    }
  }

  throw new Error(`structured decode: invalid JSON response (head='${trimmed.slice(0, 120)}')`);
}

async function decodeToText({ pipeline, prompt, options }) {
  if (typeof pipeline.generate !== "function") {
    throw new Error("DopplerStructuredJsonProvider: pipeline.generate required");
  }
  if (typeof pipeline.reset === "function") {
    pipeline.reset();
  }

  let text = "";
  const stream = pipeline.generate(prompt, options || {});
  for await (const chunk of stream) {
    text += String(chunk || "");
    if (text.length > 262144) {
      throw new Error("DopplerStructuredJsonProvider: decode output exceeded 256KB");
    }
  }
  return text;
}

async function decodeStructured({
  pipeline,
  prompt,
  nowIso,
  options
}) {
  if (typeof pipeline.inferJSON === "function") {
    return pipeline.inferJSON({
      prompt,
      nowIso,
      maxTokens: options.maxTokens,
      temperature: options.temperature
    });
  }

  const rawText = await decodeToText({
    pipeline,
    prompt,
    options
  });
  const output = parseJSONObjectEnvelope(rawText);
  if (!isObj(output)) {
    throw new Error("DopplerStructuredJsonProvider: output must be a JSON object");
  }
  const createdAt = String(nowIso || new Date().toISOString());
  return {
    output,
    rawText,
    createdAt,
    modelId: String(pipeline?.manifest?.modelId || ""),
    modelHash: pipeline?.manifest?.modelHash || null,
    promptHash: {
      alg: "sha256",
      hex: sha256HexJSON({
        nowIso: createdAt,
        prompt: String(prompt || "")
      })
    }
  };
}

export class DopplerStructuredJsonProvider {
  constructor({ dopplerPipeline, modelId = null, modelHash = null } = {}) {
    if (!dopplerPipeline) throw new Error("DopplerStructuredJsonProvider: dopplerPipeline required");
    this.pipeline = dopplerPipeline;
    this.modelId = String(modelId || dopplerPipeline?.manifest?.modelId || "");
    this.modelHash = normalizeHash(
      modelHash || dopplerPipeline?.manifest?.modelHash,
      "DopplerStructuredJsonProvider: modelHash"
    );
    if (!this.modelId) {
      throw new Error("DopplerStructuredJsonProvider: modelId required");
    }
  }

  async inferJSON({
    prompt,
    nowIso,
    maxTokens = 768,
    temperature = 0
  } = {}) {
    const promptText = String(prompt || "").trim();
    if (!promptText) throw new Error("DopplerStructuredJsonProvider.inferJSON: prompt required");
    const createdAt = String(nowIso || new Date().toISOString());
    const options = {
      maxTokens: Math.max(1, Math.min(4096, Math.floor(Number(maxTokens) || 768))),
      temperature: Number.isFinite(Number(temperature)) ? Number(temperature) : 0
    };
    const result = await decodeStructured({
      pipeline: this.pipeline,
      prompt: promptText,
      nowIso: createdAt,
      options
    });
    let output = null;
    if (isObj(result?.output)) {
      output = result.output;
    } else {
      output = parseJSONObjectEnvelope(String(result?.rawText || ""));
    }
    if (!isObj(output)) {
      throw new Error("DopplerStructuredJsonProvider.inferJSON: output must be a JSON object");
    }
    const rawText = String(result?.rawText || JSON.stringify(output));

    return {
      output,
      rawText,
      createdAt,
      modelId: String(result?.modelId || this.modelId),
      modelHash: normalizeHash(
        result?.modelHash || this.modelHash,
        "DopplerStructuredJsonProvider.inferJSON: modelHash"
      ),
      promptHash: normalizeHash(
        result?.promptHash || {
          alg: "sha256",
          hex: sha256HexJSON({
            nowIso: createdAt,
            prompt: promptText
          })
        },
        "DopplerStructuredJsonProvider.inferJSON: promptHash"
      )
    };
  }
}
