// adapters/web/loading-mosaic.js
//
// Duplicated to columbo/presentation/loading-fx/canvas/mosaic.js. The two
// copies must stay identical until the shared-package convergence; modify
// both in lockstep.
//
// Loading-state visual primitive used by buttons across the design system.
// Attaches a canvas overlay to a button element and renders a sparse,
// independent-tile fade cycle while a long-running task is in flight.
//
// Usage:
//   import { attachMosaicLoadingState } from "../../adapters/web/loading-mosaic.js";
//   const mosaic = attachMosaicLoadingState(buttonEl);
//   mosaic.start();   // overlays + dims label, runs until stopped
//   mosaic.stop();    // fades out cleanly, restores label
//   mosaic.dispose(); // remove canvas + listeners
//
// Visual contract:
//   - tiles tile the button without gaps (overflow clipped by border-radius)
//   - each tile runs an independent dark -> fade-in -> hold -> fade-out cycle
//     with re-rolled durations and peak opacity drawn from [0.18, 0.50]
//   - global envelope eases the whole surface in (1s) and out (1s)
//   - colours are pure black or white based on prefers-color-scheme

const TILE_PX = 11;
const ENV_FADE_MS = 1000;
const PEAK_MIN = 0.18;
const PEAK_MAX = 0.50;
const FADE_MIN_MS = 800;
const FADE_RAND_MS = 1800;
const HOLD_MIN_MS = 600;
const HOLD_RAND_MS = 2000;
const DARK_MIN_MS = 400;
const DARK_RAND_MS = 2400;
const TILE_FRAME_MS = 1000 / 60;

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function prefersDark() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function rollTile() {
  return {
    alpha: 0,
    nextAt: Math.random() * 3000,
    fadeDur: FADE_MIN_MS + Math.random() * FADE_RAND_MS,
    holdDur: HOLD_MIN_MS + Math.random() * HOLD_RAND_MS,
    darkDur: DARK_MIN_MS + Math.random() * DARK_RAND_MS,
    fadeStart: 0,
    fadeFrom: 0,
    fadeTo: 0,
    peak: PEAK_MIN + Math.random() * (PEAK_MAX - PEAK_MIN),
    phase: "dark"
  };
}

