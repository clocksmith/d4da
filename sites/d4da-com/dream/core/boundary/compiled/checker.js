import { sha256HexJSON } from "../../util/hash.js";
import { PROPERTY_IDS } from "../../policy/property-ids.js";

const CHECKER_ID = "dream.checker.compiled.v0";
const CHECKER_VERSION = "0.0.0";

function compileRulesByEffectType(policy) {
  const out = new Map();
  const rules = Array.isArray(policy?.rules) ? policy.rules : [];
  for (const raw of rules) {
    const effectType = String(raw?.when?.effectType || "");
    if (!effectType) continue;
    if (!out.has(effectType)) out.set(effectType, []);
    out.get(effectType).push({
      ruleId: String(raw?.ruleId || "rule"),
      action: String(raw?.action || "deny"),
      when: raw?.when && typeof raw.when === "object" ? raw.when : {},
      code: raw?.code ? String(raw.code) : null,
      suggestedFix: raw?.suggestedFix ? String(raw.suggestedFix) : null
    });
  }
  return out;
}

export function compilePolicyPlan(policy) {
  return {
    rulesByEffectType: compileRulesByEffectType(policy),
    networkMode: String(policy?.modes?.network || "deny"),
    execMode: String(policy?.modes?.execution || "draft_only"),
    allowOrigins: Array.isArray(policy?.allowlists?.origins)
      ? policy.allowlists.origins.map(String)
      : [],
    allowNamespaces: Array.isArray(policy?.allowlists?.storageNamespaces)
      ? policy.allowlists.storageNamespaces.map(String)
      : [],
    allowAuthProviders: Array.isArray(policy?.allowlists?.authProviders)
      ? policy.allowlists.authProviders.map(String)
      : [],
    allowProviderAccounts: Array.isArray(policy?.allowlists?.providerAccounts)
      ? policy.allowlists.providerAccounts.map(String)
      : [],
    allowProviderResources: Array.isArray(policy?.allowlists?.providerResources)
      ? policy.allowlists.providerResources.map(String)
      : [],
    allowVaultKeyPrefixes: Array.isArray(policy?.allowlists?.vaultKeyPrefixes)
      ? policy.allowlists.vaultKeyPrefixes.map(String)
      : [],
    maxWriteBytes: Number.isFinite(policy?.limits?.maxWriteBytes)
      ? Number(policy.limits.maxWriteBytes)
      : null,
    maxVaultWriteBytes: Number.isFinite(policy?.limits?.maxVaultWriteBytes)
      ? Number(policy.limits.maxVaultWriteBytes)
      : null
  };
}

export function matchCompiledRule(plan, effect) {
  const rows = plan?.rulesByEffectType?.get?.(effect?.type) || [];
  for (const rule of rows) {
    if (effect?.type === "Net.Fetch" && rule?.when?.origin && rule.when.origin !== effect?.args?.origin) {
      continue;
    }
    if ((effect?.type === "Store.Read" || effect?.type === "Store.Write") && rule?.when?.namespace) {
      if (rule.when.namespace !== effect?.args?.namespace) continue;
    }
    if ((effect?.type === "Auth.Token.Resolve" || effect?.type === "Provider.Read") && rule?.when?.provider) {
      if (rule.when.provider !== effect?.args?.provider) continue;
    }
    if ((effect?.type === "Auth.Token.Resolve" || effect?.type === "Provider.Read") && rule?.when?.accountId) {
      if (rule.when.accountId !== effect?.args?.accountId) continue;
    }
    if (effect?.type === "Provider.Read" && rule?.when?.resource) {
      if (rule.when.resource !== effect?.args?.resource) continue;
    }
    if ((effect?.type === "Vault.Read" || effect?.type === "Vault.Write") && rule?.when?.keyPrefix) {
      const key = String(effect?.args?.key || "");
      if (!key.startsWith(String(rule.when.keyPrefix || ""))) continue;
    }
    return rule;
  }
  return null;
}

