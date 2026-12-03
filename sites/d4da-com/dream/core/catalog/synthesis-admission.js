import { assertComponentRecipe } from "./component-recipe.js";
import { sha256HexJSON } from "../util/hash.js";
import { validateComponentManifest } from "./validate-manifest.js";
import {
  admissibleManifestByPolicyModes,
  admissibleManifestByEnvCaps
} from "./admissible.js";
import { isObj } from "../util/helpers.js";

const ALLOWED_SYNTH_OPERATORS = new Set([
  "seed_mutate",
  "seed_merge",
  "seed_specialize"
]);

function isSha256Hash(value) {
  if (!isObj(value)) return false;
  const alg = String(value.alg || "");
  const hex = String(value.hex || "");
  return alg === "sha256" && /^[0-9a-f]{64}$/i.test(hex);
}

function componentKey(componentId, version) {
  return `${String(componentId || "")}@${String(version || "")}`;
}

function keyFromManifest(manifest) {
  return componentKey(manifest?.componentId, manifest?.version);
}

function normalizeCandidate(candidate) {
  const manifest = candidate?.manifest;
  const candidateId =
    String(candidate?.candidateId || "") ||
    componentKey(candidate?.componentId, candidate?.version);
  const score = Number(candidate?.score);
  return {
    candidateId,
    score: Number.isFinite(score) ? score : null,
    manifest: isObj(manifest) ? manifest : null,
    lineage: isObj(candidate?.lineage) ? candidate.lineage : null,
    provenance: isObj(candidate?.provenance) ? candidate.provenance : null
  };
}

function reject(rejected, rec) {
  rejected.push(rec);
  return { ok: false, reason: rec.reason };
}

function assertProvenance({ candidateId, manifest, lineage, provenance }, rejected) {
  if (!lineage || !ALLOWED_SYNTH_OPERATORS.has(String(lineage.operator || ""))) {
    return reject(rejected, {
      candidateId,
      key: keyFromManifest(manifest),
      reason: "synthesis.lineage",
      detail: "lineage.operator must be one of seed_mutate|seed_merge|seed_specialize"
    });
  }

  if (!isObj(provenance)) {
    return reject(rejected, {
      candidateId,
      key: keyFromManifest(manifest),
      reason: "provenance.missing"
    });
  }

  const manifestHash = provenance.manifestHash;
  const bundleHash = provenance.bundleHash;
  if (!isSha256Hash(manifestHash) || !isSha256Hash(bundleHash)) {
    return reject(rejected, {
      candidateId,
      key: keyFromManifest(manifest),
      reason: "provenance.hash_shape",
      detail: "manifestHash and bundleHash must be {alg:'sha256', hex:<64 hex>}"
    });
  }

  const computedManifestHash = sha256HexJSON(manifest);
  if (String(manifestHash.hex) !== computedManifestHash) {
    return reject(rejected, {
      candidateId,
      key: keyFromManifest(manifest),
      reason: "provenance.manifest_hash_mismatch"
    });
  }

  const manifestBundleHash = manifest?.bundle?.bundleHash;
  if (!isSha256Hash(manifestBundleHash) || String(manifestBundleHash.hex) !== String(bundleHash.hex)) {
    return reject(rejected, {
      candidateId,
      key: keyFromManifest(manifest),
      reason: "provenance.bundle_hash_mismatch"
    });
  }

  return { ok: true };
}

function manifestAdmissible({ manifest, policy, envCaps, baseRegistry }) {
  if (baseRegistry && typeof baseRegistry.admissible === "function") {
    return baseRegistry.admissible(manifest, policy, envCaps);
  }
  if (!admissibleManifestByPolicyModes(manifest, policy)) {
    return { ok: false, reason: "policy.modes" };
  }
  if (!admissibleManifestByEnvCaps(manifest, envCaps)) {
    return { ok: false, reason: "env.unsupported_effect" };
  }
  return { ok: true };
}

export class SynthesisAdmissionRegistry {
  constructor({ baseRegistry } = {}) {
    if (!baseRegistry || typeof baseRegistry !== "object") {
      throw new Error("SynthesisAdmissionRegistry: baseRegistry required");
    }
    this.baseRegistry = baseRegistry;
    this.admittedByKey = new Map();
    this.admittedByCandidateId = new Map();
  }

