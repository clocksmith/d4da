// core/auth/provider-registry.js
//
// Registry of all shipped OAuth2 provider configs. The registry maps a
// stable providerId ("google", "github", "microsoft365", ...) to the
// validated provider config and a per-provider clientId resolver.
//
// Production wiring constructs the registry once from
// `assets/auth-providers/<id>.json` plus operator-supplied client IDs;
// tests build a registry inline.

import { validateOAuth2ProviderConfig } from "./oauth2-provider-config.js";
import { makeOAuth2Resolver, makeOAuth2Reader } from "./oauth2-resolver.js";

export class OAuth2ProviderRegistry {
  constructor() {
    this._providers = new Map();
  }

  register({ config, clientId, redirectUri }) {
    const v = validateOAuth2ProviderConfig(config);
    if (!v.ok) throw new Error(`OAuth2ProviderRegistry.register: invalid config: ${v.errors.join("; ")}`);
    if (typeof clientId !== "string" || !clientId) {
      throw new Error("OAuth2ProviderRegistry.register: clientId required");
    }
    if (typeof redirectUri !== "string" || !redirectUri) {
      throw new Error("OAuth2ProviderRegistry.register: redirectUri required");
    }
    this._providers.set(String(config.providerId), { config, clientId, redirectUri });
    return this;
  }

  has(providerId) { return this._providers.has(String(providerId)); }
  get(providerId) { return this._providers.get(String(providerId)) || null; }
  list() { return Array.from(this._providers.keys()); }

  // Build a single Auth.Token.Resolve resolver that dispatches by providerId.
  buildResolveToken({ tokenStore, fetchImpl, redirectFlow }) {
    const resolversByProvider = new Map();
    for (const [providerId, entry] of this._providers) {
      resolversByProvider.set(providerId, makeOAuth2Resolver({
        config: entry.config,
        clientId: entry.clientId,
        redirectUri: entry.redirectUri,
        tokenStore,
        fetchImpl,
        redirectFlow
      }));
    }
    return async function resolveToken(input, ctx) {
      const fn = resolversByProvider.get(String(input?.provider || ""));
      if (!fn) {
        throw new Error(`Auth.Token.Resolve: no OAuth2 provider registered for '${input?.provider}'`);
      }
      return fn(input, ctx);
    };
  }

  // Build a single Provider.Read reader that dispatches by providerId.
  buildReadProvider({ fetchImpl }) {
    const readersByProvider = new Map();
    for (const [providerId, entry] of this._providers) {
      readersByProvider.set(providerId, makeOAuth2Reader({
        config: entry.config,
        fetchImpl
      }));
    }
    return async function readProvider(input, ctx) {
      const fn = readersByProvider.get(String(input?.provider || ""));
      if (!fn) {
        throw new Error(`Provider.Read: no OAuth2 provider registered for '${input?.provider}'`);
      }
      return fn(input, ctx);
    };
  }
}
