import { bytesToBase64 } from "../../core/util/base64.js";

function isTextLike({ contentType = "", url = "" } = {}) {
  const t = String(contentType || "").toLowerCase();
  if (t.startsWith("text/")) return true;
  if (t.includes("json")) return true;
  const u = String(url || "").toLowerCase();
  return u.endsWith(".html") || u.endsWith(".htm") || u.endsWith(".txt") || u.endsWith(".json");
}

export function makeNodeLiveFetchHandler() {
  if (typeof fetch !== "function") {
    throw new Error("makeNodeLiveFetchHandler: global fetch is not available in this runtime");
  }

  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const url = String(args.url || "");
    const method = String(args.method || "GET");
    if (!url) throw new Error("Net.Fetch: args.url required");
    const res = await fetch(url, { method });
    const contentType = res.headers.get("content-type") || "";
    const ab = await res.arrayBuffer();
    const bytes = new Uint8Array(ab);
    const bytesBase64 = bytesToBase64(bytes);

    let text = null;
    if (isTextLike({ contentType, url })) {
      try {
        text = new TextDecoder().decode(bytes);
      } catch {
        text = null;
      }
    }

    return {
      ok: res.ok,
      status: res.status,
      mime: contentType,
      bytesBase64,
      ...(text != null ? { text } : {})
    };
  };
}
