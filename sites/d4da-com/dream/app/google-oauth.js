import { parseScopeString } from "../adapters/providers/google/oauth-resolver.js";
import { googleVaultTokenKey } from "../adapters/providers/google/oauth-resolver.js";
import { createGoogleOAuthResolver } from "../adapters/providers/google/oauth-resolver.js";
import { createGoogleProviderReadAdapter } from "../adapters/providers/google/provider-read.js";
import {
  DEFAULT_GOOGLE_OAUTH_SCOPE_SET,
  createGoogleOAuthStartUrl,
  consumeGoogleOAuthCallbackAndPersistToken
} from "../adapters/providers/google/browser-oauth.js";

const GOOGLE_OAUTH_CONFIG_STORAGE_KEY = "dream.google.oauth.config.v0";
const GOOGLE_OAUTH_PENDING_STORAGE_KEY = "dream.google.oauth.pending.v0";
const GOOGLE_DEFAULT_ACCOUNT_ID = "me";
const GOOGLE_DEFAULT_SCOPES_TEXT = DEFAULT_GOOGLE_OAUTH_SCOPE_SET.join(" ");
const GOOGLE_PROBE_DEFAULT_QUERIES = Object.freeze({
  "google.calendar.events.list.v0": Object.freeze({ calendarId: "primary", maxResults: 5 }),
  "google.gmail.messages.list.v0": Object.freeze({ q: "newer_than:7d", maxResults: 5 }),
  "google.gmail.messages.get.v0": Object.freeze({ messageId: "replace-with-message-id", format: "metadata" }),
  "google.tasks.tasklists.list.v0": Object.freeze({ maxResults: 5 }),
  "google.tasks.tasks.list.v0": Object.freeze({ tasklistId: "@default", maxResults: 5 })
});

let _ui = null;
let _deps = null;
let GOOGLE_AUTH_TOKEN_RESOLVER = null;
let GOOGLE_PROVIDER_READ_ADAPTER = null;

export function initGoogleOAuth(ui, deps) {
  _ui = ui;
  _deps = deps;
}

export { GOOGLE_DEFAULT_ACCOUNT_ID, GOOGLE_DEFAULT_SCOPES_TEXT };

export function getGoogleAuthTokenResolver() {
  return GOOGLE_AUTH_TOKEN_RESOLVER;
}

export function getGoogleProviderReadAdapter() {
  return GOOGLE_PROVIDER_READ_ADAPTER;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function normalizeGoogleAccountId(value) {
  return String(value || "").trim() || GOOGLE_DEFAULT_ACCOUNT_ID;
}

export function normalizeGoogleScopesText(value) {
  const parsed = parseScopeString(String(value || ""));
  if (!parsed.length) return GOOGLE_DEFAULT_SCOPES_TEXT;
  return parsed.join(" ");
}

export function loadGoogleOauthConfigFromStorage() {
  try {
    const raw = localStorage.getItem(GOOGLE_OAUTH_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isObj(parsed)) return null;
    return {
      clientId: String(parsed.clientId || "").trim(),
      accountId: normalizeGoogleAccountId(parsed.accountId),
      scopesText: normalizeGoogleScopesText(parsed.scopesText)
    };
  } catch {
    return null;
  }
}

export function persistGoogleOauthConfigToStorage(config) {
  try {
    localStorage.setItem(
      GOOGLE_OAUTH_CONFIG_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        clientId: String(config?.clientId || "").trim(),
        accountId: normalizeGoogleAccountId(config?.accountId),
        scopesText: normalizeGoogleScopesText(config?.scopesText)
      })
    );
  } catch {}
}

export function readGoogleOauthUiConfig() {
  if (!_ui) {
    return {
      clientId: "",
      accountId: GOOGLE_DEFAULT_ACCOUNT_ID,
      scopesText: GOOGLE_DEFAULT_SCOPES_TEXT
    };
  }
  return {
    clientId: String(_ui.googleOauthClientId?.value || "").trim(),
    accountId: normalizeGoogleAccountId(_ui.googleOauthAccountId?.value),
    scopesText: normalizeGoogleScopesText(_ui.googleOauthScopes?.value)
  };
}

