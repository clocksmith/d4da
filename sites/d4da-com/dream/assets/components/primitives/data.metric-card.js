// data.metric-card: a single metric panel showing a primary value with a
// label, optional unit, optional delta indicator, and optional caption. The
// canonical dashboard tile primitive used by datastory, portfolio, expense,
// dailybriefing, and any bundle surfacing a single headline number.
//
// Design tokens consumed (with fallbacks for layer-1-token-incomplete state):
//   --fg, --fg-muted, --bg-card, --border-subtle, --accent, --ok, --err, --warn

const TONE_COLOR = {
  up: "var(--ok, #54c77c)",
  down: "var(--err, #ef6a6a)",
  neutral: "var(--fg-muted, rgba(233, 238, 247, 0.62))"
};

function fmtDelta(delta, kind) {
  if (delta == null || delta === "") return null;
  if (typeof delta === "string") return delta;
  const sign = delta > 0 ? "+" : (delta < 0 ? "" : "±");
  const abs = Math.abs(delta);
  const n = Number.isFinite(abs)
    ? (abs >= 100 ? Math.round(abs) : Number(abs.toFixed(2)))
    : delta;
  return `${sign}${n}${kind === "percent" ? "%" : ""}`;
}

function deriveTone(delta, explicit) {
  if (explicit === "up" || explicit === "down" || explicit === "neutral") return explicit;
  if (typeof delta === "number") {
    if (delta > 0) return "up";
    if (delta < 0) return "down";
  }
  return "neutral";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const card = doc.createElement("section");
    card.className = "prim-metric-card";
    card.style.display = "grid";
    card.style.gridTemplateRows = "auto auto auto";
    card.style.gap = "4px";
    card.style.padding = "14px 16px";
    card.style.background = "var(--bg-card, rgba(20, 28, 44, 0.55))";
    card.style.border = "1px solid var(--border-subtle, rgba(233, 238, 247, 0.16))";
    card.style.borderRadius = "12px";
    card.style.color = "var(--fg, #e9eef7)";

    const labelEl = doc.createElement("div");
    labelEl.className = "prim-metric-card__label";
    labelEl.style.font = "500 11px/1.2 var(--font-b, system-ui, sans-serif)";
    labelEl.style.letterSpacing = "0.08em";
    labelEl.style.textTransform = "uppercase";
    labelEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    card.appendChild(labelEl);

    const valueRow = doc.createElement("div");
    valueRow.className = "prim-metric-card__value-row";
    valueRow.style.display = "flex";
    valueRow.style.alignItems = "baseline";
    valueRow.style.gap = "8px";
    card.appendChild(valueRow);

    const valueEl = doc.createElement("div");
    valueEl.className = "prim-metric-card__value";
    valueEl.style.font = "600 28px/1.0 var(--font-a, system-ui, sans-serif)";
    valueEl.style.fontVariantNumeric = "tabular-nums";
    valueRow.appendChild(valueEl);

    const unitEl = doc.createElement("span");
    unitEl.className = "prim-metric-card__unit";
    unitEl.style.font = "500 13px/1.0 var(--font-b, system-ui, sans-serif)";
    unitEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    valueRow.appendChild(unitEl);

    const deltaEl = doc.createElement("span");
    deltaEl.className = "prim-metric-card__delta";
    deltaEl.style.font = "600 12px/1.0 var(--font-b, system-ui, sans-serif)";
    deltaEl.style.padding = "2px 8px";
    deltaEl.style.borderRadius = "999px";
    deltaEl.style.background = "rgba(140, 168, 228, 0.16)";
    valueRow.appendChild(deltaEl);

    const captionEl = doc.createElement("div");
    captionEl.className = "prim-metric-card__caption";
    captionEl.style.font = "400 12px/1.4 var(--font-b, system-ui, sans-serif)";
    captionEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
    card.appendChild(captionEl);

    function render(p) {
      const value = p?.value;
      const label = p?.label;
      const unit = p?.unit;
      const delta = p?.delta;
      const deltaKind = p?.deltaKind || (typeof delta === "number" ? "number" : null);
      const caption = p?.caption;

      labelEl.textContent = label != null ? String(label) : "";
      labelEl.hidden = !label;

      if (value == null || value === "") {
        valueEl.textContent = "—";
        valueEl.style.color = "var(--fg-muted, rgba(233, 238, 247, 0.62))";
      } else {
        valueEl.textContent = String(value);
        valueEl.style.color = "var(--fg, #e9eef7)";
      }

      if (unit) {
        unitEl.textContent = String(unit);
        unitEl.hidden = false;
      } else {
        unitEl.hidden = true;
      }

      const formatted = fmtDelta(delta, deltaKind);
      if (formatted != null) {
        const tone = deriveTone(delta, p?.deltaTone);
        deltaEl.textContent = formatted;
        deltaEl.style.color = TONE_COLOR[tone];
        deltaEl.hidden = false;
      } else {
        deltaEl.hidden = true;
      }

      if (caption) {
        captionEl.textContent = String(caption);
        captionEl.hidden = false;
      } else {
        captionEl.hidden = true;
      }
    }

    render(params || {});
    root.appendChild(card);

    return {
      update(next) { render(next || {}); },
      destroy() { card.remove(); }
    };
  }
};
