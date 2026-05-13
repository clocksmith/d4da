// Clipboard.Read: reads the system clipboard via navigator.clipboard.
// Currently only the "text" format is implemented end-to-end; "html" /
// "image" / "files" are reserved by the schema for future expansion.

export function makeClipboardReadHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const format = String(args.format || "text");
    const maxReadBytes = Number.isFinite(Number(args.maxReadBytes)) ? Math.max(1, Math.floor(Number(args.maxReadBytes))) : 1024 * 1024;

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav?.clipboard) {
      throw new Error("Clipboard.Read: navigator.clipboard is unavailable in this runtime");
    }

    if (format === "text") {
      if (typeof nav.clipboard.readText !== "function") {
        throw new Error("Clipboard.Read: navigator.clipboard.readText is unavailable in this runtime");
      }
      const text = String(await nav.clipboard.readText());
      const encoded = new TextEncoder().encode(text).byteLength;
      if (encoded > maxReadBytes) {
        return { ok: false, error: { code: "clipboard.exceeds_max_read_bytes", message: `clipboard text ${encoded} > maxReadBytes ${maxReadBytes}` } };
      }
      return { ok: true, format: "text", text, bytes: encoded };
    }

    return { ok: false, error: { code: "clipboard.format_unsupported", message: `Clipboard.Read format='${format}' not implemented (text only).` } };
  };
}
