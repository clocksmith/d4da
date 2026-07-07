(() => {
  const PALETTE_SIZE = 64;
  const MESH_VERTEX_STRIDE = 8;
  const WEBGPU_MESH_VERTEX_BYTES = 16;

  function createBlendState() {
    return {
      color: {
        srcFactor: 'src-alpha',
        dstFactor: 'one-minus-src-alpha',
        operation: 'add',
      },
      alpha: {
        srcFactor: 'one',
        dstFactor: 'one-minus-src-alpha',
        operation: 'add',
      },
    };
  }

  function adapterFeaturesList(adapter) {
    if (!adapter?.features || typeof adapter.features[Symbol.iterator] !== 'function') {
      return [];
    }
    return Array.from(adapter.features).sort();
  }

  function adapterHasFeature(adapter, feature) {
    return Boolean(adapter?.features && typeof adapter.features.has === 'function' && adapter.features.has(feature));
  }

  function resolveWebGPUFeatureProfile(adapter, enabledFeatures = []) {
    const adapterFeatures = adapterFeaturesList(adapter);
    const enabled = new Set(enabledFeatures);
    return {
      adapterFeatures,
      enabledFeatures: Array.from(enabled).sort(),
      shaderF16Available: adapterFeatures.includes('shader-f16'),
      shaderF16: enabled.has('shader-f16'),
      timestampQueryAvailable: adapterFeatures.includes('timestamp-query'),
      timestampQuery: enabled.has('timestamp-query'),
      subgroupsAvailable: adapterFeatures.includes('subgroups'),
      subgroups: enabled.has('subgroups'),
      indirectFirstInstanceAvailable: adapterFeatures.includes('indirect-first-instance'),
      indirectFirstInstance:
        enabled.has('indirect-first-instance'),
      multiDrawIndirect:
        adapterFeatures.includes('multi-draw-indirect') ||
        adapterFeatures.includes('chromium-experimental-multi-draw-indirect'),
      compactTerrainVertices: true,
      packedTerrainScalars: true,
      gpuProjection: true,
      gpuDrivenDrawLists: false,
      indirectDraw: false,
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    };
  }

  async function requestProfiledDevice(adapter) {
    const candidates = ['shader-f16', 'timestamp-query', 'subgroups'].filter((feature) =>
      adapterHasFeature(adapter, feature)
    );
    if (candidates.length) {
      try {
        const device = await adapter.requestDevice({ requiredFeatures: candidates });
        return { device, enabledFeatures: Array.from(device.features || candidates) };
      } catch (error) {
        console.warn('[d4da.com] WebGPU optional feature request failed; retrying core device.', error);
      }
    }
    const device = await adapter.requestDevice();
    return {
      device,
      enabledFeatures:
        device.features && typeof device.features[Symbol.iterator] === 'function'
          ? Array.from(device.features)
          : [],
    };
  }

  class SceneWebGLRenderer {
    constructor(canvasEl, geometry) {
      this.canvas = canvasEl;
      this.geometry = geometry;
      this.gl = null;
      this.programs = {
        tiles: null,
        lines: null,
        shadow: null,
        marble: null,
      };
      this.locations = {
        tiles: {},
        lines: {},
        shadow: {},
        marble: {},
      };
      this.vertexBuffer = null;
      this.triangleIndexBuffer = null;
      this.lineIndexBuffer = null;
      this.spriteVertexBuffer = null;
      this.spriteIndexBuffer = null;
      this.paletteTexture = null;
      this.paletteBytes = new Uint8Array(PALETTE_SIZE * 4);
      this.capability = 'webgl';
    }

    initialize() {
      const context = this.canvas.getContext('webgl', {
        alpha: false,
        antialias: true,
        depth: true,
      });
      if (!context) {
        return false;
      }
      this.gl = context;
      gl = context;

      this.initPrograms();
      this.initBuffers();

      const glContext = this.gl;
      glContext.disable(glContext.DITHER);
      glContext.enable(glContext.BLEND);
      glContext.blendFunc(glContext.SRC_ALPHA, glContext.ONE_MINUS_SRC_ALPHA);
      glContext.enable(glContext.DEPTH_TEST);
      glContext.depthFunc(glContext.LEQUAL);
      glContext.clearDepth(1.0);
      return true;
    }

    compileShader(type, source) {
      const glContext = this.gl;
      const shader = glContext.createShader(type);
      glContext.shaderSource(shader, source);
      glContext.compileShader(shader);
      if (!glContext.getShaderParameter(shader, glContext.COMPILE_STATUS)) {
        throw new Error(glContext.getShaderInfoLog(shader) || 'Failed to compile shader.');
      }
      return shader;
    }

    createProgram(vertexSource, fragmentSource) {
      const glContext = this.gl;
      const program = glContext.createProgram();
      glContext.attachShader(program, this.compileShader(glContext.VERTEX_SHADER, vertexSource));
      glContext.attachShader(program, this.compileShader(glContext.FRAGMENT_SHADER, fragmentSource));
      glContext.linkProgram(program);
      if (!glContext.getProgramParameter(program, glContext.LINK_STATUS)) {
        throw new Error(glContext.getProgramInfoLog(program) || 'Failed to link shader program.');
      }
      return program;
    }

    initPrograms() {
      const vertexSource = `
        attribute vec3 aClip;
        attribute float aHeight;
        attribute float aSlope;
        attribute float aFade;
        attribute vec2 aFieldPos;

        varying float vHeight;
        varying float vSlope;
        varying float vFade;
        varying vec2 vFieldPos;

        void main() {
          gl_Position = vec4(aClip, 1.0);
          vHeight = aHeight;
          vSlope = aSlope;
          vFade = aFade;
          vFieldPos = aFieldPos;
        }
      `;

      const tileFragmentSource = `
        precision highp float;

        varying float vHeight;
        varying float vSlope;
        varying float vFade;
        varying vec2 vFieldPos;

        uniform float uHeightMin;
        uniform float uHeightMax;
        uniform float uTileAlpha;
        uniform float uTintStrength;
        uniform float uPaletteStrength;
        uniform float uPaletteCount;
        uniform float uGlowStrength;
        uniform float uTime;
        uniform vec3 uTint;
        uniform vec3 uLineTint;
        uniform vec2 uGlowCenter;
        uniform sampler2D uPalette;

        vec3 samplePalette(float phase) {
          float count = max(uPaletteCount, 1.0);
          float scaled = phase * count;
          float idx = floor(scaled);
          float frac_t = scaled - idx;
          float u0 = (mod(idx, count) + 0.5) / 64.0;
          float u1 = (mod(idx + 1.0, count) + 0.5) / 64.0;
          vec3 c0 = texture2D(uPalette, vec2(u0, 0.5)).rgb;
          vec3 c1 = texture2D(uPalette, vec2(u1, 0.5)).rgb;
          return mix(c0, c1, smoothstep(0.0, 1.0, frac_t));
        }

        void main() {
          float fade = clamp(vFade, 0.0, 1.0);
          float range = max(uHeightMax - uHeightMin, 0.0001);
          float depth = clamp((vHeight - uHeightMin) / range, 0.0, 1.0);
          float slope = clamp(vSlope * 0.65, 0.0, 1.0);

          float broad = smoothstep(0.0, 0.82, depth);
          float baseTone = mix(0.10, 0.90, broad);
          float peakLift = 0.10 * smoothstep(0.82, 1.0, depth);
          float slopeAtten = 0.08 * slope * (1.0 - smoothstep(0.90, 1.0, depth));
          float tone = clamp(baseTone + peakLift - slopeAtten, 0.10, 1.0);
          vec3 grayscale = vec3(tone);
          vec3 tinted = mix(grayscale, uTint * tone, uTintStrength);

          float paletteMask = uPaletteStrength * smoothstep(0.18, 0.9, depth) * (1.0 - slope * 0.28);
          if (uPaletteCount > 0.5 && paletteMask > 0.001) {
            float waveA = 0.5 + 0.5 * sin(vFieldPos.x * 0.34 + vFieldPos.y * 0.21 + uTime * 0.46);
            float waveB = 0.5 + 0.5 * sin(vFieldPos.x * 0.18 - vFieldPos.y * 0.31 - uTime * 0.37 + 1.7);
            float phase = fract(waveA * 0.6 + waveB * 0.4);
            vec3 palColor = samplePalette(phase);
            tinted = mix(tinted, palColor * tone, paletteMask * 0.65);
          }

          float glowDist = length(vFieldPos - uGlowCenter);
          float glowFalloff = exp(-glowDist * glowDist / 8.0);
          tinted += vec3(0.12, 0.14, 0.22) * uGlowStrength * glowFalloff * (0.6 + 0.4 * sin(uTime * 2.8));
          float alphaCurve = depth * depth;
          float alpha = clamp(mix(1.44, 0.48, alphaCurve), 0.0, 1.0);
          gl_FragColor = vec4(tinted, uTileAlpha * alpha * fade);
        }
      `;

      const lineFragmentSource = `
        precision highp float;

        varying float vFade;
        uniform float uLineAlpha;
        uniform vec3 uLineTint;

        void main() {
          gl_FragColor = vec4(uLineTint, uLineAlpha * clamp(vFade, 0.0, 1.0));
        }
      `;

      const spriteVertexSource = `
        attribute vec2 aCorner;

        uniform vec2 uViewport;
        uniform vec2 uCenter;
        uniform vec2 uRadius;
        uniform float uDepth;

        varying vec2 vCorner;

        void main() {
          vec2 posPx = uCenter + aCorner * uRadius;
          vec2 clip = vec2(
            (posPx.x / max(uViewport.x, 1.0)) * 2.0 - 1.0,
            1.0 - (posPx.y / max(uViewport.y, 1.0)) * 2.0
          );
          gl_Position = vec4(clip, uDepth, 1.0);
          vCorner = aCorner;
        }
      `;

      const shadowFragmentSource = `
        precision highp float;

        varying vec2 vCorner;
        uniform float uOpacity;

        void main() {
          float r2 = dot(vCorner, vCorner);
          if (r2 > 1.0) discard;
          float fade = smoothstep(1.0, 0.0, r2);
          gl_FragColor = vec4(0.0, 0.0, 0.0, 0.28 * fade * uOpacity);
        }
      `;

      const marbleFragmentSource = `
        precision highp float;

        varying vec2 vCorner;
        uniform vec2 uSlope;
        uniform float uOpacity;

        void main() {
          float r2 = dot(vCorner, vCorner);
          if (r2 > 1.0) discard;

          float nz = sqrt(max(0.0, 1.0 - r2));
          vec3 normal = normalize(vec3(vCorner.x, -vCorner.y, nz));
          vec3 lightDir = normalize(vec3(-0.34 - uSlope.x * 0.18, 0.46 + uSlope.y * 0.12, 0.88));
          float diffuse = clamp(dot(normal, lightDir), 0.0, 1.0);
          float rim = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.0);
          float spec = pow(max(dot(reflect(-lightDir, normal), vec3(0.0, 0.0, 1.0)), 0.0), 24.0);
          vec3 base = mix(vec3(0.07, 0.075, 0.09), vec3(0.24, 0.26, 0.3), diffuse);
          vec3 color = base + vec3(spec * 0.62) + vec3(rim * 0.04);
          gl_FragColor = vec4(color, uOpacity);
        }
      `;

      this.programs.tiles = this.createProgram(vertexSource, tileFragmentSource);
      this.programs.lines = this.createProgram(vertexSource, lineFragmentSource);
      this.programs.shadow = this.createProgram(spriteVertexSource, shadowFragmentSource);
      this.programs.marble = this.createProgram(spriteVertexSource, marbleFragmentSource);

      [
        'uHeightMin',
        'uHeightMax',
        'uTileAlpha',
        'uTintStrength',
        'uPaletteStrength',
        'uPaletteCount',
        'uGlowStrength',
        'uTime',
        'uTint',
        'uLineTint',
        'uGlowCenter',
        'uPalette',
      ].forEach((name) => {
        this.locations.tiles[name] = this.gl.getUniformLocation(this.programs.tiles, name);
      });
      ['aClip', 'aHeight', 'aSlope', 'aFade', 'aFieldPos'].forEach((name) => {
        this.locations.tiles[name] = this.gl.getAttribLocation(this.programs.tiles, name);
        this.locations.lines[name] = this.gl.getAttribLocation(this.programs.lines, name);
      });
      ['uLineAlpha', 'uLineTint'].forEach((name) => {
        this.locations.lines[name] = this.gl.getUniformLocation(this.programs.lines, name);
      });
      ['uViewport', 'uCenter', 'uRadius', 'uDepth', 'uOpacity'].forEach((name) => {
        this.locations.shadow[name] = this.gl.getUniformLocation(this.programs.shadow, name);
      });
      this.locations.shadow.aCorner = this.gl.getAttribLocation(this.programs.shadow, 'aCorner');
      ['uViewport', 'uCenter', 'uRadius', 'uDepth', 'uSlope', 'uOpacity'].forEach((name) => {
        this.locations.marble[name] = this.gl.getUniformLocation(this.programs.marble, name);
      });
      this.locations.marble.aCorner = this.gl.getAttribLocation(this.programs.marble, 'aCorner');

      this.paletteTexture = this.gl.createTexture();
      this.gl.activeTexture(this.gl.TEXTURE0);
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.paletteTexture);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.REPEAT);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        PALETTE_SIZE,
        1,
        0,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        this.paletteBytes
      );
    }

    initBuffers() {
      const glContext = this.gl;
      this.vertexBuffer = glContext.createBuffer();
      glContext.bindBuffer(glContext.ARRAY_BUFFER, this.vertexBuffer);
      glContext.bufferData(
        glContext.ARRAY_BUFFER,
        this.geometry.vertexCapacity * Float32Array.BYTES_PER_ELEMENT,
        glContext.DYNAMIC_DRAW
      );

      this.triangleIndexBuffer = glContext.createBuffer();
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.triangleIndexBuffer);
      glContext.bufferData(glContext.ELEMENT_ARRAY_BUFFER, this.geometry.triangleIndices, glContext.STATIC_DRAW);

      this.lineIndexBuffer = glContext.createBuffer();
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.lineIndexBuffer);
      glContext.bufferData(glContext.ELEMENT_ARRAY_BUFFER, this.geometry.lineIndices, glContext.STATIC_DRAW);

      this.spriteVertexBuffer = glContext.createBuffer();
      glContext.bindBuffer(glContext.ARRAY_BUFFER, this.spriteVertexBuffer);
      glContext.bufferData(
        glContext.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        glContext.STATIC_DRAW
      );

      this.spriteIndexBuffer = glContext.createBuffer();
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.spriteIndexBuffer);
      glContext.bufferData(
        glContext.ELEMENT_ARRAY_BUFFER,
        new Uint16Array([0, 1, 2, 2, 1, 3]),
        glContext.STATIC_DRAW
      );
    }

    bindVertexLayout(locations) {
      const glContext = this.gl;
      const stride = MESH_VERTEX_STRIDE * Float32Array.BYTES_PER_ELEMENT;
      glContext.bindBuffer(glContext.ARRAY_BUFFER, this.vertexBuffer);

      glContext.enableVertexAttribArray(locations.aClip);
      glContext.vertexAttribPointer(locations.aClip, 3, glContext.FLOAT, false, stride, 0);
      glContext.enableVertexAttribArray(locations.aHeight);
      glContext.vertexAttribPointer(locations.aHeight, 1, glContext.FLOAT, false, stride, 3 * 4);
      glContext.enableVertexAttribArray(locations.aSlope);
      glContext.vertexAttribPointer(locations.aSlope, 1, glContext.FLOAT, false, stride, 4 * 4);
      glContext.enableVertexAttribArray(locations.aFade);
      glContext.vertexAttribPointer(locations.aFade, 1, glContext.FLOAT, false, stride, 5 * 4);
      glContext.enableVertexAttribArray(locations.aFieldPos);
      glContext.vertexAttribPointer(locations.aFieldPos, 2, glContext.FLOAT, false, stride, 6 * 4);
    }

    bindSpriteLayout(location) {
      const glContext = this.gl;
      glContext.bindBuffer(glContext.ARRAY_BUFFER, this.spriteVertexBuffer);
      glContext.enableVertexAttribArray(location);
      glContext.vertexAttribPointer(location, 2, glContext.FLOAT, false, 2 * Float32Array.BYTES_PER_ELEMENT, 0);
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.spriteIndexBuffer);
    }

    drawShadowSprite(sprite) {
      const glContext = this.gl;
      glContext.useProgram(this.programs.shadow);
      this.bindSpriteLayout(this.locations.shadow.aCorner);
      glContext.uniform2f(this.locations.shadow.uViewport, this.canvas.width, this.canvas.height);
      glContext.uniform2f(this.locations.shadow.uCenter, sprite.shadowCenterX, sprite.shadowCenterY);
      glContext.uniform2f(this.locations.shadow.uRadius, sprite.shadowRadiusX, sprite.shadowRadiusY);
      glContext.uniform1f(this.locations.shadow.uDepth, sprite.shadowDepth);
      glContext.uniform1f(this.locations.shadow.uOpacity, sprite.opacity);
      glContext.drawElements(glContext.TRIANGLES, 6, glContext.UNSIGNED_SHORT, 0);
    }

    drawMarbleSprite(sprite) {
      const glContext = this.gl;
      glContext.useProgram(this.programs.marble);
      this.bindSpriteLayout(this.locations.marble.aCorner);
      glContext.uniform2f(this.locations.marble.uViewport, this.canvas.width, this.canvas.height);
      glContext.uniform2f(this.locations.marble.uCenter, sprite.centerX, sprite.centerY);
      glContext.uniform2f(this.locations.marble.uRadius, sprite.radius, sprite.radius);
      glContext.uniform1f(this.locations.marble.uDepth, sprite.depth);
      glContext.uniform2f(this.locations.marble.uSlope, sprite.slopeX, sprite.slopeZ);
      glContext.uniform1f(this.locations.marble.uOpacity, sprite.opacity);
      glContext.drawElements(glContext.TRIANGLES, 6, glContext.UNSIGNED_SHORT, 0);
    }

    resize(width, height) {
      if (!this.gl) return;
      this.gl.viewport(0, 0, width, height);
    }

    uploadPalette(frame) {
      const palette = frame.mesh.paletteColors;
      for (let index = 0; index < PALETTE_SIZE; index += 1) {
        const source = index * 4;
        this.paletteBytes[source] = Math.round((palette[source] || 0) * 255);
        this.paletteBytes[source + 1] = Math.round((palette[source + 1] || 0) * 255);
        this.paletteBytes[source + 2] = Math.round((palette[source + 2] || 0) * 255);
        this.paletteBytes[source + 3] = Math.round((palette[source + 3] || 0) * 255);
      }

      this.gl.activeTexture(this.gl.TEXTURE0);
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.paletteTexture);
      this.gl.texSubImage2D(
        this.gl.TEXTURE_2D,
        0,
        0,
        0,
        PALETTE_SIZE,
        1,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        this.paletteBytes
      );
    }

    draw(frame) {
      const glContext = this.gl;
      glContext.clearColor(
        frame.clearColor[0],
        frame.clearColor[1],
        frame.clearColor[2],
        1
      );
      glContext.clear(glContext.COLOR_BUFFER_BIT | glContext.DEPTH_BUFFER_BIT);
      glContext.bindBuffer(glContext.ARRAY_BUFFER, this.vertexBuffer);
      glContext.bufferSubData(glContext.ARRAY_BUFFER, 0, frame.mesh.vertexData);
      this.uploadPalette(frame);

      glContext.enable(glContext.BLEND);
      glContext.blendFunc(glContext.SRC_ALPHA, glContext.ONE_MINUS_SRC_ALPHA);
      glContext.enable(glContext.DEPTH_TEST);
      glContext.depthFunc(glContext.LEQUAL);
      glContext.depthMask(true);

      glContext.useProgram(this.programs.tiles);
      this.bindVertexLayout(this.locations.tiles);
      glContext.uniform1f(this.locations.tiles.uHeightMin, frame.mesh.heightMin);
      glContext.uniform1f(this.locations.tiles.uHeightMax, frame.mesh.heightMax);
      glContext.uniform1f(this.locations.tiles.uTileAlpha, frame.mesh.tileAlpha);
      glContext.uniform1f(this.locations.tiles.uTintStrength, frame.mesh.tintStrength);
      glContext.uniform1f(this.locations.tiles.uPaletteStrength, frame.mesh.paletteStrength);
      glContext.uniform1f(this.locations.tiles.uPaletteCount, frame.mesh.paletteCount);
      glContext.uniform1f(this.locations.tiles.uGlowStrength, frame.mesh.glowStrength);
      glContext.uniform1f(this.locations.tiles.uTime, frame.mesh.timeSec);
      glContext.uniform3fv(this.locations.tiles.uTint, frame.mesh.tint);
      glContext.uniform3fv(this.locations.tiles.uLineTint, frame.mesh.lineTint);
      glContext.uniform2f(
        this.locations.tiles.uGlowCenter,
        frame.mesh.glowCenter[0],
        frame.mesh.glowCenter[1]
      );
      glContext.uniform1i(this.locations.tiles.uPalette, 0);
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.triangleIndexBuffer);
      glContext.drawElements(
        glContext.TRIANGLES,
        this.geometry.triangleIndices.length,
        glContext.UNSIGNED_SHORT,
        0
      );

      glContext.depthMask(false);
      glContext.useProgram(this.programs.lines);
      this.bindVertexLayout(this.locations.lines);
      glContext.uniform1f(this.locations.lines.uLineAlpha, frame.mesh.lineAlpha);
      glContext.uniform3fv(this.locations.lines.uLineTint, frame.mesh.lineTint);
      glContext.bindBuffer(glContext.ELEMENT_ARRAY_BUFFER, this.lineIndexBuffer);
      glContext.drawElements(
        glContext.LINES,
        this.geometry.lineIndices.length,
        glContext.UNSIGNED_SHORT,
        0
      );

      if (frame.marble) {
        glContext.depthMask(false);
        this.drawShadowSprite(frame.marble);
        this.drawMarbleSprite(frame.marble);
      }

      glContext.depthMask(true);
    }
  }

  class SceneWebGPURenderer {
    constructor(canvasEl, geometry) {
      this.canvas = canvasEl;
      this.geometry = geometry;
      this.adapter = null;
      this.device = null;
      this.context = null;
      this.format = null;
      this.uniformBuffer = null;
      this.uniformData = new Float32Array(296);
      this.vertexBuffer = null;
      this.triangleIndexBuffer = null;
      this.lineIndexBuffer = null;
      this.spriteVertexBuffer = null;
      this.spriteIndexBuffer = null;
      this.shadowSpriteUniformBuffer = null;
      this.marbleSpriteUniformBuffer = null;
      this.spriteUniformData = new Float32Array(12);
      this.bindGroupLayout = null;
      this.bindGroup = null;
      this.spriteBindGroupLayout = null;
      this.shadowSpriteBindGroup = null;
      this.marbleSpriteBindGroup = null;
      this.depthTexture = null;
      this.depthView = null;
      this.profile = resolveWebGPUFeatureProfile(null);
      this.timestampQuerySet = null;
      this.timestampResolveBuffer = null;
      this.timestampReadBuffer = null;
      this.timestampPending = false;
      this.frameIndex = 0;
      this.pipelines = {
        opaqueTiles: null,
        alphaTiles: null,
        lines: null,
        shadow: null,
        marble: null,
      };
      this.capability = 'webgpu';
    }

    async initialize() {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        return false;
      }

      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        return false;
      }

      const requestedDevice = await requestProfiledDevice(adapter);
      const device = requestedDevice.device;
      const context = this.canvas.getContext('webgpu');
      if (!context) {
        try {
          device?.destroy?.();
        } catch {
          // ignore
        }
        return false;
      }

      this.adapter = adapter;
      this.device = device;
      this.profile = resolveWebGPUFeatureProfile(adapter, requestedDevice.enabledFeatures);
      this.context = context;
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.configureContext();
      this.initBuffers();
      this.initProfiling();
      this.initPipelines();
      return true;
    }

    getProfile() {
      return {
        capability: this.capability,
        ...this.profile,
        lastGpuPassMs: this.profile.lastGpuPassMs ?? null,
      };
    }

    configureContext() {
      this.context.configure({
        device: this.device,
        format: this.format,
        alphaMode: 'opaque',
      });
      this.createDepthAttachment(this.canvas.width, this.canvas.height);
    }

    createDepthAttachment(width, height) {
      if (this.depthTexture) {
        this.depthTexture.destroy();
      }
      this.depthTexture = this.device.createTexture({
        size: {
          width: Math.max(1, width),
          height: Math.max(1, height),
        },
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.depthView = this.depthTexture.createView();
    }

    resize(width, height) {
      if (!this.context) return;
      this.configureContext();
      this.createDepthAttachment(width, height);
    }

    initBuffers() {
      this.vertexBuffer = this.device.createBuffer({
        size:
          this.geometry.webgpuVertexByteLength ||
          this.geometry.vertexCapacity * Float32Array.BYTES_PER_ELEMENT,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.triangleIndexBuffer = this.device.createBuffer({
        size: this.geometry.triangleIndices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      this.lineIndexBuffer = this.device.createBuffer({
        size: this.geometry.lineIndices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      this.spriteVertexBuffer = this.device.createBuffer({
        size: 8 * Float32Array.BYTES_PER_ELEMENT,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      this.spriteIndexBuffer = this.device.createBuffer({
        size: 6 * Uint16Array.BYTES_PER_ELEMENT,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      this.uniformBuffer = this.device.createBuffer({
        size: this.uniformData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      this.shadowSpriteUniformBuffer = this.device.createBuffer({
        size: this.spriteUniformData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      this.marbleSpriteUniformBuffer = this.device.createBuffer({
        size: this.spriteUniformData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      this.device.queue.writeBuffer(this.triangleIndexBuffer, 0, this.geometry.triangleIndices);
      this.device.queue.writeBuffer(this.lineIndexBuffer, 0, this.geometry.lineIndices);
      this.device.queue.writeBuffer(
        this.spriteVertexBuffer,
        0,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])
      );
      this.device.queue.writeBuffer(
        this.spriteIndexBuffer,
        0,
        new Uint16Array([0, 1, 2, 2, 1, 3])
      );
    }

    initProfiling() {
      if (!this.profile.timestampQuery || typeof GPUBufferUsage === 'undefined') {
        return;
      }
      try {
        this.timestampQuerySet = this.device.createQuerySet({ type: 'timestamp', count: 2 });
        this.timestampResolveBuffer = this.device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        });
        this.timestampReadBuffer = this.device.createBuffer({
          size: 16,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
      } catch (error) {
        console.warn('[d4da.com] WebGPU timestamp profiling unavailable.', error);
        this.profile.timestampQuery = false;
        this.timestampQuerySet = null;
        this.timestampResolveBuffer = null;
        this.timestampReadBuffer = null;
      }
    }

    shouldProfileFrame() {
      const shouldProfile =
        Boolean(this.timestampQuerySet && this.timestampResolveBuffer && this.timestampReadBuffer) &&
        !this.timestampPending &&
        this.frameIndex % 30 === 0;
      this.frameIndex += 1;
      return shouldProfile;
    }

    readTimestampProfile() {
      if (!this.timestampReadBuffer || typeof GPUMapMode === 'undefined') {
        this.timestampPending = false;
        return;
      }
      this.timestampReadBuffer
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const mapped = this.timestampReadBuffer.getMappedRange();
          const values = new BigUint64Array(mapped);
          const delta = values[1] > values[0] ? values[1] - values[0] : 0n;
          this.profile.lastGpuPassMs = Number(delta) / 1000000;
          this.timestampReadBuffer.unmap();
          this.timestampPending = false;
        })
        .catch((error) => {
          console.warn('[d4da.com] WebGPU timestamp read failed.', error);
          try {
            if (this.timestampReadBuffer.mapState === 'mapped') {
              this.timestampReadBuffer.unmap();
            }
          } catch {
            // ignore
          }
          this.timestampPending = false;
        });
    }

    initPipelines() {
      const shaderModule = this.device.createShaderModule({
        code: `
          struct SceneUniforms {
            heightMin: f32,
            heightMax: f32,
            tileAlpha: f32,
            lineAlpha: f32,
            tintStrength: f32,
            paletteStrength: f32,
            paletteCount: f32,
            glowStrength: f32,
            time: f32,
            _pad0: vec3<f32>,
            tint: vec4<f32>,
            lineTint: vec4<f32>,
            glowCenter: vec4<f32>,
            viewportAndOffset: vec4<f32>,
            projectionA: vec4<f32>,
            projectionB: vec4<f32>,
            palette: array<vec4<f32>, 64>,
          };

          @group(0) @binding(0) var<uniform> uniforms: SceneUniforms;

          struct VertexInput {
            @location(0) fieldPos: vec2<f32>,
            @location(1) heightSlope: vec2<f32>,
            @location(2) fadePad: vec2<f32>,
          };

          struct VertexOutput {
            @builtin(position) position: vec4<f32>,
            @location(0) height: f32,
            @location(1) slope: f32,
            @location(2) fade: f32,
            @location(3) fieldPos: vec2<f32>,
          };

          @vertex
          fn vertexMain(input: VertexInput) -> VertexOutput {
            var output: VertexOutput;
            let rotation = uniforms.projectionA.x;
            let pitch = uniforms.projectionA.y;
            let cameraScale = uniforms.projectionA.z;
            let slopeScale = uniforms.projectionA.w;
            let xScale = uniforms.projectionB.x;
            let yScale = uniforms.projectionB.y;
            let x = input.fieldPos.x;
            let z = input.fieldPos.y;
            let h = input.heightSlope.x;
            let cx = x * cos(rotation) - z * sin(rotation);
            let cy = x * sin(rotation) + z * cos(rotation);
            let cp = cos(pitch);
            let sp = sin(pitch);
            let cyTilted = cy * cp - h * sp;
            let hTilted = h * cp + cy * sp;
            let perspective = 1.0 / max(1.0 + 0.06 * cyTilted + 0.05, 0.28);
            let xTerm = cx * xScale * cameraScale * perspective;
            let yTerm =
              -hTilted * yScale * cameraScale +
              (-cyTilted * slopeScale * cameraScale) * perspective;
            let viewport = max(uniforms.viewportAndOffset.xy, vec2<f32>(1.0, 1.0));
            let sx = viewport.x * 0.5 + uniforms.viewportAndOffset.z + xTerm;
            let sy = viewport.y * uniforms.viewportAndOffset.w + yTerm;
            let clip = vec2<f32>((sx / viewport.x) * 2.0 - 1.0, 1.0 - (sy / viewport.y) * 2.0);
            let depth = clamp(0.5 + cyTilted * 0.012, 0.0, 0.995);
            output.position = vec4<f32>(clip, depth, 1.0);
            output.height = input.heightSlope.x;
            output.slope = input.heightSlope.y;
            output.fade = input.fadePad.x;
            output.fieldPos = input.fieldPos;
            return output;
          }

          fn samplePalette(phase: f32) -> vec3<f32> {
            let count = max(u32(uniforms.paletteCount), 1u);
            let scaled = phase * f32(count);
            let idx = floor(scaled);
            let fracT = scaled - idx;
            let i0 = u32(idx) % count;
            let i1 = (i0 + 1u) % count;
            let c0 = uniforms.palette[i0].rgb;
            let c1 = uniforms.palette[i1].rgb;
            return mix(c0, c1, smoothstep(0.0, 1.0, fracT));
          }

          @fragment
          fn tileFragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
            let fade = clamp(input.fade, 0.0, 1.0);
            let range = max(uniforms.heightMax - uniforms.heightMin, 0.0001);
            let depth = clamp((input.height - uniforms.heightMin) / range, 0.0, 1.0);
            let slope = clamp(input.slope * 0.65, 0.0, 1.0);

            let broad = smoothstep(0.0, 0.82, depth);
            let baseTone = mix(0.10, 0.90, broad);
            let peakLift = 0.10 * smoothstep(0.82, 1.0, depth);
            let slopeAtten = 0.08 * slope * (1.0 - smoothstep(0.90, 1.0, depth));
            let tone = clamp(baseTone + peakLift - slopeAtten, 0.10, 1.0);
            let grayscale = vec3<f32>(tone, tone, tone);
            var tinted = mix(grayscale, uniforms.tint.rgb * tone, uniforms.tintStrength);

            let paletteMask = uniforms.paletteStrength * smoothstep(0.18, 0.9, depth) * (1.0 - slope * 0.28);
            if (uniforms.paletteCount > 0.5 && paletteMask > 0.001) {
              let waveA = 0.5 + 0.5 * sin(input.fieldPos.x * 0.34 + input.fieldPos.y * 0.21 + uniforms.time * 0.46);
              let waveB = 0.5 + 0.5 * sin(input.fieldPos.x * 0.18 - input.fieldPos.y * 0.31 - uniforms.time * 0.37 + 1.7);
              let phase = fract(waveA * 0.6 + waveB * 0.4);
              let palColor = samplePalette(phase);
              tinted = mix(tinted, palColor * tone, paletteMask * 0.65);
            }

            let glowDist = distance(input.fieldPos, uniforms.glowCenter.xy);
            let glowFalloff = exp(-glowDist * glowDist / 8.0);
            tinted += vec3<f32>(0.12, 0.14, 0.22) * uniforms.glowStrength * glowFalloff * (0.6 + 0.4 * sin(uniforms.time * 2.8));
            let alphaCurve = depth * depth;
            let alpha = clamp(mix(1.44, 0.48, alphaCurve), 0.0, 1.0);
            return vec4<f32>(tinted, uniforms.tileAlpha * alpha * fade);
          }

          @fragment
          fn lineFragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
            let alpha = uniforms.lineAlpha * clamp(input.fade, 0.0, 1.0);
            return vec4<f32>(uniforms.lineTint.rgb, alpha);
          }
        `,
      });

      this.bindGroupLayout = this.device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
            buffer: { type: 'uniform' },
          },
        ],
      });

      const pipelineLayout = this.device.createPipelineLayout({
        bindGroupLayouts: [this.bindGroupLayout],
      });

      const vertexBuffers = [
        {
          arrayStride: WEBGPU_MESH_VERTEX_BYTES,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float16x2' },
            { shaderLocation: 2, offset: 12, format: 'float16x2' },
          ],
        },
      ];

      const commonDescriptor = {
        layout: pipelineLayout,
        vertex: {
          module: shaderModule,
          entryPoint: 'vertexMain',
          buffers: vertexBuffers,
        },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: 'less-equal',
          depthWriteEnabled: true,
        },
        primitive: {
          cullMode: 'none',
        },
        multisample: {
          count: 1,
        },
      };

      this.pipelines.opaqueTiles = this.device.createRenderPipeline({
        ...commonDescriptor,
        fragment: {
          module: shaderModule,
          entryPoint: 'tileFragmentMain',
          targets: [{ format: this.format, blend: createBlendState() }],
        },
        primitive: {
          topology: 'triangle-list',
          cullMode: 'none',
        },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: 'less-equal',
          depthWriteEnabled: true,
        },
      });

      this.pipelines.alphaTiles = this.device.createRenderPipeline({
        ...commonDescriptor,
        fragment: {
          module: shaderModule,
          entryPoint: 'tileFragmentMain',
          targets: [{ format: this.format, blend: createBlendState() }],
        },
        primitive: {
          topology: 'triangle-list',
          cullMode: 'none',
        },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: 'less-equal',
          depthWriteEnabled: true,
        },
      });

      this.pipelines.lines = this.device.createRenderPipeline({
        ...commonDescriptor,
        fragment: {
          module: shaderModule,
          entryPoint: 'lineFragmentMain',
          targets: [{ format: this.format, blend: createBlendState() }],
        },
        primitive: {
          topology: 'line-list',
          cullMode: 'none',
        },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: 'less-equal',
          depthWriteEnabled: false,
        },
      });

      this.bindGroup = this.device.createBindGroup({
        layout: this.bindGroupLayout,
        entries: [
          {
            binding: 0,
            resource: { buffer: this.uniformBuffer },
          },
        ],
      });

      const spriteShaderModule = this.device.createShaderModule({
        code: `
          struct SpriteUniforms {
            viewport: vec2<f32>,
            center: vec2<f32>,
            radius: vec2<f32>,
            slope: vec2<f32>,
            depth: f32,
            opacity: f32,
            _pad0: vec2<f32>,
          };

          @group(0) @binding(0) var<uniform> uniforms: SpriteUniforms;

          struct SpriteInput {
            @location(0) corner: vec2<f32>,
          };

          struct SpriteOutput {
            @builtin(position) position: vec4<f32>,
            @location(0) corner: vec2<f32>,
            @location(1) slope: vec2<f32>,
            @location(2) opacity: f32,
          };

          @vertex
          fn spriteVertexMain(input: SpriteInput) -> SpriteOutput {
            var output: SpriteOutput;
            let posPx = uniforms.center + input.corner * uniforms.radius;
            let ndc = vec2<f32>(
              (posPx.x / max(uniforms.viewport.x, 1.0)) * 2.0 - 1.0,
              1.0 - (posPx.y / max(uniforms.viewport.y, 1.0)) * 2.0
            );
            output.position = vec4<f32>(ndc, uniforms.depth, 1.0);
            output.corner = input.corner;
            output.slope = uniforms.slope;
            output.opacity = uniforms.opacity;
            return output;
          }

          @fragment
          fn shadowFragmentMain(input: SpriteOutput) -> @location(0) vec4<f32> {
            let r2 = dot(input.corner, input.corner);
            if (r2 > 1.0) {
              discard;
            }
            let fade = smoothstep(1.0, 0.0, r2);
            return vec4<f32>(0.0, 0.0, 0.0, 0.28 * fade * input.opacity);
          }

          @fragment
          fn marbleFragmentMain(input: SpriteOutput) -> @location(0) vec4<f32> {
            let r2 = dot(input.corner, input.corner);
            if (r2 > 1.0) {
              discard;
            }

            let nz = sqrt(max(0.0, 1.0 - r2));
            let normal = normalize(vec3<f32>(input.corner.x, -input.corner.y, nz));
            let lightDir = normalize(vec3<f32>(
              -0.34 - input.slope.x * 0.18,
               0.46 + input.slope.y * 0.12,
               0.88
            ));
            let diffuse = clamp(dot(normal, lightDir), 0.0, 1.0);
            let rim = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.0);
            let spec = pow(max(dot(reflect(-lightDir, normal), vec3<f32>(0.0, 0.0, 1.0)), 0.0), 24.0);
            let base = mix(vec3<f32>(0.07, 0.075, 0.09), vec3<f32>(0.24, 0.26, 0.30), diffuse);
            let color = base + vec3<f32>(spec * 0.62) + vec3<f32>(rim * 0.04);
            return vec4<f32>(color, input.opacity);
          }
        `,
      });

      this.spriteBindGroupLayout = this.device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
            buffer: { type: 'uniform' },
          },
        ],
      });

      const spritePipelineLayout = this.device.createPipelineLayout({
        bindGroupLayouts: [this.spriteBindGroupLayout],
      });

      const spriteVertexBuffers = [
        {
          arrayStride: 2 * Float32Array.BYTES_PER_ELEMENT,
          attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }],
        },
      ];

      const spriteCommonDescriptor = {
        layout: spritePipelineLayout,
        vertex: {
          module: spriteShaderModule,
          entryPoint: 'spriteVertexMain',
          buffers: spriteVertexBuffers,
        },
        primitive: {
          topology: 'triangle-list',
          cullMode: 'none',
        },
        multisample: {
          count: 1,
        },
        depthStencil: {
          format: 'depth24plus',
          depthCompare: 'less-equal',
          depthWriteEnabled: false,
        },
      };

      this.pipelines.shadow = this.device.createRenderPipeline({
        ...spriteCommonDescriptor,
        fragment: {
          module: spriteShaderModule,
          entryPoint: 'shadowFragmentMain',
          targets: [{ format: this.format, blend: createBlendState() }],
        },
      });

      this.pipelines.marble = this.device.createRenderPipeline({
        ...spriteCommonDescriptor,
        fragment: {
          module: spriteShaderModule,
          entryPoint: 'marbleFragmentMain',
          targets: [{ format: this.format, blend: createBlendState() }],
        },
      });

      this.shadowSpriteBindGroup = this.device.createBindGroup({
        layout: this.spriteBindGroupLayout,
        entries: [
          {
            binding: 0,
            resource: { buffer: this.shadowSpriteUniformBuffer },
          },
        ],
      });

      this.marbleSpriteBindGroup = this.device.createBindGroup({
        layout: this.spriteBindGroupLayout,
        entries: [
          {
            binding: 0,
            resource: { buffer: this.marbleSpriteUniformBuffer },
          },
        ],
      });
    }

    updateUniforms(frame) {
      const data = this.uniformData;
      data.fill(0);
      data[0] = frame.mesh.heightMin;
      data[1] = frame.mesh.heightMax;
      data[2] = frame.mesh.tileAlpha;
      data[3] = frame.mesh.lineAlpha;
      data[4] = frame.mesh.tintStrength;
      data[5] = frame.mesh.paletteStrength;
      data[6] = frame.mesh.paletteCount;
      data[7] = frame.mesh.glowStrength;
      data[8] = frame.mesh.timeSec;

      data.set(frame.mesh.tint, 16);
      data[19] = 1;
      data.set(frame.mesh.lineTint, 20);
      data[23] = 1;
      data[24] = frame.mesh.glowCenter[0];
      data[25] = frame.mesh.glowCenter[1];
      data[26] = 0;
      data[27] = 0;
      const viewport = frame.mesh.viewport || [this.canvas.width, this.canvas.height];
      const projection = frame.mesh.projection || [];
      data[28] = viewport[0] || this.canvas.width;
      data[29] = viewport[1] || this.canvas.height;
      data[30] = projection[6] || 0;
      data[31] = projection[7] || 0.5;
      data[32] = projection[0] || 0;
      data[33] = projection[1] || 0;
      data[34] = projection[2] || 1;
      data[35] = projection[3] || 1;
      data[36] = projection[4] || 210;
      data[37] = projection[5] || 210;
      data[38] = 0;
      data[39] = 0;
      data.set(frame.mesh.paletteColors, 40);

      this.device.queue.writeBuffer(this.uniformBuffer, 0, data.buffer, 0, data.byteLength);
    }

    updateSpriteUniforms(targetBuffer, sprite, centerX, centerY, radiusX, radiusY, depth) {
      const data = this.spriteUniformData;
      data[0] = this.canvas.width;
      data[1] = this.canvas.height;
      data[2] = centerX;
      data[3] = centerY;
      data[4] = radiusX;
      data[5] = radiusY;
      data[6] = sprite.slopeX;
      data[7] = sprite.slopeZ;
      data[8] = depth;
      data[9] = sprite.opacity;
      data[10] = 0;
      data[11] = 0;
      this.device.queue.writeBuffer(targetBuffer, 0, data.buffer, 0, data.byteLength);
    }

    draw(frame) {
      const shouldProfile = this.shouldProfileFrame();
      this.updateUniforms(frame);
      this.device.queue.writeBuffer(
        this.vertexBuffer,
        0,
        frame.mesh.webgpuVertexData || frame.mesh.vertexData
      );
      if (frame.marble) {
        this.updateSpriteUniforms(
          this.shadowSpriteUniformBuffer,
          frame.marble,
          frame.marble.shadowCenterX,
          frame.marble.shadowCenterY,
          frame.marble.shadowRadiusX,
          frame.marble.shadowRadiusY,
          frame.marble.shadowDepth
        );
        this.updateSpriteUniforms(
          this.marbleSpriteUniformBuffer,
          frame.marble,
          frame.marble.centerX,
          frame.marble.centerY,
          frame.marble.radius,
          frame.marble.radius,
          frame.marble.depth
        );
      }

      const commandEncoder = this.device.createCommandEncoder();
      const renderPassDescriptor = {
        colorAttachments: [
          {
            view: this.context.getCurrentTexture().createView(),
            clearValue: {
              r: frame.clearColor[0],
              g: frame.clearColor[1],
              b: frame.clearColor[2],
              a: 1,
            },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depthView,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      };
      if (shouldProfile) {
        renderPassDescriptor.timestampWrites = {
          querySet: this.timestampQuerySet,
          beginningOfPassWriteIndex: 0,
          endOfPassWriteIndex: 1,
        };
      }
      const renderPass = commandEncoder.beginRenderPass(renderPassDescriptor);

      renderPass.setBindGroup(0, this.bindGroup);
      renderPass.setVertexBuffer(0, this.vertexBuffer);
      renderPass.setIndexBuffer(this.triangleIndexBuffer, 'uint16');
      renderPass.setPipeline(frame.mesh.tileAlpha >= 0.999 ? this.pipelines.opaqueTiles : this.pipelines.alphaTiles);
      renderPass.drawIndexed(this.geometry.triangleIndices.length);

      renderPass.setPipeline(this.pipelines.lines);
      renderPass.setIndexBuffer(this.lineIndexBuffer, 'uint16');
      renderPass.drawIndexed(this.geometry.lineIndices.length);

      if (frame.marble) {
        renderPass.setVertexBuffer(0, this.spriteVertexBuffer);
        renderPass.setIndexBuffer(this.spriteIndexBuffer, 'uint16');
        renderPass.setBindGroup(0, this.shadowSpriteBindGroup);
        renderPass.setPipeline(this.pipelines.shadow);
        renderPass.drawIndexed(6);

        renderPass.setBindGroup(0, this.marbleSpriteBindGroup);
        renderPass.setPipeline(this.pipelines.marble);
        renderPass.drawIndexed(6);
      }
      renderPass.end();

      if (shouldProfile) {
        commandEncoder.resolveQuerySet(this.timestampQuerySet, 0, 2, this.timestampResolveBuffer, 0);
        commandEncoder.copyBufferToBuffer(this.timestampResolveBuffer, 0, this.timestampReadBuffer, 0, 16);
        this.timestampPending = true;
      }

      this.device.queue.submit([commandEncoder.finish()]);
      if (shouldProfile) {
        this.readTimestampProfile();
      }
    }
  }

  class SceneCanvasFallbackRenderer {
    constructor(canvasEl) {
      this.canvas = canvasEl;
      this.ctx = null;
      this.capability = 'fallback';
    }

    initialize() {
      this.ctx = this.canvas.getContext('2d');
      return Boolean(this.ctx);
    }

    resize() {
      // Canvas dimensions are owned by the runtime resize path.
    }

    draw(frame) {
      if (!this.ctx) return;
      const width = this.canvas.width;
      const height = this.canvas.height;
      const ctx = this.ctx;
      const theme = frame?.clearColor || [0.04, 0.04, 0.06];
      const r = Math.round(theme[0] * 255);
      const g = Math.round(theme[1] * 255);
      const b = Math.round(theme[2] * 255);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, `rgb(${r}, ${g}, ${b})`);
      gradient.addColorStop(1, 'rgb(5, 6, 10)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = Math.max(1, width * 0.001);
      for (let i = 0; i < 10; i += 1) {
        const y = height * (0.36 + i * 0.045);
        ctx.beginPath();
        ctx.moveTo(width * 0.12, y);
        ctx.bezierCurveTo(width * 0.34, y - height * 0.012, width * 0.66, y + height * 0.012, width * 0.88, y);
        ctx.stroke();
      }
    }
  }

  async function canUseWebGPU() {
    const capabilityProbe = window.D4DACanvasCapabilities;
    if (capabilityProbe && typeof capabilityProbe.probe === 'function') {
      const caps = await capabilityProbe.probe();
      return Boolean(caps.webgpuDevice && caps.webgpuContext);
    }

    if (typeof navigator === 'undefined' || !navigator.gpu || typeof document === 'undefined') {
      return false;
    }

    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        return false;
      }
      const device = await adapter.requestDevice();
      if (!device) {
        return false;
      }
      const probeCanvas = document.createElement('canvas');
      return Boolean(probeCanvas.getContext('webgpu'));
    } catch {
      return false;
    }
  }

  async function createSceneRenderer(options) {
    const { canvas: canvasEl, geometry, preferredCapability = 'auto' } = options;
    const wantsWebGPU = preferredCapability === 'auto' || preferredCapability === 'webgpu';
    const wantsWebGL = preferredCapability === 'auto' || preferredCapability === 'webgl';

    if (wantsWebGPU && await canUseWebGPU()) {
      try {
        const webgpuRenderer = new SceneWebGPURenderer(canvasEl, geometry);
        if (await webgpuRenderer.initialize()) {
          return webgpuRenderer;
        }
      } catch (error) {
        console.warn('[d4da.com] WebGPU renderer init failed; falling back to WebGL.', error);
      }
    }

    if (wantsWebGL) {
      const webglRenderer = new SceneWebGLRenderer(canvasEl, geometry);
      if (webglRenderer.initialize()) {
        return webglRenderer;
      }
    }

    if (preferredCapability === 'webgpu') {
      throw new Error('Requested WebGPU renderer could not be initialized for the D4DA world.');
    }
    if (preferredCapability === 'webgl') {
      throw new Error('Requested WebGL renderer could not be initialized for the D4DA world.');
    }

    const fallbackRenderer = new SceneCanvasFallbackRenderer(canvasEl);
    if (fallbackRenderer.initialize()) {
      return fallbackRenderer;
    }

    throw new Error('Neither WebGPU nor WebGL could be initialized for the D4DA world.');
  }

  window.SimulatteWorldRendererFactory = {
    createSceneRenderer,
    meshVertexStride: MESH_VERTEX_STRIDE,
    webgpuMeshVertexBytes: WEBGPU_MESH_VERTEX_BYTES,
  };
})();
