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
  host.style.top = '-9999px';
  host.style.left = '-9999px';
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

  const frameTimes: number[] = [];
  let frames = 0;
  let last = performance.now();
  let scroll = 0;

  return new Promise<BenchmarkResult>((resolve) => {
    const durationMs = BENCHMARK_INPUTS.canvasDurationMs;
    const start = performance.now();

    const tick = () => {
      const now = performance.now();
      const delta = now - last;
      last = now;
      if (frames > 0) frameTimes.push(delta);

      scroll += 5;
      drawSeriesPath2D(ctx, timestamps, values, canvas.width, canvas.height, scroll);
      frames++;

      if (now - start < durationMs) {
        requestAnimationFrame(tick);
      } else {
        document.body.removeChild(host);

        const total = now - start;
        const fps = (frames / total) * 1000;
        frameTimes.sort((a, b) => a - b);
        const p99 = frameTimes[Math.floor(frameTimes.length * 0.99)] ?? 0;
        const success = fps >= 60 && p99 <= 32;

        resolve({
          name: 'Canvas FPS (100k points)',
          success,
          metrics: { fps, frames, p99FrameMs: p99 },
          error: success
            ? null
            : `FPS ${fps.toFixed(1)} / P99 ${p99.toFixed(1)}ms (Targets: 60fps, 32ms)`,
        });
      }
    };

    requestAnimationFrame(tick);
  });
}
