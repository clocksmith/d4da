// data.forecast-strip: horizontal strip of N forecast slots, each with a
// time label, condition icon, temperature. Auto-scrolls horizontally on
// overflow. Used by weather, dailybriefing morning section, commute (departure
// window weather), travelops (destination forecast).
//
// Param shape:
//   { slots: [{ when: string, tempF?, tempC?, conditions?, condition?, precipPct?, kind? }],
//     unit?: 'F'|'C',
//     compact?: boolean,
//     emptyMessage?: string }

import conditionIconBundle from "./data.condition-icon.js";

function fToC(f) { return Number.isFinite(f) ? (f - 32) * 5 / 9 : null; }
function cToF(c) { return Number.isFinite(c) ? c * 9 / 5 + 32 : null; }

function pickKind(slot) {
  if (slot?.kind) return String(slot.kind);
  const c = String(slot?.conditions || slot?.condition || "").toLowerCase();
  if (!c) return "unknown";
  if (c.includes("thunder") || c.includes("storm")) return "thunder";
  if (c.includes("snow") || c.includes("flurr")) return "snow";
  if (c.includes("rain") || c.includes("shower") || c.includes("drizzle")) return "rain";
  if (c.includes("fog") || c.includes("mist") || c.includes("haze")) return "fog";
  if (c.includes("wind")) return "wind";
  if (c.includes("partly")) return "partly-cloudy";
  if (c.includes("cloud") || c.includes("overcast")) return "cloudy";
  if (c.includes("clear") && (c.includes("night") || c.includes("moon"))) return "clear-night";
  if (c.includes("sun") || c.includes("clear")) return "sunny";
  return "unknown";
}

function fmtWhen(when) {
  if (when == null) return "—";
  const s = String(when);
  if (s.length <= 6) return s;
  // Strip seconds, keep HH:MM or weekday.
  const d = new Date(s);
  if (Number.isFinite(d.valueOf())) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return s.length > 10 ? s.slice(0, 10) : s;
}

function fmtTemp(value, unit) {
  if (!Number.isFinite(Number(value))) return "—";
  return `${Math.round(Number(value))}°${unit}`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("div");
    wrap.className = "prim-forecast-strip";
    wrap.style.display = "flex";
    wrap.style.gap = "8px";
    wrap.style.overflowX = "auto";
    wrap.style.padding = "4px 2px";
    wrap.style.scrollbarWidth = "thin";
    wrap.style.color = "var(--fg, #e9eef7)";

    const empty = doc.createElement("div");
    empty.style.padding = "10px 8px";
    empty.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
    empty.style.fontStyle = "italic";
    empty.style.fontSize = "13px";

    const iconInstances = [];

    function buildSlot(slot, unit, compact) {
      const cell = doc.createElement("div");
      cell.className = "prim-forecast-strip__slot";
      cell.style.display = "grid";
      cell.style.gridTemplateRows = compact ? "auto auto auto" : "auto auto auto auto";
      cell.style.gap = "4px";
      cell.style.justifyItems = "center";
      cell.style.minWidth = compact ? "56px" : "72px";
      cell.style.padding = compact ? "6px 6px" : "10px 8px";
      cell.style.borderRadius = "10px";
      cell.style.background = "var(--bg-card-alt, rgba(20, 28, 44, 0.32))";
      cell.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.12))";
      cell.style.flex = "0 0 auto";

      const whenEl = doc.createElement("div");
      whenEl.style.font = "500 11px/1.1 var(--font-b, system-ui, sans-serif)";
      whenEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.7))";
      whenEl.style.textTransform = "uppercase";
      whenEl.style.letterSpacing = "0.04em";
      whenEl.textContent = fmtWhen(slot.when);
      cell.appendChild(whenEl);

      const iconHost = doc.createElement("div");
      iconHost.style.display = "flex";
      iconHost.style.alignItems = "center";
      iconHost.style.justifyContent = "center";
      cell.appendChild(iconHost);
      const inst = conditionIconBundle.mount(iconHost, { kind: pickKind(slot), size: compact ? 22 : 28 });
      iconInstances.push(inst);

      let primaryTemp = null;
      if (unit === "F") {
        primaryTemp = Number.isFinite(Number(slot.tempF)) ? Number(slot.tempF) : (Number.isFinite(Number(slot.tempC)) ? cToF(Number(slot.tempC)) : null);
      } else {
        primaryTemp = Number.isFinite(Number(slot.tempC)) ? Number(slot.tempC) : (Number.isFinite(Number(slot.tempF)) ? fToC(Number(slot.tempF)) : null);
      }
      const tempEl = doc.createElement("div");
      tempEl.style.font = "600 14px/1 var(--font-a, system-ui, sans-serif)";
      tempEl.style.fontVariantNumeric = "tabular-nums";
      tempEl.textContent = fmtTemp(primaryTemp, unit);
      cell.appendChild(tempEl);

      if (!compact && Number.isFinite(Number(slot?.precipPct))) {
        const precipEl = doc.createElement("div");
        precipEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
        precipEl.style.color = "var(--accent, #8aa6e0)";
        precipEl.textContent = `${Math.round(Number(slot.precipPct) * (Number(slot.precipPct) <= 1 ? 100 : 1))}% precip`;
        cell.appendChild(precipEl);
      }

      return cell;
    }

    function clearAll() {
      for (const inst of iconInstances) {
        try { inst?.destroy?.(); } catch { /* ignore */ }
      }
      iconInstances.length = 0;
      while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    }

    function render(p) {
      clearAll();
      const slots = Array.isArray(p?.slots) ? p.slots : [];
      if (!slots.length) {
        empty.textContent = String(p?.emptyMessage || "no forecast slots");
        wrap.appendChild(empty);
        return;
      }
      const unit = p?.unit === "C" ? "C" : "F";
      const compact = !!p?.compact;
      for (const slot of slots) wrap.appendChild(buildSlot(slot, unit, compact));
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { clearAll(); wrap.remove(); }
    };
  }
};
