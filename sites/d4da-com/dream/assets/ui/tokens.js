// Color palette: every entry is a `var(--theme-color-X, fallback)` string so
// the live theme controller (core/ui/theme-controller.js) can repaint every
// panel + primitive instantly by setting one CSS custom property on the
// document root. The fallback is the original Dream dark palette, so
// tests + Node renders + offline fixtures still get a coherent paint.
const color = {
  surface: "var(--theme-color-surface, #0E1626)",
  surfaceElevated: "var(--theme-color-surfaceElevated, #162033)",
  surfaceSunken: "var(--theme-color-surfaceSunken, #0A1120)",

  fgPrimary: "var(--theme-color-fgPrimary, #E9EEF7)",
  fgSecondary: "var(--theme-color-fgSecondary, rgba(233,238,247,0.78))",
  fgTertiary: "var(--theme-color-fgTertiary, rgba(233,238,247,0.55))",

  accent50: "var(--theme-color-accent50, #1B2A4A)",
  accent300: "var(--theme-color-accent300, #7DA3F0)",
  accent500: "var(--theme-color-accent500, #5C8AE6)",
  accentBg: "var(--theme-color-accentBg, rgba(124,163,240,0.12))",

  positive: "var(--theme-color-positive, #38C77C)",
  positiveBg: "var(--theme-color-positiveBg, rgba(56,199,124,0.14))",
  warning: "var(--theme-color-warning, #E8B246)",
  warningBg: "var(--theme-color-warningBg, rgba(232,178,70,0.16))",
  danger: "var(--theme-color-danger, #E85850)",
  dangerBg: "var(--theme-color-dangerBg, rgba(232,88,80,0.16))",
  info: "var(--theme-color-info, #8CA8E4)",
  infoBg: "var(--theme-color-infoBg, rgba(140,168,228,0.14))",
  neutralBg: "var(--theme-color-neutralBg, rgba(233,238,247,0.08))",

  scrim: "var(--theme-color-scrim, rgba(10,17,32,0.62))",
  borderHairline: "var(--theme-color-borderHairline, rgba(233,238,247,0.10))",
  borderDefault: "var(--theme-color-borderDefault, rgba(233,238,247,0.18))",
  borderEmphasis: "var(--theme-color-borderEmphasis, rgba(233,238,247,0.32))"
};

// Spacing in raw pixels. Layout primitives multiply by their own scale.
const space = {
  0: 0,
  1: 2,
  2: 4,
  3: 6,
  4: 8,
  5: 10,
  6: 12,
  7: 16,
  8: 20,
  9: 24,
  10: 32
};

// Radii cover hairline rows, cards, full pills, and circular avatars.
const radius = {
  sm: 4,
  md: 8,
  lg: 10,
  pill: 999,
  circle: "50%"
};

// font-a / font-b are the existing CSS variable names referenced by other
// chrome (kept as CSS var fallbacks so theme switches still flow through).
const type = {
  fontA: "var(--font-a, 'Inter', system-ui, sans-serif)",
  fontB: "var(--font-b, 'Inter', system-ui, sans-serif)",
  fontMono: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
  weight: { regular: 400, medium: 500, semibold: 600 },
  size: {
    xs: 11,
    sm: 12,
    md: 13,
    lg: 14,
    xl: 16,
    "2xl": 20,
    "3xl": 28
  },
  lineHeight: { tight: 1.1, snug: 1.2, normal: 1.45 }
};

// Motion durations track perceptual thresholds (instant = sub-frame nudge,
// fast = tap response, base = panel transition, slow = orchestrated handoff).
const motion = {
  duration: { instant: 80, fast: 140, base: 220, slow: 360 },
  ease: {
    standard: "cubic-bezier(0.2,0,0,1)",
    emphasized: "cubic-bezier(0.3,0,0,1)",
    exit: "cubic-bezier(0.4,0,1,1)"
  }
};

// Z stack reserves discrete layers for raised chrome, sticky chrome,
// overlay scrims, modals, and toasts so primitives never collide.
const z = {
  base: 0,
  raised: 1,
  sticky: 10,
  overlay: 100,
  modal: 1000,
  toast: 1100
};

export const tokens = { color, space, radius, type, motion, z };

export default tokens;
