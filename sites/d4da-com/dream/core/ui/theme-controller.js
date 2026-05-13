// core/ui/theme-controller.js
//
// ThemeController: the live-knob theme engine. Owns the active knob bundle,
// applies it to a CSS-variable target (document.documentElement in browser,
// any element-shaped object in tests), persists to a storage adapter
// (localStorage in browser, in-memory map in tests), and notifies subscribers
// on every change.
//
// Design contract:
//   - Mutation API is single-call: setKnobs(partial). The controller merges,
//     re-derives the full theme variable set, applies, persists, fires.
//   - Application is idempotent + instant: setting one CSS custom property
//     on the root recolours every var(--theme-color-X) reference on the page
//     without re-rendering. Layout vars only affect consumers that opted into
//     var()-style references; primitives that bake numeric tokens see no
//     change for those axes (acceptable; documented).
//   - Persistence is all-or-nothing: the saved record is the full active knob
//     bundle, not a delta against a preset.

import { buildThemeVars, generatePalette } from "./palette.js";
import { findPreset, THEME_PRESETS, KNOB_SCHEMA } from "./theme-presets.js";
import { randomThemeKnobs } from "./random-theme.js";

const DEFAULT_STORAGE_KEY = "dream.theme.v1";
const DEFAULT_PRESET_ID = "signal_clarity";

function defaultKnobs() {
  return { ...findPreset(DEFAULT_PRESET_ID).knobs };
}

