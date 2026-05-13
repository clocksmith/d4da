import { mat4 } from './math.js';
import { InstancedMesh } from './mesh.js';

export class Inspector {
  constructor({ scene, camera, canvas, panel } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.panel = panel;
    this.invVP = mat4.create();
    this.selected = null;
    this._listener = null;
    this.bind();
  }

  bind() {
    if (!this.canvas) return;
    this._listener = (event) => {
      if (!event.altKey) return;
      const rect = this.canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      this.pickAt(sx / rect.width, sy / rect.height);
    };
    this.canvas.addEventListener('click', this._listener);
  }

  destroy() {
    if (this._listener) this.canvas.removeEventListener('click', this._listener);
    this._listener = null;
  }

  pickAt(u, v) {
    const ndcX = u * 2 - 1;
    const ndcY = -(v * 2 - 1);
    mat4.inverse(this.invVP, this.camera.viewProj);
    const near = unprojectPoint(this.invVP, ndcX, ndcY, 0);
    const far = unprojectPoint(this.invVP, ndcX, ndcY, 1);
    const dir = normalize(sub(far, near));
    let bestT = Infinity;
    let bestHit = null;
    for (const mesh of this.scene.meshes) {
      const aabb = aabbFor(mesh);
      if (!aabb) continue;
      const hit = rayAABB(near, dir, aabb);
      if (hit != null && hit < bestT) {
        bestT = hit;
        bestHit = mesh;
      }
    }
    this.selected = bestHit;
    this.render();
  }

  render() {
    if (!this.panel) return;
    if (!this.selected) {
      this.panel.innerHTML = '<div class="inspector-empty">alt+click an object to inspect</div>';
      this.panel.classList.add('empty');
      return;
    }
    const m = this.selected;
    const mat = m.material || {};
    const isInstanced = m instanceof InstancedMesh;
    const lines = [
      isInstanced ? `instanced (${m.instanceCount})` : 'mesh',
      mat.id ? `material: ${mat.id}` : 'material: <inline>',
      `baseColor: ${formatColor(mat.baseColor)}`,
      `roughness: ${(mat.roughness ?? 0).toFixed(2)}  metallic: ${(mat.metallic ?? 0).toFixed(2)}  ao: ${(mat.ao ?? 1).toFixed(2)}`,
      `emissive: ${(mat.emissiveStrength ?? 0).toFixed(2)}  fogStrength: ${(mat.fogStrength ?? 1).toFixed(2)}`,
      `texture: ${mat.textureId || '—'}  normal: ${mat.normalTextureId || '—'}`,
    ];
    if (!isInstanced) {
      const p = m.position;
      lines.push(`pos: ${p[0].toFixed(2)} ${p[1].toFixed(2)} ${p[2].toFixed(2)}`);
      const s = Array.isArray(m.scale) ? m.scale : [m.scale, m.scale, m.scale];
      lines.push(`scale: ${s[0].toFixed(2)} ${s[1].toFixed(2)} ${s[2].toFixed(2)}`);
    }
    this.panel.classList.remove('empty');
    this.panel.innerHTML = lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
  }
}

function aabbFor(mesh) {
  if (!mesh) return null;
  if (mesh instanceof InstancedMesh) {
    if (!mesh.instanceCount) return null;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const inst of mesh.instances) {
      const p = inst.position || [0, 0, 0];
      const r = (Array.isArray(inst.scale) ? Math.max(...inst.scale) : (inst.scale ?? 1));
      if (p[0] - r < minX) minX = p[0] - r;
      if (p[1] - r < minY) minY = p[1] - r;
      if (p[2] - r < minZ) minZ = p[2] - r;
      if (p[0] + r > maxX) maxX = p[0] + r;
      if (p[1] + r > maxY) maxY = p[1] + r;
      if (p[2] + r > maxZ) maxZ = p[2] + r;
    }
    return [minX, minY, minZ, maxX, maxY, maxZ];
  }
  const p = mesh.position;
  const r = Math.max(...(Array.isArray(mesh.scale) ? mesh.scale : [mesh.scale, mesh.scale, mesh.scale]));
  const halfExtent = Math.max(r, 0.5) * 1.4;
  return [p[0] - halfExtent, p[1] - halfExtent, p[2] - halfExtent, p[0] + halfExtent, p[1] + halfExtent, p[2] + halfExtent];
}

function rayAABB(origin, dir, aabb) {
  const [minX, minY, minZ, maxX, maxY, maxZ] = aabb;
  let tMin = -Infinity;
  let tMax = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = origin[i];
    const d = dir[i];
    const lo = aabb[i];
    const hi = aabb[i + 3];
    if (Math.abs(d) < 1e-6) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  if (tMax < 0) return null;
  return tMin > 0 ? tMin : tMax;
}

function unprojectPoint(invVP, x, y, z) {
  const px = invVP[0] * x + invVP[4] * y + invVP[8] * z + invVP[12];
  const py = invVP[1] * x + invVP[5] * y + invVP[9] * z + invVP[13];
  const pz = invVP[2] * x + invVP[6] * y + invVP[10] * z + invVP[14];
  const pw = invVP[3] * x + invVP[7] * y + invVP[11] * z + invVP[15];
  return [px / pw, py / pw, pz / pw];
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function formatColor(c) {
  if (!Array.isArray(c)) return '—';
  return `[${c[0].toFixed(2)} ${c[1].toFixed(2)} ${c[2].toFixed(2)}]`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
