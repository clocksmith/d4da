// core/ui/palette.js
//
// Palette generator: takes 1-3 seed colors and derives a full Dream-shaped
// CSS-variable palette (every slot the bundles + primitives reference).
// Pure HSL math, no external deps. Output is a flat { "--theme-color-X": value }
// map that the theme controller writes onto document.documentElement so every
// `var(--theme-color-X, fallback)` reference repaints instantly.

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function clamp01(n) { return clamp(n, 0, 1); }

function hexToRgb(hex) {
  const h = String(hex || "").trim().replace(/^#/, "");
  const norm = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-fA-F]{6,8}$/.test(norm)) {
    throw new Error(`palette: invalid hex color "${hex}"`);
  }
  const n = parseInt(norm.slice(0, 6), 16);
  const a = norm.length === 8 ? parseInt(norm.slice(6, 8), 16) / 255 : 1;
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff, a };
}

function rgbToHex({ r, g, b }) {
  const to2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function rgbaCss({ r, g, b, a }) {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(a.toFixed(3))})`;
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)); break;
      case gn: h = ((bn - rn) / d + 2); break;
      case bn: h = ((rn - gn) / d + 4); break;
    }
    h *= 60;
  }
  return { h, s, l };
}

function hslToRgb({ h, s, l }) {
  const sat = clamp01(s), lum = clamp01(l);
  const c = (1 - Math.abs(2 * lum - 1)) * sat;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hh >= 0 && hh < 1) { r1 = c; g1 = x; }
  else if (hh < 2) { r1 = x; g1 = c; }
  else if (hh < 3) { g1 = c; b1 = x; }
  else if (hh < 4) { g1 = x; b1 = c; }
  else if (hh < 5) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  const m = lum - c / 2;
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255, a: 1 };
}

function relativeLuminance({ r, g, b }) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function tone(rgb, deltaLight) {
  const hsl = rgbToHsl(rgb);
  return hslToRgb({ h: hsl.h, s: hsl.s, l: clamp01(hsl.l + deltaLight) });
}

function alphaFor(rgb, a) { return rgbaCss({ ...rgb, a: clamp01(a) }); }

function pickComplement(hsl) {
  return { h: (hsl.h + 180) % 360, s: hsl.s, l: hsl.l };
}

function pickAnalog(hsl, deg = 30) {
  return { h: (hsl.h + deg + 360) % 360, s: hsl.s, l: hsl.l };
}

// Resolve seed colors into a coherent (primary, accent, neutral) trio.
// Rules:
//   1 seed:  primary = seed; accent = analog(+30deg); neutral = desat primary
//   2 seeds: primary = seed[0]; accent = seed[1]; neutral = desat primary
//   3 seeds: primary = seed[0]; accent = seed[1]; neutral = seed[2]
function resolveSeeds(seeds) {
  const list = Array.isArray(seeds) ? seeds.filter(Boolean).slice(0, 3) : [];
  if (list.length === 0) {
    list.push("#5C8AE6"); // default
  }
  const primary = hexToRgb(list[0]);
  const primaryHsl = rgbToHsl(primary);
  let accent;
  if (list.length >= 2) accent = hexToRgb(list[1]);
  else accent = hslToRgb(pickAnalog(primaryHsl, 35));
  let neutral;
  if (list.length >= 3) neutral = hexToRgb(list[2]);
  else neutral = hslToRgb({ h: primaryHsl.h, s: primaryHsl.s * 0.18, l: primaryHsl.l * 0.18 });
  return { primary, accent, neutral, seedHexes: list };
}

// Derive a coherent palette from (primary, accent, neutral). Mode picks the
// surface scale (light or dark). Output keys are CSS variable names that
// align 1:1 with the names in assets/ui/tokens.js, so primitives + bundles
// styled against tokens automatically theme themselves.
export function generatePalette({ seeds = [], mode = "auto", contrast = 0.78 } = {}) {
  const { primary, accent, neutral, seedHexes } = resolveSeeds(seeds);
  const primaryLum = relativeLuminance(primary);
  const resolvedMode = mode === "auto" ? (primaryLum < 0.4 ? "dark" : "light") : mode;
  const isDark = resolvedMode === "dark";

  // Surface ladder: anchor is the neutral seed for dark-mode, or a near-white
  // tint for light-mode.
  const surface = isDark
    ? hslToRgb({ ...rgbToHsl(neutral), l: clamp(rgbToHsl(neutral).l, 0.06, 0.16) })
    : hslToRgb({ h: rgbToHsl(neutral).h, s: 0.06, l: 0.97 });
  const surfaceElevated = isDark ? tone(surface, +0.04) : tone(surface, -0.02);
  const surfaceSunken = isDark ? tone(surface, -0.03) : tone(surface, -0.04);

  const fgPrimary = isDark
    ? hslToRgb({ h: rgbToHsl(neutral).h, s: 0.06, l: clamp(0.92 + (contrast - 0.5) * 0.1, 0.78, 0.98) })
    : hslToRgb({ h: rgbToHsl(neutral).h, s: 0.12, l: 0.12 });
  const fgSecondary = alphaFor(fgPrimary, isDark ? 0.78 : 0.72);
  const fgTertiary = alphaFor(fgPrimary, isDark ? 0.55 : 0.5);
  const fgMuted = alphaFor(fgPrimary, 0.55);

  const accent50 = tone(accent, isDark ? -0.30 : +0.30);
  const accent300 = tone(accent, isDark ? +0.10 : -0.05);
  const accent500 = accent;
  const accentBg = alphaFor(accent, 0.12);

  // State colors. Use hue rotation off the primary for "info" (analog) and
  // fixed perceptual hues for ok/warn/danger so they remain unambiguous.
  const positive = hslToRgb({ h: 145, s: 0.55, l: isDark ? 0.5 : 0.4 });
  const positiveBg = alphaFor(positive, 0.14);
  const warning = hslToRgb({ h: 38, s: 0.78, l: isDark ? 0.59 : 0.5 });
  const warningBg = alphaFor(warning, 0.16);
  const danger = hslToRgb({ h: 4, s: 0.72, l: isDark ? 0.6 : 0.48 });
  const dangerBg = alphaFor(danger, 0.16);
  const info = hslToRgb({ ...rgbToHsl(accent), l: clamp(rgbToHsl(accent).l, 0.5, 0.7) });
  const infoBg = alphaFor(info, 0.14);

  const neutralBg = alphaFor(fgPrimary, 0.08);
  const scrim = alphaFor(surface, 0.62);

  const borderEmphasis = alphaFor(fgPrimary, 0.32);
  const borderDefault = alphaFor(fgPrimary, 0.18);
  const borderHairline = alphaFor(fgPrimary, 0.10);

  return {
    seedHexes,
    mode: resolvedMode,
    contrast: clamp01(contrast),
    "--theme-color-surface": rgbToHex(surface),
    "--theme-color-surfaceElevated": rgbToHex(surfaceElevated),
    "--theme-color-surfaceSunken": rgbToHex(surfaceSunken),
    "--theme-color-fgPrimary": rgbToHex(fgPrimary),
    "--theme-color-fgSecondary": fgSecondary,
    "--theme-color-fgTertiary": fgTertiary,
    "--theme-color-fgMuted": fgMuted,
    "--theme-color-accent50": rgbToHex(accent50),
    "--theme-color-accent300": rgbToHex(accent300),
    "--theme-color-accent500": rgbToHex(accent500),
    "--theme-color-accentBg": accentBg,
    "--theme-color-positive": rgbToHex(positive),
    "--theme-color-positiveBg": positiveBg,
    "--theme-color-warning": rgbToHex(warning),
    "--theme-color-warningBg": warningBg,
    "--theme-color-danger": rgbToHex(danger),
    "--theme-color-dangerBg": dangerBg,
    "--theme-color-info": rgbToHex(info),
    "--theme-color-infoBg": infoBg,
    "--theme-color-neutralBg": neutralBg,
    "--theme-color-scrim": scrim,
    "--theme-color-borderHairline": borderHairline,
    "--theme-color-borderDefault": borderDefault,
    "--theme-color-borderEmphasis": borderEmphasis,
    // Aliases primitives reference via legacy short names (var(--fg, ...) etc.)
    // so existing primitive code repaints without modification.
    "--fg": rgbToHex(fgPrimary),
    "--fg-muted": fgMuted,
    "--bg": rgbToHex(surface),
    "--accent": rgbToHex(accent500),
    "--ok": rgbToHex(positive),
    "--err": rgbToHex(danger),
    "--warn": rgbToHex(warning)
  };
}

// Generate scale variables for density/radius/motion axes. Consumers that
// opt into themed layout reference var(--theme-space-N, fallbackpx).
export function generateLayoutScale({ density = 0.5, roundness = 0.4, motion = 0.4 } = {}) {
  // Density compresses or expands the spacing scale. 0.5 = baseline.
  const baseSpace = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32];
  const scale = 0.6 + density * 0.9; // [0.6, 1.5]
  const spaceMap = {};
  for (let i = 0; i < baseSpace.length; i++) {
    spaceMap[`--theme-space-${i}`] = `${Math.max(0, Math.round(baseSpace[i] * scale))}px`;
  }
  const radius = {
    "--theme-radius-sm": `${Math.max(0, Math.round(2 + roundness * 8))}px`,
    "--theme-radius-md": `${Math.max(0, Math.round(4 + roundness * 14))}px`,
    "--theme-radius-lg": `${Math.max(0, Math.round(6 + roundness * 18))}px`,
    "--theme-radius-pill": "999px",
    "--theme-radius-circle": "50%"
  };
  const motionScale = 0.5 + motion * 1.25;
  const motionVars = {
    "--theme-motion-duration-instant": `${Math.round(80 * motionScale)}ms`,
    "--theme-motion-duration-fast": `${Math.round(140 * motionScale)}ms`,
    "--theme-motion-duration-base": `${Math.round(220 * motionScale)}ms`,
    "--theme-motion-duration-slow": `${Math.round(360 * motionScale)}ms`
  };
  return { ...spaceMap, ...radius, ...motionVars };
}

// One-shot helper: full theme variable set for a given knob configuration.
export function buildThemeVars(knobs = {}) {
  const palette = generatePalette({
    seeds: knobs.seeds || [],
    mode: knobs.mode || "auto",
    contrast: knobs.contrast != null ? knobs.contrast : 0.78
  });
  const layout = generateLayoutScale({
    density: knobs.density != null ? knobs.density : 0.5,
    roundness: knobs.roundness != null ? knobs.roundness : 0.4,
    motion: knobs.motion != null ? knobs.motion : 0.4
  });
  return { ...palette, ...layout };
}
