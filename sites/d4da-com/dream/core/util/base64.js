// Base64 helpers (browser + Node).

export function bytesToBase64(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error("bytesToBase64: expected Uint8Array");

  // Node fast-path.
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }

  // Browser: btoa over binary string.
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const sub = bytes.subarray(i, i + chunk);
    s += String.fromCharCode(...sub);
  }
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = String(b64 || "");
  if (!s) return new Uint8Array(0);

  // Node fast-path.
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(s, "base64"));
  }

  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
  return out;
}

