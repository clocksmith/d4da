// core/auth/oauth2-pkce.js
//
// Helpers for the PKCE extension to OAuth2 (RFC 7636). PKCE protects the
// authorization-code flow on public clients by replacing the static client
// secret with a per-flow code_verifier / code_challenge pair.
//
// SHA-256 implementation: dream's pure-JS sha256HexBytes from core/util/hash.js
// works identically in Node and the browser, so the PKCE module never
// imports `node:crypto` (which would 404 in the browser at module-load).

import { sha256HexBytes } from "../util/hash.js";

const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;

function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  let b64;
  if (typeof globalThis.btoa === "function") {
    b64 = globalThis.btoa(bin);
  } else if (typeof Buffer !== "undefined") {
    b64 = Buffer.from(bytes).toString("base64");
  } else {
    throw new Error("oauth2-pkce: no base64 encoder available");
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function randomBytesUint8(n) {
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const out = new Uint8Array(n);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  // Node fallback
  const buf = Buffer.alloc(n);
  for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 256);
  return new Uint8Array(buf);
}

export function generateCodeVerifier(byteLength = 32) {
  const n = Math.max(32, Math.min(96, Math.floor(byteLength)));
  const bytes = randomBytesUint8(n);
  const verifier = bytesToBase64Url(bytes);
  if (!VERIFIER_RE.test(verifier)) {
    throw new Error("oauth2-pkce: generated verifier does not match RFC 7636 charset");
  }
  return verifier;
}

export function deriveCodeChallengeS256(verifier) {
  if (typeof verifier !== "string" || !VERIFIER_RE.test(verifier)) {
    throw new Error("oauth2-pkce: code_verifier must match RFC 7636 character set (43-128 of A-Z a-z 0-9 - . _ ~)");
  }
  const hex = sha256HexBytes(new TextEncoder().encode(verifier));
  return bytesToBase64Url(hexToBytes(hex));
}

export function generatePkcePair(byteLength = 32) {
  const verifier = generateCodeVerifier(byteLength);
  const challenge = deriveCodeChallengeS256(verifier);
  return { verifier, challenge, method: "S256" };
}

export function generateState(byteLength = 16) {
  const bytes = randomBytesUint8(Math.max(8, Math.min(64, Math.floor(byteLength))));
  return bytesToBase64Url(bytes);
}
