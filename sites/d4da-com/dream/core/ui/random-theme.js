// core/ui/random-theme.js
//
// Procedural "looks good" theme generator. Instead of curating 100 static
// presets, we generate one on demand from a curated set of hue anchors +
// rule-of-thirds variations. Every output respects coherence rules (the
// accent is harmonically related to the primary, the surface is a strong
// contrast against text, axis values stay within tasteful ranges) so
// randomize() never lands on a broken-looking palette.

// Hue anchors that historically look good as the primary color. Each is
// roughly the "main color" of a known design system or palette family.
const HUE_ANCHORS = Object.freeze([
  // blues
  { name: "midnight_blue", h: 222, s: 0.66, lDark: 0.18, lLight: 0.42 },
  { name: "azure", h: 210, s: 0.78, lDark: 0.40, lLight: 0.50 },
  { name: "indigo", h: 245, s: 0.62, lDark: 0.40, lLight: 0.48 },
  { name: "cobalt", h: 224, s: 0.74, lDark: 0.46, lLight: 0.50 },
  // teals / cyans
  { name: "teal", h: 174, s: 0.62, lDark: 0.42, lLight: 0.40 },
  { name: "cyan", h: 188, s: 0.70, lDark: 0.46, lLight: 0.46 },
  { name: "ocean", h: 198, s: 0.64, lDark: 0.40, lLight: 0.46 },
  // greens
  { name: "moss", h: 142, s: 0.40, lDark: 0.38, lLight: 0.36 },
  { name: "emerald", h: 152, s: 0.64, lDark: 0.40, lLight: 0.40 },
  { name: "lime", h: 88, s: 0.62, lDark: 0.50, lLight: 0.46 },
  { name: "forest", h: 132, s: 0.46, lDark: 0.34, lLight: 0.32 },
  // warms
  { name: "amber", h: 38, s: 0.84, lDark: 0.55, lLight: 0.50 },
  { name: "honey", h: 42, s: 0.70, lDark: 0.50, lLight: 0.48 },
  { name: "peach", h: 22, s: 0.78, lDark: 0.60, lLight: 0.62 },
  { name: "terracotta", h: 14, s: 0.62, lDark: 0.50, lLight: 0.48 },
  { name: "coral", h: 8, s: 0.74, lDark: 0.58, lLight: 0.56 },
  // pinks / magentas
  { name: "rose", h: 350, s: 0.66, lDark: 0.55, lLight: 0.55 },
  { name: "magenta", h: 322, s: 0.66, lDark: 0.50, lLight: 0.50 },
  { name: "fuschia", h: 304, s: 0.72, lDark: 0.55, lLight: 0.55 },
  // purples / violets
  { name: "violet", h: 268, s: 0.66, lDark: 0.50, lLight: 0.50 },
  { name: "plum", h: 282, s: 0.50, lDark: 0.42, lLight: 0.42 },
  { name: "grape", h: 250, s: 0.64, lDark: 0.50, lLight: 0.50 },
  // muted / utility
  { name: "slate", h: 215, s: 0.16, lDark: 0.30, lLight: 0.40 },
  { name: "mocha", h: 28, s: 0.30, lDark: 0.32, lLight: 0.42 },
  { name: "olive", h: 60, s: 0.42, lDark: 0.40, lLight: 0.42 },
  { name: "graphite", h: 212, s: 0.10, lDark: 0.22, lLight: 0.32 }
]);

// Rule-of-thirds harmonic relationships for accent selection.
const ACCENT_HARMONICS = Object.freeze([
  { name: "analog_warm", deltaH: +28 },
  { name: "analog_cool", deltaH: -28 },
  { name: "near_split_complement", deltaH: +152 },
  { name: "complement", deltaH: 180 },
  { name: "triadic_a", deltaH: 120 },
  { name: "triadic_b", deltaH: -120 },
  { name: "split_complement", deltaH: 156 }
]);

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

function hslToHex(h, s, l) {
  const sat = clamp(s, 0, 1), lum = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * lum - 1)) * sat;
  const hh = ((((h % 360) + 360) % 360)) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hh >= 0 && hh < 1) { r1 = c; g1 = x; }
  else if (hh < 2) { r1 = x; g1 = c; }
  else if (hh < 3) { g1 = c; b1 = x; }
  else if (hh < 4) { g1 = x; b1 = c; }
  else if (hh < 5) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  const m = lum - c / 2;
  const to2 = (n) => Math.round(clamp(n + m, 0, 1) * 255).toString(16).padStart(2, "0");
  return `#${to2(r1)}${to2(g1)}${to2(b1)}`;
}

// Default RNG: Math.random; tests inject a deterministic one.
function defaultRng() { return Math.random(); }
function pick(arr, rng = defaultRng) { return arr[Math.floor(rng() * arr.length)]; }
function jitter(value, range, rng = defaultRng) { return value + (rng() * 2 - 1) * range; }

export function randomThemeKnobs({
  rng = defaultRng,
  modeBias = 0.6 // 60% dark by default
} = {}) {
  const anchor = pick(HUE_ANCHORS, rng);
  const harmonic = pick(ACCENT_HARMONICS, rng);
  const mode = rng() < modeBias ? "dark" : "light";

  const primaryHue = jitter(anchor.h, 8, rng);
  const primarySat = clamp(jitter(anchor.s, 0.08, rng), 0.25, 0.92);
  const primaryLight = mode === "dark" ? anchor.lDark : anchor.lLight;
  const primary = hslToHex(primaryHue, primarySat, primaryLight);

  const accentHue = primaryHue + harmonic.deltaH;
  const accentSat = clamp(primarySat + (rng() - 0.5) * 0.18, 0.25, 0.92);
  const accentLight = clamp(primaryLight + (rng() - 0.4) * 0.18, 0.30, 0.72);
  const accent = hslToHex(accentHue, accentSat, accentLight);

  // Neutral for surface anchor when dark mode; in light mode the palette
  // generator derives a near-white surface and the neutral seed is unused.
  const seeds = [primary, accent];
  if (mode === "dark") {
    const neutralHue = primaryHue;
    const neutralSat = 0.10 + rng() * 0.06;
    const neutralLight = 0.06 + rng() * 0.06;
    seeds.push(hslToHex(neutralHue, neutralSat, neutralLight));
  } else if (rng() < 0.35) {
    // Optional third seed for light mode that picks the surface explicitly.
    seeds.push(hslToHex(primaryHue, 0.04 + rng() * 0.04, 0.96 - rng() * 0.04));
  }

  return {
    seeds,
    mode,
    contrast: clamp(jitter(0.78, 0.12, rng), 0.6, 0.95),
    density: clamp(jitter(0.5, 0.15, rng), 0.3, 0.72),
    roundness: clamp(jitter(0.45, 0.30, rng), 0.05, 0.88),
    motion: clamp(jitter(0.4, 0.18, rng), 0.15, 0.72),
    _meta: { anchor: anchor.name, harmonic: harmonic.name }
  };
}

export { HUE_ANCHORS, ACCENT_HARMONICS };
