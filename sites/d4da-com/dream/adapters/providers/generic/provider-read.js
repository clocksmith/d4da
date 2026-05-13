// adapters/providers/generic/provider-read.js
//
// Config-driven generic Provider.Read adapter. Reads provider definitions
// from `assets/auth-providers/<id>.json` and turns each declared
// `resources[].fetch` block into an executable Provider.Read call:
//
//   { method, urlTemplate, queryParams? } + bearer access token
//     -> resolved URL with literal urlTemplate + URL-encoded query
//     -> HTTP fetch with Authorization: Bearer <token>
//     -> raw JSON response body returned as { provider, resource, json, ... }
//
// This adapter is the seam for the 9+ shipped provider configs that have
// no hand-written JS adapter yet (dropbox, github, microsoft365, notion,
// slack, spotify, stripe, plaid, linear). It composes downstream of any
// hand-written per-provider adapters (e.g. google) — those still win
// when their provider id matches.
//
// The adapter intentionally does NOT mint OAuth tokens. Token resolution
// is the job of `Auth.Token.Resolve` upstream; this adapter just consumes
// `request.authOutcome.accessToken` (or compatible synonyms) and attaches
// it as a bearer header.

function asNonEmptyString(value) {
  const out = String(value == null ? "" : value).trim();
  return out || "";
}

function resolveBearerToken(authOutcome) {
  if (!authOutcome || typeof authOutcome !== "object") return "";
  const candidates = [authOutcome.accessToken, authOutcome.token, authOutcome.access_token];
  for (const c of candidates) {
    const t = asNonEmptyString(c);
    if (t) return t;
  }
  return "";
}

function findResource(config, resourceId) {
  const list = Array.isArray(config?.resources) ? config.resources : [];
  for (const entry of list) {
    if (asNonEmptyString(entry?.resourceId) === resourceId) return entry;
  }
  return null;
}

function buildQueryString(queryParamsMap, queryInput) {
  if (!queryParamsMap || typeof queryParamsMap !== "object") return "";
  if (!queryInput || typeof queryInput !== "object") return "";
  const params = new URLSearchParams();
  for (const [paramName, queryKey] of Object.entries(queryParamsMap)) {
    const value = queryInput[String(queryKey)];
    if (value === undefined || value === null) continue;
    const s = typeof value === "object" ? JSON.stringify(value) : String(value);
    if (s === "") continue;
    params.append(String(paramName), s);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

function ensureLiteralUrlTemplate(urlTemplate) {
  if (typeof urlTemplate !== "string" || !urlTemplate) {
    throw new Error("generic provider-read: resource fetch.urlTemplate is required");
  }
  // Generic adapter does not yet support ${ref} substitution — those are a
  // bundle-side concern via Net.Fetch urlTemplate. Provider.Read URLs are
  // resolved entirely from request.query + the config's queryParams map.
  if (urlTemplate.includes("${")) {
    throw new Error("generic provider-read: resource urlTemplate must not contain ${} placeholders");
  }
  return urlTemplate;
}

async function fetchJson({ fetchImpl, url, method, headers }) {
  const res = await fetchImpl(url, { method, headers });
  const text = await res.text();
  let json = null;
  if (text) {
    try { json = JSON.parse(text); } catch { json = null; }
  }
  return { ok: res.ok, status: Number(res.status) || 0, json, text };
}

function indexConfigsByProviderId(configs) {
  const map = new Map();
  if (!configs) return map;
  if (configs instanceof Map) {
    for (const [k, v] of configs) map.set(asNonEmptyString(k), v);
    return map;
  }
  if (Array.isArray(configs)) {
    for (const cfg of configs) {
      const id = asNonEmptyString(cfg?.providerId);
      if (id) map.set(id, cfg);
    }
    return map;
  }
  for (const [id, cfg] of Object.entries(configs)) map.set(asNonEmptyString(id), cfg);
  return map;
}

export function createGenericProviderReadAdapter({
  providerConfigs,
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  excludeProviderIds = []
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("generic provider-read: fetch implementation is required");
  }
  const configsByProvider = indexConfigsByProviderId(providerConfigs);
  if (configsByProvider.size === 0) {
    throw new Error("generic provider-read: providerConfigs must contain at least one provider");
  }
  const excluded = new Set(
    (Array.isArray(excludeProviderIds) ? excludeProviderIds : []).map((id) => asNonEmptyString(id))
  );

  return async function genericProviderRead(request) {
    const provider = asNonEmptyString(request?.provider);
    if (!provider || excluded.has(provider) || !configsByProvider.has(provider)) {
      throw new Error(`generic provider-read: unsupported provider '${provider || "(missing)"}'`);
    }
    const config = configsByProvider.get(provider);
    const resource = asNonEmptyString(request?.resource);
    const resourceEntry = findResource(config, resource);
    if (!resourceEntry) {
      throw new Error(`generic provider-read: unsupported resource '${resource || "(missing)"}' for provider '${provider}'`);
    }

    const accessToken = resolveBearerToken(request?.authOutcome);
    if (!accessToken) {
      return {
        ok: false,
        provider,
        resource,
        error: {
          code: "generic.auth.missing_access_token",
          message: "Provider.Read requires authOutcome.accessToken from Auth.Token.Resolve"
        }
      };
    }

    const fetchSpec = resourceEntry.fetch || {};
    const urlTemplate = ensureLiteralUrlTemplate(fetchSpec.urlTemplate);
    const method = asNonEmptyString(fetchSpec.method) || "GET";
    const qs = buildQueryString(fetchSpec.queryParams, request?.query);
    const url = `${urlTemplate}${qs}`;

    let response;
    try {
      response = await fetchJson({
        fetchImpl,
        url,
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: "application/json"
        }
      });
    } catch (err) {
      return {
        ok: false,
        provider,
        resource,
        error: {
          code: "generic.network_error",
          message: String(err?.message || err)
        }
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        provider,
        resource,
        status: response.status,
        error: {
          code: "generic.http_error",
          message: `${provider} ${resource} request failed (${response.status})`,
          body: response.json || response.text || null
        }
      };
    }

    return {
      ok: true,
      provider,
      resource,
      accountId: asNonEmptyString(request?.accountId) || null,
      json: response.json,
      meta: {
        method,
        url,
        status: response.status,
        capability: asNonEmptyString(resourceEntry?.capability) || null
      }
    };
  };
}
