import { sha256HexJSON } from "../../util/hash.js";
import { PROPERTY_IDS } from "../../policy/property-ids.js";

const CHECKER_ID = "dream.checker.v0";
const CHECKER_VERSION = "0.0.0";

export function check(policy, eg, _cg = null, { nowIso = null } = {}) {
  const policyHash = sha256HexJSON(policy);
  const effectGraphHash = sha256HexJSON(eg);
  const createdAt = nowIso || new Date().toISOString();

  const violations = [];
  const warnings = [];

  const declaredEffectIds = new Set((eg.effects || []).map((e) => e.effectId));
  for (const effect of eg.effects || []) {
    const decision = decideEffect(policy, effect, { declaredEffectIds });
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
    checker: { checkerId: CHECKER_ID, checkerVersion: CHECKER_VERSION, implementation: "js" },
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

// Find ${ref} placeholders in a urlTemplate. Returns the unique set of refs.
function extractTemplateRefs(template) {
  const refs = new Set();
  const re = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
  let m;
  while ((m = re.exec(template)) !== null) refs.add(m[1]);
  return refs;
}

// Net.Fetch urlTemplate validation. Returns null when valid; otherwise a
// violation envelope ready to be embedded in a deny decision.
function validateUrlTemplate(effect, declaredEffectIds) {
  const args = effect?.args || {};
  const tpl = typeof args.urlTemplate === "string" ? args.urlTemplate : null;
  if (!tpl) return null;
  const origin = String(args.origin || "");
  if (!origin) {
    return { code: "network.template.no_origin", message: "Net.Fetch urlTemplate requires args.origin." };
  }
  if (!tpl.startsWith(origin)) {
    return {
      code: "network.template.host_not_literal",
      message: `Net.Fetch urlTemplate must start with the literal origin '${origin}'; host substitution is not permitted.`
    };
  }
  // Reject any ${...} placeholder appearing inside the host prefix region.
  const afterOrigin = tpl.slice(origin.length);
  const firstPlaceholder = tpl.indexOf("${");
  if (firstPlaceholder >= 0 && firstPlaceholder < origin.length) {
    return {
      code: "network.template.host_not_literal",
      message: "Net.Fetch urlTemplate must not contain ${} placeholders inside the host portion."
    };
  }
  if (afterOrigin && !afterOrigin.startsWith("/") && !afterOrigin.startsWith("?")) {
    return {
      code: "network.template.host_not_literal",
      message: "Net.Fetch urlTemplate must continue with '/' or '?' after the origin (no host suffix templating)."
    };
  }
  const bindings = Array.isArray(args.urlTemplateBindings) ? args.urlTemplateBindings : [];
  const refs = extractTemplateRefs(tpl);
  const bindingByRef = new Map();
  for (const b of bindings) {
    if (!b || typeof b !== "object") continue;
    bindingByRef.set(String(b.ref || ""), b);
  }
  for (const ref of refs) {
    const b = bindingByRef.get(ref);
    if (!b) {
      return {
        code: "network.template.unbound_ref",
        message: `Net.Fetch urlTemplate references \${${ref}} but no binding was declared.`
      };
    }
    if (!declaredEffectIds || !declaredEffectIds.has(String(b.sourceEffectId))) {
      return {
        code: "network.template.binding_unknown_source",
        message: `Net.Fetch urlTemplateBinding for \${${ref}} sourceEffectId '${b.sourceEffectId}' not in effect graph.`
      };
    }
  }
  for (const b of bindings) {
    if (!refs.has(String(b.ref || ""))) {
      return {
        code: "network.template.binding_unused",
        message: `Net.Fetch urlTemplateBinding ref '${b.ref}' has no matching \${${b.ref}} placeholder.`
      };
    }
  }
  return null;
}

function decideEffect(policy, effect, { declaredEffectIds } = {}) {
  if (effect.type === "Net.Fetch") {
    const tplViolation = validateUrlTemplate(effect, declaredEffectIds);
    if (tplViolation) {
      return {
        action: "deny",
        violation: {
          code: tplViolation.code,
          message: tplViolation.message,
          suggestedFix: "Fix Net.Fetch urlTemplate / urlTemplateBindings or use a literal args.url.",
          effectId: effect.effectId,
          ruleId: tplViolation.code,
          details: { type: effect.type, origin: effect?.args?.origin || null }
        }
      };
    }
  }
  const matched = matchRule(policy, effect);
  const fallback = fallbackDecision(policy, effect);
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

function matchRule(policy, effect) {
  const rules = policy?.rules || [];
  for (const r of rules) {
    if (r?.when?.effectType !== effect.type) continue;
    if (effect.type === "Net.Fetch" && r.when.origin && r.when.origin !== effect?.args?.origin) continue;
    if ((effect.type === "Store.Read" || effect.type === "Store.Write") && r.when.namespace) {
      if (r.when.namespace !== effect?.args?.namespace) continue;
    }
    if ((effect.type === "Auth.Token.Resolve" || effect.type === "Provider.Read") && r.when.provider) {
      if (r.when.provider !== effect?.args?.provider) continue;
    }
    if ((effect.type === "Auth.Token.Resolve" || effect.type === "Provider.Read") && r.when.accountId) {
      if (r.when.accountId !== effect?.args?.accountId) continue;
    }
    if (effect.type === "Provider.Read" && r.when.resource) {
      if (r.when.resource !== effect?.args?.resource) continue;
    }
    if ((effect.type === "Vault.Read" || effect.type === "Vault.Write") && r.when.keyPrefix) {
      const key = String(effect?.args?.key || "");
      if (!key.startsWith(String(r.when.keyPrefix || ""))) continue;
    }
    if (effect.type === "Handoff.Typed" && r.when.contentTypeId) {
      if (r.when.contentTypeId !== effect?.args?.contentTypeId) continue;
    }
    return r;
  }
  return null;
}

function fallbackDecision(policy, effect) {
  // Modes are global defaults; rules override.
  const networkMode = policy?.modes?.network || "deny";
  const execMode = policy?.modes?.execution || "draft_only";
  const captureMode = policy?.modes?.capture || "deny";
  const locationMode = policy?.modes?.location || "deny";
  const fileMode = policy?.modes?.file || "deny";
  const fileSaveMode = policy?.modes?.fileSave || "deny";
  const clipboardMode = policy?.modes?.clipboard || "deny";
  const shareMode = policy?.modes?.share || "deny";
  const streamMode = policy?.modes?.stream || "deny";
  const notifyMode = policy?.modes?.notify || "deny";
  const sensorMode = policy?.modes?.sensor || "deny";
  const deviceMode = policy?.modes?.device || "deny";
  const outputMode = policy?.modes?.output || "deny";
  const authMode = policy?.modes?.auth || "deny";
  const backgroundMode = policy?.modes?.background || "deny";
  const introspectMode = policy?.modes?.introspect || "deny";
  const computeMode = policy?.modes?.compute || "allow";
  const allowOrigins = policy?.allowlists?.origins || [];
  const allowNamespaces = policy?.allowlists?.storageNamespaces || [];
  const allowAuthProviders = policy?.allowlists?.authProviders || [];
  const allowProviderAccounts = policy?.allowlists?.providerAccounts || [];
  const allowProviderResources = policy?.allowlists?.providerResources || [];
  const allowVaultKeyPrefixes = policy?.allowlists?.vaultKeyPrefixes || [];
  const allowCaptureKinds = policy?.allowlists?.captureKinds || [];
  const allowFileMimes = policy?.allowlists?.fileMimes || [];
  const maxWriteBytes = policy?.limits?.maxWriteBytes ?? null;
  const maxVaultWriteBytes = policy?.limits?.maxVaultWriteBytes ?? maxWriteBytes;
  const maxCaptureBytes = policy?.limits?.maxCaptureBytes ?? null;
  const maxFileBytes = policy?.limits?.maxFileBytes ?? null;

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
    // Pack.Build is a "planned write" effect: the EG args must enumerate destinations
    // (namespace/key) and a maxBytes budget for each artifact written.
    const outs = effect?.args?.outputs;
    const writes = [];
    if (outs?.manifest) writes.push({ kind: "manifest", ...outs.manifest });
    if (outs?.export) writes.push({ kind: "export", ...outs.export });

    // Optional pack-level budget (progressive packing); enforce against policy maxWriteBytes.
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
    if (Number.isFinite(maxWriteBytes) && budget && typeof budget === "object") {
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

    for (const w of writes) {
      const ns = w?.namespace;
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
        const b = w?.maxBytes;
        if (!Number.isFinite(b) || b > maxWriteBytes) {
          return {
            action: "deny",
            ruleId: "storage.max_write_bytes",
            code: "storage.max_write_bytes",
            suggestedFix: "Reduce pack export size or increase policy maxWriteBytes.",
            message: `Pack.Build planned write exceeds maxWriteBytes (${b} > ${maxWriteBytes}).`
          };
        }
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Pack.Import") {
    const outs = effect?.args?.outputs;
    const w = outs?.manifest;
    if (!w) return { action: "deny", ruleId: "pack.import.missing_outputs", code: "pack.import.outputs", message: "Pack.Import missing outputs.manifest." };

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

    const ns = w?.namespace;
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
      const b = w?.maxBytes;
      if (!Number.isFinite(b) || b > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce manifest maxBytes or increase policy maxWriteBytes.",
          message: `Pack.Import planned write exceeds maxWriteBytes (${b} > ${maxWriteBytes}).`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Compute.Run") {
    // Compute.Run is generic; the policy boundary checks only the explicit plan.
    const plan = effect?.args?.plan;
    const writes = Array.isArray(plan?.writes) ? plan.writes : [];

    if (Number.isFinite(maxWriteBytes) && plan?.budget && typeof plan.budget === "object") {
      const total = plan.budget.totalMaxBytes;
      if (Number.isFinite(total) && total > maxWriteBytes) {
        return {
          action: "deny",
          ruleId: "storage.max_write_bytes",
          code: "storage.max_write_bytes",
          suggestedFix: "Reduce compute budget or increase policy maxWriteBytes.",
          message: `Compute.Run totalMaxBytes exceeds maxWriteBytes (${total} > ${maxWriteBytes}).`
        };
      }
      const per = plan.budget.perItemMaxBytes;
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

    for (const w of writes) {
      const ns = w?.namespace;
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
        const b = w?.maxBytes;
        if (!Number.isFinite(b) || b > maxWriteBytes) {
          return {
            action: "deny",
            ruleId: "storage.max_write_bytes",
            code: "storage.max_write_bytes",
            suggestedFix: "Reduce planned write size or increase policy maxWriteBytes.",
            message: `Compute.Run planned write exceeds maxWriteBytes (${b} > ${maxWriteBytes}).`
          };
        }
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Capture.Photo" || effect.type === "Capture.Audio") {
    if (captureMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.capture_deny",
        code: "capture.deny",
        suggestedFix: "Set policy.modes.capture to 'prompt' or 'allow' to enable device capture.",
        message: "Capture (camera/microphone) is disabled by policy."
      };
    }
    const kind = effect.type === "Capture.Photo" ? "photo" : "audio";
    if (allowCaptureKinds.length && !allowCaptureKinds.includes(kind)) {
      return {
        action: "deny",
        ruleId: "capture.kind_allowlist",
        code: "capture.kind",
        suggestedFix: `Add "${kind}" to policy allowlists.captureKinds or remove this capture.`,
        message: `Capture kind not allowlisted: ${kind}`
      };
    }
    const requested = Number(effect?.args?.maxBytes);
    if (Number.isFinite(maxCaptureBytes) && Number.isFinite(requested) && requested > maxCaptureBytes) {
      return {
        action: "deny",
        ruleId: "capture.max_bytes",
        code: "capture.max_bytes",
        suggestedFix: "Reduce args.maxBytes or raise policy.limits.maxCaptureBytes.",
        message: `Capture maxBytes exceeds policy (${requested} > ${maxCaptureBytes}).`
      };
    }
    return { action: "allow" };
  }

  if (effect.type === "File.Pick") {
    if (fileMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.file_deny",
        code: "file.deny",
        suggestedFix: "Set policy.modes.file to 'prompt' or 'allow' to enable local file selection.",
        message: "Local file selection is disabled by policy."
      };
    }
    const accepts = Array.isArray(effect?.args?.accept) ? effect.args.accept : [];
    if (allowFileMimes.length && accepts.length) {
      const all = accepts.every((m) => allowFileMimes.includes(String(m)));
      if (!all) {
        return {
          action: "deny",
          ruleId: "file.mime_allowlist",
          code: "file.mime",
          suggestedFix: "Restrict args.accept to allowlisted MIME types or update policy allowlists.fileMimes.",
          message: `File.Pick accept set contains non-allowlisted MIME: ${accepts.filter((m) => !allowFileMimes.includes(String(m))).join(", ")}`
        };
      }
    }
    const requestedTotal = Number(effect?.args?.totalMaxBytes);
    if (Number.isFinite(maxFileBytes) && Number.isFinite(requestedTotal) && requestedTotal > maxFileBytes) {
      return {
        action: "deny",
        ruleId: "file.max_bytes",
        code: "file.max_bytes",
        suggestedFix: "Reduce args.totalMaxBytes or raise policy.limits.maxFileBytes.",
        message: `File.Pick totalMaxBytes exceeds policy (${requestedTotal} > ${maxFileBytes}).`
      };
    }
    return { action: "allow" };
  }

  if (effect.type === "Location.Now") {
    if (locationMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.location_deny",
        code: "location.deny",
        suggestedFix: "Set policy.modes.location to 'prompt' or 'allow' to enable geolocation.",
        message: "Geolocation is disabled by policy."
      };
    }
    const precision = String(effect?.args?.precision || "");
    const allowedPrecision = String(policy?.limits?.locationPrecisionFloor || "coarse");
    if (allowedPrecision === "coarse" && precision === "fine") {
      return {
        action: "deny",
        ruleId: "location.precision_floor",
        code: "location.precision",
        suggestedFix: "Use precision='coarse' or raise policy.limits.locationPrecisionFloor to 'fine'.",
        message: "Fine-precision geolocation not permitted under current policy."
      };
    }
    return { action: "allow" };
  }

  if (effect.type === "File.Save") {
    if (fileSaveMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.file_save_deny",
        code: "file_save.deny",
        suggestedFix: "Set policy.modes.fileSave to 'prompt' or 'allow' to enable saving files to user-chosen locations.",
        message: "Saving local files is disabled by policy."
      };
    }
    const allowSaveMimes = Array.isArray(policy?.allowlists?.fileSaveMimes) ? policy.allowlists.fileSaveMimes : [];
    const reqMime = String(effect?.args?.mime || "");
    if (allowSaveMimes.length && reqMime && !allowSaveMimes.includes(reqMime)) {
      return {
        action: "deny",
        ruleId: "file_save.mime_allowlist",
        code: "file_save.mime",
        suggestedFix: "Restrict args.mime to allowlisted MIME types or update policy allowlists.fileSaveMimes.",
        message: `File.Save mime not allowlisted: ${reqMime}`
      };
    }
    const reqBytes = Number(effect?.args?.bytes);
    const maxFileSaveBytes = Number(policy?.limits?.maxFileSaveBytes);
    if (Number.isFinite(maxFileSaveBytes) && Number.isFinite(reqBytes) && reqBytes > maxFileSaveBytes) {
      return {
        action: "deny",
        ruleId: "file_save.max_bytes",
        code: "file_save.max_bytes",
        suggestedFix: "Reduce args.bytes or raise policy.limits.maxFileSaveBytes.",
        message: `File.Save bytes exceeds policy (${reqBytes} > ${maxFileSaveBytes}).`
      };
    }
    return { action: "allow" };
  }

  if (effect.type === "Clipboard.Read" || effect.type === "Clipboard.Write") {
    if (clipboardMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.clipboard_deny",
        code: "clipboard.deny",
        suggestedFix: "Set policy.modes.clipboard to 'prompt' or 'allow' to enable clipboard access.",
        message: "Clipboard access is disabled by policy."
      };
    }
    const allowFormats = Array.isArray(policy?.allowlists?.clipboardFormats) ? policy.allowlists.clipboardFormats : [];
    const fmt = String(effect?.args?.format || "");
    if (fmt && allowFormats.length && !allowFormats.includes(fmt)) {
      return {
        action: "deny",
        ruleId: "clipboard.format_allowlist",
        code: "clipboard.format",
        suggestedFix: "Restrict args.format to allowlisted formats or update policy allowlists.clipboardFormats.",
        message: `Clipboard format not allowlisted: ${fmt}`
      };
    }
    if (effect.type === "Clipboard.Read") {
      const requested = Number(effect?.args?.maxReadBytes);
      const maxClipboardBytes = Number(policy?.limits?.maxClipboardReadBytes);
      if (Number.isFinite(maxClipboardBytes) && Number.isFinite(requested) && requested > maxClipboardBytes) {
        return {
          action: "deny",
          ruleId: "clipboard.max_read_bytes",
          code: "clipboard.max_read_bytes",
          suggestedFix: "Reduce args.maxReadBytes or raise policy.limits.maxClipboardReadBytes.",
          message: `Clipboard.Read maxReadBytes exceeds policy (${requested} > ${maxClipboardBytes}).`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Share.System") {
    if (shareMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.share_deny",
        code: "share.deny",
        suggestedFix: "Set policy.modes.share to 'prompt' or 'allow' to enable the native share sheet.",
        message: "Native share is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  if (effect.type === "Stream.Open") {
    if (streamMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.stream_deny",
        code: "stream.deny",
        suggestedFix: "Set policy.modes.stream to 'allowlist' or 'allow' to enable WebSocket streams.",
        message: "Long-lived streams are disabled by policy."
      };
    }
    const url = String(effect?.args?.url || "");
    let host = "";
    try { host = new URL(url).host; } catch { host = ""; }
    const allowOrigins = Array.isArray(policy?.allowlists?.streamOrigins) ? policy.allowlists.streamOrigins : [];
    if (streamMode === "allowlist") {
      if (!allowOrigins.length) {
        return {
          action: "deny",
          ruleId: "stream.allowlist_required",
          code: "stream.allowlist",
          suggestedFix: "Populate policy.allowlists.streamOrigins or set policy.modes.stream to 'allow'.",
          message: "Stream.Open requires policy.allowlists.streamOrigins under allowlist mode."
        };
      }
      const matched = host && allowOrigins.some((o) => String(o) === host);
      if (!matched) {
        return {
          action: "deny",
          ruleId: "stream.origin_allowlist",
          code: "stream.origin",
          suggestedFix: "Add the stream host to policy.allowlists.streamOrigins or use mode='allow'.",
          message: `Stream.Open host not allowlisted: ${host || "(empty)"}.`
        };
      }
    }
    return { action: "allow" };
  }

  if (effect.type === "Notify.System") {
    if (notifyMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.notify_deny",
        code: "notify.deny",
        suggestedFix: "Set policy.modes.notify to 'prompt' or 'allow' to enable OS notifications.",
        message: "OS notifications are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Generic Sensor APIs ────────────────────────────────────────────
  if (
    effect.type === "Sensor.Motion" ||
    effect.type === "Sensor.Orientation" ||
    effect.type === "Sensor.Magnetometer" ||
    effect.type === "Sensor.Light" ||
    effect.type === "Sensor.Battery" ||
    effect.type === "Sensor.Network" ||
    effect.type === "Sensor.Idle"
  ) {
    if (sensorMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.sensor_deny",
        code: "sensor.deny",
        suggestedFix: "Set policy.modes.sensor to 'prompt' or 'allow' to enable Generic Sensor APIs.",
        message: "Generic Sensor access is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Hardware I/O ───────────────────────────────────────────────────
  if (
    effect.type === "Bluetooth.Connect" ||
    effect.type === "Bluetooth.Read" ||
    effect.type === "Bluetooth.Write" ||
    effect.type === "NFC.Read" ||
    effect.type === "NFC.Write" ||
    effect.type === "USB.Open" ||
    effect.type === "Serial.Open" ||
    effect.type === "HID.Open" ||
    effect.type === "MIDI.Open"
  ) {
    if (deviceMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.device_deny",
        code: "device.deny",
        suggestedFix: "Set policy.modes.device to 'prompt' or 'allow' to enable hardware I/O.",
        message: "Hardware I/O is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Richer media capture (one-shot) ────────────────────────────────
  if (effect.type === "Capture.Screen" || effect.type === "Capture.Video" || effect.type === "Capture.LiveFrames" || effect.type === "Capture.SpeechRecognize" || effect.type === "Capture.Continuous") {
    if (captureMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.capture_deny",
        code: "capture.deny",
        suggestedFix: "Set policy.modes.capture to 'prompt' or 'allow' to enable richer media capture.",
        message: "Richer media capture is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Codec / accelerated compute / off-thread compute ───────────────
  if (
    effect.type === "Codec.Encode" || effect.type === "Codec.Decode" ||
    effect.type === "GPU.Run" || effect.type === "GL.Run" || effect.type === "WASM.Run" ||
    effect.type === "NN.Run" || effect.type === "XR.Frame" || effect.type === "OffscreenRender"
  ) {
    if (computeMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.compute_deny",
        code: "compute.deny",
        suggestedFix: "Set policy.modes.compute to 'prompt' or 'allow' to enable accelerated compute.",
        message: "Accelerated/off-thread compute is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Output (TTS, badge, vibrate, wake, fullscreen, PiP, orientation) ──
  if (
    effect.type === "Speech.Speak" || effect.type === "Notify.Badge" || effect.type === "Vibrate.Pulse" ||
    effect.type === "Display.Wake" || effect.type === "Display.Fullscreen" ||
    effect.type === "Display.PictureInPicture" || effect.type === "Display.Orientation"
  ) {
    if (outputMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.output_deny",
        code: "output.deny",
        suggestedFix: "Set policy.modes.output to 'prompt' or 'allow' to enable output effects.",
        message: "Output effect (speech / badge / vibrate / display) is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Filesystem extras ──────────────────────────────────────────────
  if (
    effect.type === "Directory.Pick" || effect.type === "Directory.Watch" ||
    effect.type === "File.DragDrop" || effect.type === "File.Handle"
  ) {
    if (fileMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.file_deny",
        code: "file.deny",
        suggestedFix: "Set policy.modes.file to 'prompt' or 'allow' to enable filesystem effects.",
        message: "Filesystem extras (directory/drag-drop/handle) are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Auth/identity ──────────────────────────────────────────────────
  if (
    effect.type === "Auth.Passkey" || effect.type === "Auth.Credential" || effect.type === "Auth.Federated" ||
    effect.type === "Pay.Request" || effect.type === "Contact.Pick"
  ) {
    if (authMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.auth_deny",
        code: "auth.deny",
        suggestedFix: "Set policy.modes.auth to 'prompt' or 'allow' to enable identity/payment effects.",
        message: "Auth/identity/payment effects are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Background / sync / push / storage ─────────────────────────────
  if (
    effect.type === "Sync.Background" || effect.type === "Sync.Periodic" || effect.type === "Push.Subscribe" ||
    effect.type === "Storage.Persist" || effect.type === "Storage.IndexedDB" || effect.type === "Storage.Cache"
  ) {
    if (backgroundMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.background_deny",
        code: "background.deny",
        suggestedFix: "Set policy.modes.background to 'prompt' or 'allow' to enable background sync/push/storage.",
        message: "Background effects are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Sharing remainder ──────────────────────────────────────────────
  if (effect.type === "Share.Target" || effect.type === "Protocol.Register" || effect.type === "Launch.Handle") {
    if (shareMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.share_deny",
        code: "share.deny",
        suggestedFix: "Set policy.modes.share to 'prompt' or 'allow' to enable share-target/protocol/launch handlers.",
        message: "Share-target / protocol / launch handlers are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Permission / visibility introspection ──────────────────────────
  if (effect.type === "Permission.Query" || effect.type === "Visibility.Watch" || effect.type === "Focus.Watch") {
    if (introspectMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.introspect_deny",
        code: "introspect.deny",
        suggestedFix: "Set policy.modes.introspect to 'prompt' or 'allow' to enable permission/visibility introspection.",
        message: "Permission/visibility introspection is disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // ── Streaming remainder (Stream.Subscribe / Stream.Peer / Stream.Broadcast / Stream.Background) ──
  if (
    effect.type === "Stream.Subscribe" || effect.type === "Stream.Peer" ||
    effect.type === "Stream.Broadcast" || effect.type === "Stream.Background"
  ) {
    if (streamMode === "deny") {
      return {
        action: "deny",
        ruleId: "mode.stream_deny",
        code: "stream.deny",
        suggestedFix: "Set policy.modes.stream to 'allowlist' or 'allow' to enable streaming effects.",
        message: "Streaming effects are disabled by policy."
      };
    }
    return { action: "allow" };
  }

  // Phase 4: typed handoff. Default-deny when policy declares an
  // allowlist of contentTypeIds and the effect's contentTypeId isn't on it,
  // otherwise allow. Rules with `when.effectType === "Handoff.Typed"` and
  // `when.contentTypeId` may match specific transfers.
  if (effect.type === "Handoff.Typed") {
    const contentTypeId = String(effect?.args?.contentTypeId || "");
    const allowList = policy?.allowlists?.handoffContentTypes || null;
    if (Array.isArray(allowList) && allowList.length > 0) {
      if (!contentTypeId || !allowList.includes(contentTypeId)) {
        return {
          action: "deny",
          ruleId: "handoff.content_type_allowlist",
          code: "handoff.content_type",
          suggestedFix: "Add contentTypeId to policy allowlists.handoffContentTypes or remove this handoff.",
          message: `Handoff.Typed contentTypeId not allowlisted: ${contentTypeId || "(missing)"}`
        };
      }
    }
    return { action: "allow" };
  }

  // UI.Patch, Share.Handoff, Notify: allowed by default in interactive mode.
  return { action: "allow" };
}
