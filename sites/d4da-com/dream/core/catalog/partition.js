import { sha256HexString } from "../util/hash.js";
import { stableStringify } from "../util/stable-json.js";

function sortedUniqueEffectTypes(envCaps) {
  if (!envCaps || typeof envCaps !== "object") return [];
  const s = envCaps.supportedEffectTypes;
  let arr = null;
  if (s instanceof Set) arr = Array.from(s);
  else if (Array.isArray(s)) arr = s.slice();
  if (!arr) return [];
  const uniq = new Set(arr.map(String).filter(Boolean));
  return Array.from(uniq).sort((a, b) => a.localeCompare(b));
}

// Static partition key for pre-indexed candidate sets.
// Note: dynamic constraints (connected accounts, granted permissions, local data presence)
// are intentionally excluded and must be applied as post-retrieval prune/penalties.
export function policyEnvPartitionKey({ policy, envCaps } = {}) {
  // v0 schema: keep stable via schemaVersion + canonical JSON + sorted arrays.
  // Defaults are safety-oriented and avoid emitting `null` for missing modes.
  const exec = String(policy?.modes?.execution || "draft_only");
  const net = String(policy?.modes?.network || "deny");
  const supported = sortedUniqueEffectTypes(envCaps);
  const supportedHashHex = sha256HexString(stableStringify(supported));

  const desc = {
    schemaVersion: 1,
    policyModes: { execution: exec, network: net },
    envCaps: {
      supportedEffectTypes: supported,
      supportedEffectTypesHash: { alg: "sha256", hex: supportedHashHex }
    }
  };

  const json = stableStringify(desc);
  const key = sha256HexString(json).slice(0, 16);
  return { key, desc };
}

export function stablePartitionDescriptor({ policy, envCaps } = {}) {
  const { desc } = policyEnvPartitionKey({ policy, envCaps });
  return stableStringify(desc);
}
