/**
 * WebGPU Time-Series Renderer
 *
 * Instanced line segments with relative Float32 coordinates. Canvas 2D supplies
 * the same viewport transform when WebGPU cannot initialize.
 */

// =============================================================================
// Types
// =============================================================================

/** Renderer configuration. */
export interface RendererConfig {
  /** Background color as [r, g, b, a] (0-1). */
  backgroundColor?: [number, number, number, number];
  /** Line color as [r, g, b, a] (0-1). */
  lineColor?: [number, number, number, number];
  /** Line width in pixels. */
  lineWidth?: number;
  /** Point size in pixels (for scatter mode). */
  pointSize?: number;
  /** Whether to draw points. */
  drawPoints?: boolean;
  /** Whether to draw lines. */
  drawLines?: boolean;
}

/** Viewport state for rendering. */
export interface RenderViewport {
  offsetX: number;
  offsetY: number;
  zoom: number;
  width: number;
  height: number;
  timeRange?: [number, number];
  valueRange?: [number, number];
}

/** Render statistics. */
export interface RenderStats {
  renderedPoints: number;
  renderTimeMs: number;
  isWebGPU: boolean;
}

/** Renderer interface. */
export interface TimeSeriesRenderer {
  /** Check if renderer is ready. */
  isReady(): boolean;
  /** Update data to render. */
  setData(timestamps: Float64Array, values: Float64Array): void;
  /** Render frame. */
  render(viewport: RenderViewport): RenderStats;
  /** Update configuration. */
  setConfig(config: Partial<RendererConfig>): void;
  /** Clean up resources. */
  destroy(): void;
}

// =============================================================================
// WebGPU Renderer
// =============================================================================

/** WebGPU shader source for line rendering. */
const SHADER_SOURCE = `
struct Uniforms {
  viewport: vec4<f32>,  // offsetX, offsetY, zoom, lineWidth
  size: vec2<f32>,      // width, height
  color: vec4<f32>,     // line color
  timeRange: vec2<f32>, // tMin, tMax
  valueRange: vec2<f32>, // vMin, vMax
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> timestamps: array<f32>;
@group(0) @binding(2) var<storage, read> values: array<f32>;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
}

fn position(t: f32, v: f32) -> vec2<f32> {
  let tNorm = (t - uniforms.timeRange.x) / (uniforms.timeRange.y - uniforms.timeRange.x);
  let vNorm = (v - uniforms.valueRange.x) / (uniforms.valueRange.y - uniforms.valueRange.x);
  let x = (tNorm * uniforms.size.x * uniforms.viewport.z + uniforms.viewport.x) / uniforms.size.x * 2.0 - 1.0;
  let y = (vNorm * uniforms.size.y - uniforms.viewport.y) / uniforms.size.y * 2.0 - 1.0;
  return vec2<f32>(x, y);
}

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32, @builtin(instance_index) segment: u32) -> VertexOutput {
  let a = position(timestamps[segment], values[segment]);
  let b = position(timestamps[segment + 1u], values[segment + 1u]);
  let delta = (b - a) * uniforms.size;
  let normal = vec2<f32>(-delta.y, delta.x) / max(length(delta), 0.000001);
  let offset = normal * uniforms.viewport.w / uniforms.size;
  let vertices = array<vec2<f32>, 6>(a - offset, b - offset, a + offset, a + offset, b - offset, b + offset);

  var output: VertexOutput;
  output.position = vec4<f32>(vertices[vertexIndex], 0.0, 1.0);
  output.color = uniforms.color;
  return output;
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
  return input.color;
}
`;

/**
 * WebGPU-based renderer for time-series data.
 */
class WebGPURenderer implements TimeSeriesRenderer {
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private uniformBuffer: GPUBuffer | null = null;
  private timestampBuffer: GPUBuffer | null = null;
  private valueBuffer: GPUBuffer | null = null;
  private bindGroup: GPUBindGroup | null = null;

