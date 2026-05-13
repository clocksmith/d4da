export function compilePostFromTime(node, spec) {
  spec.render = spec.render || {};
  const time = node.params.time || 'noon';
  const features = node.params.features || {};
  spec.render.exposure = spec.render.exposure ?? exposureForTime(time, features);
  spec.render.bloom = spec.render.bloom || { intensity: bloomForTime(time, features), lensDirt: null };
  spec.render.vignette = spec.render.vignette ?? (features.hasFog ? 0.18 : 0.08);
  spec.render.filmGrain = spec.render.filmGrain ?? 0.02;
  spec.render.chromaticAberration = spec.render.chromaticAberration ?? (features.hasNeon ? 0.0035 : 0.0008);
  spec.render.taa = spec.render.taa ?? true;
}

function exposureForTime(time, features) {
  switch (time) {
    case 'midnight': return 1.45;
    case 'night': return 1.25;
    case 'dusk': return 1.05;
    case 'dawn': return 1.0;
    case 'overcast': return 0.95;
    default: return features.hasFog ? 0.92 : 1.0;
  }
}

function bloomForTime(time, features) {
  if (features.hasFire || features.hasNeon || features.hasFireflies) return 0.45;
  if (time === 'night' || time === 'midnight' || time === 'dusk') return 0.32;
  return 0.22;
}
