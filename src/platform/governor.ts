/**
 * PID-style governor that keeps rendering work within a target frame budget.
 * It does not own any rendering logic; instead it emits the current LOD
 * (level-of-detail) that the renderer should respect.
 */

export interface GovernorOptions {
  targetFrameMs?: number;
  maxLod?: number;
  minLod?: number;
  kp?: number;
  ki?: number;
  kd?: number;
  heapSoftLimitBytes?: number;
  onLodChange?(lod: number): void;
  onEmergencyFlush?(): void;
}

export class Governor {
  private readonly targetFrameMs: number;
  private readonly minLod: number;
  private readonly maxLod: number;
  private readonly kp: number;
  private readonly ki: number;
  private readonly kd: number;
  private readonly heapSoftLimitBytes?: number;
  private readonly onLodChange?: (lod: number) => void;
  private readonly onEmergencyFlush?: () => void;

  private lod = 1;
  private integral = 0;
  private lastError = 0;

  constructor(opts: GovernorOptions = {}) {
    this.targetFrameMs = opts.targetFrameMs ?? 16.6667;
    this.minLod = opts.minLod ?? 1;
    this.maxLod = opts.maxLod ?? 10;
    this.kp = opts.kp ?? 0.1;
    this.ki = opts.ki ?? 0.01;
    this.kd = opts.kd ?? 0.05;
    this.heapSoftLimitBytes = opts.heapSoftLimitBytes;
    this.onLodChange = opts.onLodChange;
    this.onEmergencyFlush = opts.onEmergencyFlush;
  }

  /**
   * Samples the most recent frame duration. Call once per render.
   */
  sampleFrame(durationMs: number): void {
    const error = this.targetFrameMs - durationMs;
    this.integral += error;
    const derivative = error - this.lastError;
    this.lastError = error;

    const correction = this.kp * error + this.ki * this.integral + this.kd * derivative;

    if (correction < -1) {
      this.bumpLod(1);
    } else if (correction > 1) {
      this.bumpLod(-1);
    }
  }

  /**
   * Checks heap usage and triggers the emergency flush hook when needed.
   */
  checkHeapUsage(bytesUsed: number): void {
    if (this.heapSoftLimitBytes && bytesUsed > this.heapSoftLimitBytes) {
      this.onEmergencyFlush?.();
    }
  }

  /**
   * Returns the current LOD value. Lower = higher fidelity.
   */
  get currentLod(): number {
    return this.lod;
  }

  private bumpLod(delta: number) {
    const next = Math.min(this.maxLod, Math.max(this.minLod, this.lod + delta));
    if (next !== this.lod) {
      this.lod = next;
      this.onLodChange?.(this.lod);
    }
  }

  /**
   * Utility loop for environments where requestAnimationFrame is available.
   * It measures each render duration and automatically feeds the governor.
   */
  run(render: (lod: number) => void): () => void {
    let running = true;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;

    const tick = () => {
      if (!running) return;
      const start = performance.now();
      render(this.lod);
      const delta = performance.now() - start;
      this.sampleFrame(delta);
      if (raf) {
        raf(tick);
      } else {
        setTimeout(tick, this.targetFrameMs);
      }
    };

    if (raf) {
      raf(tick);
    } else {
      setTimeout(tick, this.targetFrameMs);
    }

    return () => {
      running = false;
    };
  }
}
