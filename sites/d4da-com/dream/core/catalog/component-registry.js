import { admissibleManifestByEnvCaps, admissibleManifestByPolicyModes } from "./admissible.js";
import { buildCandidateTextFromManifest, candidateTextHash } from "./candidate-text.js";
import { policyEnvPartitionKey } from "./partition.js";
import { validateComponentManifest } from "./validate-manifest.js";

function keyFor(manifest) {
  return `${String(manifest?.componentId || "")}@${String(manifest?.version || "")}`;
}

export class ComponentRegistry {
  constructor({ manifestsByKey, registryHash = null } = {}) {
    if (!(manifestsByKey instanceof Map)) {
      throw new Error("ComponentRegistry: manifestsByKey Map required");
    }
    this.manifestsByKey = manifestsByKey;
    this.registryHash = registryHash;
  }

  getManifest(componentId, version) {
    return this.manifestsByKey.get(`${componentId}@${version}`) || null;
  }

  listAll() {
    return Array.from(this.manifestsByKey.values());
  }

  static admit({ manifests } = {}) {
    if (!Array.isArray(manifests)) {
      throw new Error("ComponentRegistry.admit: manifests[] required");
    }
    const manifestsByKey = new Map();
    const rejected = [];
    for (const manifest of manifests) {
      const v = validateComponentManifest(manifest);
      const key = keyFor(manifest);
      if (!v.ok) {
        rejected.push({ key: key || "(missing id)", errors: v.errors });
        continue;
      }
      manifestsByKey.set(key, manifest);
    }
    return { manifestsByKey, rejected };
  }

  admissible(manifest, policy, envCaps) {
    if (!admissibleManifestByPolicyModes(manifest, policy)) {
      return { ok: false, reason: "policy.modes" };
    }
    if (!admissibleManifestByEnvCaps(manifest, envCaps)) {
      return { ok: false, reason: "env.unsupported_effect" };
    }
    return { ok: true };
  }

  listAdmissible({ policy, envCaps } = {}) {
    const manifests = [];
    const dropped = [];
    for (const manifest of this.manifestsByKey.values()) {
      const res = this.admissible(manifest, policy, envCaps);
      const key = keyFor(manifest);
      if (res.ok) manifests.push(manifest);
      else dropped.push({ key, reason: res.reason || "unknown" });
    }
    manifests.sort((a, b) => keyFor(a).localeCompare(keyFor(b)));
    return { manifests, dropped };
  }

  listCandidates({ policy, envCaps } = {}) {
    const { key: partitionKey, desc: partitionDesc } = policyEnvPartitionKey({ policy, envCaps });
    const { manifests, dropped } = this.listAdmissible({ policy, envCaps });
    const candidates = manifests.map((manifest) => ({
      candidateId: keyFor(manifest),
      componentId: String(manifest.componentId),
      version: String(manifest.version),
      candidateText: buildCandidateTextFromManifest(manifest),
      candidateTextHash: candidateTextHash(manifest),
      effectsEnvelope: Array.isArray(manifest?.effects?.envelope)
        ? manifest.effects.envelope.slice()
        : [],
    }));
    return { partitionKey, partitionDesc, candidates, dropped };
  }
}

