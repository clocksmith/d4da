export async function probeCapabilities(adapterOrDevice = null) {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return { supported: false, reason: 'no navigator.gpu' };
  }
  let adapter = null;
  if (adapterOrDevice instanceof GPUAdapter) {
    adapter = adapterOrDevice;
  } else if (adapterOrDevice?.adapterInfo) {
    adapter = adapterOrDevice;
  } else {
    adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  }
  if (!adapter) return { supported: false, reason: 'no GPUAdapter' };
  const features = adapter.features ? [...adapter.features].sort() : [];
  const limits = {};
  if (adapter.limits) {
    for (const key in adapter.limits) {
      const v = adapter.limits[key];
      if (typeof v === 'number') limits[key] = v;
    }
  }
  const tier = inferTier(limits, features);
  return {
    supported: true,
    features,
    limits,
    tier,
    isFloatRenderable: features.includes('rg11b10ufloat-renderable'),
    hasDepthClipControl: features.includes('depth-clip-control'),
    hasBGRA8UnormStorage: features.includes('bgra8unorm-storage'),
    hasFloat32Filterable: features.includes('float32-filterable'),
    hasShaderF16: features.includes('shader-f16'),
    hasTimestampQuery: features.includes('timestamp-query'),
    hasIndirectFirstInstance: features.includes('indirect-first-instance'),
  };
}

function inferTier(limits, features) {
  const buf = limits.maxStorageBufferBindingSize || 0;
  const tex = limits.maxTextureDimension2D || 0;
  const bind = limits.maxBindGroups || 0;
  if (buf >= 256 * 1024 * 1024 && tex >= 8192 && features.includes('timestamp-query')) return 'high';
  if (buf >= 64 * 1024 * 1024 && tex >= 4096) return 'medium';
  return 'low';
}

export const QUALITY_PROFILES = {
  high: {
    shadowResolution: 2048,
    cascades: 4,
    bloomMips: 5,
    particleCap: 8192,
    scatterDensityScale: 1.0,
    softShadows: 'pcss',
  },
  medium: {
    shadowResolution: 1024,
    cascades: 3,
    bloomMips: 4,
    particleCap: 2048,
    scatterDensityScale: 0.6,
    softShadows: 'pcf',
  },
  low: {
    shadowResolution: 512,
    cascades: 2,
    bloomMips: 3,
    particleCap: 512,
    scatterDensityScale: 0.35,
    softShadows: 'pcf',
  },
};

export function profileFor(tier) {
  return QUALITY_PROFILES[tier] || QUALITY_PROFILES.medium;
}
