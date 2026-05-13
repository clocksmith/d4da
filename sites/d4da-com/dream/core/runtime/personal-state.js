// core/runtime/personal-state.js
//
// Local-first PersonalState store. Browser production uses IndexedDB; tests
// and unavailable-storage environments use the same get/set/all contract over
// memory. Values are normalized by known key so bundles and compute ops can
// consume them without ad-hoc shape checks.

const DB_NAME = "dream.personal-state.v0";
const STORE_NAME = "kv";
const DB_VERSION = 1;

const KNOWN_KEYS = Object.freeze([
  "home_location",
  "usual_people",
  "favorite_cuisines",
  "connected_accounts"
]);

function normalizeLocation(value) {
  if (!value || typeof value !== "object") return null;
  const lat = Number(value.lat ?? value.latitude);
  const lon = Number(value.lon ?? value.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    lat,
    lon,
    label: String(value.label || "home")
  };
}

function normalizePeople(value) {
  const src = Array.isArray(value) ? value : [];
  return src.map((p, i) => {
    if (typeof p === "string") return { name: p, index: i };
    if (!p || typeof p !== "object") return null;
    const name = String(p.name || p.label || p.id || "").trim();
    if (!name) return null;
    return {
      name,
      ...(p.id ? { id: String(p.id) } : {}),
      ...(p.color ? { color: String(p.color) } : {}),
      index: i
    };
  }).filter(Boolean);
}

function normalizeStringList(value) {
  const src = Array.isArray(value) ? value : [];
  return src.map((x) => String(x || "").trim()).filter(Boolean);
}

function normalizeAccounts(value) {
  const src = Array.isArray(value) ? value : [];
  return src.map((a) => {
    if (!a || typeof a !== "object") return null;
    const provider = String(a.provider || "").trim();
    const accountId = String(a.accountId || a.id || "").trim();
    if (!provider || !accountId) return null;
    return {
      provider,
      accountId,
      ...(a.label ? { label: String(a.label) } : {}),
      ...(Array.isArray(a.scopes) ? { scopes: normalizeStringList(a.scopes) } : {})
    };
  }).filter(Boolean);
}

export function normalizePersonalStateValue(key, value) {
  const k = String(key || "");
  if (k === "home_location") return normalizeLocation(value);
  if (k === "usual_people") return normalizePeople(value);
  if (k === "favorite_cuisines") return normalizeStringList(value);
  if (k === "connected_accounts") return normalizeAccounts(value);
  throw new Error(`personal-state: unknown key '${k}'`);
}

function openIndexedDB() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

function txStore(db, mode) {
  return db.transaction(STORE_NAME, mode).objectStore(STORE_NAME);
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB request failed"));
  });
}

export function createMemoryPersonalStateStore(initial = {}) {
  const map = new Map();
  for (const key of KNOWN_KEYS) {
    if (Object.prototype.hasOwnProperty.call(initial, key)) {
      const value = normalizePersonalStateValue(key, initial[key]);
      if (value != null) map.set(key, value);
    }
  }
  return {
    async get(key) {
      const k = String(key || "");
      if (!KNOWN_KEYS.includes(k)) throw new Error(`personal-state: unknown key '${k}'`);
      return map.has(k) ? structuredCloneCompat(map.get(k)) : null;
    },
    async set(key, value) {
      const k = String(key || "");
      const normalized = normalizePersonalStateValue(k, value);
      if (normalized == null) map.delete(k);
      else map.set(k, normalized);
      return { ok: true, key: k };
    },
    async all() {
      const out = {};
      for (const key of KNOWN_KEYS) out[key] = map.has(key) ? structuredCloneCompat(map.get(key)) : null;
      return out;
    }
  };
}

export async function createIndexedDBPersonalStateStore() {
  const db = await openIndexedDB();
  return {
    async get(key) {
      const k = String(key || "");
      if (!KNOWN_KEYS.includes(k)) throw new Error(`personal-state: unknown key '${k}'`);
      const row = await requestToPromise(txStore(db, "readonly").get(k));
      return row?.value ?? null;
    },
    async set(key, value) {
      const k = String(key || "");
      const normalized = normalizePersonalStateValue(k, value);
      const store = txStore(db, "readwrite");
      if (normalized == null) await requestToPromise(store.delete(k));
      else await requestToPromise(store.put({ key: k, value: normalized }));
      return { ok: true, key: k };
    },
    async all() {
      const out = {};
      for (const key of KNOWN_KEYS) out[key] = null;
      const rows = await requestToPromise(txStore(db, "readonly").getAll());
      for (const row of Array.isArray(rows) ? rows : []) {
        if (KNOWN_KEYS.includes(row?.key)) out[row.key] = row.value ?? null;
      }
      return out;
    }
  };
}

function structuredCloneCompat(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export { KNOWN_KEYS as PERSONAL_STATE_KEYS };
