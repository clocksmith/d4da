import { sha256HexString } from "../util/hash.js";
import { attachCatalogBaseUrl, attachCatalogDir } from "./catalog-meta.js";

function isLikelySha256Hex(h) {
  const s = String(h || "");
  return /^[0-9a-f]{64}$/i.test(s);
}

function isAllZeros(h) {
  const s = String(h || "");
  return s && /^0+$/.test(s);
}

function deriveManifestFilesFromLock(lock) {
  if (!lock || typeof lock !== "object") return [];

  if (Array.isArray(lock.manifests)) {
    return lock.manifests
      .map((m) => String(m?.file || ""))
      .filter(Boolean);
  }

  // mapping form: { "primitiveId@version": "<sha256|zeros>" }
  return Object.keys(lock)
    .filter((k) => typeof k === "string" && k.includes("@"))
    .map((k) => `${k}.json`);
}

function expectedShaForFile(lock, filename) {
  if (!lock || typeof lock !== "object") return null;
  if (Array.isArray(lock.manifests)) {
    const m = lock.manifests.find((x) => String(x?.file || "") === filename);
    return m?.sha256 || null;
  }
  const key = filename.endsWith(".json") ? filename.slice(0, -5) : filename;
  return lock[key] || null;
}

async function loadJSONFromURL(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`loadPrimitives: fetch failed ${res.status} ${url}`);
  return await res.json();
}

async function loadTextFromURL(url) {
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`loadPrimitives: fetch failed ${res.status} ${url}`);
  return await res.text();
}

export async function loadPrimitiveManifestsFromURL({ catalogBaseUrl, verify = true } = {}) {
  const base = String(catalogBaseUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("loadPrimitiveManifestsFromURL: catalogBaseUrl required");

  const lockUrl = `${base}/PRIMITIVES.lock.json`;
  const lock = await loadJSONFromURL(lockUrl);
  const files = deriveManifestFilesFromLock(lock);
  if (!files.length) throw new Error(`loadPrimitiveManifestsFromURL: no manifests listed in ${lockUrl}`);

  const manifests = [];
  for (const file of files) {
    const url = `${base}/manifests/${file}`;
    const text = await loadTextFromURL(url);

    const expected = expectedShaForFile(lock, file);
    if (verify && isLikelySha256Hex(expected) && !isAllZeros(expected)) {
      const got = sha256HexString(text);
      if (got.toLowerCase() !== String(expected).toLowerCase()) {
        throw new Error(`loadPrimitiveManifestsFromURL: sha mismatch for ${file} (expected ${expected}, got ${got})`);
      }
    }

    manifests.push(JSON.parse(text));
  }

  for (const m of manifests) attachCatalogBaseUrl(m, base);
  return manifests;
}

export async function loadPrimitiveManifestsFromDir({ catalogDir, verify = true } = {}) {
  const dir = String(catalogDir || "");
  if (!dir) throw new Error("loadPrimitiveManifestsFromDir: catalogDir required");

  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");

  const lockPath = path.join(dir, "PRIMITIVES.lock.json");
  const lockText = await readFile(lockPath, "utf-8");
  const lock = JSON.parse(lockText);

  const files = deriveManifestFilesFromLock(lock);
  if (!files.length) throw new Error(`loadPrimitiveManifestsFromDir: no manifests listed in ${lockPath}`);

  const manifests = [];
  for (const file of files) {
    const p = path.join(dir, "manifests", file);
    const text = await readFile(p, "utf-8");

    const expected = expectedShaForFile(lock, file);
    if (verify && isLikelySha256Hex(expected) && !isAllZeros(expected)) {
      const got = sha256HexString(text);
      if (got.toLowerCase() !== String(expected).toLowerCase()) {
        throw new Error(`loadPrimitiveManifestsFromDir: sha mismatch for ${file} (expected ${expected}, got ${got})`);
      }
    }

    manifests.push(JSON.parse(text));
  }

  for (const m of manifests) attachCatalogDir(m, dir);
  return manifests;
}