export function applyGoogleOauthConfigToUi(config) {
  if (!_ui) return;
  const cfg = config || {};
  if (_ui.googleOauthClientId) {
    _ui.googleOauthClientId.value = String(cfg.clientId || "").trim();
  }
  if (_ui.googleOauthAccountId) {
    _ui.googleOauthAccountId.value = normalizeGoogleAccountId(cfg.accountId);
  }
  if (_ui.googleOauthScopes) {
    _ui.googleOauthScopes.value = normalizeGoogleScopesText(cfg.scopesText);
  }
}

async function isGoogleVaultTokenAvailable({ accountId }) {
  if (!_deps?.ensureVaultStore) return false;
  const key = googleVaultTokenKey(accountId);
  const vault = _deps.ensureVaultStore();
  const raw = await vault.get({ key });
  return !!(raw && typeof raw === "object" && String(raw.accessToken || raw.refreshToken || "").trim());
}

export async function renderGoogleOauthStatus({ prefix = "" } = {}) {
  if (!_ui?.googleOauthStatus) return;
  const cfg = readGoogleOauthUiConfig();
  if (!cfg.clientId) {
    _ui.googleOauthStatus.textContent = `${prefix}google: client id required`.trim();
    return;
  }
  const scopeCount = parseScopeString(cfg.scopesText).length;
  const connected = await isGoogleVaultTokenAvailable({ accountId: cfg.accountId }).catch(() => false);
  if (connected) {
    _ui.googleOauthStatus.textContent =
      `${prefix}google: connected (${cfg.accountId}, scopes=${scopeCount})`.trim();
    return;
  }
  _ui.googleOauthStatus.textContent =
    `${prefix}google: ready (${cfg.accountId}, scopes=${scopeCount}, connect required)`.trim();
}

export function configureGoogleResolversFromUi() {
  if (!_deps?.ensureVaultStore) {
    GOOGLE_AUTH_TOKEN_RESOLVER = null;
    GOOGLE_PROVIDER_READ_ADAPTER = null;
    return false;
  }
  const cfg = readGoogleOauthUiConfig();
  if (!cfg.clientId) {
    GOOGLE_AUTH_TOKEN_RESOLVER = null;
    GOOGLE_PROVIDER_READ_ADAPTER = null;
    return false;
  }
  const vaultStore = _deps.ensureVaultStore();
  GOOGLE_AUTH_TOKEN_RESOLVER = createGoogleOAuthResolver({
    vaultStore,
    clientId: cfg.clientId,
    allowInteractiveFallback: false
  });
  GOOGLE_PROVIDER_READ_ADAPTER = createGoogleProviderReadAdapter();
  return true;
}

function currentRedirectUriForGoogleOAuth() {
  const url = new URL(location.href);
  url.hash = "";
  return url.toString();
}

export async function connectGoogleOAuth() {
  const cfg = readGoogleOauthUiConfig();
  if (!cfg.clientId) {
    _deps.showErrorModal("Google OAuth Client ID Required", "Set Google OAuth Client ID before connecting.");
    return;
  }
  persistGoogleOauthConfigToStorage(cfg);
  configureGoogleResolversFromUi();
  await renderGoogleOauthStatus({ prefix: "google: redirecting… • " });
  const { authorizationUrl } = await createGoogleOAuthStartUrl({
    clientId: cfg.clientId,
    redirectUri: currentRedirectUriForGoogleOAuth(),
    accountId: cfg.accountId,
    scopes: parseScopeString(cfg.scopesText),
    storage: sessionStorage,
    storageKey: GOOGLE_OAUTH_PENDING_STORAGE_KEY
  });
  location.assign(authorizationUrl);
}

