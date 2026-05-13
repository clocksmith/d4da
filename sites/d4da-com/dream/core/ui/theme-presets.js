// core/ui/theme-presets.js
//
// High-level theme presets. Each preset is just a knob bundle (seed colors +
// axis values) that the theme controller can apply. Users pick a preset to
// get a coherent baseline, then tweak any knob from there.

export const THEME_PRESETS = Object.freeze([
  {
    presetId: "midnight",
    label: "Midnight",
    description: "Dream's default dark palette. Deep blue surface, restrained accents.",
    knobs: {
      seeds: ["#5C8AE6", "#7DA3F0", "#0E1626"],
      mode: "dark",
      contrast: 0.78,
      density: 0.5,
      roundness: 0.4,
      motion: 0.4
    }
  },
  {
    presetId: "signal_clarity",
    label: "Signal Clarity",
    description: "High-contrast light palette for analytical / data-heavy intents.",
    knobs: {
      seeds: ["#0F172A", "#2563EB"],
      mode: "light",
      contrast: 0.92,
      density: 0.58,
      roundness: 0.28,
      motion: 0.22
    }
  },
  {
    presetId: "assistive_warm",
    label: "Assistive Warm",
    description: "Friendly, lower-contrast warm palette for reminder / friendly intents.",
    knobs: {
      seeds: ["#E07B4F", "#F4C58E"],
      mode: "light",
      contrast: 0.64,
      density: 0.46,
      roundness: 0.7,
      motion: 0.34
    }
  },
  {
    presetId: "terminal_zen",
    label: "Terminal Zen",
    description: "Pure dark monochrome with green accent — focus mode.",
    knobs: {
      seeds: ["#22c55e", "#94e0a3", "#0a0a0a"],
      mode: "dark",
      contrast: 0.85,
      density: 0.62,
      roundness: 0.18,
      motion: 0.2
    }
  },
  {
    presetId: "sunrise",
    label: "Sunrise",
    description: "Warm light palette with peach accent.",
    knobs: {
      seeds: ["#FB923C", "#FDBA74"],
      mode: "light",
      contrast: 0.7,
      density: 0.5,
      roundness: 0.6,
      motion: 0.5
    }
  },
  {
    presetId: "deep_plum",
    label: "Deep Plum",
    description: "Saturated dark palette with violet accent.",
    knobs: {
      seeds: ["#A855F7", "#C084FC", "#15101F"],
      mode: "dark",
      contrast: 0.82,
      density: 0.5,
      roundness: 0.5,
      motion: 0.45
    }
  },
  {
    presetId: "ocean_dawn",
    label: "Ocean Dawn",
    description: "Cool teal accents on a dark surface; high readability.",
    knobs: {
      seeds: ["#14B8A6", "#5EEAD4", "#0B1B22"],
      mode: "dark",
      contrast: 0.8,
      density: 0.5,
      roundness: 0.42,
      motion: 0.38
    }
  }
]);

export function findPreset(presetId) {
  return THEME_PRESETS.find((p) => p.presetId === String(presetId)) || null;
}

export const KNOB_SCHEMA = Object.freeze({
  seeds: { kind: "color_list", min: 1, max: 3, label: "Seed colors" },
  mode: { kind: "enum", values: ["auto", "light", "dark"], label: "Mode" },
  contrast: { kind: "range", min: 0.4, max: 1.0, step: 0.01, label: "Contrast" },
  density: { kind: "range", min: 0.0, max: 1.0, step: 0.01, label: "Density" },
  roundness: { kind: "range", min: 0.0, max: 1.0, step: 0.01, label: "Roundness" },
  motion: { kind: "range", min: 0.0, max: 1.0, step: 0.01, label: "Motion" }
});
