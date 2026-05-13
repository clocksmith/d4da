// core/auth/oauth2-token-store.js
//
// Abstraction over persistent token storage. Production (browser) uses an
// OPFS-backed store; production (node) uses the kv interface. Tests inject
// an in-memory store. The token record schema is a stable contract:
//   { provider, accountId, scopes, accessToken, refreshToken,
//     tokenType, idToken, expiresAt, audience }
// where scopes is a sorted unique array and expiresAt is an ISO-8601 string.

const REQUIRED_FIELDS = ["provider", "accountId", "scopes", "accessToken", "tokenType", "expiresAt"];

function tokenStoreKey(provider, accountId) {
  return `${String(provider)}:${String(accountId || "")}`;
}

export function oauth2VaultTokenKey(provider, accountId = "me") {
  const providerId = String(provider || "").trim();
  const account = String(accountId || "me").trim() || "me";
  if (!providerId) throw new Error("oauth2VaultTokenKey: provider required");
  return `oauth/${providerId}/${account}/token.v0`;
}

export function validateTokenRecord(record) {
  if (!record || typeof record !== "object") return { ok: false, errors: ["token record must be an object"] };
  const errors = [];
  for (const k of REQUIRED_FIELDS) {
    if (!(k in record)) errors.push(`token record missing field "${k}"`);
  }
  if (record.scopes != null && !Array.isArray(record.scopes)) {
    errors.push("scopes must be an array of strings");
  }
  if (typeof record.expiresAt === "string") {
    const ms = Date.parse(record.expiresAt);
    if (!Number.isFinite(ms)) errors.push("expiresAt must be a valid ISO-8601 timestamp");
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

export function makeInMemoryTokenStore() {
  const m = new Map();
  return {
    async get({ provider, accountId }) {
      return m.get(tokenStoreKey(provider, accountId)) ?? null;
    },
    async put(record) {
      const v = validateTokenRecord(record);
      if (!v.ok) throw new Error(`makeInMemoryTokenStore.put: ${v.errors.join("; ")}`);
      m.set(tokenStoreKey(record.provider, record.accountId), { ...record });
    },
    async del({ provider, accountId }) {
      m.delete(tokenStoreKey(provider, accountId));
    }
  };
}

export function makeKvTokenStore({ kv, namespace = "oauth2-tokens" } = {}) {
  if (!kv) throw new Error("makeKvTokenStore: kv required");
  const ns = String(namespace || "oauth2-tokens");
  return {
    async get({ provider, accountId }) {
      const k = `${ns}/${tokenStoreKey(provider, accountId)}`;
      const raw = await kv.get(k);
      if (!raw) return null;
      try { return JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); }
      catch { return null; }
    },
    async put(record) {
      const v = validateTokenRecord(record);
      if (!v.ok) throw new Error(`makeKvTokenStore.put: ${v.errors.join("; ")}`);
      const k = `${ns}/${tokenStoreKey(record.provider, record.accountId)}`;
      await kv.set(k, JSON.stringify(record));
    },
    async del({ provider, accountId }) {
      const k = `${ns}/${tokenStoreKey(provider, accountId)}`;
      await kv.del(k);
    }
  };
}

function makeVaultClient(vault) {
  if (!vault || typeof vault !== "object") throw new Error("makeVaultTokenStore: vault required");
  if (typeof vault.get !== "function" || typeof vault.set !== "function") {
    throw new Error("makeVaultTokenStore: vault.get/set required");
  }
  return {
    async get(key) {
      try { return await vault.get({ key }); }
      catch { return await vault.get(key); }
    },
    async set(key, value) {
      try { return await vault.set({ key, value }); }
      catch { return await vault.set(key, value); }
    }
  };
}

export function makeVaultTokenStore({ vault } = {}) {
  const client = makeVaultClient(vault);
  return {
    async get({ provider, accountId }) {
      const key = oauth2VaultTokenKey(provider, accountId);
      const raw = await client.get(key);
      if (!raw) return null;
      if (typeof raw === "string") {
        try { return JSON.parse(raw); }
        catch { return null; }
      }
      return raw && typeof raw === "object" ? { ...raw } : null;
    },
    async put(record) {
      const v = validateTokenRecord(record);
      if (!v.ok) throw new Error(`makeVaultTokenStore.put: ${v.errors.join("; ")}`);
      const key = oauth2VaultTokenKey(record.provider, record.accountId);
      await client.set(key, { ...record });
    },
    async del({ provider, accountId }) {
      const key = oauth2VaultTokenKey(provider, accountId);
      await client.set(key, null);
    }
  };
}

export function tokenIsExpired(record, { skewMs = 30_000, nowMs = Date.now() } = {}) {
  if (!record?.expiresAt) return true;
  const exp = Date.parse(record.expiresAt);
  if (!Number.isFinite(exp)) return true;
  return nowMs >= exp - skewMs;
}
