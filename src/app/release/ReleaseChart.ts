/**
 * Performance-obsessed Canvas 2D blink-compare chart for D4DA Release Workbench.
 * Locks axis scale across vintages so blinking Now <-> As known then reveals every shift without jitter.
 */

import { DiagnosticsLog } from '../../vanilla/core/diagnostics';
import { Scope } from '../../vanilla/dom/lifecycle';
import type {
  FirstPrintScore,
  RangeWindow,
  StoredCallRecord,
  VintageSnapshot,
} from './types';

export type BlinkMode = 'now' | 'then' | 'overlay';

export interface ChartScrubPoint {
  readonly weekEnding: string;
  readonly nowValue: number | null;
  readonly thenValue: number | null;
  readonly delta: number | null;
  readonly spineValue: number | null;
  readonly callPoint: number | null;
  readonly callLow: number | null;
  readonly callHigh: number | null;
  readonly firstPrint: number | null;
  readonly pinned: boolean;
}

export interface ReleaseChartState {
  readonly nowVintage: VintageSnapshot;
  readonly thenVintage: VintageSnapshot;
  readonly contextSpine: VintageSnapshot | null;
  readonly call: StoredCallRecord | null;
  readonly score: FirstPrintScore | null;
  readonly range: RangeWindow;
  readonly blinkMode: BlinkMode;
  readonly pinnedWeek: string | null;
}

interface CompiledSeries {
  weeks: string[];
  weeksMs: Float64Array;
  nowVals: Float64Array;
  thenVals: Float64Array;
  spineVals: Float64Array;
  yMin: number;
  yMax: number;
  tMin: number;
  tMax: number;
  latestCutoffWeek: string;
  firstVintageWeek: string;
  nowMap: Map<string, number>;
  thenMap: Map<string, number>;
  spineMap: Map<string, number>;
}

const MAX_CONTIGUOUS_GAP_MS = 14 * 86400000;

const RANGE_WEEKS: Record<RangeWindow, number> = {
  '12w': 12,
  '26w': 26,
  '1y': 52,
  all: Number.POSITIVE_INFINITY,
};