  getManifest(componentId, version) {
    const key = componentKey(componentId, version);
    const admitted = this.admittedByKey.get(key);
    if (admitted?.manifest) return admitted.manifest;
    return this.baseRegistry.getManifest?.(componentId, version) || null;
  }

  admissible(manifest, policy, envCaps) {
    return manifestAdmissible({
      manifest,
      policy,
      envCaps,
      baseRegistry: this.baseRegistry
    });
  }

  listAdmitted() {
    return Array.from(this.admittedByKey.values()).sort((a, b) => a.key.localeCompare(b.key));
  }

  listAll() {
    const base = typeof this.baseRegistry.listAll === "function"
      ? this.baseRegistry.listAll()
      : Array.from(this.baseRegistry.manifestsByKey?.values?.() || []);
    const merged = base.slice();
    for (const rec of this.listAdmitted()) merged.push(rec.manifest);
    return merged;
  }

  toComponentRegistry() {
    const manifestsByKey = new Map(
      this.baseRegistry?.manifestsByKey instanceof Map
        ? this.baseRegistry.manifestsByKey
        : []
    );
    for (const [key, rec] of this.admittedByKey.entries()) {
      manifestsByKey.set(key, rec.manifest);
    }
    return {
      manifestsByKey,
      getManifest: (componentId, version) => this.getManifest(componentId, version),
      admissible: (manifest, policy, envCaps) => this.admissible(manifest, policy, envCaps),
      listAll: () => this.listAll()
    };
  }

  admitCandidates({ candidates, policy, envCaps, nowIso } = {}) {
    if (!Array.isArray(candidates)) {
      throw new Error("SynthesisAdmissionRegistry.admitCandidates: candidates[] required");
    }
    const rejected = [];
    const admitted = [];
    const at = String(nowIso || new Date().toISOString());

    for (const rawCandidate of candidates) {
      const candidate = normalizeCandidate(rawCandidate);
      const candidateId = String(candidate.candidateId || "");
      const manifest = candidate.manifest;
      if (!candidateId || !manifest) {
        reject(rejected, {
          candidateId: candidateId || null,
          key: manifest ? keyFromManifest(manifest) : null,
          reason: "candidate.shape"
        });
        continue;
      }
      if (!Number.isFinite(candidate.score)) {
        reject(rejected, {
          candidateId,
          key: keyFromManifest(manifest),
          reason: "candidate.score"
        });
        continue;
      }

      const validation = validateComponentManifest(manifest);
      if (!validation.ok) {
        reject(rejected, {
          candidateId,
          key: keyFromManifest(manifest),
          reason: "manifest.schema",
          errors: validation.errors
        });
        continue;
      }

      const key = keyFromManifest(manifest);
      if (this.baseRegistry?.getManifest?.(manifest.componentId, manifest.version)) {
        reject(rejected, { candidateId, key, reason: "catalog.duplicate_key" });
        continue;
      }
      if (this.admittedByKey.has(key) || this.admittedByCandidateId.has(candidateId)) {
        reject(rejected, { candidateId, key, reason: "synthesis.duplicate_key" });
        continue;
      }

      const prov = assertProvenance(candidate, rejected);
      if (!prov.ok) continue;

      if (manifest.recipe || manifest.synthLineage) {
        try { assertComponentRecipe(manifest.recipe, this.baseRegistry); }
        catch (error) {
          reject(rejected, { candidateId, key, reason: "synthesis.recipe", detail: error.message });
          continue;
        }
      }
      const allowed = this.admissible(manifest, policy, envCaps);
      if (!allowed?.ok) {
        reject(rejected, {
          candidateId,
          key,
          reason: allowed?.reason || "admissible"
        });
        continue;
      }

      const record = {
        candidateId,
        key,
        score: candidate.score,
        manifest,
        lineage: candidate.lineage,
        provenance: candidate.provenance,
        admittedAt: at
      };
      this.admittedByKey.set(key, record);
      this.admittedByCandidateId.set(candidateId, record);
      admitted.push(record);
    }

    admitted.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
    rejected.sort((a, b) => String(a?.candidateId || "").localeCompare(String(b?.candidateId || "")));

    return {
      admitted,
      rejected,
      admittedCount: admitted.length,
      rejectedCount: rejected.length
    };
  }
}
