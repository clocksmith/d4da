// Subtle mosaic-cell shimmer painted on top of .panel.hero and the
// .arrival-detail card. A single rAF loop drives a low-frequency tick
// (~24fps) and paints small additive cells whose brightness is driven
// by a value-noise field plus sparse "twinkle" hotspots. Calling
// D4DACardShimmer.pulse() ramps a global intensity multiplier so the
// mosaic flares during a hero transition. Honors prefers-reduced-motion.

(function initD4DACardShimmer(global) {
  if (!global.document) return;
  const doc = global.document;

  const reduceMotion =
    typeof global.matchMedia === 'function' &&
    global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const TARGET_FPS = 12;
  const FRAME_MS = 1000 / TARGET_FPS;
  const CELL_PX = 16;
  const MOTION_SPEED = 0.28;
  const TWINKLE_RATE = 0.006;   // probability per cell per tick of a fresh twinkle
  const TWINKLE_DECAY = 0.91;   // per tick; faster independent per-cell fade-out
  const CELL_REVEAL_MS = 800;
  const ALPHA_GAIN = 1.2;
  const BASE_INTENSITY = 0.08;
  const MAX_CELL_ALPHA = 0.2496;
  const PULSE_DECAY = 0.96;     // per tick toward 1.0

  const cards = []; // { host, canvas, ctx, w, h, cols, rows, twinkle, mountedAt, ro }
  let pulseFactor = 1;
  let rafHandle = 0;
  let lastTickMs = 0;
  let suspended = false;

  function readAccentRgb(host) {
    // Pull --accent off the host so the shimmer themes with the route.
    const cs = global.getComputedStyle(host);
    const raw = (cs.getPropertyValue('--accent') || '#b8c5ff').trim();
    return parseColorToRgb(raw);
  }

  function parseColorToRgb(value) {
    if (!value) return [184, 197, 255];
    const v = value.trim();
    if (v.startsWith('#')) {
      const hex = v.slice(1);
      const expand = hex.length === 3
        ? hex.split('').map((c) => c + c).join('')
        : hex;
      const num = parseInt(expand.slice(0, 6), 16);
      if (Number.isFinite(num)) {
        return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
      }
    }
    const m = v.match(/rgba?\(([^)]+)\)/i);
    if (m) {
      const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
      if (parts.length >= 3) return [parts[0] | 0, parts[1] | 0, parts[2] | 0];
    }
    return [184, 197, 255];
  }

  function mountCard(host) {
    if (!host || host.dataset.cardShimmer === 'on') return;
    host.dataset.cardShimmer = 'on';
    const canvas = doc.createElement('canvas');
    canvas.className = 'card-shimmer';
    canvas.setAttribute('aria-hidden', 'true');
    // Insert as first child so existing content stacks above (z-index 1
    // on direct children is set in world-os.css).
    host.insertBefore(canvas, host.firstChild);
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;
    const card = {
      host,
      canvas,
      ctx,
      w: 0,
      h: 0,
      cols: 0,
      rows: 0,
      twinkle: null,
      mountedAt: performance.now(),
      ro: null,
    };
    syncSize(card);
    if (typeof ResizeObserver === 'function') {
      card.ro = new ResizeObserver(() => {
        syncSize(card);
        if (reduceMotion) paint(card, performance.now(), { forceReveal: true, staticFrame: true });
      });
      card.ro.observe(host);
    } else {
      global.addEventListener('resize', () => {
        syncSize(card);
        if (reduceMotion) paint(card, performance.now(), { forceReveal: true, staticFrame: true });
      });
    }
    cards.push(card);
    if (reduceMotion) paint(card, performance.now(), { forceReveal: true, staticFrame: true });
  }

  function syncSize(card) {
    const dpr = Math.min(global.devicePixelRatio || 1, 2);
    const rect = card.host.getBoundingClientRect();
    const layoutW = card.host.offsetWidth || card.host.clientWidth || rect.width;
    const layoutH = card.host.offsetHeight || card.host.clientHeight || rect.height;
    const w = Math.max(1, Math.floor(layoutW));
    const h = Math.max(1, Math.floor(layoutH));
    if (w === card.w && h === card.h) return;
    card.w = w;
    card.h = h;
    card.canvas.width = Math.floor(w * dpr);
    card.canvas.height = Math.floor(h * dpr);
    card.canvas.style.width = w + 'px';
    card.canvas.style.height = h + 'px';
    card.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    card.cols = Math.max(1, Math.ceil(w / CELL_PX));
    card.rows = Math.max(1, Math.ceil(h / CELL_PX));
    card.twinkle = new Float32Array(card.cols * card.rows);
    card.mountedAt = performance.now();
  }

  // Cheap value noise: hash xy + time into [0,1].
  function noise(x, y, t) {
    const v = Math.sin(x * 12.9898 + y * 78.233 + t * 0.91) * 43758.5453;
    return v - Math.floor(v);
  }

  function paint(card, nowMs, options) {
    const ctx = card.ctx;
    const w = card.w;
    const h = card.h;
    if (w < 1 || h < 1) return;
    ctx.clearRect(0, 0, w, h);

    const accent = readAccentRgb(card.host);
    const t = nowMs * 0.001 * MOTION_SPEED;
    const cols = card.cols;
    const rows = card.rows;
    const twink = card.twinkle;
    const forceReveal = options && options.forceReveal;
    const staticFrame = options && options.staticFrame;
    const sinceMount = Math.min(1, (nowMs - card.mountedAt) / CELL_REVEAL_MS);
    const fadeIn = forceReveal ? 1 : sinceMount * sinceMount * (3 - 2 * sinceMount); // smoothstep

    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const i = cy * cols + cx;
        // Spatial wave for mosaic fade-in: cells "near origin" reveal first.
        const diagonal = (cx + cy) / (cols + rows);
        const reveal = clamp01((fadeIn - diagonal) * 1.4 + 0.05);
        if (reveal <= 0.01) continue;
        // Idle value noise (slow drift)
        const n = noise(cx * 0.7, cy * 0.7, t * 0.2);
        // Sparse twinkle
        if (!staticFrame && twink[i] < 0.05 && Math.random() < TWINKLE_RATE * pulseFactor) {
          twink[i] = 0.16 + Math.random() * 0.12;
        }
        if (!staticFrame) twink[i] *= TWINKLE_DECAY;
        const intensity =
          (BASE_INTENSITY * (0.5 + n * 0.5) + twink[i] * 0.22) *
          ALPHA_GAIN *
          pulseFactor *
          reveal;
        if (intensity <= 0.005) continue;
        ctx.fillStyle =
          'rgba(' + accent[0] + ',' + accent[1] + ',' + accent[2] + ',' +
          Math.min(MAX_CELL_ALPHA, intensity).toFixed(3) + ')';
        const x = cx * CELL_PX;
        const y = cy * CELL_PX;
        // Slightly inset so cells don't merge into a wash.
        ctx.fillRect(x + 1, y + 1, CELL_PX - 2, CELL_PX - 2);
      }
    }
  }

  function clamp01(v) {
    if (v < 0) return 0;
    if (v > 1) return 1;
    return v;
  }

  function tick(nowMs) {
    rafHandle = global.requestAnimationFrame(tick);
    if (suspended) return;
    if (nowMs - lastTickMs < FRAME_MS) return;
    lastTickMs = nowMs;
    pulseFactor = 1 + (pulseFactor - 1) * PULSE_DECAY;
    if (Math.abs(pulseFactor - 1) < 0.005) pulseFactor = 1;
    for (let i = 0; i < cards.length; i++) {
      paint(cards[i], nowMs);
    }
  }

  function start() {
    if (rafHandle) return;
    rafHandle = global.requestAnimationFrame(tick);
  }

  function stop() {
    if (!rafHandle) return;
    global.cancelAnimationFrame(rafHandle);
    rafHandle = 0;
  }

  function pulse() {
    if (reduceMotion) {
      for (let i = 0; i < cards.length; i++) {
        paint(cards[i], performance.now(), { forceReveal: true, staticFrame: true });
      }
      return;
    }
    pulseFactor = Math.min(2, pulseFactor + 0.75);
    // Reseed twinkles so the pulse reads as a fresh shimmer wave, not
    // just a brightness ramp.
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      card.mountedAt = performance.now();
      const t = card.twinkle;
      if (!t) continue;
      for (let k = 0; k < t.length; k++) {
        if (Math.random() < 0.018) t[k] = 0.16 + Math.random() * 0.12;
      }
    }
  }

  function autoMount() {
    const hero = doc.querySelector('.panel.hero');
    const detail = doc.getElementById('detail');
    if (hero) mountCard(hero);
    if (detail) mountCard(detail);
  }

  function ready(fn) {
    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  ready(function() {
    autoMount();
    if (!reduceMotion) {
      start();
    }
  });

  doc.addEventListener('visibilitychange', function() {
    suspended = doc.hidden;
  });

  global.D4DACardShimmer = {
    mount: mountCard,
    pulse: pulse,
    suspend: function() { suspended = true; },
    resume: function() { suspended = false; },
  };
})(window);
