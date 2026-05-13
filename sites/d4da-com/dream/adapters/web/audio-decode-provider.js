// adapters/web/audio-decode-provider.js
//
// Browser PCM decoder for `audio.decode.v0`. It uses the platform Web Audio
// decoder through OfflineAudioContext and returns channel PCM to the core
// compute op, which owns the deterministic FFT contract.

import { base64ToBytes } from "../../core/util/base64.js";

function arrayBufferFromBase64(bytesBase64) {
  const bytes = base64ToBytes(bytesBase64);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function decodeAudioData(ctx, arrayBuffer) {
  const result = ctx.decodeAudioData(arrayBuffer);
  if (result && typeof result.then === "function") return result;
  return new Promise((resolve, reject) => {
    try {
      ctx.decodeAudioData(arrayBuffer, resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

export function makeBrowserAudioDecodeProvider() {
  return {
    async decode({ bytesBase64, mime }) {
      if (typeof bytesBase64 !== "string" || !bytesBase64) {
        throw new Error("audio-decode-provider.decode: bytesBase64 required");
      }
      const OfflineCtx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
      if (typeof OfflineCtx !== "function") {
        throw new Error("audio-decode-provider: OfflineAudioContext is not available");
      }
      const ctx = new OfflineCtx(1, 1, 44100);
      const audioBuffer = await decodeAudioData(ctx, arrayBufferFromBase64(bytesBase64));
      const channels = [];
      for (let i = 0; i < audioBuffer.numberOfChannels; i++) {
        channels.push(audioBuffer.getChannelData(i));
      }
      return {
        mime: String(mime || ""),
        sampleRate: audioBuffer.sampleRate,
        durationSec: audioBuffer.duration,
        channelData: channels
      };
    }
  };
}
