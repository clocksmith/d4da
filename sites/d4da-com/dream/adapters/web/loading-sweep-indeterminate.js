// adapters/web/loading-sweep-indeterminate.js
//
// Duplicated to columbo/presentation/loading-fx/canvas/sweep-indeterminate.js.
// The two copies must stay identical until the shared-package convergence;
// modify both in lockstep.
//
// Indeterminate dual-trail progress bar. A row of squares with two comets
// sweeping left-to-right at different easings, leaving a decaying trail.
// The comets enter and exit off-screen so they never visibly stop mid-bar.
//
// Usage:
//   const bar = attachIndeterminateSweep(hostEl);
//   bar.start();
//   // …work…
//   bar.stop();
//   bar.dispose();
//
// Visual contract:
//   - row of squares ~55% of host height, 2px gaps
//   - comet A on quad easing, comet B on quint easing offset 20% of cycle
//   - position domain expanded from [-0.4, 1.4] so accel/decel happens off-screen
//   - global envelope fades the canvas opacity in/out over 280ms

const CYCLE_MS = 5000;
const TRAIL_LEN = 0.28;
const POS_DOMAIN_EXPAND = 1.8;
const POS_DOMAIN_OFFSET = -0.4;
// Smaller offset than the original 0.45 — keeps the second comet closer to the
// first so the trail appears continuous rather than gapped. Comet C runs at
// +0.5 phase to fill the gap between when comet B exits the right edge and
// the next comet A enters from the left; without it the bar would go dark
// for ~40% of every cycle while both A and B are off-screen.
const COMET_B_PHASE_OFFSET = 0.10;
const COMET_C_PHASE_OFFSET = 0.50;
const TILE_HEIGHT_RATIO = 0.55;
const TILE_GAP_PX = 2;
const ENV_FADE_MS = 280;
const TRAIL_DECAY_EXP = 2.6;
const TRAIL_BUMP_NOISE = 0.30;
const BG_GHOST = 0.03;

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

export function attachIndeterminateSweep(hostEl, { themeMode = "auto" } = {}) {
  if (!hostEl || typeof hostEl.appendChild !== "function") {
    throw new Error("attachIndeterminateSweep: hostEl required");
  }
  const doc = hostEl.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("attachIndeterminateSweep: document unavailable");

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
  canvas.style.opacity = "0";
  canvas.style.transition = `opacity ${ENV_FADE_MS}ms ease`;
  hostEl.appendChild(canvas);

  let state = "idle"; // idle | running | stopping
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

  function draw(ts) {
    if (!ctx) return;
    ctx.clearRect(0, 0, widthPx, heightPx);
    const useDark = themeMode === "dark"
      || (themeMode === "auto" && prefersDark());
    const base = useDark ? "255,255,255" : "0,0,0";
    ctx.fillStyle = `rgb(${base})`;

    const tA = (ts % CYCLE_MS) / CYCLE_MS;
    const tB = ((ts - CYCLE_MS * COMET_B_PHASE_OFFSET + CYCLE_MS) % CYCLE_MS) / CYCLE_MS;
    const tC = ((ts - CYCLE_MS * COMET_C_PHASE_OFFSET + CYCLE_MS) % CYCLE_MS) / CYCLE_MS;
    const posA = POS_DOMAIN_OFFSET + easeInOutQuad(tA) * POS_DOMAIN_EXPAND;
    const posB = POS_DOMAIN_OFFSET + easeInOutQuint(tB) * POS_DOMAIN_EXPAND;
    const posC = POS_DOMAIN_OFFSET + easeInOutQuad(tC) * POS_DOMAIN_EXPAND;

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      let alpha = BG_GHOST;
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
      if (maxTrail > 0) alpha = Math.max(alpha, maxTrail);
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

  function start() {
    if (state !== "idle") return;
    if (!setup()) return;
    state = "running";
    canvas.style.opacity = "1";
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (state === "idle") return;
    state = "idle";
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    canvas.style.opacity = "0";
    if (ctx) ctx.clearRect(0, 0, widthPx, heightPx);
  }

  function dispose() {
    stop();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }

  return { start, stop, dispose, get state() { return state; } };
}
