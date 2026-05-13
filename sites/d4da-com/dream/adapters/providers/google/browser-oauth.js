import { googleVaultTokenKey, normalizeScopeSet } from "./oauth-resolver.js";

const OAUTH_PENDING_KEY = "dream.google.oauth.pending.v0";
const DEFAULT_GOOGLE_OAUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const DEFAULT_GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export const DEFAULT_GOOGLE_OAUTH_SCOPE_SET = Object.freeze([
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/tasks.readonly"
]);

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function toEpochMs(now) {
  if (typeof now === "function") return toEpochMs(now());
  if (typeof now === "number" && Number.isFinite(now)) return now;
  if (now instanceof Date) return now.getTime();
  const parsed = Date.parse(String(now || ""));
  if (Number.isFinite(parsed)) return parsed;
  return Date.now();
}

function toStorageClient(storage) {
  if (!storage || typeof storage !== "object") return null;
  if (typeof storage.getItem === "function" && typeof storage.setItem === "function") {
    return {
      async get(key) {
        return storage.getItem(String(key));
      },
      async set(key, value) {
        storage.setItem(String(key), String(value));
      },
      async remove(key) {
        storage.removeItem(String(key));
      }
    };
  }
  if (typeof storage.get === "function" && typeof storage.set === "function") {
    return {
      async get(key) {
        return storage.get(String(key));
      },
      async set(key, value) {
        await storage.set(String(key), String(value));
      },
      async remove(key) {
        if (typeof storage.delete === "function") {
          await storage.delete(String(key));
          return;
        }
        await storage.set(String(key), "");
      }
    };
  }
  return null;
}

