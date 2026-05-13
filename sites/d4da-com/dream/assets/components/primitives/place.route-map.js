// place.route-map: a stacked route summary — a sequence of legs with from/to,
// mode glyph, minutes, distance, optional active-leg highlight, optional total
// row. Used by friday.map, commute.planner, takeout, travel, travelops.
//
// Param shape:
//   { legs: Array<{
//       from: string,
//       to: string,
//       mode?: 'walk'|'drive'|'transit'|'bike'|'unknown',
//       minutes?: number,
//       distanceMeters?: number,
//       note?: string
//     }>,
//     activeLegIndex?: number,
//     totalMinutes?: number,
//     totalDistanceMeters?: number,
//     unit?: 'mi'|'km'|'auto',
//     onAction?: string }

const MODE_GLYPH = {
  walk: "↟",
  drive: "→",
  transit: "⇒",
  bike: "↗",
  unknown: "·"
};

const MODE_COLOR = {
  walk: "var(--accent, #8aa6e0)",
  drive: "var(--warn, #f4c86e)",
  transit: "var(--ok, #54c77c)",
  bike: "var(--accent, #8aa6e0)",
  unknown: "var(--fg-muted, rgba(233, 238, 247, 0.6))"
};

function fmtDistance(meters, unit) {
  if (!Number.isFinite(Number(meters))) return null;
  const m = Number(meters);
  if (unit === "mi") return `${(m / 1609.344).toFixed(m > 16093 ? 0 : 1)} mi`;
  if (unit === "km" || (unit !== "mi" && m >= 1000)) {
    return `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km`;
  }
  return `${Math.round(m)} m`;
}

