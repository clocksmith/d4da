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

/**
 * Animation state for drop-resurrect transitions
 */
export interface SeriesTransitionData {
  /** Previous values (for drop phase) */
  fromValues: Float64Array;
  /** Target values (for rise phase) */
  toValues: Float64Array;
}

export interface TransitionState {
  /** 0 = start, 1 = complete */
  progress: number;
  /** 'drop' = falling to baseline, 'rise' = rising to new values */
  phase: 'drop' | 'rise';
  /** Per-point delay factors (0-1), determines stagger timing */
  delays: Float64Array;
  /** Per-series animation data: index matches series array for current phase */
  perSeries: SeriesTransitionData[];
}

/**
 * Generate staggered delay factors for animation
 * Creates a wave-like effect from left to right with some randomness
 */
export function generateTransitionDelays(count: number): Float64Array {
  const delays = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    // Base delay based on position (left to right wave)
    const positionDelay = i / count;
    // Add randomness for organic feel
    const randomDelay = Math.random() * 0.3;
    // Combine: mostly position-based with some chaos
    delays[i] = positionDelay * 0.7 + randomDelay;
  }
  return delays;
}

/**
 * Easing function - ease out cubic for smooth deceleration
 */
function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Easing function - ease in cubic for acceleration
 */
function easeInCubic(t: number): number {
  return t * t * t;
}

/**
 * Calculate interpolated value for a point during transition
 */
function getTransitionValue(
  index: number,
  transition: TransitionState,
  baselineValue: number,
  seriesIndex = 0
): number {
  const delay = transition.delays[index] || 0;
  // Adjust progress based on per-point delay
  // Points with higher delay start later
  const adjustedProgress = Math.max(0, Math.min(1, (transition.progress - delay * 0.5) / (1 - delay * 0.5)));

  const sd = transition.perSeries[seriesIndex];
  if (transition.phase === 'drop') {
    // Dropping from original value to baseline
    const from = sd?.fromValues[index] ?? baselineValue;
    const easedProgress = easeInCubic(adjustedProgress);
    return from + (baselineValue - from) * easedProgress;
  } else {
    // Rising from baseline to new value
    const to = sd?.toValues[index] ?? baselineValue;
    const easedProgress = easeOutCubic(adjustedProgress);
    return baselineValue + (to - baselineValue) * easedProgress;
  }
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
  lod = 1,
  transition?: TransitionState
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
  // During transitions, use the full range from both from/to values
  if (vMin === undefined || vMax === undefined) {
    let calcMin = Infinity;
    let calcMax = -Infinity;
    for (let i = startIdx; i < endIdx; i++) {
      const v = values[i];
      if (v < calcMin) calcMin = v;
      if (v > calcMax) calcMax = v;
      // Also consider transition values for stable scaling
      if (transition) {
        const sd = transition.perSeries[0];
        if (sd) {
          const fromV = sd.fromValues[i];
          const toV = sd.toValues[i];
          if (fromV !== undefined) {
            if (fromV < calcMin) calcMin = fromV;
            if (fromV > calcMax) calcMax = fromV;
          }
          if (toV !== undefined) {
            if (toV < calcMin) calcMin = toV;
            if (toV > calcMax) calcMax = toV;
          }
        }
      }
    }
    vMin = calcMin === Infinity ? 0 : calcMin;
    vMax = calcMax === -Infinity ? 100 : calcMax;
  }

  // Add padding for animation (baseline needs to be visible)
  const range = vMax - vMin;
  const paddedMin = vMin - range * 0.1;
  const paddedMax = vMax + range * 0.1;
  const baselineValue = paddedMin; // Bottom of chart

  const yScale = height / Math.max(1e-6, paddedMax - paddedMin);

  // Scan the requested LOD, but send only each pixel column's first, extrema,
  // and last points to Canvas. Preserve their order so narrow spikes survive.
  const stride = Math.max(1, Math.floor(lod));
  const path = new Path2D();
  let started = false;
  let prevX: number | null = null;
  let column = NaN;
  let firstIndex = -1, lastIndex = -1, minIndex = -1, maxIndex = -1;
  let firstX = 0, firstY = 0, lastX = 0, lastY = 0, minX = 0, minY = 0, maxX = 0, maxY = 0;
  const flushColumn = () => {
    if (firstIndex < 0) return;
    const points = [
      { index: firstIndex, x: firstX, y: firstY }, { index: minIndex, x: minX, y: minY },
      { index: maxIndex, x: maxX, y: maxY }, { index: lastIndex, x: lastX, y: lastY },
    ].sort((a, b) => a.index - b.index);
    let previousIndex = -1;
    for (const point of points) {
      if (point.index === previousIndex) continue;
      previousIndex = point.index;
      if (!started || (prevX !== null && Math.abs(point.x - prevX) > width * 0.5)) {
        path.moveTo(point.x, point.y);
      } else path.lineTo(point.x, point.y);
      started = true;
      prevX = point.x;
    }
    firstIndex = -1;
  };

  for (let i = startIdx; i < endIdx; i += stride) {
    const x = (timestamps[i] - tMin) * xScale - scrollOffsetPx;

    // Get value - either animated or static
    let value = values[i];
    if (transition && transition.delays.length > i) {
      value = getTransitionValue(i, transition, baselineValue);
    }

    const y = height - (value - paddedMin) * yScale;

    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      flushColumn(); started = false; prevX = null; column = NaN;
      continue;
    }
    const nextColumn = Math.floor(x);
    if (nextColumn !== column) { flushColumn(); column = nextColumn; }
    if (firstIndex < 0) {
      firstIndex = minIndex = maxIndex = i;
      firstX = minX = maxX = x; firstY = minY = maxY = y;
    }
    if (y < minY) { minIndex = i; minX = x; minY = y; }
    if (y > maxY) { maxIndex = i; maxX = x; maxY = y; }
    lastIndex = i; lastX = x; lastY = y;
  }
  flushColumn();

  ctx.strokeStyle = '#00ff41';
  ctx.lineWidth = 1.5;
  ctx.stroke(path);

  // Draw baseline during transition for visual reference
  if (transition && transition.progress < 1) {
    const baselineY = height - (baselineValue - paddedMin) * yScale;
    ctx.strokeStyle = 'rgba(218, 249, 2, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, baselineY);
    ctx.lineTo(width, baselineY);
    ctx.stroke();
  }
}
