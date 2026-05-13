import { validatePrimitiveManifest } from "./validate-primitive-manifest.js";

function keyFor(manifest) {
  return `${String(manifest?.primitiveId || "")}@${String(manifest?.version || "")}`;
}

export class PrimitiveRegistry {
  constructor({ manifestsByKey, registryHash = null } = {}) {
    if (!(manifestsByKey instanceof Map)) {
      throw new Error("PrimitiveRegistry: manifestsByKey Map required");
    }
    this.manifestsByKey = manifestsByKey;
    this.registryHash = registryHash;
  }

  getManifest(primitiveId, version) {
    return this.manifestsByKey.get(`${primitiveId}@${version}`) || null;
  }

  listAll() {
    return Array.from(this.manifestsByKey.values());
  }

  static admit({ manifests } = {}) {
    if (!Array.isArray(manifests)) {
      throw new Error("PrimitiveRegistry.admit: manifests[] required");
    }
    const manifestsByKey = new Map();
    const rejected = [];
    for (const manifest of manifests) {
      const v = validatePrimitiveManifest(manifest);
      const key = keyFor(manifest);
      if (!v.ok) {
        rejected.push({ key: key || "(missing id)", errors: v.errors });
        continue;
      }
      manifestsByKey.set(key, manifest);
    }
    return { manifestsByKey, rejected };
  }
}
