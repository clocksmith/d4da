// core/auth/oauth2-resolver.js
//
// Generic OAuth2/OIDC `Auth.Token.Resolve` implementation. Knows three
// flows: cached-token reuse, refresh-token exchange, and authorization-code
// exchange. The auth-code redirect step is delegated to an injected
// `redirectFlow` host (browser popup, deep-link handler in node tests, etc).
//
// Provider differences are entirely manifest-driven: see
// `core/auth/oauth2-provider-config.js` for the schema and
// `assets/auth-providers/<id>.json` for shipped provider configs.

import { tokenIsExpired, validateTokenRecord } from "./oauth2-token-store.js";
import { expandScopesForCapabilities, validateOAuth2ProviderConfig } from "./oauth2-provider-config.js";
import { generatePkcePair, generateState } from "./oauth2-pkce.js";

function defaultNowIso() { return new Date().toISOString(); }

function tokenRecordFromTokenResponse(prev, body, { provider, accountId, scopes, audience, nowMs = Date.now() }) {
  const expiresInSec = Number.isFinite(Number(body?.expires_in)) ? Number(body.expires_in) : 3600;
  return {
    provider,
    accountId,
    scopes: Array.isArray(scopes) ? scopes : (prev?.scopes || []),
    accessToken: String(body?.access_token || ""),
    refreshToken: typeof body?.refresh_token === "string" && body.refresh_token ? body.refresh_token : (prev?.refreshToken || null),
    tokenType: String(body?.token_type || "Bearer"),
    idToken: typeof body?.id_token === "string" && body.id_token ? body.id_token : (prev?.idToken || null),
    expiresAt: new Date(nowMs + expiresInSec * 1000).toISOString(),
    audience: audience || prev?.audience || null
  };
}

function buildAuthorizeUrl({ config, clientId, redirectUri, scopes, state, codeChallenge, prompt, audience }) {
  const url = new URL(config.endpoints.authorize);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (prompt) url.searchParams.set("prompt", prompt);
  if (audience) url.searchParams.set("audience", audience);
  return url.toString();
}

export function makeOAuth2Resolver({ config, clientId, redirectUri, tokenStore, fetchImpl, redirectFlow, now = defaultNowIso }) {
  const cv = validateOAuth2ProviderConfig(config);
  if (!cv.ok) throw new Error(`makeOAuth2Resolver: invalid provider config: ${cv.errors.join("; ")}`);
  if (typeof clientId !== "string" || !clientId) throw new Error("makeOAuth2Resolver: clientId required");
  if (typeof redirectUri !== "string" || !redirectUri) throw new Error("makeOAuth2Resolver: redirectUri required");
  if (!tokenStore || typeof tokenStore.get !== "function" || typeof tokenStore.put !== "function") {
    throw new Error("makeOAuth2Resolver: tokenStore { get, put, del } required");
  }
  const fetchFn = typeof fetchImpl === "function" ? fetchImpl : (typeof fetch === "function" ? fetch : null);
  if (typeof fetchFn !== "function") {
    throw new Error("makeOAuth2Resolver: fetchImpl or global fetch required");
  }

  return async function resolveToken({ provider: providerArg, accountId, scopes: scopesArg, interactive, audience, prompt }, _ctx) {
    const provider = String(providerArg || config.providerId);
    if (provider !== config.providerId) {
      throw new Error(`makeOAuth2Resolver: provider mismatch: handler bound to ${config.providerId}, called with ${provider}`);
    }
    const account = String(accountId || "me");
    const requestedScopes = Array.isArray(scopesArg) && scopesArg.length
      ? Array.from(new Set(scopesArg.map(String))).sort((a, b) => a.localeCompare(b))
      : expandScopesForCapabilities(config, ["default"]);

    // 1. Cached non-expired token covering requested scopes -> use as-is.
    const existing = await tokenStore.get({ provider, accountId: account });
    if (existing && !tokenIsExpired(existing) && requestedScopes.every((s) => (existing.scopes || []).includes(s))) {
      return {
        provider,
        accountId: account,
        accessToken: existing.accessToken,
        scopes: existing.scopes,
        tokenType: existing.tokenType,
        expiresAt: existing.expiresAt,
        idToken: existing.idToken || null,
        audience: existing.audience || null,
        source: "cache",
        createdAt: now()
      };
    }

    // 2. Refresh-token rotation if we have one and requested scopes are a subset of existing.
    if (existing?.refreshToken && requestedScopes.every((s) => (existing.scopes || []).includes(s))) {
      const body = new URLSearchParams();
      body.set("grant_type", "refresh_token");
      body.set("client_id", clientId);
      body.set("refresh_token", existing.refreshToken);
      const res = await fetchFn(config.endpoints.token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
        body: body.toString()
      });
      if (res.ok) {
        const json = await res.json();
        const record = tokenRecordFromTokenResponse(existing, json, { provider, accountId: account, scopes: existing.scopes, audience, nowMs: Date.now() });
        const v = validateTokenRecord(record);
        if (!v.ok) throw new Error(`makeOAuth2Resolver: refreshed record invalid: ${v.errors.join("; ")}`);
        await tokenStore.put(record);
        return { ...record, source: "refresh", createdAt: now() };
      }
      // Else fall through to interactive auth-code if allowed.
    }

    // 3. Authorization code + PKCE (interactive only).
    if (!interactive) {
      throw new Error("makeOAuth2Resolver: token unavailable and interactive=false");
    }
    if (!redirectFlow || typeof redirectFlow.run !== "function") {
      throw new Error("makeOAuth2Resolver: redirectFlow.run required for interactive auth-code flow");
    }
    const { verifier, challenge } = generatePkcePair();
    const state = generateState();
    const authorizeUrl = buildAuthorizeUrl({ config, clientId, redirectUri, scopes: requestedScopes, state, codeChallenge: challenge, prompt, audience });

    const flowResult = await redirectFlow.run({ authorizeUrl, expectedState: state });
    if (!flowResult || typeof flowResult.code !== "string" || !flowResult.code) {
      throw new Error("makeOAuth2Resolver: redirectFlow.run did not return { code }");
    }
    if (flowResult.state !== state) {
      throw new Error("makeOAuth2Resolver: redirect state mismatch (CSRF guard tripped)");
    }

    const exchange = new URLSearchParams();
    exchange.set("grant_type", "authorization_code");
    exchange.set("client_id", clientId);
    exchange.set("code", flowResult.code);
    exchange.set("redirect_uri", redirectUri);
    exchange.set("code_verifier", verifier);
    const res = await fetchFn(config.endpoints.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: exchange.toString()
    });
    if (!res.ok) {
      const txt = await (typeof res.text === "function" ? res.text() : Promise.resolve(""));
      throw new Error(`makeOAuth2Resolver: token endpoint returned ${res.status}: ${txt.slice(0, 120)}`);
    }
    const json = await res.json();
    const record = tokenRecordFromTokenResponse(existing, json, { provider, accountId: account, scopes: requestedScopes, audience, nowMs: Date.now() });
    const v = validateTokenRecord(record);
    if (!v.ok) throw new Error(`makeOAuth2Resolver: code-exchange record invalid: ${v.errors.join("; ")}`);
    await tokenStore.put(record);
    return { ...record, source: "auth_code", createdAt: now() };
  };
}