function toVaultClient(vaultStore) {
  if (!vaultStore || typeof vaultStore !== "object") {
    throw new Error("google browser oauth: vaultStore with get/set is required");
  }
  const rawGet = vaultStore.get;
  const rawSet = vaultStore.set;
  if (typeof rawGet !== "function" || typeof rawSet !== "function") {
    throw new Error("google browser oauth: vaultStore.get/set functions are required");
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

function requireCryptoObject(cryptoImpl) {
  const out = cryptoImpl || globalThis?.crypto || null;
  if (!out || typeof out.getRandomValues !== "function" || !out.subtle || typeof out.subtle.digest !== "function") {
    throw new Error("google browser oauth: crypto.getRandomValues + crypto.subtle.digest are required");
  }
  return out;
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  let base64 = "";
  if (typeof btoa === "function") {
    base64 = btoa(binary);
  } else if (typeof Buffer !== "undefined") {
    base64 = Buffer.from(binary, "binary").toString("base64");
  } else {
    throw new Error("google browser oauth: no base64 encoder available");
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function randomBase64Url({ cryptoImpl, byteLength }) {
  const cryptoObj = requireCryptoObject(cryptoImpl);
  const bytes = new Uint8Array(Math.max(16, Math.floor(byteLength || 32)));
  cryptoObj.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function createCodeChallenge(verifier, { cryptoImpl }) {
  const cryptoObj = requireCryptoObject(cryptoImpl);
  const input = new TextEncoder().encode(String(verifier || ""));
  const digest = await cryptoObj.subtle.digest("SHA-256", input);
  return base64UrlEncode(new Uint8Array(digest));
}

function normalizeScopeInput(scopes) {
  if (Array.isArray(scopes)) return normalizeScopeSet(scopes);
  const text = asNonEmptyString(scopes);
  if (!text) return [];
  return normalizeScopeSet(text.split(/\s+/g));
}

function stripOAuthQueryParams(urlText) {
  const url = new URL(String(urlText || ""));
  const keys = [
    "code",
    "state",
    "scope",
    "authuser",
    "prompt",
    "hd",
    "error",
    "error_description"
  ];
  for (const key of keys) {
    url.searchParams.delete(key);
  }
  return url.toString();
}

async function loadPendingState({ storageClient, storageKey }) {
  if (!storageClient) return null;
  const raw = await storageClient.get(storageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(String(raw));
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function savePendingState({ storageClient, storageKey, pending }) {
  if (!storageClient) return;
  await storageClient.set(storageKey, JSON.stringify(pending));
}

async function clearPendingState({ storageClient, storageKey }) {
  if (!storageClient) return;
  await storageClient.remove(storageKey);
}

function normalizeTokenPayload(payload, requestedScopes, nowMs) {
  const accessToken = asNonEmptyString(payload?.access_token || payload?.accessToken);
  if (!accessToken) {
    throw new Error("google browser oauth: token payload missing access_token");
  }
  const refreshToken = asNonEmptyString(payload?.refresh_token || payload?.refreshToken);
  const tokenType = asNonEmptyString(payload?.token_type || payload?.tokenType || "Bearer") || "Bearer";
  const expiresInSec = Number(payload?.expires_in);
  const expiresAt = Number.isFinite(expiresInSec) && expiresInSec > 0
    ? new Date(nowMs + Math.floor(expiresInSec) * 1000).toISOString()
    : null;
  const scopeSet = normalizeScopeInput(payload?.scope || requestedScopes);

  return {
    accessToken,
    refreshToken,
    tokenType,
    expiresAt,
    scopeSet
  };
}

export async function createGoogleOAuthStartUrl({
  clientId,
  redirectUri,
  accountId = "me",
  scopes = DEFAULT_GOOGLE_OAUTH_SCOPE_SET,
  stateNonce = "",
  oauthEndpoint = DEFAULT_GOOGLE_OAUTH_ENDPOINT,
  storage = globalThis?.sessionStorage || null,
  storageKey = OAUTH_PENDING_KEY,
  now = null,
  cryptoImpl = null
} = {}) {
  const normalizedClientId = asNonEmptyString(clientId);
  if (!normalizedClientId) {
    throw new Error("google browser oauth: clientId is required");
  }
  const normalizedRedirectUri = asNonEmptyString(redirectUri);
  if (!normalizedRedirectUri) {
    throw new Error("google browser oauth: redirectUri is required");
  }
  const normalizedScopes = normalizeScopeInput(scopes);
  if (!normalizedScopes.length) {
    throw new Error("google browser oauth: at least one scope is required");
  }

  const normalizedAccountId = asNonEmptyString(accountId) || "me";
  const nowMs = toEpochMs(now);
  const pendingState = asNonEmptyString(stateNonce) || await randomBase64Url({ cryptoImpl, byteLength: 32 });
  const codeVerifier = await randomBase64Url({ cryptoImpl, byteLength: 64 });
  const codeChallenge = await createCodeChallenge(codeVerifier, { cryptoImpl });

  const authUrl = new URL(String(oauthEndpoint || DEFAULT_GOOGLE_OAUTH_ENDPOINT));
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", normalizedClientId);
  authUrl.searchParams.set("redirect_uri", normalizedRedirectUri);
  authUrl.searchParams.set("scope", normalizedScopes.join(" "));
  authUrl.searchParams.set("state", pendingState);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("prompt", "consent");

  const pending = {
    schemaVersion: 1,
    provider: "google",
    accountId: normalizedAccountId,
    clientId: normalizedClientId,
    redirectUri: normalizedRedirectUri,
    state: pendingState,
    codeVerifier,
    scopeSet: normalizedScopes,
    createdAt: new Date(nowMs).toISOString()
  };

  const storageClient = toStorageClient(storage);
  await savePendingState({ storageClient, storageKey, pending });

  return {
    authorizationUrl: authUrl.toString(),
    pending
  };
}

export async function consumeGoogleOAuthCallback({
  callbackUrl = globalThis?.location?.href || "",
  expectedClientId = "",
  storage = globalThis?.sessionStorage || null,
  storageKey = OAUTH_PENDING_KEY,
  tokenEndpoint = DEFAULT_GOOGLE_TOKEN_ENDPOINT,
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  now = null,
  replaceUrl = null
} = {}) {
  const urlText = asNonEmptyString(callbackUrl);
  if (!urlText) {
    return { status: "none" };
  }
  const callback = new URL(urlText);
  const code = asNonEmptyString(callback.searchParams.get("code"));
  const state = asNonEmptyString(callback.searchParams.get("state"));
  const oauthError = asNonEmptyString(callback.searchParams.get("error"));
  const oauthErrorDescription = asNonEmptyString(callback.searchParams.get("error_description"));

  if (!code && !oauthError) {
    return { status: "none" };
  }

  const storageClient = toStorageClient(storage);
  const pending = await loadPendingState({ storageClient, storageKey });
  if (!pending || typeof pending !== "object") {
    throw new Error("google browser oauth: callback received but no pending PKCE state is stored");
  }
  if (pending.provider !== "google") {
    throw new Error("google browser oauth: pending state provider mismatch");
  }
  if (!state || state !== String(pending.state || "")) {
    throw new Error("google browser oauth: callback state mismatch");
  }

  if (oauthError) {
    await clearPendingState({ storageClient, storageKey });
    return {
      status: "error",
      error: oauthError,
      errorDescription: oauthErrorDescription || null
    };
  }

  if (typeof fetchImpl !== "function") {
    throw new Error("google browser oauth: fetch implementation is required");
  }

  const expected = asNonEmptyString(expectedClientId);
  const pendingClientId = asNonEmptyString(pending.clientId);
  if (expected && pendingClientId && expected !== pendingClientId) {
    throw new Error("google browser oauth: pending clientId does not match expectedClientId");
  }
  const clientId = expected || pendingClientId;
  if (!clientId) {
    throw new Error("google browser oauth: pending clientId is missing");
  }

  const tokenBody = new URLSearchParams();
  tokenBody.set("grant_type", "authorization_code");
  tokenBody.set("code", code);
  tokenBody.set("client_id", clientId);
  tokenBody.set("redirect_uri", asNonEmptyString(pending.redirectUri));
  tokenBody.set("code_verifier", asNonEmptyString(pending.codeVerifier));

  const tokenRes = await fetchImpl(String(tokenEndpoint || DEFAULT_GOOGLE_TOKEN_ENDPOINT), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded"
    },
    body: tokenBody.toString()
  });

  let payload = null;
  try {
    payload = await tokenRes.json();
  } catch {
    payload = null;
  }

  if (!tokenRes.ok) {
    const status = Number(tokenRes.status) || 0;
    const details = payload && typeof payload === "object" ? JSON.stringify(payload) : "(no body)";
    throw new Error(`google browser oauth: token exchange failed (${status}) ${details}`);
  }

  const nowMs = toEpochMs(now);
  const tokenRecord = normalizeTokenPayload(payload || {}, pending.scopeSet || [], nowMs);
  await clearPendingState({ storageClient, storageKey });

  const sanitizedUrl = stripOAuthQueryParams(callback.toString());
  const replaceFn = typeof replaceUrl === "function"
    ? replaceUrl
    : ((typeof history !== "undefined" && typeof history.replaceState === "function")
      ? (nextUrl) => history.replaceState(null, "", nextUrl)
      : null);
  if (replaceFn) replaceFn(sanitizedUrl);

  return {
    status: "ok",
    accountId: asNonEmptyString(pending.accountId) || "me",
    scopeSet: tokenRecord.scopeSet,
    tokenRecord,
    sanitizedUrl
  };
}

export async function consumeGoogleOAuthCallbackAndPersistToken({
  vaultStore,
  callbackUrl = globalThis?.location?.href || "",
  expectedClientId = "",
  storage = globalThis?.sessionStorage || null,
  storageKey = OAUTH_PENDING_KEY,
  tokenEndpoint = DEFAULT_GOOGLE_TOKEN_ENDPOINT,
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  now = null,
  replaceUrl = null
} = {}) {
  const result = await consumeGoogleOAuthCallback({
    callbackUrl,
    expectedClientId,
    storage,
    storageKey,
    tokenEndpoint,
    fetchImpl,
    now,
    replaceUrl
  });
  if (result.status !== "ok") return result;

  const vault = toVaultClient(vaultStore);
  const key = googleVaultTokenKey(result.accountId || "me");
  await vault.set(key, result.tokenRecord);
  return {
    ...result,
    vaultKey: key
  };
}

