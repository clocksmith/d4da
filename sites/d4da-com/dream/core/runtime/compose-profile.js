import { isObj } from "../util/helpers.js";
import { manifestAllowsEffect } from "../catalog/catalog.js";
import { buildSubstitutionContext, substituteArgs } from "./compose-profile-substitution.js";

function componentNamespace(componentId) {
  const id = String(componentId || "");
  const i = id.indexOf(".");
  return i >= 0 ? id.slice(0, i) : id;
}

function manifestTagsLower(manifest) {
  return (Array.isArray(manifest?.tags) ? manifest.tags : []).map((t) => String(t || "").toLowerCase());
}

function resolveManifestByComponentId(componentRegistry, componentId) {
  const manifestsByKey = componentRegistry?.manifestsByKey;
  const prefix = `${String(componentId || "")}@`;
  const isMapLike = !!manifestsByKey
    && typeof manifestsByKey.get === "function"
    && typeof manifestsByKey.keys === "function";
  const keys = (isMapLike
    ? Array.from(manifestsByKey.keys(), (k) => String(k))
    : (isObj(manifestsByKey) ? Object.keys(manifestsByKey) : [])
  )
    .filter((k) => String(k).startsWith(prefix))
    .sort((a, b) => a.localeCompare(b));
  if (!keys.length) return null;
  const key = keys[keys.length - 1];
  const version = key.slice(prefix.length);
  const manifest = isMapLike ? manifestsByKey.get(key) : manifestsByKey[key];
  if (!manifest) return null;
  return { componentId: String(componentId || ""), version, manifest };
}

function passesNamespacePrefs(componentId, manifest, prefs) {
  if (!isObj(prefs)) return true;
  const ns = componentNamespace(componentId);
  if (Array.isArray(prefs.excludedNamespaces) && prefs.excludedNamespaces.includes(ns)) return false;
  if (Array.isArray(prefs.excludedComponentIds) && prefs.excludedComponentIds.includes(componentId)) return false;
  if (prefs.requiredPrefix && !String(componentId).startsWith(prefs.requiredPrefix)) return false;
  if (Array.isArray(prefs.allowedPrefixes) && prefs.allowedPrefixes.length) {
    const ok = prefs.allowedPrefixes.some((p) => String(componentId).startsWith(p));
    if (!ok) return false;
  }
  return true;
}

function passesRequiredTags(manifest, requiredTags) {
  if (!Array.isArray(requiredTags) || !requiredTags.length) return true;
  const tags = manifestTagsLower(manifest);
  for (const t of requiredTags) {
    if (!tags.includes(String(t || "").toLowerCase())) return false;
  }
  return true;
}

function profileScoreBoosts(profile) {
  const map = new Map();
  for (const b of (Array.isArray(profile?.componentBoosts) ? profile.componentBoosts : [])) {
    if (!b || typeof b.componentId !== "string") continue;
    const boost = Number(b.boost);
    if (!Number.isFinite(boost)) continue;
    map.set(b.componentId, (map.get(b.componentId) || 0) + boost);
  }
  return map;
}

