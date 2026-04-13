import { SYSTEM_NODES } from './route-config.js';

const GRID_SIZE = 82;
const FIELD_RANGE = 7.25;
const TRANSITION_MS = 1350;
const MAX_DPR = 1.6;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function lerp(from, to, t) {
  return from + (to - from) * t;
}

function easeInOutCubic(t) {
  return t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function mixArray(from, to, t) {
  return from.map((value, index) => lerp(value, to[index], t));
}

function signedNoise(x, z) {
  const seed = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return (seed - Math.floor(seed)) * 2 - 1;
}

function projectPoint(x, y, z, camera, pointer, width, height) {
  const yaw = camera.yaw + pointer.x * 0.16;
  const pitch = camera.pitch + pointer.y * -0.08;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const rx = x * cosYaw - z * sinYaw;
  const rz = x * sinYaw + z * cosYaw;

  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const ry = y * cosPitch - rz * sinPitch;
  const depth = rz * cosPitch + y * sinPitch + camera.distance;
  const invDepth = 1 / Math.max(depth, 0.7);
  const perspective = camera.scale * invDepth;

  return {
    screenX: width * 0.5 + rx * width * 0.28 * perspective,
    screenY: height * camera.horizon - ry * height * 0.38 * perspective,
    clipX: ((width * 0.5 + rx * width * 0.28 * perspective) / width) * 2 - 1,
    clipY: 1 - (((height * camera.horizon - ry * height * 0.38 * perspective) / height) * 2),
    depth,
  };
}

function pickNode(nodeId) {
  return SYSTEM_NODES.find((node) => node.id === nodeId) || null;
}

function buildRouteNodes(route) {
  return SYSTEM_NODES.map((node) => ({
    ...node,
    focal: route.scene.highlights.includes(node.id),
    weight: route.scene.highlights.includes(node.id) ? 1 : 0.58,
  }));
}

function blendScene(a, b, t) {
  return {
    accent: mixArray(a.accent, b.accent, t),
    accentSoft: mixArray(a.accentSoft, b.accentSoft, t),
    line: mixArray(a.line, b.line, t),
    baseDark: mixArray(a.baseDark, b.baseDark, t),
    baseLight: mixArray(a.baseLight, b.baseLight, t),
    camera: {
      yaw: lerp(a.camera.yaw, b.camera.yaw, t),
      pitch: lerp(a.camera.pitch, b.camera.pitch, t),
      distance: lerp(a.camera.distance, b.camera.distance, t),
      scale: lerp(a.camera.scale, b.camera.scale, t),
      horizon: lerp(a.camera.horizon, b.camera.horizon, t),
    },
    weights: {
      world: lerp(a.weights.world, b.weights.world, t),
      rails: lerp(a.weights.rails, b.weights.rails, t),
      replication: lerp(a.weights.replication, b.weights.replication, t),
      strata: lerp(a.weights.strata, b.weights.strata, t),
      shafts: lerp(a.weights.shafts, b.weights.shafts, t),
      pulse: lerp(a.weights.pulse, b.weights.pulse, t),
    },
    params: {
      flowFreq: lerp(a.params.flowFreq, b.params.flowFreq, t),
      ringFreq: lerp(a.params.ringFreq, b.params.ringFreq, t),
      railFreq: lerp(a.params.railFreq, b.params.railFreq, t),
      layerFreq: lerp(a.params.layerFreq, b.params.layerFreq, t),
      nodeTension: lerp(a.params.nodeTension, b.params.nodeTension, t),
      pulseSpeed: lerp(a.params.pulseSpeed, b.params.pulseSpeed, t),
    },
  };
}

function sampleField(x, z, time, scene, routeNodes, pointerAttractor) {
  const flow =
    Math.sin((x * scene.params.flowFreq + z * scene.params.flowFreq * 0.74) - time * scene.params.pulseSpeed * 0.9) *
    Math.cos((z * scene.params.flowFreq * 0.58) + time * 0.14);
  const cross =
    Math.sin((x + z * 0.42) * scene.params.flowFreq * 0.7 + time * 0.11) *
    Math.sin((z - x * 0.18) * scene.params.flowFreq * 0.52 - time * 0.09);
  const rails =
    Math.exp(-Math.pow(Math.sin(x * scene.params.railFreq + time * 0.22), 2) * 4.4) +
    0.68 * Math.exp(-Math.pow(Math.sin(z * scene.params.railFreq * 0.78 - time * 0.18), 2) * 5.2) -
    0.92;
  const mirrored =
    Math.sin(Math.abs(x) * scene.params.railFreq * 0.88 + time * 0.08) *
    Math.cos((z * 0.92) - time * 0.18);
  const branchLineA = Math.sin(x * 0.78 + time * 0.17) * 1.7;
  const branchLineB = -Math.sin(x * 0.86 - time * 0.14) * 1.45;
  const branch =
    Math.exp(-Math.abs(z - branchLineA) * 1.8) +
    Math.exp(-Math.abs(z - branchLineB) * 1.9) -
    0.85;
  const strata =
    Math.sin(z * scene.params.layerFreq + Math.sin(x * 0.52) * 0.45 + time * 0.05) * 0.7 +
    Math.sin(z * scene.params.layerFreq * 2.2 - time * 0.08) * 0.3;
  const shafts =
    Math.exp(-Math.abs(x + 2.4) * 2.4) * Math.cos(z * 1.2 - time * 0.15) +
    Math.exp(-Math.abs(x - 2.1) * 2.1) * Math.sin(z * 1.35 + time * 0.18);
  const noise = signedNoise(x * 0.55 + time * 0.02, z * 0.55 - time * 0.02) * 0.16;

  let height =
    scene.weights.world * (flow * 0.62 + cross * 0.32)
    + scene.weights.rails * (rails * 0.56)
    + scene.weights.replication * (mirrored * 0.4 + branch * 0.28)
    + scene.weights.strata * strata * 0.42
    + scene.weights.shafts * shafts * 0.24
    + noise * 0.18;

  let energy = 0;
  for (const node of routeNodes) {
    const dx = x - node.x;
    const dz = z - node.z;
    const distance = Math.hypot(dx, dz);
    const well = Math.exp(-distance * scene.params.nodeTension);
    const pulse = 0.5 + 0.5 * Math.sin(distance * scene.params.ringFreq - time * scene.params.pulseSpeed * (1.3 + node.weight * 0.2));
    height += well * (node.focal ? 0.95 : 0.45) * (pulse - 0.32);
    energy += well * pulse * (node.focal ? 1.1 : 0.42);
  }

  if (pointerAttractor) {
    const pd = Math.hypot(x - pointerAttractor.x, z - pointerAttractor.z);
    const influence = Math.exp(-pd * 1.55);
    height += influence * 0.42;
    energy += influence * 0.58;
  }

  return {
    height,
    energy: clamp01((energy * scene.weights.pulse) / 2.7),
  };
}

class WebGLMeshRenderer {
  constructor(canvas, gridSize) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { alpha: false, antialias: true, depth: true });
    this.gridSize = gridSize;
    this.vertexStride = 6;
    this.vertexData = new Float32Array(gridSize * gridSize * this.vertexStride);
    this.program = null;
    this.locations = {};
    this.vertexBuffer = null;
    this.triangleIndexBuffer = null;
    this.lineIndexBuffer = null;
    this.triangleCount = 0;
    this.lineCount = 0;
    if (this.gl) {
      this.init();
    }
  }

  init() {
    const gl = this.gl;
    const vertexShaderSource = `
      attribute vec3 aClip;
      attribute float aHeight;
      attribute float aEnergy;
      attribute float aFade;
      varying float vHeight;
      varying float vEnergy;
      varying float vFade;
      varying float vDepth;
      void main() {
        vHeight = aHeight;
        vEnergy = aEnergy;
        vFade = aFade;
        vDepth = aClip.z;
        gl_Position = vec4(aClip, 1.0);
      }
    `;
    const fragmentShaderSource = `
      precision highp float;
      varying float vHeight;
      varying float vEnergy;
      varying float vFade;
      varying float vDepth;
      uniform vec3 uBaseDark;
      uniform vec3 uBaseLight;
      uniform vec3 uAccent;
      uniform vec3 uAccentSoft;
      uniform vec3 uLine;
      uniform float uLinePass;
      void main() {
        float heightCurve = smoothstep(0.02, 1.0, vHeight);
        float depthFog = smoothstep(-0.75, 0.95, vDepth);
        float energyGlow = smoothstep(0.14, 1.0, vEnergy);
        vec3 baseColor = mix(uBaseDark, uBaseLight, heightCurve);
        vec3 surfaceColor = mix(baseColor, uAccentSoft, energyGlow * 0.16);
        vec3 lineColor = mix(uLine, uAccent, energyGlow * 0.72);
        vec3 color = mix(surfaceColor, lineColor, uLinePass);
        color = mix(color, uBaseDark, depthFog * 0.12);
        float alpha = mix(0.82, 0.62, uLinePass) * vFade;
        alpha += energyGlow * mix(0.02, 0.12, uLinePass);
        gl_FragColor = vec4(color, alpha);
      }
    `;

    const program = gl.createProgram();
    const vs = this.compileShader(gl.VERTEX_SHADER, vertexShaderSource);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Failed to link world mesh shader.');
    }
    this.program = program;
    this.locations = {
      aClip: gl.getAttribLocation(program, 'aClip'),
      aHeight: gl.getAttribLocation(program, 'aHeight'),
      aEnergy: gl.getAttribLocation(program, 'aEnergy'),
      aFade: gl.getAttribLocation(program, 'aFade'),
      uBaseDark: gl.getUniformLocation(program, 'uBaseDark'),
      uBaseLight: gl.getUniformLocation(program, 'uBaseLight'),
      uAccent: gl.getUniformLocation(program, 'uAccent'),
      uAccentSoft: gl.getUniformLocation(program, 'uAccentSoft'),
      uLine: gl.getUniformLocation(program, 'uLine'),
      uLinePass: gl.getUniformLocation(program, 'uLinePass'),
    };

    this.vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertexData.byteLength, gl.DYNAMIC_DRAW);

    const triangleIndices = [];
    const lineIndices = [];
    for (let row = 0; row < this.gridSize - 1; row++) {
      for (let col = 0; col < this.gridSize - 1; col++) {
        const a = row * this.gridSize + col;
        const b = a + 1;
        const c = a + this.gridSize;
        const d = c + 1;
        triangleIndices.push(a, c, d, a, d, b);
      }
    }
    for (let row = 0; row < this.gridSize; row++) {
      for (let col = 0; col < this.gridSize - 1; col++) {
        const a = row * this.gridSize + col;
        lineIndices.push(a, a + 1);
      }
    }
    for (let col = 0; col < this.gridSize; col++) {
      for (let row = 0; row < this.gridSize - 1; row++) {
        const a = row * this.gridSize + col;
        lineIndices.push(a, a + this.gridSize);
      }
    }

    this.triangleIndexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triangleIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(triangleIndices), gl.STATIC_DRAW);
    this.triangleCount = triangleIndices.length;

    this.lineIndexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lineIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(lineIndices), gl.STATIC_DRAW);
    this.lineCount = lineIndices.length;

    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }

  compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'Failed to compile shader.');
    }
    return shader;
  }

  resize(width, height) {
    const gl = this.gl;
    gl.viewport(0, 0, width, height);
  }

  draw(frame) {
    const gl = this.gl;
    gl.clearColor(frame.scene.baseDark[0], frame.scene.baseDark[1], frame.scene.baseDark[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    gl.uniform3fv(this.locations.uBaseDark, frame.scene.baseDark);
    gl.uniform3fv(this.locations.uBaseLight, frame.scene.baseLight);
    gl.uniform3fv(this.locations.uAccent, frame.scene.accent);
    gl.uniform3fv(this.locations.uAccentSoft, frame.scene.accentSoft);
    gl.uniform3fv(this.locations.uLine, frame.scene.line);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.vertexData);

    const stride = this.vertexStride * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(this.locations.aClip);
    gl.vertexAttribPointer(this.locations.aClip, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.locations.aHeight);
    gl.vertexAttribPointer(this.locations.aHeight, 1, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(this.locations.aEnergy);
    gl.vertexAttribPointer(this.locations.aEnergy, 1, gl.FLOAT, false, stride, 4 * 4);
    gl.enableVertexAttribArray(this.locations.aFade);
    gl.vertexAttribPointer(this.locations.aFade, 1, gl.FLOAT, false, stride, 5 * 4);

    gl.uniform1f(this.locations.uLinePass, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triangleIndexBuffer);
    gl.drawElements(gl.TRIANGLES, this.triangleCount, gl.UNSIGNED_SHORT, 0);

    gl.uniform1f(this.locations.uLinePass, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.lineIndexBuffer);
    gl.drawElements(gl.LINES, this.lineCount, gl.UNSIGNED_SHORT, 0);
  }
}

class CanvasFallbackRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize() {}

  draw(frame) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    ctx.clearRect(0, 0, width, height);
    const bg = frame.scene.baseDark.map((channel) => Math.round(channel * 255));
    ctx.fillStyle = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`;
    ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = Math.max(0.8, width * 0.0007);
    const clipToPixel = (value, size) => ((value + 1) * 0.5) * size;

    for (let row = 0; row < GRID_SIZE; row++) {
      ctx.beginPath();
      for (let col = 0; col < GRID_SIZE; col++) {
        const index = (row * GRID_SIZE + col) * 6;
        const x = clipToPixel(frame.vertexData[index], width);
        const y = clipToPixel(-frame.vertexData[index + 1], height);
        if (col === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.line[0] * 255)}, ${Math.round(frame.scene.line[1] * 255)}, ${Math.round(frame.scene.line[2] * 255)}, 0.12)`;
      ctx.stroke();
    }

    for (let col = 0; col < GRID_SIZE; col++) {
      ctx.beginPath();
      for (let row = 0; row < GRID_SIZE; row++) {
        const index = (row * GRID_SIZE + col) * 6;
        const x = clipToPixel(frame.vertexData[index], width);
        const y = clipToPixel(-frame.vertexData[index + 1], height);
        if (row === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.line[0] * 255)}, ${Math.round(frame.scene.line[1] * 255)}, ${Math.round(frame.scene.line[2] * 255)}, 0.12)`;
      ctx.stroke();
    }

    ctx.fillStyle = `rgba(${Math.round(frame.scene.accent[0] * 255)}, ${Math.round(frame.scene.accent[1] * 255)}, ${Math.round(frame.scene.accent[2] * 255)}, 0.18)`;
    for (const marker of frame.markers) {
      ctx.beginPath();
      ctx.arc(marker.screenX, marker.screenY, marker.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export class SharedWorldRenderer {
  constructor({ canvas, overlayCanvas, route, previousRouteId = null, onMarkerHover, onMarkerClick }) {
    this.canvas = canvas;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');
    this.route = route;
    this.previousRouteId = previousRouteId;
    this.onMarkerHover = onMarkerHover;
    this.onMarkerClick = onMarkerClick;
    this.pointer = { x: 0, y: 0, active: false };
    this.pointerField = null;
    this.drag = { active: false, x: 0, y: 0 };
    this.hoveredMarkerId = null;
    this.animationFrame = 0;
    this.handleResizeBound = this.handleResize.bind(this);
    this.startTime = performance.now();
    this.transitionStart = performance.now();
    this.routeNodes = buildRouteNodes(route);
    this.previousRoute = previousRouteId;
    this.fromRouteConfig = null;
    this.currentFrame = null;

    try {
      this.renderer = new WebGLMeshRenderer(canvas, GRID_SIZE);
      this.capability = 'webgl';
    } catch {
      this.renderer = new CanvasFallbackRenderer(canvas);
      this.capability = 'fallback';
    }
    if (!this.renderer || (this.renderer instanceof WebGLMeshRenderer && !this.renderer.gl)) {
      this.renderer = new CanvasFallbackRenderer(canvas);
      this.capability = 'fallback';
    }
  }

  setTransitionSource(routeConfig) {
    this.fromRouteConfig = routeConfig;
    this.transitionStart = performance.now();
  }

  start() {
    this.handleResize();
    window.addEventListener('resize', this.handleResizeBound);
    this.bindInput();
    this.loop();
  }

  destroy() {
    window.removeEventListener('resize', this.handleResizeBound);
    cancelAnimationFrame(this.animationFrame);
  }

  bindInput() {
    this.canvas.addEventListener('pointermove', (event) => this.onPointerMove(event));
    this.canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    window.addEventListener('pointerup', () => this.onPointerUp());
    this.canvas.addEventListener('pointerleave', () => this.onPointerLeave());
    this.canvas.addEventListener('click', (event) => this.onClick(event));
  }

  handleResize() {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const width = Math.floor(window.innerWidth * dpr);
    const height = Math.floor(window.innerHeight * dpr);
    this.canvas.width = width;
    this.canvas.height = height;
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.overlayCanvas.width = width;
    this.overlayCanvas.height = height;
    this.overlayCanvas.style.width = `${window.innerWidth}px`;
    this.overlayCanvas.style.height = `${window.innerHeight}px`;
    this.renderer.resize(width, height);
  }

  onPointerMove(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    this.pointer.x = x - 0.5;
    this.pointer.y = y - 0.5;
    this.pointer.active = true;
    if (this.drag.active) {
      const dx = event.clientX - this.drag.x;
      const dy = event.clientY - this.drag.y;
      this.pointer.x += dx / rect.width * 0.45;
      this.pointer.y += dy / rect.height * 0.3;
    }
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.canvas.classList.toggle('is-dragging', this.drag.active);
  }

  onPointerDown(event) {
    this.drag.active = true;
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.canvas.classList.add('is-dragging');
  }

  onPointerUp() {
    this.drag.active = false;
    this.canvas.classList.remove('is-dragging');
  }

  onPointerLeave() {
    this.pointer.active = false;
    this.drag.active = false;
    this.canvas.classList.remove('is-dragging');
  }

  onClick(event) {
    if (!this.currentFrame) return;
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    const x = (event.clientX - rect.left) * scaleX;
    const y = (event.clientY - rect.top) * scaleY;
    const marker = this.currentFrame.markers.find((entry) => Math.hypot(entry.screenX - x, entry.screenY - y) <= entry.radius + 12);
    if (marker && typeof this.onMarkerClick === 'function') {
      this.onMarkerClick(marker);
    }
  }

  getScene(now) {
    if (!this.fromRouteConfig) {
      return this.route.scene;
    }
    const elapsed = clamp01((now - this.transitionStart) / TRANSITION_MS);
    const eased = easeInOutCubic(elapsed);
    return blendScene(this.fromRouteConfig.scene, this.route.scene, eased);
  }

  buildFrame(now) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    const time = (now - this.startTime) * 0.001;
    const scene = this.getScene(now);
    const routeNodes = buildRouteNodes(this.route);
    const vertexData = this.renderer.vertexData || new Float32Array(GRID_SIZE * GRID_SIZE * 6);
    const markers = [];
    let minHeight = Infinity;
    let maxHeight = -Infinity;

    this.pointerField = this.pointer.active
      ? {
          x: this.pointer.x * FIELD_RANGE * 0.8,
          z: this.pointer.y * FIELD_RANGE * 0.8,
        }
      : null;

    const samples = new Array(GRID_SIZE * GRID_SIZE);
    for (let row = 0; row < GRID_SIZE; row++) {
      const z = lerp(-FIELD_RANGE, FIELD_RANGE, row / (GRID_SIZE - 1));
      for (let col = 0; col < GRID_SIZE; col++) {
        const x = lerp(-FIELD_RANGE, FIELD_RANGE, col / (GRID_SIZE - 1));
        const sample = sampleField(x, z, time, scene, routeNodes, this.pointerField);
        samples[row * GRID_SIZE + col] = { x, z, ...sample };
        minHeight = Math.min(minHeight, sample.height);
        maxHeight = Math.max(maxHeight, sample.height);
      }
    }

    const heightRange = Math.max(maxHeight - minHeight, 0.0001);
    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        const index = row * GRID_SIZE + col;
        const sample = samples[index];
        const right = samples[row * GRID_SIZE + Math.min(col + 1, GRID_SIZE - 1)];
        const down = samples[Math.min(row + 1, GRID_SIZE - 1) * GRID_SIZE + col];
        const slope = Math.min(1, Math.abs(right.height - sample.height) + Math.abs(down.height - sample.height));
        const projected = projectPoint(sample.x, sample.height, sample.z, scene.camera, this.pointer, width, height);
        const heightNorm = (sample.height - minHeight) / heightRange;
        const fade = clamp01(1.08 - (projected.depth - 5.5) * 0.05);
        const offset = index * 6;
        vertexData[offset] = projected.clipX;
        vertexData[offset + 1] = projected.clipY;
        vertexData[offset + 2] = clamp(((projected.depth / 22) * 2) - 1, -0.98, 0.96);
        vertexData[offset + 3] = heightNorm;
        vertexData[offset + 4] = clamp01(sample.energy + slope * 0.18);
        vertexData[offset + 5] = fade;
      }
    }

    for (const node of routeNodes) {
      const projected = projectPoint(node.x, 0.42, node.z, scene.camera, this.pointer, width, height);
      markers.push({
        ...node,
        screenX: projected.screenX,
        screenY: projected.screenY,
        radius: node.focal ? 9 : 7,
        depth: projected.depth,
      });
    }

    return {
      width,
      height,
      time,
      scene,
      vertexData,
      markers,
      routeNodes,
    };
  }

  drawOverlay(frame) {
    const ctx = this.overlayCtx;
    const width = this.overlayCanvas.width;
    const height = this.overlayCanvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (this.route.id === 'home') {
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.line[0] * 255)}, ${Math.round(frame.scene.line[1] * 255)}, ${Math.round(frame.scene.line[2] * 255)}, 0.16)`;
      ctx.lineWidth = Math.max(1, width * 0.0012);
      ctx.beginPath();
      for (let index = 0; index < frame.markers.length; index++) {
        const current = frame.markers[index];
        const next = frame.markers[(index + 1) % frame.markers.length];
        const cx = (current.screenX + next.screenX) * 0.5;
        const cy = (current.screenY + next.screenY) * 0.5 - height * 0.04;
        if (index === 0) {
          ctx.moveTo(current.screenX, current.screenY);
        }
        ctx.quadraticCurveTo(cx, cy, next.screenX, next.screenY);
      }
      ctx.closePath();
      ctx.stroke();
    }

    if (this.route.id === 'doe') {
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.accent[0] * 255)}, ${Math.round(frame.scene.accent[1] * 255)}, ${Math.round(frame.scene.accent[2] * 255)}, 0.18)`;
      ctx.lineWidth = Math.max(1, width * 0.001);
      for (const node of frame.markers) {
        ctx.beginPath();
        ctx.moveTo(node.screenX - width * 0.04, node.screenY);
        ctx.lineTo(node.screenX + width * 0.04, node.screenY);
        ctx.moveTo(node.screenX, node.screenY - height * 0.03);
        ctx.lineTo(node.screenX, node.screenY + height * 0.03);
        ctx.stroke();
      }
    }

    if (this.route.id === 'reploid') {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(1, width * 0.0009);
      for (const node of frame.markers) {
        ctx.beginPath();
        ctx.moveTo(width * 0.5, height * 0.52);
        ctx.bezierCurveTo(
          width * 0.5 + (node.screenX - width * 0.5) * 0.24,
          height * 0.46,
          width * 0.5 + (node.screenX - width * 0.5) * 0.72,
          node.screenY - height * 0.03,
          node.screenX,
          node.screenY
        );
        ctx.stroke();
      }
    }

    if (this.route.id === 'data') {
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.accentSoft[0] * 255)}, ${Math.round(frame.scene.accentSoft[1] * 255)}, ${Math.round(frame.scene.accentSoft[2] * 255)}, 0.16)`;
      ctx.lineWidth = Math.max(1, width * 0.0009);
      for (let layer = 0; layer < 9; layer++) {
        const y = height * (0.32 + layer * 0.045) + Math.sin(frame.time * 0.12 + layer) * height * 0.004;
        ctx.beginPath();
        ctx.moveTo(width * 0.12, y);
        ctx.bezierCurveTo(width * 0.32, y - 12, width * 0.68, y + 12, width * 0.88, y);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${Math.round(frame.scene.accent[0] * 255)}, ${Math.round(frame.scene.accent[1] * 255)}, ${Math.round(frame.scene.accent[2] * 255)}, 0.16)`;
      for (const node of frame.markers) {
        ctx.beginPath();
        ctx.moveTo(node.screenX, height * 0.22);
        ctx.lineTo(node.screenX, node.screenY);
        ctx.stroke();
      }
    }

    const markerStroke = `rgba(${Math.round(frame.scene.line[0] * 255)}, ${Math.round(frame.scene.line[1] * 255)}, ${Math.round(frame.scene.line[2] * 255)}, 0.86)`;
    const markerFill = `rgba(${Math.round(frame.scene.accent[0] * 255)}, ${Math.round(frame.scene.accent[1] * 255)}, ${Math.round(frame.scene.accent[2] * 255)}, 0.16)`;
    const activeFill = `rgba(${Math.round(frame.scene.accent[0] * 255)}, ${Math.round(frame.scene.accent[1] * 255)}, ${Math.round(frame.scene.accent[2] * 255)}, 0.34)`;
    ctx.font = `${Math.max(12, width * 0.009)}px "SF Mono", "IBM Plex Mono", monospace`;
    ctx.textBaseline = 'bottom';

    for (const marker of frame.markers) {
      const hovered = marker.id === this.hoveredMarkerId;
      ctx.beginPath();
      ctx.fillStyle = hovered || marker.focal ? activeFill : markerFill;
      ctx.strokeStyle = markerStroke;
      ctx.lineWidth = hovered ? 1.8 : 1.2;
      ctx.arc(marker.screenX, marker.screenY, marker.radius + (hovered ? 2 : 0), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = hovered ? 'rgba(255,255,255,0.98)' : 'rgba(255,255,255,0.74)';
      ctx.fillText(marker.label.toUpperCase(), marker.screenX + 14, marker.screenY - 10);
    }

    ctx.restore();
  }

  updateHover(frame) {
    if (!this.pointer.active) {
      if (this.hoveredMarkerId !== null) {
        this.hoveredMarkerId = null;
        this.onMarkerHover(null);
      }
      return;
    }
    const pointerX = (this.pointer.x + 0.5) * this.canvas.width;
    const pointerY = (this.pointer.y + 0.5) * this.canvas.height;
    const hovered =
      frame.markers.find((marker) => Math.hypot(marker.screenX - pointerX, marker.screenY - pointerY) <= marker.radius + 18) ||
      null;
    if (hovered?.id !== this.hoveredMarkerId) {
      this.hoveredMarkerId = hovered ? hovered.id : null;
      this.onMarkerHover(hovered);
    }
  }

  loop() {
    const now = performance.now();
    const frame = this.buildFrame(now);
    this.currentFrame = frame;
    this.renderer.draw(frame);
    this.updateHover(frame);
    this.drawOverlay(frame);
    this.animationFrame = requestAnimationFrame(() => this.loop());
  }
}
