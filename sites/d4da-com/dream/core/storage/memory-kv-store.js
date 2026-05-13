// Simple in-memory KV store (namespace + key -> JSON value).
// Used by Node tests and as a fallback when persistent storage isn't available.

export class MemoryKVStore {
  constructor() {
    this.map = new Map();
  }

  async get({ namespace, key }) {
    const ns = String(namespace || "");
    const k = String(key || "");
    return this.map.has(`${ns}:${k}`) ? this.map.get(`${ns}:${k}`) : null;
  }

  async set({ namespace, key, value }) {
    const ns = String(namespace || "");
    const k = String(key || "");
    this.map.set(`${ns}:${k}`, value ?? null);
    return { ok: true };
  }
}

