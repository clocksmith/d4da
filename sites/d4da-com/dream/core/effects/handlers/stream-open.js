// Stream.Open: opens a WebSocket connection and returns an EffectStream
// that emits events for each "message" / "open" / "error" / "close" event
// the underlying socket fires. The handler is the first streaming-effect
// shape: it returns { stream } instead of a one-shot value.
//
// The injected `webSocketFactory` is the seam: production wiring uses the
// browser's built-in WebSocket constructor; tests inject a fake socket
// that drives events deterministically.

import { EffectStream } from "../effect-stream.js";

const ALLOWED_PROTOCOLS = ["ws:", "wss:"];

export function makeStreamOpenHandler({ webSocketFactory: socketFactory = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const url = String(args.url || "");
    if (!url) {
      return { ok: false, error: { code: "stream_open.no_url", message: "Stream.Open: args.url required" } };
    }
    let parsed;
    try { parsed = new URL(url); }
    catch { return { ok: false, error: { code: "stream_open.invalid_url", message: `Stream.Open: invalid url ${url}` } }; }
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
      return { ok: false, error: { code: "stream_open.invalid_protocol", message: `Stream.Open: ws:/wss: required, got ${parsed.protocol}` } };
    }

    const Factory = socketFactory || (typeof globalThis.WebSocket === "function" ? globalThis.WebSocket : null);
    if (typeof Factory !== "function") {
      return { ok: false, error: { code: "stream_open.no_websocket", message: "Stream.Open: no WebSocket factory available in this runtime" } };
    }

    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Stream.Open" });
    let socket;
    try {
      socket = Array.isArray(args.protocols) && args.protocols.length
        ? new Factory(url, args.protocols.map(String))
        : new Factory(url);
    } catch (err) {
      stream.close(`open_failed:${String(err?.message || err)}`);
      return { ok: false, error: { code: "stream_open.connect_failed", message: `Stream.Open: ${String(err?.message || err)}` } };
    }
    stream.setMeta({ url, readyState: socket.readyState });

    const wireListener = (eventName, handler) => {
      if (typeof socket.addEventListener === "function") socket.addEventListener(eventName, handler);
      else socket["on" + eventName] = handler;
    };

    wireListener("open", () => {
      stream.setMeta({ url, readyState: 1, openedAt: new Date().toISOString() });
      stream.emit({ kind: "open", at: new Date().toISOString() });
    });
    wireListener("message", (ev) => {
      stream.emit({ kind: "message", data: ev?.data, at: new Date().toISOString() });
    });
    wireListener("error", (ev) => {
      stream.emitError({ message: ev?.message ? String(ev.message) : "websocket error" });
    });
    wireListener("close", (ev) => {
      stream.close(`socket_closed:${ev?.code ?? "unknown"}`);
    });

    const cancel = (reason = "cancel") => {
      try {
        if (typeof socket.close === "function") socket.close(1000, String(reason).slice(0, 120));
      } catch (_) { /* noop */ }
      stream.close(reason);
    };

    return { ok: true, stream, cancel };
  };
}
