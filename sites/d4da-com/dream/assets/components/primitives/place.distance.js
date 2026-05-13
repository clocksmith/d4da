// place.distance: a compact pill expressing a spatial distance with optional
// bearing arrow and travel-time hint. Used inline by friday, commute, parking,
// takeout, travel, travelops. Self-contained (no map fetch).
//
// Param shape:
//   { meters?: number, miles?: number, unit?: 'mi'|'km'|'m'|'ft'|'auto',
//     bearingDeg?: number,         // 0..360, 0=N
//     etaMin?: number,             // optional travel time hint
//     mode?: 'walk'|'drive'|'transit'|'bike'|'unknown',
//     label?: string }

const MODE_GLYPH = {
  walk: "↟",
  drive: "→",
  transit: "⇒",
  bike: "↗",
  unknown: "→"
};

function pickUnit(meters) {
  if (!Number.isFinite(meters)) return "m";
  if (meters >= 1000) return "km";
  return "m";
}

function fmtDistance(meters, unit) {
  if (!Number.isFinite(meters)) return "—";
  if (unit === "mi") return `${(meters / 1609.344).toFixed(meters > 16093 ? 0 : 1)} mi`;
  if (unit === "ft") return `${Math.round(meters * 3.28084)} ft`;
  if (unit === "km") return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
  return `${Math.round(meters)} m`;
}

function bearingChar(deg) {
  if (!Number.isFinite(Number(deg))) return null;
  const d = ((Number(deg) % 360) + 360) % 360;
  // 8-way compass: → ↗ ↑ ↖ ← ↙ ↓ ↘
  const arrows = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  const idx = Math.round(d / 45) % 8;
  return arrows[idx];
}

function fmtEta(min) {
  if (!Number.isFinite(Number(min))) return null;
  const m = Math.max(0, Math.round(Number(min)));
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const pill = doc.createElement("span");
    pill.className = "prim-distance";
    pill.style.display = "inline-flex";
    pill.style.alignItems = "center";
    pill.style.gap = "8px";
    pill.style.padding = "4px 10px";
    pill.style.borderRadius = "999px";
    pill.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.32))";
    pill.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    pill.style.color = "var(--fg, #e9eef7)";
    pill.style.font = "500 12px/1 var(--font-b, system-ui, sans-serif)";
    pill.style.fontVariantNumeric = "tabular-nums";

    const arrowEl = doc.createElement("span");
    arrowEl.style.font = "600 13px/1 var(--font-a, system-ui, sans-serif)";
    arrowEl.style.color = "var(--accent, #8aa6e0)";
    pill.appendChild(arrowEl);

    const distEl = doc.createElement("span");
    pill.appendChild(distEl);

    const dotEl = doc.createElement("span");
    dotEl.textContent = "·";
    dotEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.4))";
    pill.appendChild(dotEl);

    const etaEl = doc.createElement("span");
    etaEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.78))";
    pill.appendChild(etaEl);

    const labelEl = doc.createElement("span");
    labelEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    labelEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
    labelEl.style.textTransform = "uppercase";
    labelEl.style.letterSpacing = "0.06em";
    labelEl.style.marginLeft = "4px";
    pill.appendChild(labelEl);

    function render(p) {
      const meters = Number.isFinite(Number(p?.meters))
        ? Number(p.meters)
        : (Number.isFinite(Number(p?.miles)) ? Number(p.miles) * 1609.344 : NaN);
      const unitParam = String(p?.unit || "auto");
      const unit = unitParam === "auto" ? pickUnit(meters) : unitParam;

      const bearing = bearingChar(p?.bearingDeg);
      const mode = MODE_GLYPH[p?.mode] ? p.mode : null;
      arrowEl.textContent = bearing || (mode ? MODE_GLYPH[mode] : "→");

      distEl.textContent = fmtDistance(meters, unit);

      const eta = fmtEta(p?.etaMin);
      if (eta) {
        etaEl.textContent = (mode ? `${MODE_GLYPH[mode]} ` : "") + eta;
        etaEl.hidden = false;
        dotEl.hidden = false;
      } else {
        etaEl.hidden = true;
        dotEl.hidden = true;
      }

      if (p?.label) {
        labelEl.textContent = String(p.label);
        labelEl.hidden = false;
      } else {
        labelEl.hidden = true;
      }
    }

    render(params || {});
    root.appendChild(pill);

    return {
      update(next) { render(next || {}); },
      destroy() { pill.remove(); }
    };
  }
};