function makeBrowserStorageAdapter(storageKey = DEFAULT_STORAGE_KEY) {
  return {
    async read() {
      try {
        if (typeof globalThis.localStorage === "undefined") return null;
        const raw = globalThis.localStorage.getItem(storageKey);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    async write(record) {
      try {
        if (typeof globalThis.localStorage === "undefined") return;
        globalThis.localStorage.setItem(storageKey, JSON.stringify(record));
      } catch { /* ignore quota / storage-disabled */ }
    },
    async clear() {
      try {
        if (typeof globalThis.localStorage === "undefined") return;
        globalThis.localStorage.removeItem(storageKey);
      } catch { /* ignore */ }
    }
  };
}

function makeMemoryStorageAdapter() {
  let record = null;
  return {
    async read() { return record ? JSON.parse(JSON.stringify(record)) : null; },
    async write(r) { record = r ? JSON.parse(JSON.stringify(r)) : null; },
    async clear() { record = null; }
  };
}

function applyVarsToTarget(target, vars) {
  if (!target || typeof target.style?.setProperty !== "function") return;
  for (const [k, v] of Object.entries(vars)) {
    if (typeof v === "string" && v.startsWith("--")) continue; // safety: skip if a var name leaked into a value
    target.style.setProperty(k, String(v));
  }
}

// ─── Cross-knob lerp helpers ──────────────────────────────────────────
// Themes interpolate across knob changes: rather than snap from the old
// palette to the new, we tween every CSS variable for a short duration so
// the user sees a coherent transition. Pure CSS transitions on custom
// properties require @property registration (Chrome only); doing it in JS
// is portable + works on every CSS variable shape we emit (hex, rgba, px).

function parseColor(str) {
  if (typeof str !== "string") return null;
  const s = str.trim();
  // hex (#rrggbb or #rgb)
  const hex = s.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hex) {
    const h = hex[1];
    const norm = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(norm, 16);
    return { kind: "rgba", r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff, a: 1 };
  }
  // rgba(r,g,b,a) or rgb(r,g,b)
  const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
  if (rgba) {
    return { kind: "rgba", r: +rgba[1], g: +rgba[2], b: +rgba[3], a: rgba[4] != null ? +rgba[4] : 1 };
  }
  return null;
}

function parsePx(str) {
  if (typeof str !== "string") return null;
  const m = str.trim().match(/^(-?[\d.]+)(px|ms)?$/);
  if (!m) return null;
  return { kind: "px", value: parseFloat(m[1]), unit: m[2] || "px" };
}

function parseValue(str) { return parseColor(str) || parsePx(str); }

function lerpNum(a, b, t) { return a + (b - a) * t; }

function lerpValue(a, b, t) {
  if (!a || !b || a.kind !== b.kind) return null;
  if (a.kind === "rgba") {
    return `rgba(${Math.round(lerpNum(a.r, b.r, t))}, ${Math.round(lerpNum(a.g, b.g, t))}, ${Math.round(lerpNum(a.b, b.b, t))}, ${Number((a.a + (b.a - a.a) * t).toFixed(3))})`;
  }
  if (a.kind === "px") {
    return `${Math.round(lerpNum(a.value, b.value, t))}${b.unit}`;
  }
  return null;
}

function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

function getRequestAnimationFrame() {
  if (typeof globalThis.requestAnimationFrame === "function") return globalThis.requestAnimationFrame.bind(globalThis);
  return (fn) => setTimeout(() => fn(typeof performance !== "undefined" ? performance.now() : Date.now()), 16);
}
function getCancelAnimationFrame() {
  if (typeof globalThis.cancelAnimationFrame === "function") return globalThis.cancelAnimationFrame.bind(globalThis);
  return (h) => clearTimeout(h);
}

export function createThemeController({
  target = null,
  storageAdapter = null,
  storageKey = DEFAULT_STORAGE_KEY,
  initialKnobs = null
} = {}) {
  const resolvedTarget = target || (typeof document !== "undefined" ? document.documentElement : null);
  const storage = storageAdapter || makeBrowserStorageAdapter(storageKey);
  let knobs = initialKnobs ? sanitizeKnobs(initialKnobs) : defaultKnobs();
  let appliedVars = {};
  const listeners = new Set();
  let activeLerp = null;
  const raf = getRequestAnimationFrame();
  const cancelRaf = getCancelAnimationFrame();

  function sanitizeKnobs(input) {
    const out = { ...defaultKnobs(), ...(input || {}) };
    if (!Array.isArray(out.seeds)) out.seeds = [];
    out.seeds = out.seeds.filter((s) => typeof s === "string").slice(0, 3);
    if (out.mode !== "light" && out.mode !== "dark" && out.mode !== "auto") out.mode = "auto";
    for (const k of ["contrast", "density", "roundness", "motion"]) {
      const v = Number(out[k]);
      out[k] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
    }
    return out;
  }

  function apply({ animate = false, durationMs = 280 } = {}) {
    const targetVars = buildThemeVars(knobs);
    if (!animate || !appliedVars || Object.keys(appliedVars).length === 0) {
      // First paint or instant apply: snap.
      appliedVars = targetVars;
      applyVarsToTarget(resolvedTarget, appliedVars);
      cancelActiveLerp();
      fireChange();
      return;
    }
    // Lerped apply: tween every var over durationMs.
    cancelActiveLerp();
    const fromParsed = {};
    const toParsed = {};
    for (const k of Object.keys(targetVars)) {
      fromParsed[k] = parseValue(appliedVars[k]);
      toParsed[k] = parseValue(targetVars[k]);
    }
    const start = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const lerpState = { cancelled: false, handle: null };
    activeLerp = lerpState;
    const tick = (now) => {
      if (lerpState.cancelled) return;
      const t = Math.min(1, ((now ?? Date.now()) - start) / Math.max(1, durationMs));
      const eased = easeInOutCubic(t);
      const frameVars = {};
      for (const [k, target] of Object.entries(targetVars)) {
        const a = fromParsed[k]; const b = toParsed[k];
        const lerped = lerpValue(a, b, eased);
        frameVars[k] = lerped != null ? lerped : target;
      }
      applyVarsToTarget(resolvedTarget, frameVars);
      if (t >= 1) {
        appliedVars = targetVars;
        applyVarsToTarget(resolvedTarget, appliedVars);
        activeLerp = null;
        fireChange();
        return;
      }
      lerpState.handle = raf(tick);
    };
    lerpState.handle = raf(tick);
  }

  function cancelActiveLerp() {
    if (activeLerp) {
      activeLerp.cancelled = true;
      try { cancelRaf(activeLerp.handle); } catch { /* ignore */ }
      activeLerp = null;
    }
  }

  function fireChange() {
    for (const fn of listeners) {
      try { fn({ knobs: snapshot(), vars: { ...appliedVars } }); } catch { /* ignore listener errors */ }
    }
  }

  function snapshot() { return JSON.parse(JSON.stringify(knobs)); }

  async function load() {
    const saved = await storage.read();
    if (saved && typeof saved === "object") {
      knobs = sanitizeKnobs(saved.knobs ?? saved);
    }
    apply();
    return snapshot();
  }

  async function save() {
    await storage.write({ version: 1, knobs: snapshot(), updatedAt: new Date().toISOString() });
  }

  async function setKnobs(partial, { animate = true, durationMs = 280 } = {}) {
    knobs = sanitizeKnobs({ ...knobs, ...(partial || {}) });
    apply({ animate, durationMs });
    await save();
    return snapshot();
  }

  async function applyPreset(presetId, { animate = true, durationMs = 320 } = {}) {
    const preset = findPreset(presetId);
    if (!preset) throw new Error(`theme-controller: unknown preset '${presetId}'`);
    knobs = sanitizeKnobs({ ...preset.knobs });
    apply({ animate, durationMs });
    await save();
    return { presetId: preset.presetId, knobs: snapshot() };
  }

  async function setSeeds(seeds, opts) {
    return setKnobs({ seeds: Array.isArray(seeds) ? seeds.slice(0, 3) : [] }, opts);
  }

  async function reset({ animate = true, durationMs = 280 } = {}) {
    knobs = defaultKnobs();
    apply({ animate, durationMs });
    await storage.clear();
    return snapshot();
  }

  // Procedurally generates a coherent random theme and applies it via lerp.
  // Caller can inject `rng` for deterministic tests; production uses
  // Math.random.
  async function randomize({ rng, modeBias, animate = true, durationMs = 380 } = {}) {
    const generated = randomThemeKnobs({ rng, modeBias });
    knobs = sanitizeKnobs(generated);
    apply({ animate, durationMs });
    await save();
    return { meta: generated._meta, knobs: snapshot() };
  }

  function onChange(fn) {
    if (typeof fn !== "function") throw new Error("theme-controller.onChange: fn required");
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function preview(knobsOverride) {
    return buildThemeVars(sanitizeKnobs({ ...knobs, ...(knobsOverride || {}) }));
  }

  return Object.freeze({
    load,
    setKnobs,
    setSeeds,
    applyPreset,
    randomize,
    reset,
    snapshot,
    onChange,
    preview,
    appliedVars: () => ({ ...appliedVars }),
    presets: THEME_PRESETS,
    knobSchema: KNOB_SCHEMA
  });
}

export {
  makeBrowserStorageAdapter,
  makeMemoryStorageAdapter,
  generatePalette,
  THEME_PRESETS,
  KNOB_SCHEMA
};
