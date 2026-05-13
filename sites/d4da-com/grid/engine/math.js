export const vec3 = {
  create: (x = 0, y = 0, z = 0) => new Float32Array([x, y, z]),
  set: (out, x, y, z) => { out[0] = x; out[1] = y; out[2] = z; return out; },
  add: (a, b) => new Float32Array([a[0] + b[0], a[1] + b[1], a[2] + b[2]]),
  sub: (a, b) => new Float32Array([a[0] - b[0], a[1] - b[1], a[2] - b[2]]),
  scale: (a, s) => new Float32Array([a[0] * s, a[1] * s, a[2] * s]),
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => new Float32Array([
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]),
  length: (a) => Math.hypot(a[0], a[1], a[2]),
  normalize: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return new Float32Array([a[0] / l, a[1] / l, a[2] / l]);
  },
};

export const mat4 = {
  create: () => {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  identity: (out) => {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  },
  perspective: (out, fovy, aspect, near, far) => {
    const f = 1 / Math.tan(fovy / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = far / (near - far);
    out[11] = -1;
    out[14] = (far * near) / (near - far);
    return out;
  },
  lookAt: (out, eye, center, up) => {
    const z = vec3.normalize(vec3.sub(eye, center));
    const x = vec3.normalize(vec3.cross(up, z));
    const y = vec3.cross(z, x);
    out[0] = x[0]; out[4] = x[1]; out[8] = x[2];  out[12] = -vec3.dot(x, eye);
    out[1] = y[0]; out[5] = y[1]; out[9] = y[2];  out[13] = -vec3.dot(y, eye);
    out[2] = z[0]; out[6] = z[1]; out[10] = z[2]; out[14] = -vec3.dot(z, eye);
    out[3] = 0;    out[7] = 0;    out[11] = 0;    out[15] = 1;
    return out;
  },
  multiply: (out, a, b) => {
    const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
    const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
    const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    let b0, b1, b2, b3;
    b0 = b[0];  b1 = b[1];  b2 = b[2];  b3 = b[3];
    out[0]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[1]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[2]  = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[3]  = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[4];  b1 = b[5];  b2 = b[6];  b3 = b[7];
    out[4]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[5]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[6]  = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[7]  = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[8];  b1 = b[9];  b2 = b[10]; b3 = b[11];
    out[8]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[9]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
    out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    return out;
  },
  fromTRS: (out, t, r, s) => {
    const cx = Math.cos(r[0]), sx = Math.sin(r[0]);
    const cy = Math.cos(r[1]), sy = Math.sin(r[1]);
    const cz = Math.cos(r[2]), sz = Math.sin(r[2]);
    const m00 =  cy * cz;
    const m01 =  cy * sz;
    const m02 = -sy;
    const m10 = sx * sy * cz - cx * sz;
    const m11 = sx * sy * sz + cx * cz;
    const m12 = sx * cy;
    const m20 = cx * sy * cz + sx * sz;
    const m21 = cx * sy * sz - sx * cz;
    const m22 = cx * cy;
    out[0]  = m00 * s[0]; out[1]  = m01 * s[0]; out[2]  = m02 * s[0]; out[3]  = 0;
    out[4]  = m10 * s[1]; out[5]  = m11 * s[1]; out[6]  = m12 * s[1]; out[7]  = 0;
    out[8]  = m20 * s[2]; out[9]  = m21 * s[2]; out[10] = m22 * s[2]; out[11] = 0;
    out[12] = t[0];       out[13] = t[1];       out[14] = t[2];       out[15] = 1;
    return out;
  },
  normalFromMat4: (out, a, offset = 0) => {
    const m00 = a[0],  m01 = a[4],  m02 = a[8];
    const m10 = a[1],  m11 = a[5],  m12 = a[9];
    const m20 = a[2],  m21 = a[6],  m22 = a[10];
    const c00 =  (m11 * m22 - m12 * m21);
    const c01 = -(m10 * m22 - m12 * m20);
    const c02 =  (m10 * m21 - m11 * m20);
    const c10 = -(m01 * m22 - m02 * m21);
    const c11 =  (m00 * m22 - m02 * m20);
    const c12 = -(m00 * m21 - m01 * m20);
    const c20 =  (m01 * m12 - m02 * m11);
    const c21 = -(m00 * m12 - m02 * m10);
    const c22 =  (m00 * m11 - m01 * m10);
    const det = m00 * c00 + m01 * c01 + m02 * c02;
    if (!det) {
      out[offset+0] = 1; out[offset+1] = 0; out[offset+2] = 0; out[offset+3] = 0;
      out[offset+4] = 0; out[offset+5] = 1; out[offset+6] = 0; out[offset+7] = 0;
      out[offset+8] = 0; out[offset+9] = 0; out[offset+10] = 1; out[offset+11] = 0;
      out[offset+12] = 0; out[offset+13] = 0; out[offset+14] = 0; out[offset+15] = 1;
      return out;
    }
    const inv = 1 / det;
    out[offset+0]  = c00 * inv; out[offset+1]  = c10 * inv; out[offset+2]  = c20 * inv; out[offset+3]  = 0;
    out[offset+4]  = c01 * inv; out[offset+5]  = c11 * inv; out[offset+6]  = c21 * inv; out[offset+7]  = 0;
    out[offset+8]  = c02 * inv; out[offset+9]  = c12 * inv; out[offset+10] = c22 * inv; out[offset+11] = 0;
    out[offset+12] = 0;         out[offset+13] = 0;         out[offset+14] = 0;         out[offset+15] = 1;
    return out;
  },
  inverse: (out, a) => {
    const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
    const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
    const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;
    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    const id = 1 / det;
    out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * id;
    out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * id;
    out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * id;
    out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * id;
    out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * id;
    out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * id;
    out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * id;
    out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * id;
    out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * id;
    out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * id;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * id;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * id;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * id;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * id;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * id;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * id;
    return out;
  },
};
