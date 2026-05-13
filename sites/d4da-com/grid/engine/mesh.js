import { vec3, mat4 } from './math.js';
import { Material } from './material.js';

function asMaterial(opts) {
  if (opts.material instanceof Material) return opts.material;
  if (typeof opts.material === 'object' && opts.material) return new Material(opts.material);
  if (opts.color) return new Material({ baseColor: opts.color, emissiveStrength: opts.material === 'emissive' ? (opts.emissiveStrength ?? 1.5) : 0 });
  return new Material({});
}

export class Mesh {
  constructor(geometry, opts = {}) {
    this.geometry = geometry;
    this.position = opts.position ? vec3.create(...opts.position) : vec3.create(0, 0, 0);
    this.rotation = opts.rotation ? vec3.create(...opts.rotation) : vec3.create(0, 0, 0);
    if (opts.scale == null) {
      this.scale = vec3.create(1, 1, 1);
    } else if (Array.isArray(opts.scale)) {
      this.scale = vec3.create(...opts.scale);
    } else {
      this.scale = vec3.create(opts.scale, opts.scale, opts.scale);
    }
    this.material = asMaterial(opts);
    this.model = mat4.create();
    this._drawBuffer = null;
    this._drawBindGroup = null;
  }

  updateModel() {
    mat4.fromTRS(this.model, this.position, this.rotation, this.scale);
  }

  destroy() {
    if (this.geometry) { this.geometry.destroy(); this.geometry = null; }
    if (this._drawBuffer) { this._drawBuffer.destroy(); this._drawBuffer = null; this._drawBindGroup = null; }
  }
}

export class InstancedMesh {
  constructor(geometry, instances = [], opts = {}) {
    this.geometry = geometry;
    this.material = asMaterial(opts);
    this.instances = instances;
    this.cpuBuffer = null;
    this.gpuBuffer = null;
    this.gpuCapacity = 0;
    this.dirty = true;
  }

  setInstances(instances) {
    this.instances = instances;
    this.dirty = true;
  }

  get instanceCount() { return this.instances.length; }

  destroy() {
    if (this.geometry) { this.geometry.destroy(); this.geometry = null; }
    if (this.gpuBuffer) { this.gpuBuffer.destroy(); this.gpuBuffer = null; this.gpuCapacity = 0; }
  }
}
