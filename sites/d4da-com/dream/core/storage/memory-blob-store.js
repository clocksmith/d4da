// Simple in-memory, content-addressed blob store (sha256 hex -> bytes).

export class MemoryBlobStore {
  constructor() {
    this.map = new Map();
  }

  async has({ hex }) {
    const h = String(hex || "");
    return this.map.has(h);
  }

  async put({ hex, bytes }) {
    const h = String(hex || "");
    if (!h) throw new Error("MemoryBlobStore.put: hex required");
    if (!(bytes instanceof Uint8Array)) throw new Error("MemoryBlobStore.put: bytes must be Uint8Array");
    if (!this.map.has(h)) this.map.set(h, bytes);
    return { ok: true, hex: h, bytes: bytes.length };
  }

  async get({ hex }) {
    const h = String(hex || "");
    return this.map.get(h) || null;
  }
}