function formatSigned(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

export class ReleaseChart {
  readonly #canvas: HTMLCanvasElement;
  readonly #diagnostics: DiagnosticsLog;
  readonly #onScrub: (point: ChartScrubPoint | null) => void;
  readonly #onPinWeek: (weekEnding: string | null) => void;

  #state: ReleaseChartState;
  #compiled: CompiledSeries;
  #hoverIndex: number | null = null;
  #width = 880;
  #height = 360;
  #rafId: number | null = null;
  #pendingPointerX: number | null = null;

  constructor(options: {
    canvas: HTMLCanvasElement;
    scope: Scope;
    diagnostics: DiagnosticsLog;
    initialState: ReleaseChartState;
    onScrub: (point: ChartScrubPoint | null) => void;
    onPinWeek: (weekEnding: string | null) => void;
  }) {
    this.#canvas = options.canvas;
    this.#diagnostics = options.diagnostics;
    this.#state = options.initialState;
    this.#onScrub = options.onScrub;
    this.#onPinWeek = options.onPinWeek;
    this.#compiled = this.#compile(this.#state);

    const resize = () => {
      const box = this.#canvas.parentElement?.getBoundingClientRect();
      const nextWidth = Math.max(280, Math.floor(box?.width || this.#canvas.clientWidth || 880));
      const nextHeight = nextWidth < 600 ? 280 : 360;
      if (nextWidth !== this.#width || nextHeight !== this.#height) {
        this.#width = nextWidth;
        this.#height = nextHeight;
      }
      this.draw();
    };

    if (typeof ResizeObserver !== 'undefined' && this.#canvas.parentElement) {
      const ro = new ResizeObserver(resize);
      ro.observe(this.#canvas.parentElement);
      options.scope.onDispose(() => ro.disconnect());
    }

    const handlePointerMove = (ev: PointerEvent) => {
      const rect = this.#canvas.getBoundingClientRect();
      this.#pendingPointerX = ev.clientX - rect.left;
      this.#scheduleScrub();
    };

    const handlePointerLeave = () => {
      this.#pendingPointerX = null;
      this.#hoverIndex = null;
      this.draw();
      this.#emitActivePoint();
    };

    const handlePointerDown = (ev: PointerEvent) => {
      const rect = this.#canvas.getBoundingClientRect();
      const idx = this.#nearestIndexAtPixel(ev.clientX - rect.left);
      if (idx === null) return;
      const week = this.#compiled.weeks[idx]!;
      const nextPinned = this.#state.pinnedWeek === week ? null : week;
      this.#onPinWeek(nextPinned);
    };

    options.scope.listen(this.#canvas, 'pointermove', handlePointerMove);
    options.scope.listen(this.#canvas, 'pointerleave', handlePointerLeave);
    options.scope.listen(this.#canvas, 'pointerdown', handlePointerDown);
    options.scope.onDispose(() => {
      if (this.#rafId !== null) {
        cancelAnimationFrame(this.#rafId);
        this.#rafId = null;
      }
    });

    resize();
  }

  setState(next: ReleaseChartState, recompile = true): void {
    const prev = this.#state;
    this.#state = next;
    const structureChanged =
      recompile ||
      prev.nowVintage !== next.nowVintage ||
      prev.thenVintage !== next.thenVintage ||
      prev.contextSpine !== next.contextSpine ||
      prev.call !== next.call ||
      prev.range !== next.range;
    if (structureChanged) {
      this.#compiled = this.#compile(next);
    }
    this.draw();
    this.#emitActivePoint();
  }

  stepScrub(direction: -1 | 1): void {
    const { weeks } = this.#compiled;
    if (weeks.length === 0) return;
    const currentWeek =
      this.#hoverIndex !== null
        ? weeks[this.#hoverIndex]!
        : this.#state.pinnedWeek ?? weeks[weeks.length - 1]!;
    let idx = weeks.indexOf(currentWeek);
    if (idx === -1) idx = weeks.length - 1;
    const nextIdx = Math.max(0, Math.min(weeks.length - 1, idx + direction));
    this.#hoverIndex = nextIdx;
    this.#onPinWeek(weeks[nextIdx]!);
  }

  #scheduleScrub(): void {
    if (this.#rafId !== null) return;
    this.#rafId = requestAnimationFrame(() => {
      this.#rafId = null;
      if (this.#pendingPointerX === null) return;
      const idx = this.#nearestIndexAtPixel(this.#pendingPointerX);
      if (idx !== this.#hoverIndex) {
        this.#hoverIndex = idx;
        this.draw();
        this.#emitActivePoint();
      }
    });
  }

  #layout() {
    const padLeft = 50;
    const padRight = 20;
    const padTop = 30;
    const padBottom = 28;
    const plotW = Math.max(40, this.#width - padLeft - padRight);
    const plotH = Math.max(40, this.#height - padTop - padBottom);
    return { padLeft, padRight, padTop, padBottom, plotW, plotH };
  }

  #nearestIndexAtPixel(px: number): number | null {
    const { weeks, weeksMs, tMin, tMax } = this.#compiled;
    const n = weeks.length;
    if (n === 0) return null;
    if (n === 1) return 0;
    const { padLeft, plotW } = this.#layout();
    const frac = Math.max(0, Math.min(1, (px - padLeft) / plotW));
    const targetMs = tMin + frac * (tMax - tMin);

    let lo = 0;
    let hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const mv = weeksMs[mid]!;
      if (mv === targetMs) return mid;
      if (mv < targetMs) lo = mid + 1;
      else hi = mid - 1;
    }
    if (lo >= n) return n - 1;
    if (hi < 0) return 0;
    return Math.abs(weeksMs[lo]! - targetMs) < Math.abs(weeksMs[hi]! - targetMs) ? lo : hi;
  }

  #emitActivePoint(): void {
    const idx =
      this.#hoverIndex ??
      (this.#state.pinnedWeek
        ? this.#compiled.weeks.indexOf(this.#state.pinnedWeek)
        : -1);
    if (idx === null || idx < 0 || idx >= this.#compiled.weeks.length) {
      this.#onScrub(null);
      return;
    }
    const week = this.#compiled.weeks[idx]!;
    const nowVal = this.#compiled.nowVals[idx]!;
    const thenVal = this.#compiled.thenVals[idx]!;
    const spineVal = this.#compiled.spineVals[idx]!;
    const nowNum = Number.isNaN(nowVal) ? null : nowVal;
    const thenNum = Number.isNaN(thenVal) ? null : thenVal;
    const spineNum = Number.isNaN(spineVal) ? null : spineVal;
    const delta =
      nowNum !== null && thenNum !== null
        ? Math.round((nowNum - thenNum) * 1000) / 1000
        : null;

    const activeCall =
      this.#state.call && this.#state.call.payload.targetWeek === week
        ? this.#state.call
        : null;
    const firstPrint =
      activeCall && this.#state.score?.targetWeek === week
        ? this.#state.score.firstPrint
        : null;

    this.#onScrub({
      weekEnding: week,
      nowValue: nowNum,
      thenValue: thenNum,
      delta,
      spineValue: spineNum,
      callPoint: activeCall ? activeCall.payload.point : null,
      callLow: activeCall ? activeCall.payload.low : null,
      callHigh: activeCall ? activeCall.payload.high : null,
      firstPrint,
      pinned: this.#state.pinnedWeek === week,
    });
  }

  #compile(state: ReleaseChartState): CompiledSeries {
    const nowMap = new Map<string, number>();
    for (const obs of state.nowVintage.observations) nowMap.set(obs.weekEnding, obs.value);

    const thenMap = new Map<string, number>();
    for (const obs of state.thenVintage.observations) thenMap.set(obs.weekEnding, obs.value);

    const spineMap = new Map<string, number>();
    if (state.contextSpine) {
      for (const obs of state.contextSpine.observations) spineMap.set(obs.weekEnding, obs.value);
    }

    const weekSet = new Set<string>([
      ...nowMap.keys(),
      ...thenMap.keys(),
      ...spineMap.keys(),
    ]);
    if (state.call) {
      weekSet.add(state.call.payload.targetWeek);
    }

    const allSorted = [...weekSet].sort((a, b) => a.localeCompare(b));
    const latestVintageWeek =
      state.nowVintage.observations[state.nowVintage.observations.length - 1]?.weekEnding ?? '';
    const firstVintageWeek =
      state.nowVintage.observations[0]?.weekEnding ?? latestVintageWeek;

    const limit = RANGE_WEEKS[state.range];
    let weeks: string[];
    if (!Number.isFinite(limit) || allSorted.length <= limit) {
      weeks = allSorted;
    } else {
      // Anchor slice on allSorted end so latest prints + upcoming call are visible
      weeks = allSorted.slice(-limit);
      // Guarantee every revised point in point-in-time vintages fits when in 12w/26w
      if (state.range === '12w' && state.nowVintage.observations.length <= 16) {
        const vintageMinWeek = state.nowVintage.observations[0]?.weekEnding;
        if (vintageMinWeek && weeks[0]! > vintageMinWeek) {
          weeks = allSorted.filter((w) => w >= vintageMinWeek);
        }
      }
    }

    const n = weeks.length;
    const weeksMs = new Float64Array(n);
    const nowVals = new Float64Array(n);
    const thenVals = new Float64Array(n);
    const spineVals = new Float64Array(n);

    let rawMin = Infinity;
    let rawMax = -Infinity;

    for (let i = 0; i < n; i++) {
      const w = weeks[i]!;
      weeksMs[i] = Date.parse(`${w}T00:00:00.000Z`);
      const nv = nowMap.get(w);
      const tv = thenMap.get(w);
      const sv = spineMap.get(w);
      nowVals[i] = nv ?? Number.NaN;
      thenVals[i] = tv ?? Number.NaN;
      spineVals[i] = sv ?? Number.NaN;

      if (nv !== undefined) {
        rawMin = Math.min(rawMin, nv);
        rawMax = Math.max(rawMax, nv);
      }
      if (tv !== undefined) {
        rawMin = Math.min(rawMin, tv);
        rawMax = Math.max(rawMax, tv);
      }
      if (sv !== undefined) {
        rawMin = Math.min(rawMin, sv);
        rawMax = Math.max(rawMax, sv);
      }
    }

    if (state.call) {
      rawMin = Math.min(rawMin, state.call.payload.low, state.call.payload.point);
      rawMax = Math.max(rawMax, state.call.payload.high, state.call.payload.point);
    }
    if (state.score) {
      rawMin = Math.min(rawMin, state.score.firstPrint, state.score.latestValue);
      rawMax = Math.max(rawMax, state.score.firstPrint, state.score.latestValue);
    }

    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
      rawMin = 0;
      rawMax = 100;
    }

    // Include 0 baseline nicely when all values are positive near 0
    if (rawMin > 0 && rawMin < rawMax * 0.35) rawMin = 0;
    const span = rawMax - rawMin || 10;
    const pad = Math.max(3, span * 0.14);

    const firstMs = n > 0 ? weeksMs[0]! : 0;
    const lastMs = n > 0 ? weeksMs[n - 1]! : 1;
    const hasPendingCallTail = Boolean(
      state.call && n > 0 && Number.isNaN(nowVals[n - 1]!) && weeks[n - 1] === state.call.payload.targetWeek,
    );
    const timeSpan = Math.max(7 * 86400000, lastMs - firstMs);
    const rightPadMs = hasPendingCallTail ? timeSpan * 0.04 : 0;

    return {
      weeks,
      weeksMs,
      nowVals,
      thenVals,
      spineVals,
      yMin: Math.floor(rawMin - pad),
      yMax: Math.ceil(rawMax + pad),
      tMin: firstMs,
      tMax: lastMs + rightPadMs,
      latestCutoffWeek: latestVintageWeek,
      firstVintageWeek,
      nowMap,
      thenMap,
      spineMap,
    };
  }

  draw(): void {
    const start = performance.now();
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const backingW = Math.round(this.#width * dpr);
    const backingH = Math.round(this.#height * dpr);

    if (this.#canvas.width !== backingW || this.#canvas.height !== backingH) {
      this.#canvas.width = backingW;
      this.#canvas.height = backingH;
    }
    this.#canvas.style.width = `${this.#width}px`;
    this.#canvas.style.height = `${this.#height}px`;

    const ctx = this.#canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, this.#width, this.#height);

    const { padLeft, padTop, plotW, plotH } = this.#layout();
    const { weeks, weeksMs, nowVals, thenVals, spineVals, yMin, yMax, tMin, tMax } = this.#compiled;
    const n = weeks.length;
    if (n === 0) return;

    const xOf = (i: number) =>
      tMax === tMin ? padLeft + plotW * 0.5 : padLeft + ((weeksMs[i]! - tMin) / (tMax - tMin)) * plotW;
    const yOf = (v: number) => padTop + ((yMax - v) / (yMax - yMin || 1)) * plotH;

    // 1. Hairline horizontal grid & locked Y-axis labels
    ctx.font = '11px "SF Mono", Monaco, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ticks = 4;
    for (let t = 0; t <= ticks; t++) {
      const val = yMin + ((yMax - yMin) * (ticks - t)) / ticks;
      const y = Math.round(padTop + (plotH * t) / ticks) + 0.5;
      ctx.strokeStyle = '#1b1b1b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#7b7b7b';
      ctx.fillText(formatSigned(val), padLeft - 8, y);
    }

    // Zero line emphasis when zero is inside [yMin, yMax]
    if (yMin < 0 && yMax > 0) {
      const zy = Math.round(yOf(0)) + 0.5;
      ctx.strokeStyle = '#333333';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, zy);
      ctx.lineTo(padLeft + plotW, zy);
      ctx.stroke();
    }

    // X-axis date ticks (start, mid printed week when it fits cleanly, end)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#707070';
    let xTickIndices: number[];
    if (n <= 2) {
      xTickIndices = [0];
    } else {
      const midIdx = Math.floor((n - 1) / 2);
      const lastIdx = n - 1;
      const midFits =
        xOf(midIdx) - xOf(0) >= 104 && xOf(lastIdx) - xOf(midIdx) >= 104;
      xTickIndices = midFits ? [0, midIdx, lastIdx] : [0, lastIdx];
    }
    xTickIndices.forEach((idx, pos) => {
      const tx = xOf(idx);
      ctx.textAlign = pos === 0 ? 'left' : pos === xTickIndices.length - 1 ? 'right' : 'center';
      ctx.fillText(weeks[idx]!, tx, this.#height - 8);
    });

    // 2. Context spine (revised history baseline, subtle background context)
    ctx.save();
    ctx.strokeStyle = 'rgba(136, 136, 136, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    let startedSpine = false;
    let lastSpineMs: number | null = null;
    for (let i = 0; i < n; i++) {
      const sv = spineVals[i]!;
      if (Number.isNaN(sv)) {
        startedSpine = false;
        lastSpineMs = null;
        continue;
      }
      const x = xOf(i);
      const y = yOf(sv);
      if (
        !startedSpine ||
        lastSpineMs === null ||
        weeksMs[i]! - lastSpineMs > MAX_CONTIGUOUS_GAP_MS
      ) {
        ctx.moveTo(x, y);
        startedSpine = true;
      } else {
        ctx.lineTo(x, y);
      }
      lastSpineMs = weeksMs[i]!;
    }
    ctx.stroke();
    ctx.restore();

    const mode = this.#state.blinkMode;
    const baseZeroY = yMin <= 0 && yMax >= 0 ? yOf(0) : padTop + plotH;

    const drawSeriesBars = (vals: Float64Array, fill: string) => {
      const barW = Math.max(2, Math.min(8, Math.floor((plotW / Math.max(1, n)) * 0.42)));
      ctx.fillStyle = fill;
      for (let i = 0; i < n; i++) {
        const v = vals[i]!;
        if (Number.isNaN(v)) continue;
        const x = xOf(i) - barW / 2;
        const y = yOf(v);
        const top = Math.min(y, baseZeroY);
        const barH = Math.max(1, Math.abs(baseZeroY - y));
        ctx.fillRect(x, top, barW, barH);
      }
    };

    const drawSeriesLine = (
      vals: Float64Array,
      stroke: string,
      widthPx: number,
      dashed: number[] | null = null,
    ) => {
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = widthPx;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (dashed) ctx.setLineDash(dashed);
      ctx.beginPath();
      let started = false;
      let lastMs: number | null = null;
      for (let i = 0; i < n; i++) {
        const v = vals[i]!;
        if (Number.isNaN(v)) {
          started = false;
          lastMs = null;
          continue;
        }
        const x = xOf(i);
        const y = yOf(v);
        if (!started || lastMs === null || weeksMs[i]! - lastMs > MAX_CONTIGUOUS_GAP_MS) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        lastMs = weeksMs[i]!;
      }
      ctx.stroke();
      ctx.restore();
    };

    // 3. Primary traces according to blinkMode
    if (mode === 'now') {
      drawSeriesBars(nowVals, 'rgba(218, 249, 2, 0.13)');
      drawSeriesLine(nowVals, '#daf902', 2);
    } else if (mode === 'then') {
      drawSeriesBars(thenVals, 'rgba(0, 238, 238, 0.13)');
      drawSeriesLine(thenVals, '#00eeee', 2);
    } else {
      drawSeriesLine(thenVals, '#00eeee', 1.6, [5, 4]);
      drawSeriesLine(nowVals, '#daf902', 2);
    }

    // 4. Revision markers (unmistakable amber vertical stems + hollow ghost dots)
    for (let i = 0; i < n; i++) {
      const nv = nowVals[i]!;
      const tv = thenVals[i]!;
      if (Number.isNaN(nv) && Number.isNaN(tv)) continue;
      const x = xOf(i);

      if (!Number.isNaN(nv) && !Number.isNaN(tv) && nv !== tv) {
        const yNow = yOf(nv);
        const yThen = yOf(tv);
        ctx.strokeStyle = '#ffcc00';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, yThen);
        ctx.lineTo(x, yNow);
        ctx.stroke();

        // Ghost ring for the non-active edition
        ctx.strokeStyle = mode === 'then' ? '#daf902' : '#00eeee';
        ctx.fillStyle = '#0a0a0a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, mode === 'then' ? yNow : yThen, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Solid node on active trace
        ctx.fillStyle = mode === 'then' ? '#00eeee' : '#ffcc00';
        ctx.beginPath();
        ctx.arc(x, mode === 'then' ? yThen : yNow, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (n <= 32) {
        const activeVal = mode === 'then' ? tv : nv;
        if (!Number.isNaN(activeVal)) {
          ctx.fillStyle = mode === 'then' ? '#00eeee' : '#daf902';
          ctx.beginPath();
          ctx.arc(x, yOf(activeVal), 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 5. Active Call Marker (pre-release call + 80% interval whisker)
    const call = this.#state.call;
    if (call) {
      const targetIdx = weeks.indexOf(call.payload.targetWeek);
      if (targetIdx !== -1) {
        const cx = xOf(targetIdx);
        const yLow = yOf(call.payload.low);
        const yHigh = yOf(call.payload.high);
        const yPt = yOf(call.payload.point);

        // If targetWeek is ahead of latest print, mark the cutoff gap clearly
        const nvAtTarget = nowVals[targetIdx]!;
        if (Number.isNaN(nvAtTarget) && targetIdx > 0) {
          const prevX = xOf(targetIdx - 1);
          const gapMs = weeksMs[targetIdx]! - weeksMs[targetIdx - 1]!;
          if (gapMs > MAX_CONTIGUOUS_GAP_MS) {
            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
            ctx.fillRect(prevX, padTop, Math.max(0, cx - prevX), plotH);
            ctx.strokeStyle = '#383838';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(prevX, padTop);
            ctx.lineTo(prevX, padTop + plotH);
            ctx.moveTo(cx, padTop);
            ctx.lineTo(cx, padTop + plotH);
            ctx.stroke();
            ctx.setLineDash([]);
            if (cx - prevX > 90) {
              ctx.font = '9px "SF Mono", Monaco, Consolas, monospace';
              ctx.fillStyle = '#666666';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              const gapWeeks = Math.round(gapMs / (7 * 86400000));
              ctx.fillText(
                `${gapWeeks}w unprinted gap`,
                (prevX + cx) / 2,
                padTop + plotH - 6,
              );
            }
            ctx.restore();
          } else {
            const splitX = Math.round((prevX + cx) / 2) + 0.5;
            ctx.save();
            ctx.strokeStyle = '#444444';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(splitX, padTop);
            ctx.lineTo(splitX, padTop + plotH);
            ctx.stroke();
            ctx.restore();
          }
        }

        const score = this.#state.score;
        const callColor =
          score && score.targetWeek === call.payload.targetWeek
            ? score.covered
              ? '#7fff7f'
              : '#ff6666'
            : '#ffffff';

        // 80% interval whisker
        ctx.strokeStyle = callColor;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.moveTo(cx - 4, yHigh);
        ctx.lineTo(cx + 4, yHigh);
        ctx.moveTo(cx - 4, yLow);
        ctx.lineTo(cx + 4, yLow);
        ctx.stroke();

        // Point forecast diamond
        ctx.fillStyle = callColor;
        ctx.beginPath();
        ctx.moveTo(cx, yPt - 5);
        ctx.lineTo(cx + 5, yPt);
        ctx.lineTo(cx, yPt + 5);
        ctx.lineTo(cx - 5, yPt);
        ctx.closePath();
        ctx.fill();

        // Pill-backed CALL label positioned cleanly above the upper whisker (or below lower whisker)
        const labelText = `CALL ${formatSigned(call.payload.point)}`;
        ctx.font = '10px "SF Mono", Monaco, Consolas, monospace';
        const textW = ctx.measureText(labelText).width;
        const labelPadX = 4;
        const boxW = textW + labelPadX * 2;
        const boxH = 14;
        const centerX = Math.max(
          padLeft + boxW / 2 + 2,
          Math.min(padLeft + plotW - boxW / 2 - 2, cx),
        );
        const placeAbove = yHigh - boxH - 6 >= padTop + 14;
        const labelY = placeAbove
          ? yHigh - boxH / 2 - 5
          : Math.min(padTop + plotH - boxH / 2 - 4, yLow + boxH / 2 + 5);

        ctx.fillStyle = '#0a0a0a';
        ctx.fillRect(centerX - boxW / 2, labelY - boxH / 2, boxW, boxH);
        ctx.fillStyle = callColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, centerX, labelY);
      }
    }

    // 6. Mode corner stamp
    ctx.font = '11px "SF Mono", Monaco, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (mode === 'then') {
      ctx.fillStyle = '#00eeee';
      ctx.fillText(
        `AS KNOWN THEN · ${this.#state.thenVintage.releaseDate}`,
        padLeft + 6,
        8,
      );
    } else if (mode === 'overlay') {
      ctx.fillStyle = '#ffcc00';
      ctx.fillText(
        `OVERLAY Δ · ${this.#state.thenVintage.releaseDate} → ${this.#state.nowVintage.releaseDate}`,
        padLeft + 6,
        8,
      );
    } else {
      ctx.fillStyle = '#daf902';
      ctx.fillText(`NOW · ${this.#state.nowVintage.releaseDate}`, padLeft + 6, 8);
    }

    // 7. Crosshair for hovered or pinned week
    const focusIdx =
      this.#hoverIndex ??
      (this.#state.pinnedWeek ? weeks.indexOf(this.#state.pinnedWeek) : -1);
    if (focusIdx !== null && focusIdx >= 0 && focusIdx < n) {
      const fx = Math.round(xOf(focusIdx)) + 0.5;
      ctx.save();
      ctx.strokeStyle = this.#state.pinnedWeek === weeks[focusIdx] ? '#daf902' : '#555555';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(fx, padTop);
      ctx.lineTo(fx, padTop + plotH);
      ctx.stroke();
      ctx.restore();

      const activeVal =
        mode === 'then' ? thenVals[focusIdx]! : nowVals[focusIdx]!;
      if (!Number.isNaN(activeVal)) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(fx, yOf(activeVal), 5.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const elapsed = performance.now() - start;
    this.#diagnostics.record(
      'chart-render',
      `${mode} (${n}w)`,
      elapsed,
    );
  }
}
