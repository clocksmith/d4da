// adapters/web/loading-sweep-determinate.js
//
// Duplicated to columbo/presentation/loading-fx/canvas/sweep-determinate.js.
// The two copies must stay identical until the shared-package convergence;
// modify both in lockstep.
//
// Determinate progress bar with sweeping comet trails masked to the filled
// region. Same dual-comet aesthetic as loading-sweep-indeterminate.js, but
// the comets only render up to the current progress fraction. Comet speed
// scales with progress: when barely-filled the comet creeps; near-full it
// runs at full cycle speed.
//
// Usage:
//   const bar = attachDeterminateSweep(hostEl);
//   bar.setProgress(0.3);   // 30%
//   // ... later ...
//   bar.setProgress(1.0);
//   bar.dispose();
//
// Speed scaling rationale: an indeterminate-looking comet that always runs
// at the same speed inside a deterministic bar feels disconnected from the
// progress. Tying speed to progress makes the comet feel like a load-meter
// — slow drip when little has been done, fast pulse near completion.

const CYCLE_MS = 5000;
const TRAIL_LEN = 0.28;
const POS_DOMAIN_EXPAND = 1.8;
const POS_DOMAIN_OFFSET = -0.4;
const COMET_B_PHASE_OFFSET = 0.10;
// Third comet at +0.5 phase to fill the gap between B exiting and the next A
// entering — see sweep-indeterminate.js for the geometry argument.
const COMET_C_PHASE_OFFSET = 0.50;
const TILE_HEIGHT_RATIO = 0.55;
const TILE_GAP_PX = 2;
const TRAIL_DECAY_EXP = 2.6;
const TRAIL_BUMP_NOISE = 0.30;
const FILLED_GHOST = 0.12;
const UNFILLED_GHOST = 0.02;
// Speed multiplier as a function of progress p ∈ [0,1].
//   p=0   -> 0.30 (≈ 3.3× slower)
//   p=1   -> 1.00 (original cycle speed)
const MIN_SPEED_MULT = 0.30;
const MAX_SPEED_MULT = 1.00;

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
function easeInOutQuint(t) {
  return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
}
function prefersDark() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
function speedMultiplier(progress) {
  return MIN_SPEED_MULT + (MAX_SPEED_MULT - MIN_SPEED_MULT) * clamp01(progress);
}

