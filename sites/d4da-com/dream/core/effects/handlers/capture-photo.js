import { bytesToBase64 } from "../../util/base64.js";

// Capture.Photo: opens the device camera, captures one frame, returns it as
// base64 + mime. Requires a browser context with navigator.mediaDevices and a
// recent user gesture; the browser permission prompt is the per-call consent
// — the policy boundary only authorizes that the bundle MAY request capture.

export function makeCapturePhotoHandler({ navigator: navInjected = null, document: docInjected = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const maxBytes = Number.isFinite(Number(args.maxBytes)) ? Math.max(1, Math.floor(Number(args.maxBytes))) : 4 * 1024 * 1024;
    const mimePreferred = args.mimePreferred ? String(args.mimePreferred) : "image/jpeg";
    const facing = args.facing === "user" || args.facing === "environment" ? args.facing : "environment";

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    if (!nav?.mediaDevices?.getUserMedia) {
      throw new Error("Capture.Photo: navigator.mediaDevices.getUserMedia is unavailable in this runtime");
    }
    if (!doc?.createElement) {
      throw new Error("Capture.Photo: document is unavailable in this runtime");
    }

    const stream = await nav.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
    try {
      const video = doc.createElement("video");
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await new Promise((resolve) => {
        if (video.readyState >= 2) resolve();
        else video.onloadedmetadata = () => resolve();
      });

      const canvas = doc.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((b) => b ? resolve(b) : reject(new Error("Capture.Photo: canvas.toBlob produced no data")), mimePreferred, 0.92);
      });
      const ab = await blob.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (bytes.byteLength > maxBytes) {
        return { ok: false, error: { code: "capture.exceeds_max_bytes", message: `frame ${bytes.byteLength} > maxBytes ${maxBytes}` } };
      }
      return {
        ok: true,
        mime: blob.type || mimePreferred,
        width: canvas.width,
        height: canvas.height,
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
