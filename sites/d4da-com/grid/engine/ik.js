function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vlen(v) { return Math.hypot(v[0], v[1], v[2]); }
function vnorm(v) { const l = vlen(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vcross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vscale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }

export function solveTwoBoneIK({ root, mid, end, target, poleHint = [0, 1, 0] }) {
  const upper = vsub(mid, root);
  const lower = vsub(end, mid);
  const a = vlen(upper);
  const b = vlen(lower);
  const targetVec = vsub(target, root);
  const c = Math.min(a + b - 1e-4, vlen(targetVec));
  const dir = vnorm(targetVec);

  const cosAngleAtRoot = (a * a + c * c - b * b) / (2 * a * c);
  const cosAngleAtMid = (a * a + b * b - c * c) / (2 * a * b);
  const angleRoot = Math.acos(Math.max(-1, Math.min(1, cosAngleAtRoot)));
  const angleMid = Math.acos(Math.max(-1, Math.min(1, cosAngleAtMid)));

  const planeNormal = vnorm(vcross(dir, poleHint));
  const sideways = vnorm(vcross(planeNormal, dir));

  const newMid = vadd(root,
    vadd(
      vscale(dir, Math.cos(angleRoot) * a),
      vscale(sideways, Math.sin(angleRoot) * a),
    ),
  );
  const lowerDir = vnorm(vsub(target, newMid));
  const newEnd = vadd(newMid, vscale(lowerDir, b));

  return { mid: newMid, end: newEnd, angleRoot, angleMid: Math.PI - angleMid };
}

export function ccdSolve({ joints, target, iterations = 12, tolerance = 1e-3 }) {
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = joints.length - 2; i >= 0; i--) {
      const end = joints[joints.length - 1];
      if (vlen(vsub(end, target)) < tolerance) return joints;
      const j = joints[i];
      const toEnd = vnorm(vsub(end, j));
      const toTarget = vnorm(vsub(target, j));
      const axis = vcross(toEnd, toTarget);
      const axisLen = vlen(axis);
      if (axisLen < 1e-6) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, vdot(toEnd, toTarget))));
      const k = vscale(axis, 1 / axisLen);
      for (let q = i + 1; q < joints.length; q++) {
        joints[q] = rotateAroundAxis(vsub(joints[q], j), k, angle);
        joints[q] = vadd(joints[q], j);
      }
    }
  }
  return joints;
}

function rotateAroundAxis(v, k, theta) {
  const cos = Math.cos(theta), sin = Math.sin(theta);
  const dot = vdot(k, v);
  return vadd(
    vadd(vscale(v, cos), vscale(vcross(k, v), sin)),
    vscale(k, dot * (1 - cos)),
  );
}

export function lookAtRotation(forward, up = [0, 1, 0]) {
  const f = vnorm(forward);
  const r = vnorm(vcross(up, f));
  const u = vcross(f, r);
  const out = new Float32Array(16);
  out[0] = r[0]; out[4] = r[1]; out[8]  = r[2];
  out[1] = u[0]; out[5] = u[1]; out[9]  = u[2];
  out[2] = f[0]; out[6] = f[1]; out[10] = f[2];
  out[15] = 1;
  return out;
}
