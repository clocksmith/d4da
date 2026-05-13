// OPFS-backed blob store for browser demos.
// Stores raw bytes at blobs/<hex>.bin.

function hasOPFS() {
  return !!(globalThis.navigator?.storage?.getDirectory);
}

async function ensureDir(parent, name) {
  return parent.getDirectoryHandle(name, { create: true });
}

async function tryGetFileHandle(dir, name) {
  try {
    return await dir.getFileHandle(name);
  } catch {
    return null;
  }
}

async function writeBytesFile(dir, filename, bytes) {
  const fh = await dir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(bytes);
  await w.close();
}

async function readBytesFile(dir, filename) {
  const fh = await dir.getFileHandle(filename);
  const file = await fh.getFile();
  const ab = await file.arrayBuffer();
  return new Uint8Array(ab);
}

export class OPFSBlobStore {
  constructor({ rootDir, dirName = "dream_blobs" } = {}) {
    this.rootDir = rootDir;
    this.dirName = dirName;
    this._blobsDir = null;
  }

  static async create({ dirName = "dream_blobs" } = {}) {
    if (!hasOPFS()) throw new Error("OPFSBlobStore.create: OPFS not available");
    const rootDir = await globalThis.navigator.storage.getDirectory();
    const s = new OPFSBlobStore({ rootDir, dirName });
    await s._ensure();
    return s;
  }

  async _ensure() {
    if (this._blobsDir) return this._blobsDir;
    this._blobsDir = await ensureDir(this.rootDir, this.dirName);
    return this._blobsDir;
  }

  async has({ hex }) {
    const h = String(hex || "");
    if (!h) return false;
    const dir = await this._ensure();
    const fh = await tryGetFileHandle(dir, `${h}.bin`);
    return !!fh;
  }

  async put({ hex, bytes }) {
    const h = String(hex || "");
    if (!h) throw new Error("OPFSBlobStore.put: hex required");
    if (!(bytes instanceof Uint8Array)) throw new Error("OPFSBlobStore.put: bytes must be Uint8Array");
    const dir = await this._ensure();
    const filename = `${h}.bin`;
    const exists = await tryGetFileHandle(dir, filename);
    if (!exists) await writeBytesFile(dir, filename, bytes);
    return { ok: true, hex: h, bytes: bytes.length, deduped: !!exists };
  }

  async get({ hex }) {
    const h = String(hex || "");
    if (!h) return null;
    const dir = await this._ensure();
    try {
      return await readBytesFile(dir, `${h}.bin`);
    } catch {
      return null;
    }
  }
}

