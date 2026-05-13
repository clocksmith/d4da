// Clipboard.Write: writes to the system clipboard via navigator.clipboard.
// Only the "text" format is implemented end-to-end currently.

function readUpstreamText(ctx, sourceEffectId) {
  if (!sourceEffectId || !ctx?.getOutcome) return "";
  const outcome = ctx.getOutcome(String(sourceEffectId));
  if (!outcome || typeof outcome !== "object") return "";
  const value = outcome.value !== undefined ? outcome.value : outcome;
  if (!value || typeof value !== "object") return "";
  if (typeof value.text === "string") return value.text;
  if (typeof value.plainText === "string") return value.plainText;
  return "";
}

export function makeClipboardWriteHandler({ navigator: navInjected = null } = {}) {
  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const format = String(args.format || "text");

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav?.clipboard) {
      throw new Error("Clipboard.Write: navigator.clipboard is unavailable in this runtime");
    }

    if (format === "text") {
      let text = typeof args.text === "string" ? args.text : "";
      if (!text && args.sourceEffectId) text = readUpstreamText(ctx, args.sourceEffectId);
      if (!text) {
        return { ok: false, error: { code: "clipboard.no_input", message: "Clipboard.Write: text or sourceEffectId required" } };
      }
      if (typeof nav.clipboard.writeText !== "function") {
        throw new Error("Clipboard.Write: navigator.clipboard.writeText is unavailable in this runtime");
      }
      await nav.clipboard.writeText(text);
      const bytes = new TextEncoder().encode(text).byteLength;
      return { ok: true, format: "text", bytes };
    }

    return { ok: false, error: { code: "clipboard.format_unsupported", message: `Clipboard.Write format='${format}' not implemented (text only).` } };
  };
}