// Apply one ComposeProfile to ranked candidates. Pure: returns a new ranked list.
// Throws if a required component cannot be resolved in the registry, or if filtering
// removes every candidate (the profile is a misconfiguration, not a fallback opportunity).
export function applyComposeProfile({ profile, ranked, componentRegistry }) {
  if (!isObj(profile)) throw new Error("applyComposeProfile: profile required");
  if (!Array.isArray(ranked)) throw new Error("applyComposeProfile: ranked must be array");
  if (!componentRegistry) throw new Error("applyComposeProfile: componentRegistry required");

  const prefs = profile.namespacePreferences || null;
  const requiredTags = profile.requiredManifestTags || [];
  const boosts = profileScoreBoosts(profile);

  const filtered = [];
  for (const row of ranked) {
    if (!passesNamespacePrefs(row.componentId, row.manifest, prefs)) continue;
    if (!passesRequiredTags(row.manifest, requiredTags)) continue;
    const boost = boosts.get(row.componentId) || 0;
    filtered.push(boost ? { ...row, score: Number((Number(row.score || 0) + boost).toFixed(6)) } : row);
  }

  const topScore = filtered.length
    ? Math.max(...filtered.map((r) => Number(r.score) || 0))
    : Math.max(...ranked.map((r) => Number(r.score) || 0), 0);
  const seenKeys = new Set(filtered.map((r) => `${r.componentId}@${r.version}`));
  const required = Array.isArray(profile.requiredComponents) ? profile.requiredComponents : [];
  const injected = [];
  for (let i = 0; i < required.length; i++) {
    const componentId = String(required[i] || "");
    if (!componentId) continue;
    if (filtered.some((r) => r.componentId === componentId)) continue;
    const resolved = resolveManifestByComponentId(componentRegistry, componentId);
    if (!resolved?.manifest) {
      throw new Error(
        `applyComposeProfile: profile ${profile.profileId} requires manifest for ${componentId}`
      );
    }
    const key = `${resolved.componentId}@${resolved.version}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    injected.push({
      candidateId: `profile:${profile.profileId}:${key}`,
      componentId: resolved.componentId,
      version: resolved.version,
      score: Number((topScore + 1 - (i * 1e-3)).toFixed(6)),
      stage: "intent_profile",
      synthesis: null,
      manifest: resolved.manifest
    });
  }

  const out = [...injected, ...filtered];
  out.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  if (!out.length) {
    throw new Error(
      `applyComposeProfile: profile ${profile.profileId} filtered all ranked candidates`
    );
  }
  return { ranked: out, profileId: profile.profileId, injectedCandidates: injected.length };
}

// Apply paramDefaults from a ComposeProfile to selected nodes by componentId.
// Existing node param values win over profile defaults; profiles only fill blanks.
export function applyComposeProfileParamDefaults({ profile, nodes }) {
  if (!isObj(profile)) throw new Error("applyComposeProfileParamDefaults: profile required");
  if (!Array.isArray(nodes)) throw new Error("applyComposeProfileParamDefaults: nodes must be array");
  const defaultsByComponent = new Map();
  for (const entry of (Array.isArray(profile.paramDefaults) ? profile.paramDefaults : [])) {
    if (!isObj(entry) || typeof entry.componentId !== "string") continue;
    if (!isObj(entry.params)) continue;
    defaultsByComponent.set(entry.componentId, entry.params);
  }
  if (!defaultsByComponent.size) return;
  for (const node of nodes) {
    const defaults = defaultsByComponent.get(node?.componentId);
    if (!defaults) continue;
    node.componentParams = mergeFillBlanks(node.componentParams, defaults);
  }
}

function mergeFillBlanks(target, defaults) {
  const out = isObj(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(defaults)) {
    const existing = out[key];
    if (isObj(value) && isObj(existing)) {
      out[key] = mergeFillBlanks(existing, value);
    } else if (existing == null || existing === "") {
      out[key] = value;
    }
  }
  return out;
}

// Apply effectArgTemplates from a ComposeProfile. For each template:
// - resolve the matching node by componentId (skip if absent)
// - validate effectType against the manifest envelope (throw on violation)
// - substitute ${path} references in tmpl.args against the TaskContract
//   (e.g. ${spans.negations} -> array of negation noun phrases)
// - call addEffectRequest with the substituted args
// Caller supplies addEffectRequest so this module stays pure data over data.
export function applyComposeProfileEffectArgs({ profile, nodes, addEffectRequest, taskContract = null }) {
  if (!isObj(profile)) throw new Error("applyComposeProfileEffectArgs: profile required");
  if (!Array.isArray(nodes)) throw new Error("applyComposeProfileEffectArgs: nodes must be array");
  if (typeof addEffectRequest !== "function") throw new Error("applyComposeProfileEffectArgs: addEffectRequest required");
  const substitutionCtx = taskContract ? buildSubstitutionContext(taskContract) : null;
  const templates = Array.isArray(profile.effectArgTemplates) ? profile.effectArgTemplates : [];
  for (const tmpl of templates) {
    if (!isObj(tmpl) || typeof tmpl.componentId !== "string" || typeof tmpl.effectType !== "string") continue;
    const node = nodes.find((n) => n?.componentId === tmpl.componentId);
    if (!node) continue;
    if (!manifestAllowsEffect(node.manifest, tmpl.effectType)) {
      throw new Error(
        `applyComposeProfileEffectArgs: profile ${profile.profileId} requested ${tmpl.effectType} on ${tmpl.componentId} outside manifest envelope`
      );
    }
    if (Array.isArray(tmpl.replaces) && tmpl.replaces.length && Array.isArray(node.effectRequests)) {
      for (const replaceType of tmpl.replaces) {
        if (!manifestAllowsEffect(node.manifest, replaceType)) {
          throw new Error(
            `applyComposeProfileEffectArgs: profile ${profile.profileId} cannot replace ${replaceType} on ${tmpl.componentId} (not in manifest envelope)`
          );
        }
      }
      const replaceSet = new Set(tmpl.replaces.map(String));
      node.effectRequests = node.effectRequests.filter((r) => !replaceSet.has(String(r?.type || "")));
    }
    const rawArgs = isObj(tmpl.args) ? tmpl.args : {};
    const substituted = substitutionCtx ? substituteArgs(rawArgs, substitutionCtx) : rawArgs;
    addEffectRequest(node.effectRequests, node.nodeId, tmpl.effectType, substituted);
  }
}

export function normalizeComposeProfiles(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) {
    throw new Error("normalizeComposeProfiles: composeProfiles must be an array");
  }
  for (const p of input) {
    if (!isObj(p)) throw new Error("normalizeComposeProfiles: each profile must be an object");
    if (typeof p.profileId !== "string" || p.profileId.length < 8) {
      throw new Error("normalizeComposeProfiles: profile.profileId required (minLength 8)");
    }
  }
  return input;
}