function fmtMinutes(min) {
  if (!Number.isFinite(Number(min))) return null;
  const m = Math.max(0, Math.round(Number(min)));
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("section");
    wrap.className = "prim-route-map";
    wrap.style.display = "grid";
    wrap.style.gap = "0";
    wrap.style.padding = "10px";
    wrap.style.borderRadius = "10px";
    wrap.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    wrap.style.background = "var(--bg-card, rgba(20, 28, 44, 0.45))";
    wrap.style.color = "var(--fg, #e9eef7)";

    const legsHost = doc.createElement("div");
    legsHost.style.display = "grid";
    legsHost.style.gap = "0";
    wrap.appendChild(legsHost);

    const totalRow = doc.createElement("div");
    totalRow.style.display = "flex";
    totalRow.style.justifyContent = "space-between";
    totalRow.style.alignItems = "baseline";
    totalRow.style.marginTop = "8px";
    totalRow.style.paddingTop = "8px";
    totalRow.style.borderTop = "1px dashed var(--border-subtle, rgba(233, 238, 247, 0.12))";
    totalRow.style.font = "600 12px/1.2 var(--font-b, system-ui, sans-serif)";

    const totalLabelEl = doc.createElement("span");
    totalLabelEl.textContent = "Total";
    totalLabelEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.66))";
    totalLabelEl.style.textTransform = "uppercase";
    totalLabelEl.style.letterSpacing = "0.06em";
    totalLabelEl.style.fontSize = "10px";
    totalRow.appendChild(totalLabelEl);

    const totalValEl = doc.createElement("span");
    totalValEl.style.fontVariantNumeric = "tabular-nums";
    totalRow.appendChild(totalValEl);

    wrap.appendChild(totalRow);

    function renderLeg(legNode, leg, index, activeIndex) {
      const isActive = Number(activeIndex) === index;
      const mode = MODE_GLYPH[leg?.mode] ? leg.mode : "unknown";

      legNode.innerHTML = "";
      legNode.style.display = "grid";
      legNode.style.gridTemplateColumns = "24px 1fr auto";
      legNode.style.gap = "10px";
      legNode.style.padding = "8px 0";
      legNode.style.alignItems = "center";
      if (index > 0) {
        legNode.style.borderTop = "1px dashed var(--border-subtle, rgba(233, 238, 247, 0.10))";
      } else {
        legNode.style.borderTop = "none";
      }

      const rail = doc.createElement("div");
      rail.style.display = "flex";
      rail.style.flexDirection = "column";
      rail.style.alignItems = "center";
      rail.style.justifyContent = "center";
      rail.style.minHeight = "100%";

      const glyph = doc.createElement("span");
      glyph.textContent = MODE_GLYPH[mode];
      glyph.style.font = "600 14px/1 var(--font-a, system-ui, sans-serif)";
      glyph.style.color = isActive ? "var(--fg, #e9eef7)" : MODE_COLOR[mode];
      glyph.style.width = "22px";
      glyph.style.height = "22px";
      glyph.style.display = "flex";
      glyph.style.alignItems = "center";
      glyph.style.justifyContent = "center";
      glyph.style.borderRadius = "999px";
      glyph.style.background = isActive
        ? "var(--accent, #8aa6e0)"
        : "rgba(140, 168, 228, 0.12)";
      rail.appendChild(glyph);

      legNode.appendChild(rail);

      const body = doc.createElement("div");
      body.style.display = "grid";
      body.style.gap = "2px";
      body.style.minWidth = "0";

      const route = doc.createElement("div");
      route.style.font = "500 13px/1.3 var(--font-a, system-ui, sans-serif)";
      route.style.whiteSpace = "nowrap";
      route.style.overflow = "hidden";
      route.style.textOverflow = "ellipsis";

      const fromSpan = doc.createElement("span");
      fromSpan.textContent = String(leg?.from || "—");
      fromSpan.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.78))";
      route.appendChild(fromSpan);

      const arrow = doc.createElement("span");
      arrow.textContent = " → ";
      arrow.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.45))";
      arrow.style.padding = "0 4px";
      route.appendChild(arrow);

      const toSpan = doc.createElement("span");
      toSpan.textContent = String(leg?.to || "—");
      toSpan.style.color = "var(--fg, #e9eef7)";
      toSpan.style.fontWeight = "600";
      route.appendChild(toSpan);

      body.appendChild(route);

      if (leg?.note) {
        const note = doc.createElement("div");
        note.textContent = String(leg.note);
        note.style.font = "400 11px/1.3 var(--font-b, system-ui, sans-serif)";
        note.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.55))";
        note.style.whiteSpace = "nowrap";
        note.style.overflow = "hidden";
        note.style.textOverflow = "ellipsis";
        body.appendChild(note);
      }

      legNode.appendChild(body);

      const meta = doc.createElement("div");
      meta.style.display = "flex";
      meta.style.flexDirection = "column";
      meta.style.alignItems = "flex-end";
      meta.style.gap = "2px";
      meta.style.fontVariantNumeric = "tabular-nums";

      const mins = fmtMinutes(leg?.minutes);
      if (mins) {
        const mEl = doc.createElement("span");
        mEl.textContent = mins;
        mEl.style.font = "600 12px/1 var(--font-b, system-ui, sans-serif)";
        mEl.style.color = "var(--fg, #e9eef7)";
        meta.appendChild(mEl);
      }

      const dist = fmtDistance(leg?.distanceMeters, params?.unit || "auto");
      if (dist) {
        const dEl = doc.createElement("span");
        dEl.textContent = dist;
        dEl.style.font = "500 10px/1 var(--font-b, system-ui, sans-serif)";
        dEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
        meta.appendChild(dEl);
      }

      legNode.appendChild(meta);
    }

    function render(p) {
      const legs = Array.isArray(p?.legs) ? p.legs : [];
      const active = Number.isFinite(Number(p?.activeLegIndex)) ? Number(p.activeLegIndex) : -1;

      // Reconcile leg children.
      while (legsHost.children.length > legs.length) {
        legsHost.removeChild(legsHost.lastChild);
      }
      while (legsHost.children.length < legs.length) {
        legsHost.appendChild(doc.createElement("div"));
      }
      legs.forEach((leg, i) => renderLeg(legsHost.children[i], leg, i, active));

      const tMin = fmtMinutes(p?.totalMinutes);
      const tDist = fmtDistance(p?.totalDistanceMeters, p?.unit || "auto");
      const parts = [];
      if (tMin) parts.push(tMin);
      if (tDist) parts.push(tDist);
      if (parts.length) {
        totalValEl.textContent = parts.join(" · ");
        totalRow.hidden = false;
      } else {
        totalRow.hidden = true;
      }

      if (p?.onAction) {
        wrap.dataset.actionId = String(p.onAction);
        wrap.style.cursor = "pointer";
      } else {
        delete wrap.dataset.actionId;
        wrap.style.cursor = "default";
      }
    }

    render(params || {});
    root.appendChild(wrap);

    return {
      update(next) { render(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
