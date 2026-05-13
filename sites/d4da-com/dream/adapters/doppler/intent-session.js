import { diffTokens } from "../../core/util/token-diff.js";

// Stateful helper that keeps a Doppler pipeline's KV cache aligned with a changing prompt.
//
// This is an adapter-layer concern: Dream core stays engine-agnostic.
export class DopplerIntentSession {
  constructor({ pipeline }) {
    if (!pipeline) throw new Error("DopplerIntentSession: pipeline required");
    this.pipeline = pipeline;
    this.appliedTokenIds = [];
    this.lastPromptText = "";
    this.lastEmbedding = null;
    this.lastEmbeddingSeqLen = 0;
  }

  // Update session KV to match the current prompt text. Returns an embedding at the
  // end-of-prompt (last-token hidden state).
  async updatePromptText(promptText, { decodeOptions = null } = {}) {
    const text = String(promptText || "");
    if (!this.pipeline.tokenizer || typeof this.pipeline.tokenizer.encode !== "function") {
      throw new Error("DopplerIntentSession.updatePromptText: pipeline.tokenizer.encode required");
    }
    if (!this.pipeline.kvCache || typeof this.pipeline.kvCache.truncate !== "function") {
      throw new Error("DopplerIntentSession.updatePromptText: pipeline.kvCache.truncate required");
    }
    if (typeof this.pipeline.advanceWithToken !== "function") {
      throw new Error("DopplerIntentSession.updatePromptText: pipeline.advanceWithToken required");
    }
    if (typeof this.pipeline.advanceWithTokenAndEmbedding !== "function") {
      throw new Error("DopplerIntentSession.updatePromptText: pipeline.advanceWithTokenAndEmbedding required");
    }

    const nextIds = this.pipeline.tokenizer.encode(text);
    const patch = diffTokens(this.appliedTokenIds, nextIds);

    const beforeLen = this.appliedTokenIds.length;

    // Roll back to the LCP.
    if (patch.truncateTo < beforeLen) {
      this.pipeline.kvCache.truncate(patch.truncateTo);
      this.pipeline.currentSeqLen = patch.truncateTo;
      this.appliedTokenIds = this.appliedTokenIds.slice(0, patch.truncateTo);
    }

    // Apply appended tokens. We only read back an embedding once, for the last token.
    let embedding = null;
    const appended = patch.append;
    if (appended.length > 0) {
      for (let i = 0; i < appended.length; i++) {
        const id = appended[i];
        const isLast = i === appended.length - 1;
        if (isLast) {
          const res = await this.pipeline.advanceWithTokenAndEmbedding(id, decodeOptions || {});
          embedding = res.embedding;
        } else {
          await this.pipeline.advanceWithToken(id, decodeOptions || {});
        }
        this.appliedTokenIds.push(id);
      }
    } else {
      // No append: if we truncated (or have no cached embedding), replay the last token to get an embedding
      // without changing the final seqLen.
      embedding = await this._ensureEndEmbedding({ decodeOptions });
    }

    if (embedding) {
      this.lastEmbedding = embedding;
      this.lastEmbeddingSeqLen = this.appliedTokenIds.length;
    }

    this.lastPromptText = text;

    return {
      tokens: nextIds,
      seqLen: this.pipeline.currentSeqLen,
      embedding,
      patch,
    };
  }

  async resetToTokens(tokenIds, { decodeOptions = null } = {}) {
    const ids = Array.isArray(tokenIds) ? tokenIds.slice() : [];
    if (typeof this.pipeline.reset !== "function") {
      throw new Error("DopplerIntentSession.resetToTokens: pipeline.reset required");
    }
    this.pipeline.reset();
    this.pipeline.currentSeqLen = 0;
    this.appliedTokenIds = [];
    this.lastEmbedding = null;
    this.lastEmbeddingSeqLen = 0;

    if (ids.length === 0) return;

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const isLast = i === ids.length - 1;
      if (isLast) {
        const res = await this.pipeline.advanceWithTokenAndEmbedding(id, decodeOptions || {});
        this.lastEmbedding = res.embedding;
        this.lastEmbeddingSeqLen = ids.length;
      } else {
        await this.pipeline.advanceWithToken(id, decodeOptions || {});
      }
      this.appliedTokenIds.push(id);
    }
  }

  async _ensureEndEmbedding({ decodeOptions = null } = {}) {
    if (this.appliedTokenIds.length === 0) return null;
    if (this.lastEmbedding && this.lastEmbeddingSeqLen === this.appliedTokenIds.length) {
      return this.lastEmbedding;
    }

    // Replay the last token:
    // - truncate away the last position
    // - re-advance with the same token while reading back embedding
    const lastId = this.appliedTokenIds[this.appliedTokenIds.length - 1];
    const lenMinusOne = this.appliedTokenIds.length - 1;

    this.pipeline.kvCache.truncate(lenMinusOne);
    this.pipeline.currentSeqLen = lenMinusOne;
    this.appliedTokenIds = this.appliedTokenIds.slice(0, lenMinusOne);

    const res = await this.pipeline.advanceWithTokenAndEmbedding(lastId, decodeOptions || {});
    this.appliedTokenIds.push(lastId);
    return res.embedding;
  }
}

