// Catalog utilities used by compileCGtoEG and policy-scoped filtering.

export function indexManifests(manifests) {
  const byId = new Map();
  for (const m of manifests) {
    byId.set(`${m.componentId}@${m.version}`, m);
  }
  return byId;
}

export function getManifest(manifestIndex, componentId, version) {
  return manifestIndex.get(`${componentId}@${version}`) || null;
}

export function manifestAllowsEffect(manifest, effectType) {
  const env = manifest?.effects?.envelope || [];
  return env.includes(effectType);
}

