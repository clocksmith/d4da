export class VerletCloth {
  constructor({ width = 8, height = 8, spacing = 0.25, origin = [0, 0, 0], damping = 0.98, gravity = [0, -9.8, 0] } = {}) {
    this.cols = width;
    this.rows = height;
    this.spacing = spacing;
    this.origin = origin.slice();
    this.damping = damping;
    this.gravity = gravity.slice();
    this.particles = [];
    this.constraints = [];
    this.pinned = new Set();

    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const x = origin[0] + c * spacing;
        const y = origin[1] - r * spacing;
        const z = origin[2];
        this.particles.push({ pos: [x, y, z], prev: [x, y, z] });
      }
    }
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const i = r * width + c;
        if (c < width - 1) this.constraints.push({ a: i, b: i + 1, rest: spacing });
        if (r < height - 1) this.constraints.push({ a: i, b: i + width, rest: spacing });
        if (c < width - 1 && r < height - 1) {
          this.constraints.push({ a: i, b: i + width + 1, rest: spacing * Math.SQRT2 });
          this.constraints.push({ a: i + 1, b: i + width, rest: spacing * Math.SQRT2 });
        }
      }
    }
  }

  pin(index) { this.pinned.add(index); }
  pinTopRow() { for (let c = 0; c < this.cols; c++) this.pinned.add(c); }
  pinCorners() {
    this.pinned.add(0);
    this.pinned.add(this.cols - 1);
  }

  applyWind(direction, strength = 1) {
    const ax = direction[0] * strength;
    const ay = direction[1] * strength;
    const az = direction[2] * strength;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.pinned.has(i)) continue;
      const p = this.particles[i];
      p.pos[0] += ax * 0.0001;
      p.pos[1] += ay * 0.0001;
      p.pos[2] += az * 0.0001;
    }
  }

  step(dt) {
    const dt2 = dt * dt;
    const g = this.gravity;
    const damp = this.damping;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.pinned.has(i)) continue;
      const p = this.particles[i];
      const vx = (p.pos[0] - p.prev[0]) * damp;
      const vy = (p.pos[1] - p.prev[1]) * damp;
      const vz = (p.pos[2] - p.prev[2]) * damp;
      p.prev[0] = p.pos[0]; p.prev[1] = p.pos[1]; p.prev[2] = p.pos[2];
      p.pos[0] += vx + g[0] * dt2;
      p.pos[1] += vy + g[1] * dt2;
      p.pos[2] += vz + g[2] * dt2;
    }
    for (let iter = 0; iter < 4; iter++) {
      for (const c of this.constraints) {
        const pa = this.particles[c.a];
        const pb = this.particles[c.b];
        const dx = pb.pos[0] - pa.pos[0];
        const dy = pb.pos[1] - pa.pos[1];
        const dz = pb.pos[2] - pa.pos[2];
        const dist = Math.hypot(dx, dy, dz) || 1;
        const diff = (dist - c.rest) / dist * 0.5;
        const ax = this.pinned.has(c.a) ? 0 : 1;
        const bx = this.pinned.has(c.b) ? 0 : 1;
        const total = ax + bx || 1;
        if (ax) {
          pa.pos[0] += dx * diff * (ax / total);
          pa.pos[1] += dy * diff * (ax / total);
          pa.pos[2] += dz * diff * (ax / total);
        }
        if (bx) {
          pb.pos[0] -= dx * diff * (bx / total);
          pb.pos[1] -= dy * diff * (bx / total);
          pb.pos[2] -= dz * diff * (bx / total);
        }
      }
    }
  }

  positions() { return this.particles.map((p) => p.pos.slice()); }
}

export class Rope extends VerletCloth {
  constructor({ length = 16, spacing = 0.2, origin = [0, 0, 0], damping = 0.98 } = {}) {
    super({ width: length, height: 1, spacing, origin, damping });
    this.pin(0);
  }
}
