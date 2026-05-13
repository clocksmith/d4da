const GOOGLE_PROVIDER_ID = "google";
const DEFAULT_GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function asIsoString(value) {
  const t = Date.parse(String(value || ""));
  if (!Number.isFinite(t)) return "";
  return new Date(t).toISOString();
}

function toEpochMs(now) {
  if (typeof now === "function") return toEpochMs(now());
  if (typeof now === "number" && Number.isFinite(now)) return now;
  if (now instanceof Date) return now.getTime();
  const t = Date.parse(String(now || ""));
  if (Number.isFinite(t)) return t;
  return Date.now();
}

export function normalizeScopeSet(scopes) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(scopes) ? scopes : []) {
    const s = asNonEmptyString(raw);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

function parseScopeString(raw) {
  const text = asNonEmptyString(raw);
  if (!text) return [];
  return normalizeScopeSet(text.split(/\s+/g));
}

function scopeSetContainsAll(haveScopes, requestedScopes) {
  const have = new Set(normalizeScopeSet(haveScopes));
  for (const scope of normalizeScopeSet(requestedScopes)) {
    if (!have.has(scope)) return false;
  }
  return true;
}

function normalizeStoredToken(record) {
  if (!record || typeof record !== "object") return null;
  const accessToken = asNonEmptyString(record.accessToken);
  const refreshToken = asNonEmptyString(record.refreshToken);
  const expiresAt = asIsoString(record.expiresAt);
  const scopeSet = normalizeScopeSet(
    Array.isArray(record.scopeSet)
      ? record.scopeSet
      : (typeof record.scope === "string" ? record.scope.split(/\s+/g) : [])
  );
  const tokenType = asNonEmptyString(record.tokenType || "Bearer") || "Bearer";
  const account = record.account && typeof record.account === "object" ? record.account : null;

  if (!accessToken && !refreshToken) return null;
  return {
    accessToken,
    refreshToken,
    expiresAt,
    scopeSet,
    tokenType,
    ...(account ? { account } : {})
  };
}

function normalizeTokenPayload(payload, { fallbackRefreshToken = "", requestedScopes = [] } = {}) {
  if (!payload || typeof payload !== "object") {
    throw new Error("google oauth: token payload must be object");
  }

  const accessToken = asNonEmptyString(payload.access_token || payload.accessToken);
  if (!accessToken) {
    throw new Error("google oauth: token payload missing access token");
  }

  const expiresInSec = Number(payload.expires_in);
  const expiresAt = Number.isFinite(expiresInSec) && expiresInSec > 0
    ? new Date(Date.now() + Math.floor(expiresInSec) * 1000).toISOString()
    : asIsoString(payload.expiresAt);

  const refreshToken = asNonEmptyString(payload.refresh_token || payload.refreshToken || fallbackRefreshToken);
  const scopeSet = normalizeScopeSet(
    payload.scopeSet ||
    (typeof payload.scope === "string" ? payload.scope.split(/\s+/g) : requestedScopes)
  );

  return {
    accessToken,
    refreshToken,
    expiresAt,
    scopeSet,
    tokenType: asNonEmptyString(payload.token_type || payload.tokenType || "Bearer") || "Bearer",
    ...(payload.account && typeof payload.account === "object" ? { account: payload.account } : {})
  };
}

function isTokenFresh(token, { nowMs, refreshSkewSec }) {
  if (!token?.accessToken) return false;
  const exp = Date.parse(String(token.expiresAt || ""));
  if (!Number.isFinite(exp)) return true;
  return exp > (nowMs + (Math.max(0, Number(refreshSkewSec) || 0) * 1000));
}

function makeVaultClient(vaultStore) {
  if (!vaultStore || typeof vaultStore !== "object") {
    throw new Error("google oauth: vaultStore with get/set is required");
  }

  const rawGet = vaultStore.get;
  const rawSet = vaultStore.set;
  if (typeof rawGet !== "function" || typeof rawSet !== "function") {
    throw new Error("google oauth: vaultStore.get/set functions are required");
  }

  return {
    async get(key) {
      try {
        return await rawGet({ key });
      } catch {
        return await rawGet(key);
      }
    },
    async set(key, value) {
      try {
        return await rawSet({ key, value });
      } catch {
        return await rawSet(key, value);
      }
    }
  };
}

export function googleVaultTokenKey(accountId = "me") {
  const normalized = asNonEmptyString(accountId) || "me";
  return `oauth/google/${normalized}/token.v0`;
}

async function refreshGoogleAccessToken({
  fetchImpl,
  tokenEndpoint,
  clientId,
  clientSecret,
  refreshToken,
  scopes = []
}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("google oauth: fetch implementation is required for token refresh");
  }
  if (!clientId) {
    throw new Error("google oauth: clientId is required for token refresh");
  }
  if (!refreshToken) {
    throw new Error("google oauth: refreshToken is required for token refresh");
  }

  const body = new URLSearchParams();
  body.set("grant_type", "refresh_token");
  body.set("client_id", clientId);
  if (clientSecret) body.set("client_secret", clientSecret);
  body.set("refresh_token", refreshToken);
  const scopeList = normalizeScopeSet(scopes);
  if (scopeList.length) body.set("scope", scopeList.join(" "));

  const res = await fetchImpl(String(tokenEndpoint || DEFAULT_GOOGLE_TOKEN_ENDPOINT), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const status = Number(res.status) || 0;
    const details = payload && typeof payload === "object" ? JSON.stringify(payload) : "(no body)";
    throw new Error(`google oauth: refresh failed (${status}) ${details}`);
  }
  return payload || {};
}

