// OPFS-backed KV store for browser demos (namespace/key -> JSON file).
// This is deliberately minimal: it stores JSON values, not arbitrary blobs.

function hasOPFS() {
  return !!(globalThis.navigator?.storage?.getDirectory);
}

function splitKey(key) {
  // Preserve hierarchical keys by treating '/' as path separators.
  return String(key || "").split("/").filter(Boolean).map(encodeURIComponent);
}

async function ensureDir(parent, name) {
  return parent.getDirectoryHandle(name, { create: true });
}

async function openNamespaceDir(root, namespace) {
  const ns = encodeURIComponent(String(namespace || ""));
  return ensureDir(root, ns);
}

async function openKeyDir(nsDir, keyParts) {
  let dir = nsDir;
  for (const part of keyParts.slice(0, Math.max(0, keyParts.length - 1))) {
    dir = await ensureDir(dir, part);
  }
  return dir;
}

async function readTextFile(dir, filename) {
  const fh = await dir.getFileHandle(filename);
  const file = await fh.getFile();
  return await file.text();
}

async function writeTextFile(dir, filename, text) {
  const fh = await dir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(String(text));
  await w.close();
}

export class OPFSKVStore {
  constructor({ rootDir }) {
    this.rootDir = rootDir;
  }

  static async create() {
    if (!hasOPFS()) throw new Error("OPFSKVStore.create: OPFS not available");
    const rootDir = await globalThis.navigator.storage.getDirectory();
    return new OPFSKVStore({ rootDir });
  }

  async get({ namespace, key }) {
    const nsDir = await openNamespaceDir(this.rootDir, namespace);
    const parts = splitKey(key);
    const filename = (parts.pop() || "_").toString() + ".json";
    const dir = await openKeyDir(nsDir, parts.concat([filename]));
    try {
      const text = await readTextFile(dir, filename);
      return JSON.parse(text);
    } catch (e) {
      // Not found or invalid JSON -> treat as missing.
      return null;
    }
  }

  async set({ namespace, key, value }) {
    const nsDir = await openNamespaceDir(this.rootDir, namespace);
    const parts = splitKey(key);
    const filename = (parts.pop() || "_").toString() + ".json";
    const dir = await openKeyDir(nsDir, parts.concat([filename]));
    await writeTextFile(dir, filename, JSON.stringify(value ?? null));
    return { ok: true };
  }
}

