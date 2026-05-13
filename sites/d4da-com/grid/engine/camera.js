import { vec3, mat4 } from './math.js';

export class Camera {
  constructor() {
    this.position = vec3.create(0, 4, 10);
    this.yaw = -Math.PI / 2;
    this.pitch = -0.2;
    this.fov = Math.PI / 3;
    this.near = 0.1;
    this.far = 2000;
    this.speed = 12;
    this.lookSpeed = 0.0025;
    this.viewProj = mat4.create();
    this.view = mat4.create();
    this.proj = mat4.create();
  }

  forward() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    return vec3.create(cp * cy, sp, cp * sy);
  }

  right() {
    return vec3.normalize(vec3.cross(this.forward(), vec3.create(0, 1, 0)));
  }

  lookAt(target) {
    const dir = vec3.sub(vec3.create(...target), this.position);
    const len = vec3.length(dir) || 1;
    this.yaw = Math.atan2(dir[2], dir[0]);
    this.pitch = Math.asin(dir[1] / len);
  }

  update(input, dt, aspect) {
    const [dx, dy] = input.consumeMouse();
    this.yaw += dx * this.lookSpeed;
    this.pitch -= dy * this.lookSpeed;
    const lim = Math.PI / 2 - 0.01;
    if (this.pitch > lim) this.pitch = lim;
    if (this.pitch < -lim) this.pitch = -lim;

    const f = this.forward();
    const r = this.right();
    const speed = this.speed * (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') ? 4 : 1);
    let move = vec3.create(0, 0, 0);
    if (input.keys.has('KeyW') || input.keys.has('ArrowUp'))    move = vec3.add(move, f);
    if (input.keys.has('KeyS') || input.keys.has('ArrowDown'))  move = vec3.sub(move, f);
    if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) move = vec3.add(move, r);
    if (input.keys.has('KeyA') || input.keys.has('ArrowLeft'))  move = vec3.sub(move, r);
    if (input.keys.has('Space'))                                move = vec3.add(move, vec3.create(0, 1, 0));
    if (input.keys.has('ControlLeft') || input.keys.has('KeyQ')) move = vec3.sub(move, vec3.create(0, 1, 0));
    if (vec3.length(move) > 0) {
      move = vec3.scale(vec3.normalize(move), speed * dt);
      this.position = vec3.add(this.position, move);
    }

    const target = vec3.add(this.position, this.forward());
    mat4.lookAt(this.view, this.position, target, vec3.create(0, 1, 0));
    mat4.perspective(this.proj, this.fov, aspect, this.near, this.far);
    mat4.multiply(this.viewProj, this.proj, this.view);
  }
}
