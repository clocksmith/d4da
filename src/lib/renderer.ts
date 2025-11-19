/**
 * Stateless renderer core shared between app + benchmarks.
 * Phase 1 Critical #2: Viewport culling with binary search.
 */

/**
 * Binary search to find index where array[index] >= target.
 */
function lowerBound(arr: Float64Array, target: number): number {
  let l = 0;
  let r = arr.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (arr[m] < target) l = m + 1;
    else r = m;
  }
  return l;
}

export function drawSeriesPath2D(
  ctx: CanvasRenderingContext2D,
  timestamps: Float64Array,
  values: Float64Array,
  width: number,
  height: number,
  scrollOffsetPx: number,
  vMin?: number,
  vMax?: number,
  lod = 1
) {
  // 1. Background
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, width, height);

  if (timestamps.length === 0) return;

  // 2. Calculate Scales
  const tMin = timestamps[0];
  const tMax = timestamps[timestamps.length - 1];
  const totalSpan = Math.max(1, tMax - tMin);
  const xScale = width / totalSpan; // Px per time unit

  // 3. Viewport Culling (Phase 1 Critical #2)
  // Current view window in time domain
  const viewStartMs = tMin + scrollOffsetPx / xScale;
  const viewEndMs = viewStartMs + width / xScale;

  // Find indices that overlap with viewStart...viewEnd
  // Add buffer of 1-2 points to ensure lines connect off-screen
  const startIdx = Math.max(0, lowerBound(timestamps, viewStartMs) - 1);
  const endIdx = Math.min(timestamps.length, lowerBound(timestamps, viewEndMs) + 2);

  if (endIdx <= startIdx) return;

  // 4. Calculate Y-Extents
  // If vMin/vMax not provided, calculate from visible range
  if (vMin === undefined || vMax === undefined) {
    let calcMin = Infinity;
    let calcMax = -Infinity;
    for (let i = startIdx; i < endIdx; i++) {
      const v = values[i];
      if (v < calcMin) calcMin = v;
      if (v > calcMax) calcMax = v;
    }
    vMin = calcMin === Infinity ? 0 : calcMin;
    vMax = calcMax === -Infinity ? 100 : calcMax;
  }

  const yScale = height / Math.max(1e-6, vMax - vMin);

  // 5. Draw Path (LOD-aware stride within visible range)
  const stride = Math.max(1, Math.floor(lod));
  const path = new Path2D();
  let started = false;
  let prevX: number | null = null;

  for (let i = startIdx; i < endIdx; i += stride) {
    const x = (timestamps[i] - tMin) * xScale - scrollOffsetPx;
    const y = height - (values[i] - vMin) * yScale;

    if (!started) {
      path.moveTo(x, y);
      started = true;
    } else {
      if (prevX !== null && Math.abs(x - prevX) > width * 0.5) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }

    prevX = x;
  }

  ctx.strokeStyle = '#00ff41';
  ctx.lineWidth = 1.5;
  ctx.stroke(path);
}
