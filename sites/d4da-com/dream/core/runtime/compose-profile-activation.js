import { isObj } from "../util/helpers.js";
import { normalizeComposeProfiles } from "./compose-profile.js";

// Build an activation index from a list of compose-profile assets. Each
// profile may declare three activation surfaces:
//
//   activatesByFrameIds: string[]
//     Exact frameId match. Most specific; preferred when the projector's
//     embedding retrieval is well-calibrated.
//
//   activatesByGoalVerbs: string[]
//     Match if every verb listed appears in TaskContract.goalVerbs (lower
//     -cased intersection). Used as a robustness fallback when embed-asset
//     calibration drifts and frameRefs match a sibling frame.
//
//   activatesByObjectTypes: string[]
//     Match if every object type listed appears in
//     TaskContract.objectTypes. Combined with goalVerbs, this lets a
//     profile activate on intent-shape rather than exact frame retrieval.
//
// Both fallback surfaces are pure data and conservative: a profile must
// declare them to opt in. Frame-id activation alone is preserved for
// existing profiles that don't.
export function indexComposeProfilesByFrame(profiles) {
  const normalized = normalizeComposeProfiles(profiles);
  const byFrame = new Map();
  const fallback = [];
  for (const profile of normalized) {
    if (!isObj(profile)) continue;
    const frameIds = Array.isArray(profile.activatesByFrameIds) ? profile.activatesByFrameIds : [];
    for (const raw of frameIds) {
      const frameId = String(raw || "").trim();
      if (!frameId) continue;
      if (!byFrame.has(frameId)) byFrame.set(frameId, []);
      const bucket = byFrame.get(frameId);
      if (!bucket.includes(profile)) bucket.push(profile);
    }
    const verbs = Array.isArray(profile.activatesByGoalVerbs)
      ? profile.activatesByGoalVerbs.map((v) => String(v || "").toLowerCase()).filter(Boolean)
      : null;
    const objects = Array.isArray(profile.activatesByObjectTypes)
      ? profile.activatesByObjectTypes.map((v) => String(v || "").toLowerCase()).filter(Boolean)
      : null;
    if ((verbs && verbs.length) || (objects && objects.length)) {
      fallback.push({ profile, verbs: verbs || [], objects: objects || [] });
    }
  }
  // Wrap in a small reader interface so callers can ignore whether they
  // get a Map (legacy) or our extended index. Existing code calls
  // `profileIndex.get(frameId)` which still works on the underlying Map.
  byFrame._fallbackActivators = fallback;
  return byFrame;
}

function activateByVerbsAndObjects(taskContract, fallbackActivators) {
  if (!fallbackActivators || !fallbackActivators.length) return [];
  const verbs = new Set(
    Array.isArray(taskContract?.goalVerbs)
      ? taskContract.goalVerbs.map((v) => String(v || "").toLowerCase())
      : []
  );
  const objects = new Set(
    Array.isArray(taskContract?.objectTypes)
      ? taskContract.objectTypes.map((v) => String(v || "").toLowerCase())
      : []
  );
  const out = [];
  for (const row of fallbackActivators) {
    if (row.verbs.length && !row.verbs.every((v) => verbs.has(v))) continue;
    if (row.objects.length && !row.objects.every((o) => objects.has(o))) continue;
    out.push(row.profile);
  }
  return out;
}

// Return the activated profiles for a TaskContract, in deterministic order.
// Activation walks frameRefs.primary then frameRefs.secondary[] for exact
// frame matches; if none fire, falls back to the verb+object surface so a
// drift between the running embed model and the shipped task-frame asset
// can't silently disable activation.
export function activatedProfilesForTaskContract({ taskContract, profileIndex }) {
  if (!profileIndex || typeof profileIndex.get !== "function") return [];
  if (!isObj(taskContract)) return [];
  const refs = isObj(taskContract.frameRefs) ? taskContract.frameRefs : {};
  const frameIds = [];
  const primary = String(refs.primary?.frameId || "").trim();
  if (primary) frameIds.push(primary);
  if (Array.isArray(refs.secondary)) {
    for (const row of refs.secondary) {
      const id = String(row?.frameId || "").trim();
      if (id && !frameIds.includes(id)) frameIds.push(id);
    }
  }
  const seen = new Set();
  const out = [];
  for (const frameId of frameIds) {
    const bucket = profileIndex.get(frameId) || [];
    for (const profile of bucket) {
      const id = String(profile?.profileId || "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(profile);
    }
  }
  // Fallback by goalVerbs + objectTypes. Only fires for profiles whose
  // exact-frame match did not already activate.
  const fallbackActivators = profileIndex._fallbackActivators;
  if (fallbackActivators && fallbackActivators.length) {
    for (const profile of activateByVerbsAndObjects(taskContract, fallbackActivators)) {
      const id = String(profile?.profileId || "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(profile);
    }
  }
  return out;
}
