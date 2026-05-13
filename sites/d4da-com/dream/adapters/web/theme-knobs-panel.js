// adapters/web/theme-knobs-panel.js
//
// Live theme configurator panel. Mounts a small form into a host element
// that the operator wires into the page chrome (sidebar, settings drawer,
// /theme route, ...). Every input is bound to the controller's setKnobs /
// applyPreset / randomize / setSeeds, so changes paint instantly via the
// CSS-variable lerp.

import { THEME_PRESETS, KNOB_SCHEMA } from "../../core/ui/theme-presets.js";

function el(doc, tag, props = {}, children = []) {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "style" && v && typeof v === "object") Object.assign(e.style, v);
    else if (k === "dataset" && v && typeof v === "object") for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = String(dv);
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v != null && v !== false) e.setAttribute(k, v === true ? "" : String(v));
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    if (typeof child === "string") e.appendChild(doc.createTextNode(child));
    else e.appendChild(child);
  }
  return e;
}

function colorInput(doc, value, onChange) {
  const input = el(doc, "input", { type: "color", value, style: { width: "44px", height: "32px", padding: "0", border: "1px solid var(--theme-color-borderDefault)", borderRadius: "var(--theme-radius-md, 8px)", background: "transparent" } });
  input.addEventListener("input", () => onChange(input.value));
  return input;
}

function rangeInput(doc, value, { min = 0, max = 1, step = 0.01 }, onChange) {
  const input = el(doc, "input", { type: "range", min, max, step, value, style: { flex: "1" } });
  input.addEventListener("input", () => onChange(parseFloat(input.value)));
  return input;
}

function presetButton(doc, preset, onPick) {
  return el(doc, "button", {
    type: "button",
    title: preset.description || "",
    onClick: () => onPick(preset.presetId),
    style: {
      padding: "var(--theme-space-5, 10px) var(--theme-space-7, 16px)",
      borderRadius: "var(--theme-radius-pill, 999px)",
      border: "1px solid var(--theme-color-borderDefault)",
      background: "var(--theme-color-accentBg)",
      color: "var(--theme-color-fgPrimary)",
      cursor: "pointer",
      fontSize: "13px"
    }
  }, [preset.label]);
}

