import { bytesToBase64 } from "../../util/base64.js";

// Capture.Audio: records microphone audio for up to args.maxDurationMs and
// returns a base64-encoded WebM/Opus blob. Requires browser MediaRecorder
// and a recent user gesture; per-call consent is the OS permission prompt.

export function makeCaptureAudioHandler({
  navigator: navInjected = null,
  MediaRecorder: recorderInjected = null
} = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const maxBytes = Number.isFinite(Number(args.maxBytes)) ? Math.max(1, Math.floor(Number(args.maxBytes))) : 8 * 1024 * 1024;
    const maxDurationMs = Number.isFinite(Number(args.maxDurationMs)) ? Math.max(100, Math.floor(Number(args.maxDurationMs))) : 10_000;
    const mimePreferred = args.mimePreferred ? String(args.mimePreferred) : "audio/webm;codecs=opus";

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    const Recorder = recorderInjected || (typeof MediaRecorder !== "undefined" ? MediaRecorder : null);
    if (!nav?.mediaDevices?.getUserMedia) {
      throw new Error("Capture.Audio: navigator.mediaDevices.getUserMedia is unavailable in this runtime");
    }
    if (!Recorder) {
      throw new Error("Capture.Audio: MediaRecorder is unavailable in this runtime");
    }

    const stream = await nav.mediaDevices.getUserMedia({ audio: true, video: false });
    try {
      const recorder = Recorder.isTypeSupported && Recorder.isTypeSupported(mimePreferred)
        ? new Recorder(stream, { mimeType: mimePreferred })
        : new Recorder(stream);

      const chunks = [];
      const start = Date.now();
      const stopped = new Promise((resolve, reject) => {
        recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onerror = (e) => reject(e?.error || new Error("Capture.Audio: recorder error"));
        recorder.onstop = () => resolve();
      });
      recorder.start();
      const stopTimer = setTimeout(() => { try { recorder.stop(); } catch (_) { /* noop */ } }, maxDurationMs);
      await stopped;
      clearTimeout(stopTimer);
      const durationMs = Date.now() - start;

      const blob = new Blob(chunks, { type: recorder.mimeType || mimePreferred });
      const ab = await blob.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (bytes.byteLength > maxBytes) {
        return { ok: false, error: { code: "capture.exceeds_max_bytes", message: `audio ${bytes.byteLength} > maxBytes ${maxBytes}` } };
      }
      return {
        ok: true,
        mime: blob.type || mimePreferred,
        durationMs,
        bytes: bytes.byteLength,
        bytesBase64: bytesToBase64(bytes)
      };
    } finally {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch (_) { /* noop */ }
      }
    }
  };
}
