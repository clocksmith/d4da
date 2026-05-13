import { vec3 } from './math.js';

export class DirectionalLight {
  constructor(opts = {}) {
    const dir = opts.direction || [-0.4, -1, -0.3];
    this.direction = vec3.normalize(vec3.create(dir[0], dir[1], dir[2]));
    const c = opts.color || [1, 1, 1];
    this.color = vec3.create(c[0], c[1], c[2]);
    this.intensity = opts.intensity ?? 1;
  }
}
