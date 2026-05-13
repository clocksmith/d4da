// File.Save: writes bytes to a user-chosen filesystem location via the
// File System Access API (showSaveFilePicker), with a download-attribute
// fallback for browsers without that API. Like Capture.* and File.Pick,
// the policy boundary authorizes that the bundle MAY save; the browser's
// per-call dialog is the user-consent gate.

import { base64ToBytes } from "../../util/base64.js";

function readUpstreamPayload(ctx, sourceEffectId) {
  if (!sourceEffectId || !ctx?.getOutcome) return null;
  const outcome = ctx.getOutcome(String(sourceEffectId));
  if (!outcome || typeof outcome !== "object") return null;
  const value = outcome.value !== undefined ? outcome.value : outcome;
  if (!value || typeof value !== "object") return null;
  if (typeof value.bytesBase64 === "string") {
    return { bytesBase64: value.bytesBase64, mime: String(value.mime || ""), name: String(value.name || "") };
  }
  if (Array.isArray(value.files) && value.files.length > 0) {
    const f = value.files[0];
    return { bytesBase64: String(f?.bytesBase64 || ""), mime: String(f?.mime || ""), name: String(f?.name || "") };
  }
  return null;
}

function pickWriteBytes(args, ctx) {
  if (typeof args.bytesBase64 === "string" && args.bytesBase64) {
    return { bytesBase64: args.bytesBase64, mime: String(args.mime || ""), upstreamName: "" };
  }
  if (args.sourceEffectId) {
    const upstream = readUpstreamPayload(ctx, args.sourceEffectId);
    if (upstream && upstream.bytesBase64) {
      return { bytesBase64: upstream.bytesBase64, mime: upstream.mime || String(args.mime || ""), upstreamName: upstream.name };
    }
  }
  return null;
}

export function makeFileSaveHandler({
  navigator: navInjected = null,
  document: docInjected = null,
  url: urlInjected = null
} = {}) {
  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const filename = String(args.filename || "").trim();
    if (!filename) {
      return { ok: false, error: { code: "file_save.no_filename", message: "File.Save: args.filename required" } };
    }
    const payload = pickWriteBytes(args, ctx);
    if (!payload) {
      return { ok: false, error: { code: "file_save.no_input", message: "File.Save: bytesBase64 or sourceEffectId required" } };
    }
    const bytes = base64ToBytes(payload.bytesBase64);
    const mime = payload.mime || "application/octet-stream";

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);

    if (typeof nav?.showSaveFilePicker === "function") {
      const handle = await nav.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: filename, accept: { [mime]: [filename.includes(".") ? `.${filename.split(".").pop()}` : ""] } }]
      });
      const writable = await handle.createWritable();
      try {
        await writable.write(bytes);
      } finally {
        await writable.close();
      }
      return { ok: true, filename, mime, bytes: bytes.byteLength, mode: "showSaveFilePicker" };
    }

    // Anchor-download fallback for browsers without showSaveFilePicker.
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    const URLClass = urlInjected || (typeof URL !== "undefined" ? URL : null);
    if (!doc?.createElement || !URLClass?.createObjectURL) {
      throw new Error("File.Save: neither showSaveFilePicker nor anchor-download fallback is available in this runtime");
    }
    const blob = new Blob([bytes], { type: mime });
    const href = URLClass.createObjectURL(blob);
    try {
      const a = doc.createElement("a");
      a.href = href;
      a.download = filename;
      if (doc.body && typeof doc.body.appendChild === "function") doc.body.appendChild(a);
      a.click();
      if (a.parentNode && typeof a.parentNode.removeChild === "function") a.parentNode.removeChild(a);
    } finally {
      try { URLClass.revokeObjectURL(href); } catch (_) { /* noop */ }
    }
    return { ok: true, filename, mime, bytes: bytes.byteLength, mode: "anchor_download" };
  };
}