export async function disconnectGoogleOAuth() {
  const cfg = readGoogleOauthUiConfig();
  const key = googleVaultTokenKey(cfg.accountId);
  const vault = _deps.ensureVaultStore();
  await vault.set({ key, value: null });
  await renderGoogleOauthStatus({ prefix: "google: disconnected • " });
}

export async function maybeConsumeGoogleOAuthCallback() {
  const cfg = readGoogleOauthUiConfig();
  if (!cfg.clientId) return;
  const vaultStore = _deps.ensureVaultStore();
  const result = await consumeGoogleOAuthCallbackAndPersistToken({
    vaultStore,
    expectedClientId: cfg.clientId,
    callbackUrl: location.href,
    storage: sessionStorage,
    storageKey: GOOGLE_OAUTH_PENDING_STORAGE_KEY
  });
  if (result.status === "ok") {
    await renderGoogleOauthStatus({ prefix: "google: callback ok • " });
    return;
  }
  if (result.status === "error") {
    const details = String(result.errorDescription || result.error || "unknown oauth error");
    await renderGoogleOauthStatus({ prefix: "google: oauth error • " });
    _deps.showErrorModal("Google OAuth Failed", details);
  }
}

function parseGoogleProbeQueryInput(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return {};
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`google probe query must be valid JSON object: ${String(error?.message || error)}`);
  }
  if (!isObj(parsed)) {
    throw new Error("google probe query must be a JSON object");
  }
  return parsed;
}

export function syncGoogleProbeDefaultsForResource({ force = false } = {}) {
  if (!_ui.googleProbeResource || !_ui.googleProbeQuery) return;
  const resource = String(_ui.googleProbeResource.value || "");
  const defaultQuery = GOOGLE_PROBE_DEFAULT_QUERIES[resource] || {};
  const current = String(_ui.googleProbeQuery.value || "").trim();
  if (!force && current) return;
  _ui.googleProbeQuery.value = JSON.stringify(defaultQuery);
}

export async function runGoogleReadonlyProbe() {
  if (!_ui.googleProbeStatus || !_ui.googleProbeText) return;
  const cfg = readGoogleOauthUiConfig();
  if (!cfg.clientId) throw new Error("Google probe requires OAuth client id");
  const scopes = parseScopeString(cfg.scopesText);
  if (!scopes.length) throw new Error("Google probe requires at least one scope");
  const resource = String(_ui.googleProbeResource?.value || "").trim();
  if (!resource) throw new Error("Google probe resource is required");
  const query = parseGoogleProbeQueryInput(_ui.googleProbeQuery?.value || "");

  persistGoogleOauthConfigToStorage(cfg);
  configureGoogleResolversFromUi();
  const authResolver = _deps.configuredAuthTokenResolver();
  const providerReadAdapter = _deps.configuredProviderReadAdapter();
  if (typeof authResolver !== "function") throw new Error("Google probe: Auth.Token.Resolve is not configured");
  if (typeof providerReadAdapter !== "function") throw new Error("Google probe: Provider.Read adapter is not configured");

  _ui.googleProbeStatus.textContent = "probe: resolving auth…";
  const authOutcome = await authResolver({ provider: "google", accountId: cfg.accountId, scopes });

  _ui.googleProbeStatus.textContent = "probe: reading provider…";
  const providerOutcome = await providerReadAdapter({
    provider: "google", resource, accountId: cfg.accountId, query, authOutcome
  });

  _ui.googleProbeStatus.textContent = providerOutcome?.ok === false ? "probe: provider error" : "probe: success";
  _ui.googleProbeText.textContent = JSON.stringify(
    {
      resource,
      accountId: cfg.accountId,
      auth: {
        source: authOutcome?.source || null,
        tokenType: authOutcome?.tokenType || null,
        expiresAt: authOutcome?.expiresAt || null,
        scopeSet: Array.isArray(authOutcome?.scopeSet) ? authOutcome.scopeSet : []
      },
      query,
      outcome: providerOutcome
    },
    null,
    2
  );
}
