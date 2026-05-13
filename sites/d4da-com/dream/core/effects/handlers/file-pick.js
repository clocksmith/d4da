import { bytesToBase64 } from "../../util/base64.js";

// File.Pick: opens the OS file picker via the File System Access API
// (showOpenFilePicker) when available, otherwise falls back to a transient
// <input type="file"> click. Returns { files: [{name, mime, bytes, bytesBase64}] }.
// Per-call consent is the picker dialog itself.

function withinLimit(n, cap) { return Number.isFinite(n) && Number.isFinite(cap) && n <= cap; }

async function readWithFsAccess(picker, opts) {
  const handles = await picker(opts);
  return Array.isArray(handles) ? handles : [handles];
}

async function readWithInput({ doc, accept, multiple }) {
  return new Promise((resolve, reject) => {
    const input = doc.createElement("input");
    input.type = "file";
    if (Array.isArray(accept) && accept.length) input.accept = accept.join(",");
    if (multiple) input.multiple = true;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.onchange = () => {
      const list = Array.from(input.files || []);
      try { input.remove(); } catch (_) { /* noop */ }
      resolve(list);
    };
    input.oncancel = () => {
      try { input.remove(); } catch (_) { /* noop */ }
      resolve([]);
    };
    input.onerror = (e) => {
      try { input.remove(); } catch (_) { /* noop */ }
      reject(e?.error || new Error("File.Pick: input error"));
    };
    doc.body.appendChild(input);
    input.click();
  });
}

export function makeFilePickHandler({
  window: winInjected = null,
  document: docInjected = null
} = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const accept = Array.isArray(args.accept) ? args.accept.map(String) : [];
    const multiple = !!args.multiple;
    const perFileMaxBytes = Number.isFinite(Number(args.perFileMaxBytes)) ? Math.max(1, Math.floor(Number(args.perFileMaxBytes))) : 16 * 1024 * 1024;
    const totalMaxBytes = Number.isFinite(Number(args.totalMaxBytes)) ? Math.max(1, Math.floor(Number(args.totalMaxBytes))) : 64 * 1024 * 1024;

    const win = winInjected || (typeof window !== "undefined" ? window : null);
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    if (!doc?.createElement) {
      throw new Error("File.Pick: document is unavailable in this runtime");
    }

    let files = [];
    if (typeof win?.showOpenFilePicker === "function") {
      const types = accept.length ? [{ description: "Selectable files", accept: { "*/*": accept } }] : undefined;
      const handles = await readWithFsAccess(win.showOpenFilePicker, { multiple, types, excludeAcceptAllOption: false });
      for (const h of handles) {
        const f = await h.getFile();
        files.push(f);
      }
    } else {
      files = await readWithInput({ doc, accept, multiple });
    }

    let total = 0;
    const out = [];
    for (const f of files) {
      const ab = await f.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (!withinLimit(bytes.byteLength, perFileMaxBytes)) {
        return { ok: false, error: { code: "file.exceeds_per_file_max_bytes", message: `${f.name} ${bytes.byteLength} > ${perFileMaxBytes}` } };
      }
      total += bytes.byteLength;
      if (!withinLimit(total, totalMaxBytes)) {
        return { ok: false, error: { code: "file.exceeds_total_max_bytes", message: `total ${total} > ${totalMaxBytes}` } };
      }
      out.push({
        name: String(f.name || ""),
        mime: String(f.type || "application/octet-stream"),
        bytes: bytes.byteLength,
        bytesBase64: bytesToBase64(bytes),
        lastModified: Number.isFinite(f.lastModified) ? f.lastModified : null
      });
    }
    return { ok: true, files: out, count: out.length, totalBytes: total };
  };
}