export function mountThemeKnobsPanel({ host, controller } = {}) {
  if (!host || typeof host.appendChild !== "function") {
    throw new Error("mountThemeKnobsPanel: host element required");
  }
  if (!controller || typeof controller.setKnobs !== "function") {
    throw new Error("mountThemeKnobsPanel: controller required");
  }
  const doc = host.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("mountThemeKnobsPanel: document unavailable");

  const root = el(doc, "section", {
    "data-dream-panel": "theme-knobs",
    style: {
      display: "flex",
      flexDirection: "column",
      gap: "var(--theme-space-7, 16px)",
      padding: "var(--theme-space-7, 16px)",
      borderRadius: "var(--theme-radius-lg, 10px)",
      border: "1px solid var(--theme-color-borderDefault)",
      background: "var(--theme-color-surface)",
      color: "var(--theme-color-fgPrimary)",
      fontFamily: "var(--font-a, system-ui, sans-serif)",
      fontSize: "13px"
    }
  });

  const heading = el(doc, "div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } }, [
    el(doc, "strong", { style: { fontSize: "14px" } }, ["Theme"]),
    el(doc, "button", {
      type: "button",
      onClick: () => void controller.randomize().then(({ meta }) => {
        if (statusLine) statusLine.textContent = `Randomized: ${meta?.anchor || "?"} × ${meta?.harmonic || "?"}`;
        syncFromState();
      }),
      style: {
        padding: "var(--theme-space-4, 8px) var(--theme-space-7, 16px)",
        borderRadius: "var(--theme-radius-md, 8px)",
        border: "1px solid var(--theme-color-accent500)",
        background: "var(--theme-color-accentBg)",
        color: "var(--theme-color-fgPrimary)",
        cursor: "pointer",
        fontWeight: "600"
      }
    }, ["✦ Randomize"])
  ]);

  // Preset chips
  const presetsRow = el(doc, "div", { style: { display: "flex", flexWrap: "wrap", gap: "var(--theme-space-4, 8px)" } });
  for (const preset of THEME_PRESETS) {
    presetsRow.appendChild(presetButton(doc, preset, async (id) => {
      await controller.applyPreset(id);
      if (statusLine) statusLine.textContent = `Preset: ${preset.label}`;
      syncFromState();
    }));
  }

  // Seed colors
  const seedsRow = el(doc, "div", { style: { display: "flex", gap: "var(--theme-space-5, 10px)", alignItems: "center" } });
  const seedInputs = [];
  for (let i = 0; i < 3; i++) {
    const wrap = el(doc, "label", { style: { display: "flex", flexDirection: "column", gap: "4px", fontSize: "11px" } });
    wrap.appendChild(doc.createTextNode(i === 0 ? "Primary" : i === 1 ? "Accent" : "Surface"));
    const input = colorInput(doc, "#5C8AE6", async (val) => {
      const seeds = seedInputs.map((s) => s.value).filter(Boolean);
      await controller.setSeeds(seeds);
      if (statusLine) statusLine.textContent = `Seed ${i + 1}: ${val}`;
    });
    seedInputs.push(input);
    wrap.appendChild(input);
    seedsRow.appendChild(wrap);
  }

  // Mode toggle
  const modeRow = el(doc, "div", { style: { display: "flex", gap: "var(--theme-space-4, 8px)", alignItems: "center" } }, [
    el(doc, "span", { style: { width: "80px", fontSize: "11px" } }, ["Mode"])
  ]);
  const modes = ["auto", "light", "dark"];
  const modeButtons = {};
  for (const m of modes) {
    const btn = el(doc, "button", {
      type: "button",
      onClick: async () => {
        await controller.setKnobs({ mode: m });
        if (statusLine) statusLine.textContent = `Mode: ${m}`;
        syncFromState();
      },
      style: {
        padding: "var(--theme-space-3, 6px) var(--theme-space-6, 12px)",
        borderRadius: "var(--theme-radius-md, 8px)",
        border: "1px solid var(--theme-color-borderDefault)",
        background: "transparent",
        color: "var(--theme-color-fgPrimary)",
        cursor: "pointer",
        textTransform: "capitalize",
        fontSize: "12px"
      }
    }, [m]);
    modeButtons[m] = btn;
    modeRow.appendChild(btn);
  }

  // Sliders for axis knobs
  const sliderRows = {};
  function makeSliderRow(knobKey, label, schema) {
    const value = controller.snapshot()[knobKey] ?? 0.5;
    const valueLabel = el(doc, "span", { style: { width: "44px", textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--theme-color-fgSecondary)" } }, [value.toFixed(2)]);
    const input = rangeInput(doc, value, schema, async (v) => {
      valueLabel.textContent = v.toFixed(2);
      await controller.setKnobs({ [knobKey]: v });
    });
    const row = el(doc, "label", { style: { display: "flex", gap: "var(--theme-space-5, 10px)", alignItems: "center" } }, [
      el(doc, "span", { style: { width: "80px", fontSize: "11px" } }, [label]),
      input,
      valueLabel
    ]);
    sliderRows[knobKey] = { input, valueLabel };
    return row;
  }

  const slidersWrap = el(doc, "div", { style: { display: "flex", flexDirection: "column", gap: "var(--theme-space-4, 8px)" } }, [
    makeSliderRow("contrast", "Contrast", KNOB_SCHEMA.contrast),
    makeSliderRow("density", "Density", KNOB_SCHEMA.density),
    makeSliderRow("roundness", "Roundness", KNOB_SCHEMA.roundness),
    makeSliderRow("motion", "Motion", KNOB_SCHEMA.motion)
  ]);

  // Reset + status
  const statusLine = el(doc, "span", { style: { fontSize: "11px", color: "var(--theme-color-fgTertiary)", flex: "1" } }, ["Ready"]);
  const footer = el(doc, "div", { style: { display: "flex", gap: "var(--theme-space-5, 10px)", alignItems: "center", justifyContent: "space-between" } }, [
    statusLine,
    el(doc, "button", {
      type: "button",
      onClick: async () => { await controller.reset(); statusLine.textContent = "Reset to default."; syncFromState(); },
      style: {
        padding: "var(--theme-space-3, 6px) var(--theme-space-6, 12px)",
        borderRadius: "var(--theme-radius-md, 8px)",
        border: "1px solid var(--theme-color-borderDefault)",
        background: "transparent",
        color: "var(--theme-color-fgSecondary)",
        cursor: "pointer",
        fontSize: "12px"
      }
    }, ["Reset"])
  ]);

  function syncFromState() {
    const k = controller.snapshot();
    for (let i = 0; i < seedInputs.length; i++) {
      seedInputs[i].value = k.seeds[i] || (i === 0 ? "#5C8AE6" : i === 1 ? "#7DA3F0" : "#0E1626");
    }
    for (const m of modes) {
      const btn = modeButtons[m];
      const isActive = (k.mode || "auto") === m;
      btn.style.background = isActive ? "var(--theme-color-accentBg)" : "transparent";
      btn.style.borderColor = isActive ? "var(--theme-color-accent500)" : "var(--theme-color-borderDefault)";
    }
    for (const [key, row] of Object.entries(sliderRows)) {
      row.input.value = String(k[key] ?? 0.5);
      row.valueLabel.textContent = (k[key] ?? 0.5).toFixed(2);
    }
  }

  // Subscribe so external changes (presets, randomize) update the controls.
  const off = controller.onChange(() => syncFromState());

  root.appendChild(heading);
  root.appendChild(presetsRow);
  root.appendChild(el(doc, "div", { style: { display: "flex", flexDirection: "column", gap: "var(--theme-space-3, 6px)" } }, [
    el(doc, "span", { style: { fontSize: "11px", color: "var(--theme-color-fgTertiary)" } }, ["Seed colors (1-3)"]),
    seedsRow
  ]));
  root.appendChild(modeRow);
  root.appendChild(slidersWrap);
  root.appendChild(footer);

  host.appendChild(root);

  syncFromState();

  return {
    root,
    sync: syncFromState,
    dispose() {
      try { off(); } catch { /* ignore */ }
      try { root.remove(); } catch { /* ignore */ }
    }
  };
}