  private canvas: HTMLCanvasElement;
  private config: Required<RendererConfig>;
  private pointCount = 0;
  private ready = false;

  // Data range tracking for shader uniforms
  private timeMin = 0;
  private timeMax = 1;
  private valueMin = 0;
  private valueMax = 1;
  private timeOrigin = 0;
  private valueOrigin = 0;

  constructor(canvas: HTMLCanvasElement, config: RendererConfig = {}) {
    this.canvas = canvas;
    this.config = {
      backgroundColor: config.backgroundColor ?? [0.02, 0.02, 0.02, 1],
      lineColor: config.lineColor ?? [0, 1, 0.25, 1],
      lineWidth: config.lineWidth ?? 1.5,
      pointSize: config.pointSize ?? 2,
      drawPoints: config.drawPoints ?? false,
      drawLines: config.drawLines ?? true,
    };
  }

  async initialize(onLost?: () => void): Promise<boolean> {
    const gpu = globalThis.navigator?.gpu;
    if (!gpu) {
      console.warn('WebGPU not supported');
      return false;
    }

    try {
      const adapter = await gpu.requestAdapter();
      if (!adapter) {
        console.warn('No WebGPU adapter found');
        return false;
      }

      this.device = await adapter.requestDevice();
      void this.device.lost.then(info => {
        this.ready = false;
        if (info.reason !== 'destroyed') onLost?.();
      });
      this.context = this.canvas.getContext('webgpu');

      if (!this.context) {
        console.warn('Could not get WebGPU context');
        return false;
      }

      const format = gpu.getPreferredCanvasFormat();
      this.context.configure({
        device: this.device,
        format,
        alphaMode: 'premultiplied',
      });

      // Create shader module
      const shaderModule = this.device.createShaderModule({
        code: SHADER_SOURCE,
      });

      // Create pipeline
      this.pipeline = await this.device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: {
          module: shaderModule,
          entryPoint: 'vertexMain',
        },
        fragment: {
          module: shaderModule,
          entryPoint: 'fragmentMain',
          targets: [{ format }],
        },
        primitive: {
          topology: 'triangle-list',
        },
      });

      // Create uniform buffer
      this.uniformBuffer = this.device.createBuffer({
        size: 64, // 4 vec4s
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      this.ready = true;
      return true;
    } catch (err) {
      console.warn('WebGPU initialization failed:', err);
      return false;
    }
  }

  isReady(): boolean {
    return this.ready;
  }

  setData(timestamps: Float64Array, values: Float64Array): void {
    if (!this.device) return;

    const count = Math.min(timestamps.length, values.length);
    this.pointCount = count;

    if (count === 0) {
      this.timeMin = 0;
      this.timeMax = 1;
      this.valueMin = 0;
      this.valueMax = 1;
      return;
    }

    // Compute data ranges for shader normalization
    this.timeMin = timestamps[0];
    this.timeMax = timestamps[0];
    this.valueMin = values[0];
    this.valueMax = values[0];

    // Convert Float64 to Float32 for GPU and compute ranges
    const timestamps32 = new Float32Array(count);
    const values32 = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = timestamps[i];
      const v = values[i];

      // Track min/max for shader uniforms
      if (t < this.timeMin) this.timeMin = t;
      if (t > this.timeMax) this.timeMax = t;
      if (v < this.valueMin) this.valueMin = v;
      if (v > this.valueMax) this.valueMax = v;
    }

    // Subtract in Float64 before conversion. Absolute millisecond epochs lose
    // closely spaced samples when stored directly as Float32.
    this.timeOrigin = this.timeMin;
    this.valueOrigin = this.valueMin;
    for (let i = 0; i < count; i++) {
      timestamps32[i] = timestamps[i] - this.timeOrigin;
      values32[i] = values[i] - this.valueOrigin;
    }
    this.timeMax -= this.timeOrigin; this.timeMin = 0;
    this.valueMax -= this.valueOrigin; this.valueMin = 0;