export function attachMosaicLoadingState(buttonEl, {
  labelSelector = null,
  themeMode = "auto"
} = {}) {
  if (!buttonEl || typeof buttonEl.appendChild !== "function") {
    throw new Error("attachMosaicLoadingState: buttonEl required");
  }
  const doc = buttonEl.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("attachMosaicLoadingState: document unavailable");

  // Ensure the button can host an absolutely-positioned overlay without
  // disturbing existing styles. Existing buttons that already have
  // position:relative/sticky/absolute are left alone.
  const computed = (typeof window !== "undefined" && window.getComputedStyle)
    ? window.getComputedStyle(buttonEl)
    : null;
  if (computed && computed.position === "static") {
    buttonEl.style.position = "relative";
  }
  if (computed && computed.overflow !== "hidden") {
    buttonEl.style.overflow = "hidden";
  }

  const canvas = doc.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.pointerEvents = "none";
  canvas.style.borderRadius = "inherit";
  canvas.style.opacity = "0";
  buttonEl.appendChild(canvas);

  const labelEl = labelSelector ? buttonEl.querySelector(labelSelector) : null;
  const labelTransitionRestore = labelEl
    ? labelEl.style.transition || ""
    : "";
  if (labelEl) {
    labelEl.style.transition = "opacity 0.35s ease";
  }

  let state = "idle"; // idle | in | hold | out
  let raf = null;
  let tiles = [];
  let cols = 0;
  let rows = 0;
  let widthPx = 0;
  let heightPx = 0;
  let dpr = 1;
  let envValue = 0;
  let envDir = 0;
  let envStart = 0;
  let ctx = null;

  function setup() {
    const r = buttonEl.getBoundingClientRect();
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
    cols = Math.ceil(widthPx / TILE_PX) + 1;
    rows = Math.ceil(heightPx / TILE_PX) + 1;
    const total = cols * rows;
    tiles = new Array(total);
    for (let i = 0; i < total; i++) tiles[i] = rollTile();
    return true;
  }

  function tickTile(tile, ts) {
    if (tile.phase === "dark") {
      tile.nextAt -= TILE_FRAME_MS;
      if (tile.nextAt <= 0) {
        tile.phase = "fadein";
        tile.fadeStart = ts;
        tile.fadeFrom = tile.alpha;
        tile.fadeTo = tile.peak;
      }
      return;
    }
    if (tile.phase === "fadein") {
      const p = Math.min((ts - tile.fadeStart) / tile.fadeDur, 1);
      tile.alpha = tile.fadeFrom + (tile.fadeTo - tile.fadeFrom) * easeInOutQuad(p);
      if (p >= 1) {
        tile.alpha = tile.fadeTo;
        tile.phase = "hold";
        tile.nextAt = tile.holdDur;
      }
      return;
    }
    if (tile.phase === "hold") {
      tile.nextAt -= TILE_FRAME_MS;
      if (tile.nextAt <= 0) {
        tile.phase = "fadeout";
        tile.fadeStart = ts;
        tile.fadeFrom = tile.alpha;
        tile.fadeTo = 0;
      }
      return;
    }
    if (tile.phase === "fadeout") {
      const p = Math.min((ts - tile.fadeStart) / tile.fadeDur, 1);
      tile.alpha = tile.fadeFrom * (1 - easeInOutQuad(p));
      if (p >= 1) {
        const fresh = rollTile();
        tile.alpha = 0;
        tile.phase = "dark";
        tile.nextAt = fresh.darkDur;
        tile.fadeDur = fresh.fadeDur;
        tile.holdDur = fresh.holdDur;
        tile.darkDur = fresh.darkDur;
        tile.peak = fresh.peak;
      }
    }
  }

  function update(ts) {
    const elapsed = ts - envStart;
    if (envDir === 1) {
      envValue = Math.min(easeInOutQuad(Math.min(elapsed / ENV_FADE_MS, 1)), 1);
      if (envValue >= 1) state = "hold";
    } else if (envDir === -1) {
      envValue = Math.max(1 - easeInOutQuad(Math.min(elapsed / ENV_FADE_MS, 1)), 0);
      if (envValue <= 0) {
        finalize();
        return false;
      }
    }
    for (let i = 0; i < tiles.length; i++) tickTile(tiles[i], ts);
    return true;
  }

  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, widthPx, heightPx);
    const useDark = themeMode === "dark"
      || (themeMode === "auto" && prefersDark())
      || (themeMode === "light" ? false : false);
    const base = useDark ? "255,255,255" : "0,0,0";
    ctx.fillStyle = `rgb(${base})`;
    canvas.style.opacity = String(envValue);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const a = t.alpha * envValue;
      if (a < 0.005) continue;
      ctx.globalAlpha = a;
      const col = i % cols;
      const row = Math.floor(i / cols);
      ctx.fillRect(col * TILE_PX, row * TILE_PX, TILE_PX, TILE_PX);
    }
    ctx.globalAlpha = 1;
  }

  function loop(ts) {
    if (state === "idle") return;
    const keepGoing = update(ts);
    draw();
    if (!keepGoing) return;
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (state !== "idle") return;
    if (!setup()) return;
    state = "in";
    envValue = 0;
    envDir = 1;
    envStart = performance.now();
    if (labelEl) labelEl.style.opacity = "0.4";
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (state === "idle" || state === "out") return;
    state = "out";
    envDir = -1;
    envStart = performance.now();
  }

  function finalize() {
    state = "idle";
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    if (ctx) ctx.clearRect(0, 0, widthPx, heightPx);
    canvas.style.opacity = "0";
    if (labelEl) labelEl.style.opacity = "";
  }

  function dispose() {
    finalize();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    if (labelEl) labelEl.style.transition = labelTransitionRestore;
  }

  return { start, stop, dispose, get state() { return state; } };
}