export function createGoogleOAuthResolver({
  vaultStore,
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  tokenEndpoint = DEFAULT_GOOGLE_TOKEN_ENDPOINT,
  clientId = "",
  clientSecret = "",
  refreshSkewSec = 120,
  now = null,
  interactiveAcquireToken = null,
  allowInteractiveFallback = false
} = {}) {
  const vault = makeVaultClient(vaultStore);
  const configuredClientId = asNonEmptyString(clientId);
  const configuredClientSecret = asNonEmptyString(clientSecret);

  return async function resolveGoogleToken(request) {
    const provider = asNonEmptyString(request?.provider);
    if (provider !== GOOGLE_PROVIDER_ID) {
      throw new Error(`google oauth: unsupported provider '${provider || "(missing)"}'`);
    }

    const accountId = asNonEmptyString(request?.accountId) || "me";
    const requestedScopes = normalizeScopeSet(request?.scopes);
    const nowMs = toEpochMs(now);
    const key = googleVaultTokenKey(accountId);

    const cached = normalizeStoredToken(await vault.get(key));
    const cachedFresh = cached && isTokenFresh(cached, { nowMs, refreshSkewSec });
    if (cachedFresh && scopeSetContainsAll(cached.scopeSet, requestedScopes)) {
      return {
        ok: true,
        provider: GOOGLE_PROVIDER_ID,
        accountId,
        accessToken: cached.accessToken,
        expiresAt: cached.expiresAt || null,
        tokenType: cached.tokenType || "Bearer",
        scopeSet: cached.scopeSet,
        source: "vault_cache"
      };
    }

    if (cached?.refreshToken) {
      const refreshedPayload = await refreshGoogleAccessToken({
        fetchImpl,
        tokenEndpoint,
        clientId: configuredClientId,
        clientSecret: configuredClientSecret,
        refreshToken: cached.refreshToken,
        scopes: requestedScopes.length ? requestedScopes : cached.scopeSet
      });

      const normalized = normalizeTokenPayload(refreshedPayload, {
        fallbackRefreshToken: cached.refreshToken,
        requestedScopes: requestedScopes.length ? requestedScopes : cached.scopeSet
      });
      if (!scopeSetContainsAll(normalized.scopeSet, requestedScopes)) {
        throw new Error(
          `google oauth: refreshed token missing required scopes (${requestedScopes.join(",") || "none"})`
        );
      }
      await vault.set(key, normalized);
      return {
        ok: true,
        provider: GOOGLE_PROVIDER_ID,
        accountId,
        accessToken: normalized.accessToken,
        expiresAt: normalized.expiresAt || null,
        tokenType: normalized.tokenType || "Bearer",
        scopeSet: normalized.scopeSet,
        source: "refresh"
      };
    }

    const interactive = !!request?.interactive || !!allowInteractiveFallback;
    if (interactive && typeof interactiveAcquireToken === "function") {
      const acquiredPayload = await interactiveAcquireToken({
        provider: GOOGLE_PROVIDER_ID,
        accountId,
        scopes: requestedScopes,
        audience: request?.audience || null,
        prompt: request?.prompt || null
      });
      const normalized = normalizeTokenPayload(acquiredPayload, {
        fallbackRefreshToken: "",
        requestedScopes
      });
      if (!scopeSetContainsAll(normalized.scopeSet, requestedScopes)) {
        throw new Error(
          `google oauth: interactive token missing required scopes (${requestedScopes.join(",") || "none"})`
        );
      }
      await vault.set(key, normalized);
      return {
        ok: true,
        provider: GOOGLE_PROVIDER_ID,
        accountId,
        accessToken: normalized.accessToken,
        expiresAt: normalized.expiresAt || null,
        tokenType: normalized.tokenType || "Bearer",
        scopeSet: normalized.scopeSet,
        source: "interactive"
      };
    }

    throw new Error(
      "google oauth: no usable token in vault and refresh unavailable. " +
      "Seed vault with refresh token or provide interactiveAcquireToken."
    );
  };
}

export { GOOGLE_PROVIDER_ID, DEFAULT_GOOGLE_TOKEN_ENDPOINT, parseScopeString };
