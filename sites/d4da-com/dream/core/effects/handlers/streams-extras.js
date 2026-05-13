// core/effects/handlers/streams-extras.js
//
// Stream.Subscribe (EventSource / SSE), Stream.Peer (RTCDataChannel),
// Stream.Broadcast (BroadcastChannel), Stream.Background (Background Fetch).

import { EffectStream } from "../effect-stream.js";

export function makeStreamSubscribeHandler({ EventSourceCtor = null } = {}) {
  return async (eff) => {
    const Source = EventSourceCtor || (typeof globalThis.EventSource === "function" ? globalThis.EventSource : null);
    if (typeof Source !== "function") return { ok: false, error: { code: "stream_subscribe.unavailable", message: "Stream.Subscribe: EventSource unavailable" } };
    const url = String(eff?.args?.url || "");
    if (!url) return { ok: false, error: { code: "stream_subscribe.no_url", message: "Stream.Subscribe: args.url required" } };
    const es = new Source(url);
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Stream.Subscribe" });
    stream.setMeta({ url });
    es.onopen = () => stream.emit({ kind: "open", at: new Date().toISOString() });
    es.onmessage = (ev) => stream.emit({ kind: "message", at: new Date().toISOString(), data: ev?.data, lastEventId: ev?.lastEventId });
    es.onerror = (ev) => stream.emitError({ message: String(ev?.message || "EventSource error") });
    return { ok: true, stream, cancel: (reason = "cancel") => { try { es.close(); } catch (_) {} stream.close(reason); } };
  };
}

export function makeStreamPeerHandler({ RTCPeerConnectionCtor = null } = {}) {
  return async (eff) => {
    const PC = RTCPeerConnectionCtor || (typeof globalThis.RTCPeerConnection === "function" ? globalThis.RTCPeerConnection : null);
    if (typeof PC !== "function") return { ok: false, error: { code: "stream_peer.unavailable", message: "Stream.Peer: RTCPeerConnection unavailable" } };
    const peerId = String(eff?.args?.peerId || "");
    if (!peerId) return { ok: false, error: { code: "stream_peer.no_peer", message: "Stream.Peer: args.peerId required" } };
    const pc = new PC();
    const dc = pc.createDataChannel(`dream:${peerId}`);
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Stream.Peer" });
    stream.setMeta({ peerId });
    dc.onopen = () => stream.emit({ kind: "open", at: new Date().toISOString() });
    dc.onmessage = (ev) => stream.emit({ kind: "message", at: new Date().toISOString(), data: ev?.data });
    dc.onclose = () => stream.close("peer_closed");
    dc.onerror = (ev) => stream.emitError({ message: String(ev?.message || "RTCDataChannel error") });
    return { ok: true, stream, cancel: (reason = "cancel") => { try { dc.close(); pc.close(); } catch (_) {} stream.close(reason); } };
  };
}

export function makeStreamBroadcastHandler({ BroadcastChannelCtor = null } = {}) {
  return async (eff) => {
    const BC = BroadcastChannelCtor || (typeof globalThis.BroadcastChannel === "function" ? globalThis.BroadcastChannel : null);
    if (typeof BC !== "function") return { ok: false, error: { code: "stream_broadcast.unavailable", message: "Stream.Broadcast: BroadcastChannel unavailable" } };
    const channel = String(eff?.args?.channel || "");
    if (!channel) return { ok: false, error: { code: "stream_broadcast.no_channel", message: "Stream.Broadcast: args.channel required" } };
    const bc = new BC(channel);
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Stream.Broadcast" });
    stream.setMeta({ channel });
    bc.onmessage = (ev) => stream.emit({ kind: "message", at: new Date().toISOString(), data: ev?.data });
    bc.onmessageerror = (ev) => stream.emitError({ message: String(ev?.message || "BroadcastChannel error") });
    return { ok: true, stream, cancel: (reason = "cancel") => { try { bc.close(); } catch (_) {} stream.close(reason); } };
  };
}

export function makeStreamBackgroundHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav?.serviceWorker?.ready) return { ok: false, error: { code: "stream_background.unavailable", message: "Stream.Background: serviceWorker unavailable" } };
    try {
      const reg = await nav.serviceWorker.ready;
      const bgFetch = reg.backgroundFetch;
      if (!bgFetch) return { ok: false, error: { code: "stream_background.unavailable", message: "Stream.Background: BackgroundFetchManager unavailable" } };
      const id = `bgfetch_${Date.now().toString(36)}`;
      const fetched = await bgFetch.fetch(id, [String(eff?.args?.url || "")], { title: String(eff?.args?.title || "Background download") });
      const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Stream.Background" });
      stream.setMeta({ id, url: eff?.args?.url || "" });
      fetched.addEventListener?.("progress", () => stream.emit({ kind: "progress", at: new Date().toISOString(), uploaded: fetched.uploaded, downloaded: fetched.downloaded, total: fetched.downloadTotal }));
      return { ok: true, stream, cancel: async (reason = "cancel") => { try { await fetched.abort(); } catch (_) {} stream.close(reason); } };
    } catch (err) {
      return { ok: false, error: { code: "stream_background.unavailable", message: `Stream.Background: ${String(err?.message || err)}` } };
    }
  };
}