export function attachDeterminateSweep(hostEl, { themeMode = "auto", initialProgress = 0 } = {}) {
  if (!hostEl || typeof hostEl.appendChild !== "function") {
    throw new Error("attachDeterminateSweep: hostEl required");
  }
  const doc = hostEl.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("attachDeterminateSweep: document unavailable");

  const computed = (typeof window !== "undefined" && window.getComputedStyle)
    ? window.getComputedStyle(hostEl)
    : null;
  if (computed && computed.position === "static") {
    hostEl.style.position = "relative";
  }

  const canvas = doc.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.pointerEvents = "none";
  hostEl.appendChild(canvas);

  let state = "idle"; // idle | running
  let raf = null;
  let widthPx = 0;
  let heightPx = 0;
  let dpr = 1;
  let ctx = null;
  let cols = 0;
  let startX = 0;
  let startY = 0;
  let tileSize = 0;
  let tiles = [];
  // Phase accumulator for comet positions. We avoid `ts % CYCLE_MS` because
  // when the speed changes the modulo would jump; an accumulator + scaled
  // delta produces a smooth velocity transition.
  let phaseA = 0;
  let phaseB = -COMET_B_PHASE_OFFSET;
  let phaseC = -COMET_C_PHASE_OFFSET;
  let lastTs = null;
  let progress = clamp01(initialProgress);

  function setup() {
    const r = hostEl.getBoundingClientRect();
    widthPx = r.width;
    heightPx = r.height;
    if (widthPx <= 0 || heightPx <= 0) return false;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(widthPx * dpr);
    canvas.height = Math.round(heightPx * dpr);
    canvas.style.width = `${widthPx}px`;
    canvas.style.height = `${heightPx}px`;
    ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tileSize = Math.max(4, Math.floor(heightPx * TILE_HEIGHT_RATIO));
    cols = Math.max(2, Math.floor(widthPx / (tileSize + TILE_GAP_PX)));
    const usedWidth = cols * (tileSize + TILE_GAP_PX) - TILE_GAP_PX;
    startX = Math.floor((widthPx - usedWidth) / 2);
    startY = Math.floor((heightPx - tileSize) / 2);
    tiles = new Array(cols);
    for (let i = 0; i < cols; i++) {
      tiles[i] = {
        x: cols === 1 ? 0.5 : (i / (cols - 1)),
        noise: (Math.random() - 0.5) * TRAIL_BUMP_NOISE
      };
    }
    return true;
  }

  function tickPhases(ts) {
    const dt = (lastTs == null) ? 0 : (ts - lastTs);
    lastTs = ts;
    const mult = speedMultiplier(progress);
    const inc = (dt / CYCLE_MS) * mult;
    phaseA = (phaseA + inc) % 1;
    phaseB = ((phaseB + inc) % 1 + 1) % 1;
    phaseC = ((phaseC + inc) % 1 + 1) % 1;
  }

  function draw(ts) {
    if (!ctx) return;
    tickPhases(ts);
    ctx.clearRect(0, 0, widthPx, heightPx);
    const useDark = themeMode === "dark"
      || (themeMode === "auto" && prefersDark());
    const base = useDark ? "255,255,255" : "0,0,0";
    ctx.fillStyle = `rgb(${base})`;

    const posA = POS_DOMAIN_OFFSET + easeInOutQuad(phaseA) * POS_DOMAIN_EXPAND;
    const posB = POS_DOMAIN_OFFSET + easeInOutQuint(phaseB) * POS_DOMAIN_EXPAND;
    const posC = POS_DOMAIN_OFFSET + easeInOutQuad(phaseC) * POS_DOMAIN_EXPAND;
    const fillEdge = progress;

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const isFilled = t.x <= fillEdge;
      let alpha = isFilled ? FILLED_GHOST : UNFILLED_GHOST;

      if (isFilled) {
        const dA = posA - t.x;
        const dB = posB - t.x;
        const dC = posC - t.x;
        let aA = 0;
        let aB = 0;
        let aC = 0;
        if (dA >= 0 && dA <= TRAIL_LEN) {
          const v = dA / TRAIL_LEN;
          aA = Math.pow(1 - v, TRAIL_DECAY_EXP) + Math.sin(v * Math.PI) * t.noise;
        }
        if (dB >= 0 && dB <= TRAIL_LEN) {
          const v = dB / TRAIL_LEN;
          aB = Math.pow(1 - v, TRAIL_DECAY_EXP) + Math.sin(v * Math.PI) * t.noise;
        }
        if (dC >= 0 && dC <= TRAIL_LEN) {
          const v = dC / TRAIL_LEN;
          aC = Math.pow(1 - v, TRAIL_DECAY_EXP) + Math.sin(v * Math.PI) * t.noise;
        }
        const maxTrail = Math.max(aA, aB, aC);
        if (maxTrail > alpha) alpha = maxTrail;
      }

      if (alpha < 0) alpha = 0;
      else if (alpha > 1) alpha = 1;
      if (alpha < 0.005) continue;
      ctx.globalAlpha = alpha;
      ctx.fillRect(startX + i * (tileSize + TILE_GAP_PX), startY, tileSize, tileSize);
    }
    ctx.globalAlpha = 1;
  }

  function loop(ts) {
    if (state === "idle") return;
    draw(ts);
    raf = requestAnimationFrame(loop);
  }

  function ensureRunning() {
    if (state === "running") return;
    if (!setup()) return;
    state = "running";
    lastTs = null;
    raf = requestAnimationFrame(loop);
  }

  function setProgress(value) {
    progress = clamp01(value);
    ensureRunning();
  }

  function stop() {
    if (state === "idle") return;
    state = "idle";
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    if (ctx) ctx.clearRect(0, 0, widthPx, heightPx);
  }

  function dispose() {
    stop();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }

  // Auto-start so a freshly-attached bar immediately renders the
  // unfilled-ghost row even before progress changes.
  ensureRunning();

  return {
    setProgress,
    get progress() { return progress; },
    stop,
    dispose,
    get state() { return state; }
  };
}
