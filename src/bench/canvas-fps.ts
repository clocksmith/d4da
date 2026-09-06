import type { BenchmarkResult } from './opfs-throughput';
import { drawSeriesPath2D } from '../lib/renderer';
import { BENCHMARK_INPUTS } from './inputs';

export async function runCanvasBenchmark(): Promise<BenchmarkResult> {
  const COUNT = BENCHMARK_INPUTS.canvasPoints;
  const timestamps = new Float64Array(COUNT);
  const values = new Float64Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    timestamps[i] = i;
    values[i] = Math.sin(i * 0.01) * 100;
  }

  const host = document.createElement('div');
  host.style.position = 'absolute';
  host.style.top = '0';
  host.style.left = '0';
  host.style.zIndex = '100';
  document.body.appendChild(host);

  const canvas = document.createElement('canvas');
  canvas.width = BENCHMARK_INPUTS.canvasWidth;
  canvas.height = BENCHMARK_INPUTS.canvasHeight;
  host.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    document.body.removeChild(host);
    return {
      name: 'Canvas FPS (100k points)',
      success: false,
      metrics: { fps: 0, p99FrameMs: Infinity },
      error: 'Canvas 2D unsupported',
    };
  }
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width !== canvas.width || bounds.height !== canvas.height || bounds.right <= 0 || bounds.bottom <= 0) {
    host.remove(); throw new Error('Canvas benchmark must display the full declared pixel area');
  }

  const frameTimes: number[] = [];
  const drawTimes: number[] = [];
  // Record the host's available animation cadence with the same visible canvas.
  // A slow host control remains adverse evidence; it never relaxes the target.
  const control = await new Promise<{ fps: number; p99Ms: number }>(resolve => {
    let first = 0, previous = 0;
    const times: number[] = [];
    const tick = (now: number) => {
      if (!first) { first = previous = now; requestAnimationFrame(tick); return; }
      times.push(now - previous); previous = now;
      if (now - first < BENCHMARK_INPUTS.canvasControlMs) { requestAnimationFrame(tick); return; }
      times.sort((a, b) => a - b);
      resolve({ fps: times.length * 1000 / (now - first), p99Ms: times[Math.floor(times.length * .99)] ?? 0 });
    };
    requestAnimationFrame(tick);
  });
  let frames = 0;
  let first: number | null = null, last = 0;
  let scroll = 0;

  return new Promise<BenchmarkResult>((resolve) => {
    const durationMs = BENCHMARK_INPUTS.canvasDurationMs;
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      if (first === null) first = now;
      else frameTimes.push(delta);

      // Keep useful geometry visible for the whole sample; the old monotonically
      // increasing offset eventually timed empty frames beyond the series end.
      scroll = Math.sin(frames * 0.02) * canvas.width * 0.1;
      const drawStart = performance.now();
      drawSeriesPath2D(ctx, timestamps, values, canvas.width, canvas.height, scroll);
      drawTimes.push(performance.now() - drawStart);
      frames++;

      if (now - first < durationMs) {
        requestAnimationFrame(tick);
      } else {
        document.body.removeChild(host);

        const total = now - first;
        // Measure complete rAF intervals, just like the empty control. Counting
        // the first frame against an arbitrary start instant biases short runs.
        const fps = (frameTimes.length / total) * 1000;
        frameTimes.sort((a, b) => a - b);
        const p99 = frameTimes[Math.floor(frameTimes.length * 0.99)] ?? 0;
        drawTimes.sort((a, b) => a - b);
        const success = fps >= 60 && p99 <= 32;

        resolve({
          name: 'Canvas FPS (100k points)',
          success,
          metrics: { fps, frames, measuredIntervals: frameTimes.length, sampleMs: total, p99FrameMs: p99, p99DrawMs: drawTimes[Math.floor(drawTimes.length * 0.99)] ?? 0,
            controlFps: control.fps, controlP99FrameMs: control.p99Ms },
          error: success
            ? null
            : `FPS ${fps.toFixed(1)} / P99 ${p99.toFixed(1)}ms (Targets: 60fps, 32ms)`,
        });
      }
    };

    requestAnimationFrame(tick);
  });
}
