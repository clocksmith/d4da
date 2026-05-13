// Share.Handoff effect handler.
//
// In v0, this is a simple "export" mechanism:
// - An export artifact is stored in the KV store under namespace "exports" and key = contentId.
// - Share.Handoff reads it and either returns metadata (Node/tests) or triggers browser download.

import { base64ToBytes } from "../../util/base64.js";

function isBrowser() {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function downloadBlob({ filename, mime, blob }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = String(filename || "export.bin");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function makeShareHandoffHandler({ kv } = {}) {
  if (!kv) throw new Error("makeShareHandoffHandler: kv required");

  return async (eff) => {
    const target = String(eff?.args?.target || "download");
    const contentId = String(eff?.args?.contentId || "");
    if (!contentId) throw new Error("Share.Handoff: args.contentId required");

    const artifact = await kv.get({ namespace: "exports", key: contentId });
    if (!artifact || typeof artifact !== "object") {
      throw new Error(`Share.Handoff: missing export artifact exports/${contentId}`);
    }

    const mime = String(artifact.mime || "application/octet-stream");
    const filename = String(artifact.filename || `export_${contentId.slice(0, 8)}.bin`);
    const hasBytes = ("bytesBase64" in artifact) && typeof artifact.bytesBase64 === "string";
    const bytes = hasBytes ? base64ToBytes(artifact.bytesBase64) : null;
    const text = (!hasBytes && ("text" in artifact)) ? String(artifact.text) : JSON.stringify(artifact, null, 2);

    if (isBrowser()) {
      if (target === "download") {
        const blob = hasBytes ? new Blob([bytes], { type: mime }) : new Blob([String(text)], { type: mime });
        downloadBlob({ filename, mime, blob });
        return { ok: true, target, contentId, filename, mime, bytes: hasBytes ? bytes.length : text.length };
      }
      if (target === "newtab") {
        const blob = hasBytes ? new Blob([bytes], { type: mime }) : new Blob([String(text)], { type: mime });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "noopener,noreferrer");
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { ok: true, target, contentId, url, mime, bytes: hasBytes ? bytes.length : text.length };
      }
    }

    // Node/tests (or unsupported target): return artifact metadata only.
    return { ok: true, target, contentId, filename, mime, bytes: hasBytes ? bytes.length : text.length };
  };
}
