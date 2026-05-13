// core/effects/effect-stream.js
//
// EffectStream is the long-lived counterpart to a one-shot dispatch outcome.
// Streaming effect handlers (Stream.Open, Stream.Subscribe, Capture.Continuous,
// Stream.Peer, Stream.Broadcast, Stream.Background) return an EffectStream
// instead of a value; the dispatcher tracks open streams in a per-dispatch
// registry and propagates cancel through `closeAll(reason)` when the UIGraph
// unmounts or the policy revokes.
//
// Subscribers register handlers via `onEvent` / `onError` / `onClose`. Events
// are buffered if no subscriber is yet registered (up to bufferLimit) so that
// late binders don't lose the connection-open burst. After close/cancel, no
// further events fire and the buffer is dropped.

const STREAMING_EFFECT_TYPES = Object.freeze(new Set([
  "Stream.Open",
  "Stream.Subscribe",
  "Stream.Peer",
  "Stream.Broadcast",
  "Stream.Background",
  "Capture.Continuous",
  "Capture.LiveFrames",
  "Capture.SpeechRecognize",
  "Sensor.Motion",
  "Sensor.Orientation",
  "Sensor.Magnetometer",
  "Sensor.Light",
  "Sensor.Battery",
  "Sensor.Network",
  "Sensor.Idle",
  "Directory.Watch",
  "Visibility.Watch",
  "Focus.Watch",
  "XR.Frame",
  "Push.Subscribe"
]));

export function isStreamingEffectType(t) {
  return STREAMING_EFFECT_TYPES.has(String(t));
}

export class EffectStream {
  constructor({ effectId, type, bufferLimit = 64 } = {}) {
    if (!effectId) throw new Error("EffectStream: effectId required");
    if (!type) throw new Error("EffectStream: type required");
    this.effectId = String(effectId);
    this.type = String(type);
    this._bufferLimit = Math.max(1, Math.floor(Number(bufferLimit) || 64));
    this._buffer = [];
    this._eventListeners = new Set();
    this._errorListeners = new Set();
    this._closeListeners = new Set();
    this._closed = false;
    this._closeReason = null;
    this._meta = null;
  }

  setMeta(meta) {
    if (!this._closed) this._meta = meta && typeof meta === "object" ? { ...meta } : meta;
  }
  get meta() { return this._meta; }
  get closed() { return this._closed; }
  get closeReason() { return this._closeReason; }

  onEvent(fn) {
    if (typeof fn !== "function") throw new Error("EffectStream.onEvent: fn required");
    this._eventListeners.add(fn);
    if (!this._closed && this._buffer.length) {
      const drained = this._buffer.slice();
      this._buffer.length = 0;
      Promise.resolve().then(() => {
        for (const ev of drained) {
          try { fn(ev); } catch (_) { /* listener errors don't break the stream */ }
        }
      });
    }
    return () => { this._eventListeners.delete(fn); };
  }
  onError(fn) {
    if (typeof fn !== "function") throw new Error("EffectStream.onError: fn required");
    this._errorListeners.add(fn);
    return () => { this._errorListeners.delete(fn); };
  }
  onClose(fn) {
    if (typeof fn !== "function") throw new Error("EffectStream.onClose: fn required");
    this._closeListeners.add(fn);
    if (this._closed) {
      Promise.resolve().then(() => fn(this._closeReason));
    }
    return () => { this._closeListeners.delete(fn); };
  }

  emit(event) {
    if (this._closed) return false;
    if (this._eventListeners.size === 0) {
      if (this._buffer.length >= this._bufferLimit) {
        this._buffer.shift();
      }
      this._buffer.push(event);
      return true;
    }
    for (const fn of this._eventListeners) {
      try { fn(event); } catch (_) { /* listener errors don't break the stream */ }
    }
    return true;
  }
  emitError(err) {
    if (this._closed) return false;
    for (const fn of this._errorListeners) {
      try { fn(err); } catch (_) { /* noop */ }
    }
    return true;
  }
  close(reason = "closed") {
    if (this._closed) return;
    this._closed = true;
    this._closeReason = reason;
    this._buffer.length = 0;
    for (const fn of this._closeListeners) {
      try { fn(reason); } catch (_) { /* noop */ }
    }
    this._eventListeners.clear();
    this._errorListeners.clear();
    this._closeListeners.clear();
  }
}

export class EffectStreamRegistry {
  constructor() {
    this._streams = new Map();
  }
  add(stream) {
    if (!(stream instanceof EffectStream)) throw new Error("EffectStreamRegistry.add: EffectStream required");
    this._streams.set(stream.effectId, stream);
    stream.onClose(() => { this._streams.delete(stream.effectId); });
    return stream;
  }
  get(effectId) {
    return this._streams.get(String(effectId)) || null;
  }
  list() {
    return Array.from(this._streams.values());
  }
  get size() { return this._streams.size; }
  closeAll(reason = "registry_closed") {
    const all = Array.from(this._streams.values());
    this._streams.clear();
    for (const s of all) {
      try { s.close(reason); } catch (_) { /* noop */ }
    }
  }
}