function fallbackDecision(plan, effect) {
  const networkMode = plan.networkMode;
  const execMode = plan.execMode;
  const allowOrigins = plan.allowOrigins;
  const allowNamespaces = plan.allowNamespaces;
  const allowAuthProviders = plan.allowAuthProviders;
  const allowProviderAccounts = plan.allowProviderAccounts;
  const allowProviderResources = plan.allowProviderResources;
  const allowVaultKeyPrefixes = plan.allowVaultKeyPrefixes;
  const maxWriteBytes = plan.maxWriteBytes;
  const maxVaultWriteBytes = Number.isFinite(plan.maxVaultWriteBytes) ? plan.maxVaultWriteBytes : maxWriteBytes;

  if (execMode === "draft_only") {
    return {
      action: "deny",
      ruleId: "mode.draft_only",
      code: "mode.draft_only",
      suggestedFix: "Switch execution mode to interactive to commit effects.",
      message: `Execution mode is draft_only; cannot commit ${effect.type}.`
    };
  }

  if (effect.type === "Net.Fetch") {
    if (networkMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.network_deny",
        code: "network.deny",
        suggestedFix: "Remove network effects or switch policy network mode.",
        message: "Network is disabled by policy."
      };
    }
    if (networkMode === "allowlist") {
      const origin = effect?.args?.origin;
      if (!origin || !allowOrigins.includes(origin)) {
        return {
          action: "deny",
          ruleId: "mode.network_allowlist",
          code: "network.allowlist",
          suggestedFix: "Add origin to allowlist or remove this fetch.",
          message: `Origin not allowlisted: ${origin || "(missing origin)"}`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Auth.Token.Resolve") {
    if (networkMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.network_deny",
        code: "network.deny",
        suggestedFix: "Enable network mode or remove auth resolution effects.",
        message: "Network is disabled by policy."
      };
    }
    const provider = String(effect?.args?.provider || "");
    if (allowAuthProviders.length && (!provider || !allowAuthProviders.includes(provider))) {
      return {
        action: "deny",
        ruleId: "auth.provider_allowlist",
        code: "auth.provider",
        suggestedFix: "Use an allowlisted auth provider or update policy allowlists.authProviders.",
        message: `Auth provider not allowlisted: ${provider || "(missing provider)"}`
      };
    }
    const accountId = String(effect?.args?.accountId || "");
    if (allowProviderAccounts.length) {
      const key = `${provider}:${accountId}`;
      if (!provider || !accountId || !allowProviderAccounts.includes(key)) {
        return {
          action: "deny",
          ruleId: "provider.account_allowlist",
          code: "provider.account",
          suggestedFix: "Use an allowlisted provider account or update policy allowlists.providerAccounts.",
          message: `Provider account not allowlisted: ${key}`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Provider.Read") {
    if (networkMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.network_deny",
        code: "network.deny",
        suggestedFix: "Enable network mode or remove provider reads.",
        message: "Network is disabled by policy."
      };
    }
    const provider = String(effect?.args?.provider || "");
    if (allowAuthProviders.length && (!provider || !allowAuthProviders.includes(provider))) {
      return {
        action: "deny",
        ruleId: "provider.provider_allowlist",
        code: "provider.provider",
        suggestedFix: "Use an allowlisted provider or update policy allowlists.authProviders.",
        message: `Provider not allowlisted: ${provider || "(missing provider)"}`
      };
    }
    const accountId = String(effect?.args?.accountId || "");
    if (allowProviderAccounts.length) {
      const key = `${provider}:${accountId}`;
      if (!provider || !accountId || !allowProviderAccounts.includes(key)) {
        return {
          action: "deny",
          ruleId: "provider.account_allowlist",
          code: "provider.account",
          suggestedFix: "Use an allowlisted provider account or update policy allowlists.providerAccounts.",
          message: `Provider account not allowlisted: ${key}`
        };
      }
    }
    const resource = String(effect?.args?.resource || "");
    if (allowProviderResources.length) {
      const key = `${provider}:${resource}`;
      if (!provider || !resource || !allowProviderResources.includes(key)) {
        return {
          action: "deny",
          ruleId: "provider.resource_allowlist",
          code: "provider.resource",
          suggestedFix: "Use an allowlisted provider resource or update policy allowlists.providerResources.",
          message: `Provider resource not allowlisted: ${key}`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Store.Read" || effect.type === "Store.Write") {
    const ns = effect?.args?.namespace;
    if (allowNamespaces.length && (!ns || !allowNamespaces.includes(ns))) {
      return {
        action: "deny",
        ruleId: "storage.namespace_allowlist",
        code: "storage.namespace",
        suggestedFix: "Use an allowlisted storage namespace or update policy allowlist.",
        message: `Storage namespace not allowlisted: ${ns || "(missing namespace)"}`
      };
    }
    if (effect.type === "Store.Write" && Number.isFinite(maxWriteBytes)) {
      const bytes = effect?.args?.bytes;
      if (!Number.isFinite(bytes) || bytes > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce write size or increase policy maxWriteBytes.",
          message: `Write exceeds maxWriteBytes (${bytes} > ${maxWriteBytes}).`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Vault.Read" || effect.type === "Vault.Write") {
    const key = String(effect?.args?.key || "");
    if (allowVaultKeyPrefixes.length) {
      const match = allowVaultKeyPrefixes.some((prefix) => key.startsWith(String(prefix || "")));
      if (!match) {
        return {
          action: "deny",
          ruleId: "vault.key_prefix_allowlist",
          code: "vault.key_prefix",
          suggestedFix: "Use an allowlisted vault key prefix or update policy allowlists.vaultKeyPrefixes.",
          message: `Vault key not allowlisted: ${key || "(missing key)"}`
        };
      }
    }
    if (effect.type === "Vault.Write" && Number.isFinite(maxVaultWriteBytes)) {
      const bytes = effect?.args?.bytes;
      if (!Number.isFinite(bytes) || bytes > maxVaultWriteBytes) {
        return {
          action: "deny",
          ruleId: "vault.max_write_bytes",
          code: "vault.max_write_bytes",
          suggestedFix: "Reduce vault write size or increase policy limits.maxVaultWriteBytes.",
          message: `Vault write exceeds maxVaultWriteBytes (${bytes} > ${maxVaultWriteBytes}).`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Pack.Build") {
    const outs = effect?.args?.outputs;
    const writes = [];
    if (outs?.manifest) writes.push({ kind: "manifest", ...outs.manifest });
    if (outs?.export) writes.push({ kind: "export", ...outs.export });

    const budget = effect?.args?.budget;
    if (!budget || typeof budget !== "object" || !Number.isFinite(budget.totalMaxBytes)) {
      return {
        action: "deny",
        ruleId: "pack.build.missing_budget",
        code: "pack.budget_missing",
        suggestedFix: "Provide Pack.Build args.budget.totalMaxBytes to bound implicit blob writes.",
        message: "Pack.Build requires an explicit totalMaxBytes budget."
      };
    }

    if (Number.isFinite(maxWriteBytes)) {
      const total = budget.totalMaxBytes;
      if (Number.isFinite(total) && total > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce pack budget or increase policy maxWriteBytes.",
          message: `Pack.Build totalMaxBytes exceeds maxWriteBytes (${total} > ${maxWriteBytes}).`
        };
      }
      const per = budget.perItemMaxBytes;
      if (Number.isFinite(per) && per > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce per-item budget or increase policy maxWriteBytes.",
          message: `Pack.Build perItemMaxBytes exceeds maxWriteBytes (${per} > ${maxWriteBytes}).`
        };
      }
    }

    for (const write of writes) {
      const ns = write?.namespace;
      if (allowNamespaces.length && (!ns || !allowNamespaces.includes(ns))) {
        return {
          action: "deny",
          ruleId: "storage.namespace_allowlist",
          code: "storage.namespace",
          suggestedFix: "Use an allowlisted storage namespace or update policy allowlist.",
          message: `Storage namespace not allowlisted: ${ns || "(missing namespace)"}`
        };
      }
      if (Number.isFinite(maxWriteBytes)) {
        const bytes = write?.maxBytes;
        if (!Number.isFinite(bytes) || bytes > maxWriteBytes) {
          return {
            action: "deny",
            ruleId: "storage.max_write_bytes",
            code: "storage.max_write_bytes",
            suggestedFix: "Reduce pack export size or increase policy maxWriteBytes.",
            message: `Pack.Build planned write exceeds maxWriteBytes (${bytes} > ${maxWriteBytes}).`
          };
        }
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Pack.Import") {
    const outs = effect?.args?.outputs;
    const write = outs?.manifest;
    if (!write) {
      return {
        action: "deny",
        ruleId: "pack.import.missing_outputs",
        code: "pack.import.outputs",
        message: "Pack.Import missing outputs.manifest."
      };
    }

    const budget = effect?.args?.budget;
    if (!budget || typeof budget !== "object" || !Number.isFinite(budget.totalMaxBytes)) {
      return {
        action: "deny",
        ruleId: "pack.import.missing_budget",
        code: "pack.budget_missing",
        suggestedFix: "Provide Pack.Import args.budget.totalMaxBytes to bound blob installs.",
        message: "Pack.Import requires an explicit totalMaxBytes budget."
      };
    }

    const ns = write?.namespace;
    if (allowNamespaces.length && (!ns || !allowNamespaces.includes(ns))) {
      return {
        action: "deny",
        ruleId: "storage.namespace_allowlist",
        code: "storage.namespace",
        suggestedFix: "Use an allowlisted storage namespace or update policy allowlist.",
        message: `Storage namespace not allowlisted: ${ns || "(missing namespace)"}`
      };
    }
    if (Number.isFinite(maxWriteBytes)) {
      const bytes = write?.maxBytes;
      if (!Number.isFinite(bytes) || bytes > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce manifest maxBytes or increase policy maxWriteBytes.",
          message: `Pack.Import planned write exceeds maxWriteBytes (${bytes} > ${maxWriteBytes}).`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Compute.Run") {
    const planWrites = Array.isArray(effect?.args?.plan?.writes) ? effect.args.plan.writes : [];
    const planBudget = effect?.args?.plan?.budget;
    if (Number.isFinite(maxWriteBytes) && planBudget && typeof planBudget === "object") {
      const total = planBudget.totalMaxBytes;
      if (Number.isFinite(total) && total > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce compute budget or increase policy maxWriteBytes.",
          message: `Compute.Run totalMaxBytes exceeds maxWriteBytes (${total} > ${maxWriteBytes}).`
        };
      }
      const per = planBudget.perItemMaxBytes;
      if (Number.isFinite(per) && per > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce per-item budget or increase policy maxWriteBytes.",
          message: `Compute.Run perItemMaxBytes exceeds maxWriteBytes (${per} > ${maxWriteBytes}).`
        };
      }
    }

    for (const write of planWrites) {
      const ns = write?.namespace;
      if (allowNamespaces.length && (!ns || !allowNamespaces.includes(ns))) {
        return {
          action: "deny",
          ruleId: "storage.namespace_allowlist",
          code: "storage.namespace",
          suggestedFix: "Use an allowlisted storage namespace or update policy allowlist.",
          message: `Storage namespace not allowlisted: ${ns || "(missing namespace)"}`
        };
      }
      if (Number.isFinite(maxWriteBytes)) {
        const bytes = write?.maxBytes;
        if (!Number.isFinite(bytes) || bytes > maxWriteBytes) {
          return {
            action: "deny",
            ruleId: "storage.max_write_bytes",
            code: "storage.max_write_bytes",
            suggestedFix: "Reduce planned write size or increase policy maxWriteBytes.",
            message: `Compute.Run planned write exceeds maxWriteBytes (${bytes} > ${maxWriteBytes}).`
          };
        }
      }
    }
    return { action: "allow" };
  }

  return { action: "allow" };
}

export function decideEffectCompiled(plan, effect) {
  const matched = matchCompiledRule(plan, effect);
  const fallback = fallbackDecision(plan, effect);
  const action = matched?.action || fallback.action;
  const ruleId = matched?.ruleId || fallback.ruleId || "policy_fallback";
  const code = matched?.code || fallback.code;
  const suggestedFix = matched?.suggestedFix || fallback.suggestedFix;
  const message = fallback.message || `${effect.type} denied by policy`;

  if (action === "allow") return { action: "allow" };
  return {
    action,
    violation: {
      code: code || `${effect.type}.denied`,
      message,
      suggestedFix,
      effectId: effect.effectId,
      ruleId,
      details: {
        ...(effect.type ? { type: effect.type } : {}),
        ...(effect?.args?.origin ? { origin: effect.args.origin } : {}),
        ...(effect?.args?.namespace ? { namespace: effect.args.namespace } : {}),
        ...(effect?.args?.provider ? { provider: effect.args.provider } : {}),
        ...(effect?.args?.accountId ? { accountId: effect.args.accountId } : {}),
        ...(effect?.args?.resource ? { resource: effect.args.resource } : {}),
        ...(effect?.args?.key ? { key: effect.args.key } : {})
      }
    }
  };
}

export function checkCompiled(policy, eg, _cg = null, { nowIso = null } = {}) {
  const policyHash = sha256HexJSON(policy);
  const effectGraphHash = sha256HexJSON(eg);
  const createdAt = nowIso || new Date().toISOString();
  const plan = compilePolicyPlan(policy);

  const violations = [];
  const warnings = [];
  for (const effect of eg.effects || []) {
    const decision = decideEffectCompiled(plan, effect);
    if (decision.action === "deny") violations.push(decision.violation);
    else if (decision.action === "warn") warnings.push(decision.violation);
  }

  if (violations.length) {
    const trace = {
      traceId: `trc_${effectGraphHash.slice(0, 12)}`,
      createdAt,
      status: "reject",
      summary: violations[0]?.message || "Rejected by policy",
      violations,
      policy: { policyId: policy.policyId, policyHash },
      checker: { checkerId: CHECKER_ID, checkerVersion: CHECKER_VERSION }
    };
    return { kind: "reject", trace };
  }

  const properties = [
    { propertyId: PROPERTY_IDS.NETWORK_POLICY, status: "pass", details: "Network effects satisfy policy." },
    { propertyId: PROPERTY_IDS.STORAGE_POLICY, status: "pass", details: "Storage effects satisfy policy." },
    { propertyId: PROPERTY_IDS.EXECUTION_MODE, status: "pass", details: "Execution mode constraints satisfied." }
  ];

  const receipt = {
    receiptId: `rcpt_${effectGraphHash.slice(0, 12)}`,
    createdAt,
    status: warnings.length ? "accept_with_warnings" : "accept",
    checker: {
      checkerId: CHECKER_ID,
      checkerVersion: CHECKER_VERSION,
      implementation: "js"
    },
    policy: { policyId: policy.policyId, version: policy.version, policyHash },
    inputs: { effectGraphHash },
    properties
  };
  if (warnings.length) {
    receipt.warnings = warnings.map((v) => ({
      propertyId: v.code || "warn",
      status: "unverified",
      details: v.message
    }));
  }
  return { kind: "accept", receipt };
}
