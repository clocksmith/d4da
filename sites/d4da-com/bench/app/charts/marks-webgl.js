// WebGL2 instanced mark renderer. One draw call renders every mark as a quad whose
// fragment shader carves the status shape, so shape and color both reach the pixels.
// Event-driven: it redraws only when asked (data, size, theme, selection). It never
// runs an animation loop, and suspend() releases the frame so a running benchmark on
// the same device is not competing with the dashboard.
const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;      // unit quad corner in [-1,1]
layout(location=1) in vec2 position;    // pixel position of the mark center
layout(location=2) in float radius;     // pixel radius
layout(location=3) in float shape;      // 0 circle, 1 ring, 2 square, 3 triangle, 4 diamond, 5 cross
layout(location=4) in vec4 color;
layout(location=5) in float selected;
uniform vec2 viewport;
out vec2 vLocal; flat out float vShape; out vec4 vColor; flat out float vSelected; flat out float vRadius;
void main() {
  float pad = radius + 3.0;
  vec2 px = position + corner * pad;
  vec2 clip = (px / viewport) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vLocal = corner * pad; vShape = shape; vColor = color; vSelected = selected; vRadius = radius;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vLocal; flat in float vShape; in vec4 vColor; flat in float vSelected; flat in float vRadius;
out vec4 outColor;
float sdCircle(vec2 p, float r) { return length(p) - r; }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdDiamond(vec2 p, float r) { return (abs(p.x) + abs(p.y)) - r; }
float sdTriangle(vec2 p, float r) {
  const float k = sqrt(3.0);
  p.x = abs(p.x) - r; p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}
float sdSegment(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
void main() {
  vec2 p = vLocal; float r = vRadius; float d;
  int shape = int(vShape + 0.5);
  if (shape == 2) d = sdBox(p, vec2(r * 0.9));
  else if (shape == 3) d = sdTriangle(vec2(p.x, -p.y), r * 1.1);
  else if (shape == 4) d = sdDiamond(p, r * 1.15);
  else if (shape == 5) d = min(sdSegment(p, vec2(-r, -r), vec2(r, r)), sdSegment(p, vec2(-r, r), vec2(r, -r))) - 1.1;
  else d = sdCircle(p, r);
  float aa = 1.0;
  float alpha;
  if (shape == 1) { alpha = 1.0 - smoothstep(0.0, aa, abs(d + 1.2) - 1.2); }
  else alpha = 1.0 - smoothstep(0.0, aa, d);
  if (vSelected > 0.5) { float ringD = abs(sdCircle(p, r + 4.0)) - 1.0; alpha = max(alpha, 1.0 - smoothstep(0.0, aa, ringD)); }
  if (alpha <= 0.002) discard;
  outColor = vec4(vColor.rgb, vColor.a * alpha);
}`;

export const SHAPE_INDEX = { circle: 0, ring: 1, square: 2, triangle: 3, diamond: 4, cross: 5 };

export function createMarkRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = link(gl);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const instance = gl.createBuffer();
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instance);
  const STRIDE = 9 * 4;
  const attrs = [[1, 2, 0], [2, 1, 8], [3, 1, 12], [4, 4, 16], [5, 1, 32]];
  for (const [loc, size, offset] of attrs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE, offset); gl.vertexAttribDivisor(loc, 1); }
  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const viewportLoc = gl.getUniformLocation(program, 'viewport');

  let count = 0;
  let data = new Float32Array(0);
  let suspended = false;
  let lost = false;
  let positions = [];
  const listeners = new Set();
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); lost = true; for (const fn of listeners) fn('lost'); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; for (const fn of listeners) fn('restored'); });

  function setMarks(marks) {
    count = marks.length;
    positions = marks.map(m => ({ id: m.id, x: m.x, y: m.y }));
    data = new Float32Array(count * 9);
    marks.forEach((m, i) => {
      const o = i * 9;
      data[o] = m.x; data[o + 1] = m.y; data[o + 2] = m.r ?? 4; data[o + 3] = SHAPE_INDEX[m.shape] ?? 0;
      data[o + 4] = m.color[0]; data[o + 5] = m.color[1]; data[o + 6] = m.color[2]; data[o + 7] = m.color[3] ?? 1;
      data[o + 8] = m.selected ? 1 : 0;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, instance);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  function setSelected(id) {
    for (let i = 0; i < count; i++) data[i * 9 + 8] = positions[i].id === id ? 1 : 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, instance);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  function draw() {
    if (suspended || lost) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform2f(viewportLoc, canvas.clientWidth, canvas.clientHeight);
    gl.bindVertexArray(vao);
    if (count) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
    return true;
  }

  return {
    gl,
    setMarks,
    setSelected,
    draw,
    suspend() { suspended = true; gl.clear(gl.COLOR_BUFFER_BIT); },
    resume() { suspended = false; },
    get suspended() { return suspended; },
    get lost() { return lost; },
    onContext(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Exposed for the parity fixture: the exact pixel centers the shader received.
    debugPositions() { return positions.slice(); },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

function link(gl) {
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
  return program;
}

// Resolves CSS custom properties into RGBA arrays once per theme change.
export function cssColor(name, fallback = [0.5, 0.5, 0.5, 1]) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  const m = /rgba?\(([^)]+)\)/.exec(rgb);
  if (!m) return fallback;
  const parts = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255, parts[3] ?? 1];
}
