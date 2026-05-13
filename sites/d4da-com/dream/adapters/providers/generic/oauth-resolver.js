// adapters/providers/generic/oauth-resolver.js
//
// Config-driven OAuth2 resolver for providers described by
// `assets/auth-providers/<id>.json`. Provider-specific behavior stays in the
// manifest: authorize/token endpoints, scopesByCapability, and resource IDs.
// Tokens are persisted through Vault at:
//
//   oauth/<provider>/<accountId>/token.v0

import { makeOAuth2Resolver } from "../../../core/auth/oauth2-resolver.js";
import {
  makeVaultTokenStore,
  oauth2VaultTokenKey
} from "../../../core/auth/oauth2-token-store.js";

function asString(value) {
  return String(value == null ? "" : value).trim();
}

export function genericOAuthVaultTokenKey(provider, accountId = "me") {
  return oauth2VaultTokenKey(provider, accountId);
}

export function createGenericOAuthResolver({
  config,
  vaultStore,
  fetchImpl = (typeof fetch === "function" ? fetch.bind(globalThis) : null),
  redirectFlow = null,
  clientId = "",
  redirectUri = "",
  now = undefined
} = {}) {
  const providerId = asString(config?.providerId);
  if (!providerId) throw new Error("generic oauth: config.providerId required");
  const resolvedClientId = asString(clientId);
  if (!resolvedClientId) throw new Error(`generic oauth: clientId required for '${providerId}'`);
  const resolvedRedirectUri = asString(redirectUri);
  if (!resolvedRedirectUri) throw new Error(`generic oauth: redirectUri required for '${providerId}'`);

  return makeOAuth2Resolver({
    config,
    clientId: resolvedClientId,
    redirectUri: resolvedRedirectUri,
    tokenStore: makeVaultTokenStore({ vault: vaultStore }),
    fetchImpl,
    redirectFlow,
    ...(now ? { now } : {})
  });
}
