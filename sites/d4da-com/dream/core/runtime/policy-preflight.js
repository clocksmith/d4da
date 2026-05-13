import { isObj } from "../util/helpers.js";

// Policy preflight: deterministic, pre-retrieval pruning of effect types that
// are impossible under the current policy + envCaps. Output is consumed by
// retrieval and compose to prevent searching for or proposing components that
// cannot possibly dispatch under the current revision.
//
// Preflight never denies a request; it only narrows the admissible set. The
// deterministic checker remains the only authority over effect-level
// acceptance.
//
// Canonical policy shape (source of truth: core/boundary/js/checker.js):
//   policy.modes.network ∈ {"allow", "deny", "allowlist"}
//   policy.modes.execution ∈ {"interactive", "draft_only"}
//   policy.allowlists.origins[]              (network allowlist)
//   policy.allowlists.storageNamespaces[]
//   policy.allowlists.authProviders[]
//   policy.allowlists.providerAccounts[]
//   policy.allowlists.providerResources[]
//   policy.allowlists.vaultKeyPrefixes[]
//   policy.limits.maxWriteBytes
//   policy.limits.maxVaultWriteBytes
//
// Legacy shape (policy.network.{deny,allowlist}, policy.storage.*) is
// accepted as a compatibility read but the canonical shape wins when both
// are present.

function asSet(value) {
  if (!value) return null;
  if (value instanceof Set) return new Set(value);
  if (Array.isArray(value)) return new Set(value.map(String).filter(Boolean));
  return null;
}

function networkMode(policy) {
  // Canonical: policy.modes.network ∈ {"allow","deny","allowlist"}.
  const canonical = policy?.modes?.network;
  const originsCanonical = asSet(policy?.allowlists?.origins);
  if (typeof canonical === "string") {
    if (canonical === "deny") return { mode: "deny", allowlist: null };
    if (canonical === "allowlist") {
      return {
        mode: "allowlist",
        allowlist: originsCanonical || new Set()
      };
    }
    if (canonical === "allow") return { mode: "allow_all", allowlist: null };
  }
  // Legacy compatibility fallback.
  const legacyNet = policy?.network;
  if (isObj(legacyNet)) {
    if (legacyNet.deny === true) return { mode: "deny", allowlist: null };
    if (Array.isArray(legacyNet.allowlist) && legacyNet.allowlist.length > 0) {
      return { mode: "allowlist", allowlist: new Set(legacyNet.allowlist.map(String)) };
    }
  }
  return { mode: "allow_all", allowlist: null };
}

function executionMode(policy) {
  const canonical = policy?.modes?.execution;
  if (canonical === "draft_only") return "draft_only";
  return "interactive";
}

function storageMode(policy) {
  // Canonical fields live under policy.allowlists and policy.limits.
  const canonicalNamespaces = asSet(policy?.allowlists?.storageNamespaces);
  const canonicalMaxWrite = Number.isFinite(policy?.limits?.maxWriteBytes)
    ? Math.max(0, Math.floor(Number(policy.limits.maxWriteBytes)))
    : null;
  if (canonicalNamespaces != null || canonicalMaxWrite != null) {
    return {
      mode: canonicalNamespaces ? "allowlist" : "allow_all",
      namespaces: canonicalNamespaces,
      maxWriteBytes: canonicalMaxWrite
    };
  }
  // Legacy compatibility fallback.
  const legacy = policy?.storage;
  if (isObj(legacy)) {
    const namespaces = asSet(legacy.namespaceAllowlist);
    const maxWriteBytes = Number.isFinite(legacy.maxWriteBytes)
      ? Math.max(0, Math.floor(Number(legacy.maxWriteBytes)))
      : null;
    return {
      mode: namespaces ? "allowlist" : "allow_all",
      namespaces,
      maxWriteBytes
    };
  }
  return { mode: "allow_all", namespaces: null, maxWriteBytes: null };
}

function envFlag(envCaps, key) {
  if (!isObj(envCaps)) return true;
  if (typeof envCaps[key] === "boolean") return envCaps[key];
  return true;
}

// NOTE on draft_only: the checker (core/boundary/js/checker.js:130) denies
// every effect type before any effect-specific logic when execMode is
// draft_only. Preflight must match the checker exactly — otherwise we'd
// advertise admissible effects that the checker will universally reject,
// wasting retrieval/compose cycles and producing confusing traces.
const EFFECT_GATES = Object.freeze({
  "Net.Fetch": ({ net, env, exec }) =>
    exec !== "draft_only"
    && env.supports_net_fetch !== false
    && net.mode !== "deny",
  "Auth.Token.Resolve": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_net_fetch !== false,
  "Provider.Read": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_net_fetch !== false,
  "Store.Read": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_store_read !== false,
  "Store.Write": ({ storage, env, exec }) =>
    exec !== "draft_only"
    && env.supports_store_write !== false
    && (storage.maxWriteBytes == null || storage.maxWriteBytes > 0),
  "Vault.Read": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_store_read !== false,
  "Vault.Write": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_store_write !== false,
  "Notify": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_notify !== false,
  "UI.Patch": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_ui_patch !== false,
  "Compute.Run": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_compute_run !== false,
  "Share.Handoff": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_share_handoff !== false,
  "Pack.Build": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_pack_build !== false,
  "Pack.Import": ({ env, exec }) =>
    exec !== "draft_only" && env.supports_pack_import !== false
});

export function runPolicyPreflight({ policy, envCaps }) {
  if (!isObj(policy)) throw new Error("policy-preflight: policy must be an object");
  const net = networkMode(policy);
  const storage = storageMode(policy);
  const exec = executionMode(policy);
  const env = {
    supports_net_fetch: envFlag(envCaps, "supports_net_fetch"),
    supports_store_read: envFlag(envCaps, "supports_store_read"),
    supports_store_write: envFlag(envCaps, "supports_store_write"),
    supports_notify: envFlag(envCaps, "supports_notify"),
    supports_ui_patch: envFlag(envCaps, "supports_ui_patch"),
    supports_compute_run: envFlag(envCaps, "supports_compute_run"),
    supports_share_handoff: envFlag(envCaps, "supports_share_handoff"),
    supports_pack_build: envFlag(envCaps, "supports_pack_build"),
    supports_pack_import: envFlag(envCaps, "supports_pack_import")
  };

  const admissibleEffectTypes = [];
  const blockedEffectTypes = [];
  for (const [effectType, gate] of Object.entries(EFFECT_GATES)) {
    if (gate({ net, storage, env, exec })) {
      admissibleEffectTypes.push(effectType);
    } else {
      blockedEffectTypes.push(effectType);
    }
  }

  return Object.freeze({
    admissibleEffectTypes: Object.freeze(admissibleEffectTypes),
    blockedEffectTypes: Object.freeze(blockedEffectTypes),
    network: Object.freeze({
      mode: net.mode,
      allowlist: net.allowlist ? Array.from(net.allowlist) : null
    }),
    storage: Object.freeze({
      mode: storage.mode,
      namespaces: storage.namespaces ? Array.from(storage.namespaces) : null,
      maxWriteBytes: storage.maxWriteBytes
    }),
    execution: exec,
    env: Object.freeze({ ...env })
  });
}