export function makeOAuth2Reader({ config, fetchImpl }) {
  const cv = validateOAuth2ProviderConfig(config);
  if (!cv.ok) throw new Error(`makeOAuth2Reader: invalid provider config: ${cv.errors.join("; ")}`);
  const fetchFn = typeof fetchImpl === "function" ? fetchImpl : (typeof fetch === "function" ? fetch : null);
  if (typeof fetchFn !== "function") {
    throw new Error("makeOAuth2Reader: fetchImpl or global fetch required");
  }

  return async function readProvider({ provider: providerArg, resource, query, authOutcome }) {
    const provider = String(providerArg || config.providerId);
    if (provider !== config.providerId) {
      throw new Error(`makeOAuth2Reader: provider mismatch: bound to ${config.providerId}, called with ${provider}`);
    }
    const accessToken = String(authOutcome?.accessToken || authOutcome?.value?.accessToken || "");
    if (!accessToken) {
      throw new Error("makeOAuth2Reader: authOutcome.accessToken missing — wire Auth.Token.Resolve upstream");
    }
    const resources = Array.isArray(config.resources) ? config.resources : [];
    const def = resources.find((r) => String(r?.resourceId) === String(resource));
    if (!def) {
      throw new Error(`makeOAuth2Reader: resource '${resource}' not declared by provider '${provider}'`);
    }
    const url = new URL(def.fetch.urlTemplate.replace(/\{[^}]+\}/g, ""));
    if (def.fetch.queryParams && query && typeof query === "object") {
      for (const [k, vKey] of Object.entries(def.fetch.queryParams)) {
        const v = query[String(vKey)];
        if (v != null) url.searchParams.set(String(k), String(v));
      }
    }
    const res = await fetchFn(url.toString(), {
      method: String(def.fetch.method || "GET"),
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Accept": "application/json"
      }
    });
    const status = Number(res.status || 0);
    let bodyJson = null;
    if (typeof res.json === "function") {
      try { bodyJson = await res.json(); } catch { bodyJson = null; }
    }
    return { ok: res.ok !== false && status >= 200 && status < 300, status, body: bodyJson, resource, provider };
  };
}
