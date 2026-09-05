/** Canonical records and wallet-free identity shared by data and room protocols. */
export interface SigningIdentity {
  keyId: string;
  publicKey: string;
  privateKey: CryptoKey;
}

export interface SignedRecord<T> {
  schema: string;
  payload: T;
  recordHash: string;
  issuer: string;
  publicKey: string;
  signatureDomain: string;
  signature: string;
}

const encoder = new TextEncoder();

/** JCS uses ECMAScript number/string encoding and UTF-16 property ordering. */
export function canonicalize(value: unknown, depth = 0): string {
  if (depth > 64) throw new Error('Record nesting limit exceeded');
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite number');
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(++i);
        if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error('Invalid Unicode');
      } else if (code >= 0xdc00 && code <= 0xdfff) throw new Error('Invalid Unicode');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let i = 0; i < value.length; i++) items.push(canonicalize(value[i], depth + 1));
    return '[' + items.join(',') + ']';
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const record = value as Record<string, unknown>;
    return '{' + Object.keys(record).sort().map(key =>
      canonicalize(key) + ':' + canonicalize(record[key], depth + 1)).join(',') + '}';
  }
  throw new Error('Unsupported canonical value');
}

/** Our wire/export format is canonical: duplicates and alternate encodings fail. */
export function parseCanonical<T = unknown>(text: string, maxBytes = 16 * 1024 * 1024): T {
  if (encoder.encode(text).byteLength > maxBytes) throw new Error('Record byte limit exceeded');
  const value: unknown = JSON.parse(text);
  if (canonicalize(value) !== text) throw new Error('Non-canonical or duplicate-key JSON');
  return value as T;
}

export async function digestBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return 'sha256:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function digestRecord(value: unknown): Promise<string> {
  return digestBytes(encoder.encode(canonicalize(value)));
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  if (typeof value !== 'string' || value.length % 4 !== 0) throw new Error('Invalid base64');
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const end = value.length - padding;
  // A repeated-group regular expression over a model-sized string exhausts
  // V8's regexp stack. Validate linearly, including canonical unused pad bits.
  let last = 0;
  for (let i = 0; i < end; i++) {
    const code = value.charCodeAt(i);
    if (code >= 65 && code <= 90) last = code - 65;
    else if (code >= 97 && code <= 122) last = code - 71;
    else if (code >= 48 && code <= 57) last = code + 4;
    else if (code === 43) last = 62;
    else if (code === 47) last = 63;
    else throw new Error('Invalid base64');
  }
  if ((padding === 2 && (last & 15) !== 0) || (padding === 1 && (last & 3) !== 0)) {
    throw new Error('Non-canonical base64');
  }
  const bytes = new Uint8Array(value.length / 4 * 3 - padding);
  for (let start = 0, offset = 0; start < value.length; start += 65536) {
    const binary = atob(value.slice(start, start + 65536));
    for (let i = 0; i < binary.length; i++) bytes[offset++] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function createSigningIdentity(): Promise<SigningIdentity> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  return { keyId: await digestBytes(publicBytes), publicKey: toBase64(publicBytes), privateKey: pair.privateKey };
}

let identityPromise: Promise<SigningIdentity> | undefined;

export function getSigningIdentity(): Promise<SigningIdentity> {
  if (!identityPromise) identityPromise = loadIdentity().catch(error => {
    identityPromise = undefined;
    throw error;
  });
  return identityPromise;
}

async function loadIdentity(): Promise<SigningIdentity> {
  if (typeof indexedDB === 'undefined') return createSigningIdentity();
  const candidate = await createSigningIdentity();
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('d4da-signing-identity-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keys', 'readwrite');
      const store = tx.objectStore('keys');
      const read = store.get('current');
      let identity = candidate;
      read.onsuccess = () => {
        if (read.result) identity = read.result as SigningIdentity;
        else store.put(candidate, 'current');
      };
      tx.oncomplete = () => { db.close(); resolve(identity); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Identity persistence failed')); };
    };
  });
}

export async function signRecord<T>(schema: string, payload: T, identity: SigningIdentity): Promise<SignedRecord<T>> {
  // Clone before awaiting: callers cannot mutate the signed payload mid-flight.
  const snapshot = parseCanonical<T>(canonicalize(payload));
  const recordHash = await digestRecord({ schema, payload: snapshot });
  const statement = { schema, recordHash, issuer: identity.keyId, publicKey: identity.publicKey,
    signatureDomain: schema + '/signature' };
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, identity.privateKey,
    encoder.encode(canonicalize(statement)));
  return { ...statement, payload: snapshot, signature: toBase64(new Uint8Array(signature)) };
}

export async function verifyRecord<T>(record: SignedRecord<T>, schema: string, expectedIssuer?: string): Promise<boolean> {
  try {
    if (!record || record.schema !== schema || record.signatureDomain !== schema + '/signature' ||
        (expectedIssuer && record.issuer !== expectedIssuer) || record.publicKey.length > 1024 ||
        record.signature.length > 128) return false;
    const bytes = fromBase64(record.publicKey);
    if (await digestBytes(bytes) !== record.issuer) return false;
    if (await digestRecord({ schema, payload: record.payload }) !== record.recordHash) return false;
    const key = await crypto.subtle.importKey('spki', new Uint8Array(bytes),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const { payload: _payload, signature, ...statement } = record;
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key,
      new Uint8Array(fromBase64(signature)), encoder.encode(canonicalize(statement)));
  } catch {
    return false;
  }
}
