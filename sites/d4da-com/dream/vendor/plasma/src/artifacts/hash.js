import { bytesToHex, canonicalJsonBytes } from "./canonical.js";

export async function sha256Bytes(bytes) {
  const digest = await subtleDigest("SHA-256", bytes);
  return { algorithm: "sha256", value: bytesToHex(new Uint8Array(digest)) };
}

export async function hashCanonical(value, algorithm = "sha256") {
  if (algorithm !== "sha256") throw new Error(`unsupported hash algorithm: ${algorithm}`);
  return sha256Bytes(canonicalJsonBytes(value));
}

export function assertHashEqual(actual, expected, label = "hash") {
  if (
    actual?.algorithm !== expected?.algorithm ||
    String(actual?.value || "").toLowerCase() !== String(expected?.value || "").toLowerCase()
  ) {
    throw new Error(`${label} mismatch: got ${actual?.algorithm}:${actual?.value}, expected ${expected?.algorithm}:${expected?.value}`);
  }
}

async function subtleDigest(name, bytes) {
  const copy = new Uint8Array(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (subtle) return subtle.digest(name, copy.buffer);
  const nodeCrypto = await import("node:crypto");
  return nodeCrypto.webcrypto.subtle.digest(name, copy.buffer);
}
