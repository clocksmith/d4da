// core/auth/oauth2-provider-config.js
//
// Provider config is the manifest-driven contract for the generic OAuth2
// adapter: each provider declares its endpoints, supported scopes, and
// resource catalog so the same `makeOAuth2Resolver` and `makeOAuth2Reader`
// implementations can serve Google, GitHub, etc. without per-provider code.

const REQUIRED_FIELDS = [
  "providerId",
  "displayName",
  "endpoints",
  "scopesByCapability"
];

const REQUIRED_ENDPOINT_FIELDS = ["authorize", "token"];

export function validateOAuth2ProviderConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object") return { ok: false, errors: ["provider config must be an object"] };
  for (const k of REQUIRED_FIELDS) {
    if (!(k in config)) errors.push(`provider config missing field "${k}"`);
  }
  if (typeof config.providerId !== "string" || !config.providerId.trim()) {
    errors.push('providerId must be a non-empty string');
  }
  const ep = config.endpoints || {};
  for (const k of REQUIRED_ENDPOINT_FIELDS) {
    if (typeof ep[k] !== "string" || !ep[k].trim()) {
      errors.push(`endpoints.${k} must be a non-empty URL string`);
    }
  }
  if (config.endpoints?.revoke && typeof config.endpoints.revoke !== "string") {
    errors.push("endpoints.revoke must be a string when present");
  }
  if (config.endpoints?.userinfo && typeof config.endpoints.userinfo !== "string") {
    errors.push("endpoints.userinfo must be a string when present");
  }
  if (!config.scopesByCapability || typeof config.scopesByCapability !== "object") {
    errors.push("scopesByCapability must be a map<capabilityId, scopes[]>");
  }
  if (config.resources && !Array.isArray(config.resources)) {
    errors.push("resources must be an array of { resourceId, capability, fetch }");
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

export function expandScopesForCapabilities(config, capabilityIds) {
  const out = new Set();
  const map = config?.scopesByCapability || {};
  for (const cap of Array.isArray(capabilityIds) ? capabilityIds : []) {
    const list = map[String(cap)];
    if (Array.isArray(list)) {
      for (const s of list) {
        if (typeof s === "string" && s) out.add(s);
      }
    }
  }
  return Array.from(out).sort((a, b) => a.localeCompare(b));
}

export function findResource(config, resourceId) {
  const list = Array.isArray(config?.resources) ? config.resources : [];
  return list.find((r) => String(r?.resourceId) === String(resourceId)) || null;
}