    // Ensure non-zero range to avoid division by zero in shader
    if (this.timeMax === this.timeMin) this.timeMax = this.timeMin + 1;
    if (this.valueMax === this.valueMin) this.valueMax = this.valueMin + 1;

    // Create/recreate buffers
    this.timestampBuffer?.destroy();
    this.valueBuffer?.destroy();

    this.timestampBuffer = this.device.createBuffer({
      size: timestamps32.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.timestampBuffer, 0, timestamps32);

    this.valueBuffer = this.device.createBuffer({
      size: values32.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.valueBuffer, 0, values32);

    // Create bind group
    if (this.pipeline && this.uniformBuffer) {
      this.bindGroup = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: { buffer: this.timestampBuffer } },
          { binding: 2, resource: { buffer: this.valueBuffer } },
        ],
      });
    }
  }

  render(viewport: RenderViewport): RenderStats {
    const startTime = performance.now();

    if (!this.ready || !this.device || !this.context || !this.pipeline || !this.bindGroup) {
      return { renderedPoints: 0, renderTimeMs: 0, isWebGPU: false };
    }

    // Update uniforms with actual data ranges
    const uniforms = new Float32Array([
      viewport.offsetX, viewport.offsetY, viewport.zoom, this.config.lineWidth,
      viewport.width, viewport.height, 0, 0, // size
      ...this.config.lineColor, // color
      ...(viewport.timeRange?.map(t => t - this.timeOrigin) ?? [this.timeMin, this.timeMax]),
      ...(viewport.valueRange?.map(v => v - this.valueOrigin) ?? [this.valueMin, this.valueMax]),
    ]);
    this.device.queue.writeBuffer(this.uniformBuffer!, 0, uniforms);

    // Begin render pass
    const commandEncoder = this.device.createCommandEncoder();
    const textureView = this.context.getCurrentTexture().createView();

    const renderPass = commandEncoder.beginRenderPass({
      colorAttachments: [{
        view: textureView,
        clearValue: {
          r: this.config.backgroundColor[0],
          g: this.config.backgroundColor[1],
          b: this.config.backgroundColor[2],
          a: this.config.backgroundColor[3],
        },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });

    renderPass.setPipeline(this.pipeline);
    renderPass.setBindGroup(0, this.bindGroup);
    if (this.config.drawLines && this.pointCount > 1) renderPass.draw(6, this.pointCount - 1);
    renderPass.end();

    this.device.queue.submit([commandEncoder.finish()]);

    return {
      renderedPoints: this.config.drawLines ? this.pointCount : 0,
      renderTimeMs: performance.now() - startTime,
      isWebGPU: true,
    };
  }

  setConfig(config: Partial<RendererConfig>): void {
    Object.assign(this.config, config);
  }

  destroy(): void {
    this.timestampBuffer?.destroy();
    this.valueBuffer?.destroy();
    this.uniformBuffer?.destroy();
    this.context?.unconfigure();
    this.device?.destroy();
    this.ready = false;
  }
}

// =============================================================================
// Canvas 2D Fallback Renderer
// =============================================================================

/**
 * Canvas 2D fallback renderer.
 * Used when WebGPU is not available.
 */
class Canvas2DRenderer implements TimeSeriesRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private config: Required<RendererConfig>;

  private timestamps: Float64Array = new Float64Array(0);
  private values: Float64Array = new Float64Array(0);

  constructor(canvas: HTMLCanvasElement, config: RendererConfig = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.config = {
      backgroundColor: config.backgroundColor ?? [0.02, 0.02, 0.02, 1],
      lineColor: config.lineColor ?? [0, 1, 0.25, 1],
      lineWidth: config.lineWidth ?? 1.5,
      pointSize: config.pointSize ?? 2,
      drawPoints: config.drawPoints ?? false,
      drawLines: config.drawLines ?? true,
    };
  }

  isReady(): boolean {
    return this.ctx !== null;
  }

  setData(timestamps: Float64Array, values: Float64Array): void {
    this.timestamps = timestamps;
    this.values = values;
  }

  render(viewport: RenderViewport): RenderStats {
    const startTime = performance.now();

    if (!this.ctx || this.timestamps.length === 0) {
      return { renderedPoints: 0, renderTimeMs: 0, isWebGPU: false };
    }

    const ctx = this.ctx;
    const { width, height } = viewport;

    // Clear background
    const bg = this.config.backgroundColor;
    ctx.fillStyle = `rgba(${Math.round(bg[0] * 255)}, ${Math.round(bg[1] * 255)}, ${Math.round(bg[2] * 255)}, ${bg[3]})`;
    ctx.fillRect(0, 0, width, height);

    // Calculate scales
    const tMin = viewport.timeRange?.[0] ?? this.timestamps[0];
    const tMax = viewport.timeRange?.[1] ?? this.timestamps[this.timestamps.length - 1];
    const tRange = tMax - tMin || 1;

    let vMin = Infinity, vMax = -Infinity;
    for (let i = 0; i < this.values.length; i++) {
      const v = this.values[i];
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    if (viewport.valueRange) [vMin, vMax] = viewport.valueRange;
    const vRange = vMax - vMin || 1;

    // Apply zoom
    const xScale = (width * viewport.zoom) / tRange;
    const yScale = height / vRange;

    // Draw line
    if (this.config.drawLines) {
      const lineColor = this.config.lineColor;
      ctx.strokeStyle = `rgba(${Math.round(lineColor[0] * 255)}, ${Math.round(lineColor[1] * 255)}, ${Math.round(lineColor[2] * 255)}, ${lineColor[3]})`;
      ctx.lineWidth = this.config.lineWidth;
      ctx.beginPath();

      let started = false;
      let renderedPoints = 0;

      // LOD: skip points based on zoom
      const stride = Math.max(1, Math.floor(1 / viewport.zoom));

      for (let i = 0; i < this.timestamps.length; i += stride) {
        const x = (this.timestamps[i] - tMin) * xScale + viewport.offsetX;
        const y = height - (this.values[i] - vMin) * yScale + viewport.offsetY;

        // Viewport culling
        if (x < -10 || x > width + 10) continue;

        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        renderedPoints++;
      }

      ctx.stroke();

      return {
        renderedPoints,
        renderTimeMs: performance.now() - startTime,
        isWebGPU: false,
      };
    }

    return { renderedPoints: 0, renderTimeMs: performance.now() - startTime, isWebGPU: false };
  }

  setConfig(config: Partial<RendererConfig>): void {
    Object.assign(this.config, config);
  }

  destroy(): void {
    // Nothing to clean up
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create the best available renderer for the canvas.
 * Tries WebGPU first, falls back to Canvas 2D.
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
  config: RendererConfig = {},
  fallbackCanvas: HTMLCanvasElement = canvas,
  onLost?: () => void,
): Promise<TimeSeriesRenderer> {
  // Try WebGPU first
  const webgpuRenderer = new WebGPURenderer(canvas, config);
  const initialized = await webgpuRenderer.initialize(onLost);

  if (initialized) {
    console.log('Using WebGPU renderer');
    return webgpuRenderer;
  }

  webgpuRenderer.destroy();

  // Fall back to Canvas 2D
  console.log('Using Canvas 2D renderer (WebGPU not available)');
  return new Canvas2DRenderer(fallbackCanvas, config);
}

/**
 * Check if WebGPU is available.
 */
export function createCanvasRenderer(canvas: HTMLCanvasElement, config: RendererConfig = {}): TimeSeriesRenderer {
  return new Canvas2DRenderer(canvas, config);
}

export function isWebGPUSupported(): boolean {
  const secureContext =
    typeof window === 'undefined' || typeof window.isSecureContext === 'undefined' || window.isSecureContext;
  return secureContext && typeof globalThis.navigator?.gpu?.requestAdapter === 'function';
}
