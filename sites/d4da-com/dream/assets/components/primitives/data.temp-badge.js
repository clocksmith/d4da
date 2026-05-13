// data.temp-badge: a temperature pill with auto-tinted color stops, optional
// secondary tempC/F readout, optional condition caption, optional trend arrow.
// Used by weather, physicssandbox sensor strips, dailybriefing forecasts.
//
// Param shape:
//   { tempF?, tempC?, unit?: 'F'|'C', conditions?, trend?: 'up'|'down'|'flat',
//     showAlt?: boolean (also show the other unit in dim text) }

const TEMP_BANDS_F = [
  { upTo: 32, color: "#5e9bd8", label: "cold" },
  { upTo: 50, color: "#7eb6e6", label: "cool" },
  { upTo: 68, color: "#7ed4a3", label: "mild" },
  { upTo: 80, color: "#f4c86e", label: "warm" },
  { upTo: Infinity, color: "#ef6a6a", label: "hot" }
];

function fToC(f) { return Number.isFinite(f) ? (f - 32) * 5 / 9 : null; }
function cToF(c) { return Number.isFinite(c) ? c * 9 / 5 + 32 : null; }

function pickTempBand(fahrenheit) {
  if (!Number.isFinite(fahrenheit)) return TEMP_BANDS_F[2];
  for (const b of TEMP_BANDS_F) if (fahrenheit < b.upTo) return b;
  return TEMP_BANDS_F[TEMP_BANDS_F.length - 1];
}

function trendGlyph(t) {
  if (t === "up") return "↑";
  if (t === "down") return "↓";
  if (t === "flat") return "→";
  return null;
}

function fmtTemp(value, unit) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return `${Math.round(Number(value))}°${unit}`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const badge = doc.createElement("span");
    badge.className = "prim-temp-badge";
    badge.style.display = "inline-flex";
    badge.style.alignItems = "center";
    badge.style.gap = "8px";
    badge.style.padding = "6px 12px";
    badge.style.borderRadius = "999px";
    badge.style.font = "600 14px/1 var(--font-a, system-ui, sans-serif)";
    badge.style.fontVariantNumeric = "tabular-nums";
    badge.style.color = "var(--fg, #e9eef7)";
    badge.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.45))";
    badge.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";

    const dot = doc.createElement("span");
    dot.style.width = "8px";
    dot.style.height = "8px";
    dot.style.borderRadius = "50%";
    dot.style.flexShrink = "0";
    badge.appendChild(dot);

    const main = doc.createElement("span");
    main.style.display = "inline-flex";
    main.style.alignItems = "baseline";
    main.style.gap = "6px";
    badge.appendChild(main);

    const tempEl = doc.createElement("span");
    tempEl.style.font = "700 16px/1 var(--font-a, system-ui, sans-serif)";
    main.appendChild(tempEl);

    const altEl = doc.createElement("span");
    altEl.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    altEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.6))";
    main.appendChild(altEl);

    const trendEl = doc.createElement("span");
    trendEl.style.font = "600 14px/1 var(--font-b, system-ui, sans-serif)";
    badge.appendChild(trendEl);

    const conditionsEl = doc.createElement("span");
    conditionsEl.style.font = "500 11px/1 var(--font-b, system-ui, sans-serif)";
    conditionsEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    conditionsEl.style.textTransform = "uppercase";
    conditionsEl.style.letterSpacing = "0.06em";
    badge.appendChild(conditionsEl);

    function render(p) {
      const unit = p?.unit === "C" ? "C" : "F";
      let primary;
      let alt;
      if (unit === "F") {
        primary = Number.isFinite(Number(p?.tempF)) ? Number(p.tempF) : (Number.isFinite(Number(p?.tempC)) ? cToF(Number(p.tempC)) : null);
        alt = Number.isFinite(primary) ? fToC(primary) : null;
      } else {
        primary = Number.isFinite(Number(p?.tempC)) ? Number(p.tempC) : (Number.isFinite(Number(p?.tempF)) ? fToC(Number(p.tempF)) : null);
        alt = Number.isFinite(primary) ? cToF(primary) : null;
      }

      const fForBand = unit === "F" ? primary : (primary != null ? cToF(primary) : null);
      const band = pickTempBand(fForBand);
      dot.style.background = band.color;
      tempEl.textContent = fmtTemp(primary, unit);

      if (p?.showAlt && alt != null) {
        altEl.textContent = fmtTemp(alt, unit === "F" ? "C" : "F");
        altEl.hidden = false;
      } else {
        altEl.hidden = true;
      }

      const tg = trendGlyph(p?.trend);
      if (tg) {
        trendEl.textContent = tg;
        trendEl.style.color = p.trend === "up" ? "var(--err, #ef6a6a)" : (p.trend === "down" ? "var(--ok, #54c77c)" : "var(--fg-muted, rgba(233, 238, 247, 0.6))");
        trendEl.hidden = false;
      } else {
        trendEl.hidden = true;
      }

      if (p?.conditions) {
        conditionsEl.textContent = String(p.conditions);
        conditionsEl.hidden = false;
      } else {
        conditionsEl.hidden = true;
      }
    }

    render(params || {});
    root.appendChild(badge);

    return {
      update(next) { render(next || {}); },
      destroy() { badge.remove(); }
    };
  }
};
