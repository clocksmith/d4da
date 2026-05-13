export class Material {
  constructor(opts = {}) {
    this.id = opts.id || null;
    this.baseColor = opts.baseColor ? [opts.baseColor[0], opts.baseColor[1], opts.baseColor[2]] : [0.7, 0.7, 0.7];
    this.roughness = opts.roughness ?? 0.85;
    this.roughnessVariation = opts.roughnessVariation ?? 0;
    this.metallic = opts.metallic ?? 0;
    this.ao = opts.ao ?? 1;
    this.specular = opts.specular ?? 0.5;
    this.clearcoat = opts.clearcoat ?? 0;
    this.sheen = opts.sheen ?? 0;
    this.subsurface = opts.subsurface ?? 0;
    this.anisotropy = opts.anisotropy ?? 0;
    this.transmission = opts.transmission ?? 0;
    this.iridescence = opts.iridescence ?? 0;
    this.emissiveStrength = opts.emissiveStrength ?? 0;
    this.textureId = opts.textureId || null;
    this.normalTextureId = opts.normalTextureId || null;
    this.normalStrength = opts.normalStrength ?? 1;
    this.triplanar = !!opts.triplanar;
    this.triplanarScale = opts.triplanarScale ?? 0.08;
    this.uvScale = opts.uvScale ? [opts.uvScale[0], opts.uvScale[1]] : [1, 1];
    this.uvOffset = opts.uvOffset ? [opts.uvOffset[0], opts.uvOffset[1]] : [0, 0];
    this.fogStrength = opts.fogStrength ?? (this.emissiveStrength > 0 ? 0.4 : 1);
  }

  get isEmissive() { return this.emissiveStrength > 0; }
}

export class MaterialRegistry {
  constructor() {
    this.byId = new Map();
    this.default = new Material({ id: '__default', baseColor: [0.7, 0.7, 0.7] });
  }

  register(material) {
    if (!material.id) throw new Error('Material requires id');
    this.byId.set(material.id, material);
    return material;
  }

  resolve(ref) {
    if (!ref) return this.default;
    if (ref instanceof Material) return ref;
    if (typeof ref === 'string') return this.byId.get(ref) || this.default;
    if (typeof ref === 'object') {
      if (ref.id && this.byId.has(ref.id)) return this.byId.get(ref.id);
      return new Material(ref);
    }
    return this.default;
  }

  clear() { this.byId.clear(); }
}
