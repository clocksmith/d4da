// Static candidate prefiltering (catalog-level).
//
// Goal: remove "definitely impossible" candidates before model scoring/refinement.
// This is conservative by design: it uses manifest-level effect envelopes and
// policy modes, not effect arguments. Exact enforcement remains compile->check.

export function isEffectTypeSupportedInEnv(effectType, envCaps) {
  if (!envCaps || typeof envCaps !== "object") return true;
  const supported = envCaps.supportedEffectTypes;
  if (!supported) return true;
  if (supported instanceof Set) return supported.has(effectType);
  if (Array.isArray(supported)) return supported.includes(effectType);
  return true;
}

export function admissibleManifestByPolicyModes(manifest, policy) {
  const env = Array.isArray(manifest?.effects?.envelope) ? manifest.effects.envelope : [];
  const networkMode = policy?.modes?.network || "deny";
  const execMode = policy?.modes?.execution || "draft_only";

  // Conservative: in draft_only, exclude any component that may request any effects.
  // (Pure UI components have an empty envelope and remain admissible.)
  if (execMode === "draft_only" && env.length > 0) return false;

  if (networkMode === "deny") {
    if (env.includes("Net.Fetch")) return false;
    if (env.includes("Auth.Token.Resolve")) return false;
    if (env.includes("Provider.Read")) return false;
  }

  return true;
}

export function admissibleManifestByEnvCaps(manifest, envCaps) {
  const env = Array.isArray(manifest?.effects?.envelope) ? manifest.effects.envelope : [];
  for (const t of env) {
    if (!isEffectTypeSupportedInEnv(t, envCaps)) return false;
  }
  return true;
}

export function explainTemplateAdmissibility({
  template,
  manifests,
  policy,
  envCaps
} = {}) {
  if (!template?.cg || !Array.isArray(template.cg.nodes)) return { ok: false, reason: "template.missing_cg" };
  for (const node of template.cg.nodes) {
    const componentId = String(node?.componentId || "");
    const version = String(node?.componentVersion || "");
    const key = `${componentId}@${version}`;
    const manifest = manifests?.get?.(key) || null;
    if (!manifest) return { ok: false, reason: "catalog.missing_manifest", details: { key } };
    if (!admissibleManifestByPolicyModes(manifest, policy)) {
      return { ok: false, reason: "policy.modes", details: { key, envelope: manifest?.effects?.envelope || [] } };
    }
    if (!admissibleManifestByEnvCaps(manifest, envCaps)) {
      return { ok: false, reason: "env.unsupported_effect", details: { key, envelope: manifest?.effects?.envelope || [] } };
    }
  }
  return { ok: true };
}
