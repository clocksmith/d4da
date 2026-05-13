import { isObj } from "../util/helpers.js";

// policy-templates.js
//
// Per-frame default policy templates. Each shipped task-frame declares the
// effect types its components need (manifestEnvelopeRefs[].effectType +
// frame.requiredCapabilityFamilies). At compose time, the engine merges
// the user's session policy with a frame-default policy that allows those
// effect types — so "Provider.Read works for friday but Net.Fetch fails
// for news" is fixed structurally instead of by hand-tuning per intent.
//
// The merge is conservative: a frame-default policy ALLOWS effect types
// the frame's envelope declares; the session policy can still DENY them.
// Session policy denial wins. Frame-default policy fills only the gap
// where the session is silent or weakly defined.

const FAMILY_RISK_CLASSES = Object.freeze({
  low: { networkMode: "allowlist", maxWriteBytes: 2 * 1024 * 1024 },
  balanced: { networkMode: "allowlist", maxWriteBytes: 1 * 1024 * 1024 },
  high: { networkMode: "deny_with_listed_allowlist", maxWriteBytes: 256 * 1024 }
});

const DEFAULT_STORAGE_NAMESPACES = ["dream", "session", "drafts", "exports", "vault", "demo", "friday", "billsplit", "captions", "news", "weather", "commute", "voicememo", "readlater", "chat", "eventinvite", "briefing", "monitor"];

function effectTypesFromFrame(frame) {
  if (!isObj(frame)) return [];
  const out = new Set();
  if (Array.isArray(frame.effectTypes)) for (const t of frame.effectTypes) out.add(String(t));
  for (const ref of frame.manifestEnvelopeRefs || []) {
    if (ref?.effectType) out.add(String(ref.effectType));
  }
  return Array.from(out).sort();
}

// Build a default policy for a single frame. The result is shaped like
// any other dream policy (policyId/version/modes/rules/allowlists/limits)
// so existing checker code consumes it without changes.
export function policyTemplateForFrame(frame, { origin = "${ORIGIN}" } = {}) {
  if (!isObj(frame)) {
    throw new Error("policyTemplateForFrame: frame required");
  }
  const frameId = String(frame.frameId || "");
  const riskClass = String(frame.riskClass || "balanced");
  const riskRow = FAMILY_RISK_CLASSES[riskClass] || FAMILY_RISK_CLASSES.balanced;
  const effectTypes = effectTypesFromFrame(frame);

  const rules = [];
  // Allow every effect type declared in the frame's envelope. The checker
  // walks rules first; matching rule = allow. When the session policy
  // tightens the allowlist (e.g. specific origins), that takes effect via
  // the allowlist arrays below.
  for (const effectType of effectTypes) {
    rules.push({
      ruleId: `frame.${frameId}.allow.${effectType.replace(/\W+/g, "_")}`,
      description: `Allow ${effectType} for frame ${frameId}.`,
      when: { effectType },
      action: "allow"
    });
  }

  return {
    policyId: `frame-default.${frameId}`,
    version: "0.1.0",
    modes: { network: riskRow.networkMode, execution: "interactive" },
    allowlists: {
      origins: [origin],
      storageNamespaces: DEFAULT_STORAGE_NAMESPACES
    },
    limits: {
      maxWriteBytes: riskRow.maxWriteBytes,
      maxFetchPerMinute: riskClass === "high" ? 30 : 240
    },
    rules,
    provenance: {
      source: "frame-default",
      frameId,
      riskClass,
      effectTypes
    }
  };
}

// Build the full index of frame → default policy for every frame in a
// shipped task-frame asset. Caller persists these or merges into session
// policy at compose time.
export function policyTemplatesFromFrameAsset(asset, { origin = "${ORIGIN}" } = {}) {
  if (!isObj(asset)) throw new Error("policyTemplatesFromFrameAsset: asset required");
  const frames = Array.isArray(asset.frames) ? asset.frames : [];
  const out = {};
  for (const frame of frames) {
    if (!frame?.frameId) continue;
    out[frame.frameId] = policyTemplateForFrame(frame, { origin });
  }
  return out;
}

// Merge a frame-default policy under a session policy. The session policy
// wins on every collision; the frame-default fills gaps. Use this at
// compose-time when the engine has resolved a primary frame and needs a
// permissive baseline for the frame's envelope.
//
// Specifically:
//   - modes.network: session wins if set
//   - rules: session rules first (already evaluated), then frame-default
//     allows for any effectType the session is silent on
//   - allowlists: union (session ∪ frame-default), session entries first
//   - limits: take min of (session, frame-default) where both define
export function mergeFrameDefaultUnderSession({ sessionPolicy, frameDefault }) {
  if (!isObj(sessionPolicy)) return frameDefault;
  if (!isObj(frameDefault)) return sessionPolicy;
  const sessionRules = Array.isArray(sessionPolicy.rules) ? sessionPolicy.rules : [];
  const frameRules = Array.isArray(frameDefault.rules) ? frameDefault.rules : [];
  const sessionEffectTypes = new Set(
    sessionRules
      .map((r) => String(r?.when?.effectType || ""))
      .filter(Boolean)
  );
  const dedupedFrameRules = frameRules.filter(
    (r) => !sessionEffectTypes.has(String(r?.when?.effectType || ""))
  );
  function unionArr(a, b) {
    const seen = new Set();
    const out = [];
    for (const arr of [a, b]) {
      if (!Array.isArray(arr)) continue;
      for (const v of arr) {
        const s = String(v);
        if (!seen.has(s)) {
          seen.add(s);
          out.push(s);
        }
      }
    }
    return out;
  }
  const sessionAllow = sessionPolicy.allowlists || {};
  const frameAllow = frameDefault.allowlists || {};
  const sessionLimits = sessionPolicy.limits || {};
  const frameLimits = frameDefault.limits || {};
  function minLimit(field) {
    const a = Number(sessionLimits[field]);
    const b = Number(frameLimits[field]);
    if (!Number.isFinite(a) && !Number.isFinite(b)) return undefined;
    if (!Number.isFinite(a)) return b;
    if (!Number.isFinite(b)) return a;
    return Math.min(a, b);
  }
  return {
    ...sessionPolicy,
    modes: {
      ...frameDefault.modes,
      ...sessionPolicy.modes
    },
    allowlists: {
      ...frameAllow,
      ...sessionAllow,
      origins: unionArr(sessionAllow.origins, frameAllow.origins),
      storageNamespaces: unionArr(sessionAllow.storageNamespaces, frameAllow.storageNamespaces)
    },
    limits: {
      ...frameLimits,
      ...sessionLimits,
      ...(minLimit("maxWriteBytes") !== undefined ? { maxWriteBytes: minLimit("maxWriteBytes") } : {}),
      ...(minLimit("maxFetchPerMinute") !== undefined ? { maxFetchPerMinute: minLimit("maxFetchPerMinute") } : {})
    },
    rules: [...sessionRules, ...dedupedFrameRules],
    provenance: {
      ...(sessionPolicy.provenance || {}),
      mergedWithFrameDefault: frameDefault.provenance?.frameId || null
    }
  };
}

export { FAMILY_RISK_CLASSES };
