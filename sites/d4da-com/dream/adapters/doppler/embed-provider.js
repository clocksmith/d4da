import { buildPromptHashHex, cloneModelSource, normalizeHashHex } from "./model-provenance.js";

export class DopplerEmbedProvider {
  constructor({ dopplerPipeline, embedModelId = null, embedModelHash = null } = {}) {
    if (!dopplerPipeline) throw new Error("DopplerEmbedProvider: dopplerPipeline required");
    this.pipeline = dopplerPipeline;
    this.embedModelId = embedModelId || dopplerPipeline?.manifest?.modelId || null;
    this.embedModelHash = normalizeHashHex(embedModelHash || dopplerPipeline?.manifest?.modelHash || null);
    this.modelSource = cloneModelSource(dopplerPipeline?.__dreamModelSource || null);
    this.embedQueue = Promise.resolve();
  }

  async embed({ text, nowIso } = {}) {
    const run = async () => {
      const t = String(text || "");
      if (!t) throw new Error("DopplerEmbedProvider.embed: text required");

      if (typeof this.pipeline.prefillWithEmbedding !== "function") {
        throw new Error("DopplerEmbedProvider.embed: pipeline.prefillWithEmbedding required");
      }
      if (typeof this.pipeline.reset === "function") {
        // Embedding calls are independent queries; reset KV state to avoid cross-query contamination.
        this.pipeline.reset();
      }

      const res = await this.pipeline.prefillWithEmbedding(t, {
        useChatTemplate: false,
        embeddingMode: "mean",
        __skipStateSnapshot: true
      });
      const emb = res?.embedding;
      if (!(emb instanceof Float32Array)) {
        throw new Error("DopplerEmbedProvider.embed: expected Float32Array embedding");
      }

      const modelId = String(this.embedModelId || "");
      const modelHashHex = String(this.embedModelHash || "");
      if (!modelId || !modelHashHex) {
        throw new Error("DopplerEmbedProvider.embed: embedModelId/embedModelHash missing (pipeline manifest must provide these)");
      }

      return {
        embedding: emb,
        embedModelId: modelId,
        embedModelHash: { alg: "sha256", hex: modelHashHex },
        modelSource: cloneModelSource(this.modelSource),
        // Optional: prompt hash to help reproduce embedding behavior for a given pipeline.
        promptHash: { alg: "sha256", hex: buildPromptHashHex({ nowIso: nowIso || null, text: t }) }
      };
    };

    const prev = this.embedQueue || Promise.resolve();
    const next = prev.then(run, run);
    this.embedQueue = next.then(
      () => undefined,
      () => undefined
    );
    return await next;
  }
}
