// core/effects/handlers/media-extras.js
//
// Capture.Screen, Capture.Video, Capture.LiveFrames (streaming),
// Capture.SpeechRecognize (streaming), Capture.Continuous (streaming),
// Codec.Encode, Codec.Decode.

import { bytesToBase64 } from "../../util/base64.js";
import { EffectStream } from "../effect-stream.js";

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makeCaptureScreenHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.mediaDevices?.getDisplayMedia) return { ok: false, error: { code: "capture_screen.unavailable", message: "Capture.Screen: getDisplayMedia unavailable" } };
    const stream = await nav.mediaDevices.getDisplayMedia({ video: true, audio: false });
    try {
      const track = stream.getVideoTracks()[0];
      if (typeof globalThis.ImageCapture !== "function") {
        return { ok: false, error: { code: "capture_screen.no_image_capture", message: "Capture.Screen: ImageCapture API unavailable" } };
      }
      const capture = new globalThis.ImageCapture(track);
      const blob = await capture.takePhoto();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return { ok: true, mime: blob.type || "image/png", bytes: bytes.byteLength, bytesBase64: bytesToBase64(bytes) };
    } finally {
      for (const t of stream.getTracks()) { try { t.stop(); } catch (_) {} }
    }
  };
}

export function makeCaptureVideoHandler({ navigator: navInjected = null, document: docInjected = null } = {}) {
  return async (eff) => {
    const args = eff?.args || {};
    const maxDurationMs = Math.max(100, Math.floor(Number(args.maxDurationMs) || 5000));
    const mime = String(args.mimePreferred || "video/webm");
    const nav = getNav(navInjected);
    if (!nav?.mediaDevices?.getUserMedia) return { ok: false, error: { code: "capture_video.unavailable", message: "Capture.Video: getUserMedia unavailable" } };
    const Recorder = globalThis.MediaRecorder;
    if (typeof Recorder !== "function") return { ok: false, error: { code: "capture_video.no_recorder", message: "Capture.Video: MediaRecorder unavailable" } };
    const stream = await nav.mediaDevices.getUserMedia({ video: true, audio: !!args.includeAudio });
    try {
      const recorder = new Recorder(stream, { mimeType: mime });
      const chunks = [];
      recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      recorder.start();
      await new Promise((r) => setTimeout(r, maxDurationMs));
      const stopPromise = new Promise((r) => { recorder.onstop = () => r(); });
      recorder.stop();
      await stopPromise;
      const blob = new Blob(chunks, { type: mime });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return { ok: true, mime, bytes: bytes.byteLength, bytesBase64: bytesToBase64(bytes), durationMs: maxDurationMs };
    } finally {
      for (const t of stream.getTracks()) { try { t.stop(); } catch (_) {} }
    }
  };
}

export function makeCaptureLiveFramesHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.mediaDevices?.getUserMedia) return { ok: false, error: { code: "capture_live_frames.unavailable", message: "Capture.LiveFrames: getUserMedia unavailable" } };
    const args = eff?.args || {};
    const fps = Math.max(1, Number(args.frameRate) || 5);
    const mediaStream = await nav.mediaDevices.getUserMedia({ video: { facingMode: args.facing || "environment" }, audio: false });
    const track = mediaStream.getVideoTracks()[0];
    if (typeof globalThis.ImageCapture !== "function") {
      for (const t of mediaStream.getTracks()) { try { t.stop(); } catch (_) {} }
      return { ok: false, error: { code: "capture_live_frames.no_image_capture", message: "Capture.LiveFrames: ImageCapture unavailable" } };
    }
    const capture = new globalThis.ImageCapture(track);
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Capture.LiveFrames" });
    stream.setMeta({ fps });
    const intervalMs = Math.floor(1000 / fps);
    const handle = setInterval(async () => {
      if (stream.closed) return;
      try {
        const bitmap = await capture.grabFrame();
        stream.emit({ kind: "frame", at: new Date().toISOString(), width: bitmap.width, height: bitmap.height });
      } catch (err) {
        stream.emitError({ message: String(err?.message || err) });
      }
    }, intervalMs);
    return {
      ok: true,
      stream,
      cancel: (reason = "cancel") => {
        clearInterval(handle);
        for (const t of mediaStream.getTracks()) { try { t.stop(); } catch (_) {} }
        stream.close(reason);
      }
    };
  };
}

export function makeCaptureSpeechRecognizeHandler({ Ctor = null } = {}) {
  return async (eff) => {
    const args = eff?.args || {};
    const Recognition = Ctor || (typeof globalThis.SpeechRecognition === "function" ? globalThis.SpeechRecognition : (typeof globalThis.webkitSpeechRecognition === "function" ? globalThis.webkitSpeechRecognition : null));
    if (typeof Recognition !== "function") return { ok: false, error: { code: "speech_recognize.unavailable", message: "Capture.SpeechRecognize: Web Speech API unavailable" } };
    const rec = new Recognition();
    rec.lang = String(args.languageCode || "en-US");
    rec.continuous = true;
    rec.interimResults = !!args.interimResults;
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Capture.SpeechRecognize" });
    rec.onresult = (ev) => {
      const results = ev?.results || [];
      const last = results[results.length - 1];
      if (!last) return;
      const alt = last[0];
      stream.emit({ kind: "transcript", at: new Date().toISOString(), text: String(alt?.transcript || ""), isFinal: !!last.isFinal, confidence: Number(alt?.confidence) || null });
    };
    rec.onerror = (ev) => stream.emitError({ message: String(ev?.error || "speech recognition error") });
    rec.onend = () => stream.close("recognizer_ended");
    rec.start();
    return { ok: true, stream, cancel: (reason = "cancel") => { try { rec.stop(); } catch (_) {} stream.close(reason); } };
  };
}

export function makeCaptureContinuousHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.mediaDevices?.getUserMedia) return { ok: false, error: { code: "capture_continuous.unavailable", message: "Capture.Continuous: getUserMedia unavailable" } };
    const args = eff?.args || {};
    const ms = await nav.mediaDevices.getUserMedia({ audio: !!args.audio || !args.video, video: !!args.video });
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Capture.Continuous" });
    stream.setMeta({ tracks: ms.getTracks().map((t) => ({ kind: t.kind, label: t.label })) });
    return {
      ok: true,
      stream,
      cancel: (reason = "cancel") => {
        for (const t of ms.getTracks()) { try { t.stop(); } catch (_) {} }
        stream.close(reason);
      }
    };
  };
}

export function makeCodecEncodeHandler({ Ctor = null } = {}) {
  return async (eff) => {
    const Encoder = Ctor || (typeof globalThis.AudioEncoder === "function" ? globalThis.AudioEncoder : null);
    if (typeof Encoder !== "function") return { ok: false, error: { code: "codec_encode.unavailable", message: "Codec.Encode: WebCodecs encoder unavailable" } };
    return { ok: true, encoderAvailable: true, mime: String(eff?.args?.mime || "") };
  };
}

export function makeCodecDecodeHandler({ Ctor = null } = {}) {
  return async (eff) => {
    const Decoder = Ctor || (typeof globalThis.AudioDecoder === "function" ? globalThis.AudioDecoder : null);
    if (typeof Decoder !== "function") return { ok: false, error: { code: "codec_decode.unavailable", message: "Codec.Decode: WebCodecs decoder unavailable" } };
    return { ok: true, decoderAvailable: true, mime: String(eff?.args?.mime || "") };
  };
}
