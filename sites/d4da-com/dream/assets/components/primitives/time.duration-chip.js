import { tokens } from "../../ui/tokens.js";

/**
 * DurationChip
 * @typedef {Object} DurationChipParams
 * @property {number} [minutes]
 * @property {number} [seconds]
 * @property {string} [label]
 * @property {('default'|'positive'|'warning'|'danger'|'muted')} [tone]
 */

const toneFg = {
  default: tokens.color.fgPrimary,
  positive: tokens.color.positive,
  warning: tokens.color.warning,
  danger: tokens.color.danger,
  muted: tokens.color.fgTertiary
};

const toneBg = {
  default: tokens.color.neutralBg,
  positive: tokens.color.positiveBg,
  warning: tokens.color.warningBg,
  danger: tokens.color.dangerBg,
  muted: tokens.color.neutralBg
};

function fmtDuration(p) {
  const minRaw = Number(p?.minutes);
  const secRaw = Number(p?.seconds);
  const hasMin = Number.isFinite(minRaw);
  const hasSec = Number.isFinite(secRaw);

  if (hasMin) {
    const m = Math.max(0, Math.round(minRaw));
    if (m < 60) return m + " min";
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? h + "h " + r + "m" : h + "h";
  }
  if (hasSec) {
    const s = Math.max(0, Math.round(secRaw));
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m < 60) return r ? m + "m " + r + "s" : m + " min";
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm ? h + "h " + rm + "m" : h + "h";
  }
  return "—";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const chip = doc.createElement("span");
    chip.className = "prim-duration-chip";
    chip.style.display = "inline-flex";
    chip.style.alignItems = "baseline";
    chip.style.gap = tokens.space[2] + "px";
    chip.style.padding = tokens.space[2] + "px " + tokens.space[5] + "px";
    chip.style.borderRadius = tokens.radius.pill + "px";
    chip.style.border = "1px solid " + tokens.color.borderHairline;
    chip.style.fontFamily = tokens.type.fontMono;
    chip.style.fontVariantNumeric = "tabular-nums";
    chip.style.fontWeight = String(tokens.type.weight.semibold);
    chip.style.fontSize = tokens.type.size.sm + "px";
    chip.style.lineHeight = String(tokens.type.lineHeight.tight);
    chip.style.whiteSpace = "nowrap";

    const valueEl = doc.createElement("span");
    chip.appendChild(valueEl);

    const labelEl = doc.createElement("span");
    labelEl.style.fontFamily = tokens.type.fontB;
    labelEl.style.fontWeight = String(tokens.type.weight.regular);
    labelEl.style.fontSize = tokens.type.size.xs + "px";
    labelEl.style.color = tokens.color.fgTertiary;
    chip.appendChild(labelEl);

    root.appendChild(chip);

    function apply(p) {
      const tone = p?.tone && Object.prototype.hasOwnProperty.call(toneFg, p.tone) ? p.tone : "default";
      chip.style.color = toneFg[tone];
      chip.style.background = toneBg[tone];

      valueEl.textContent = fmtDuration(p || {});

      const label = p?.label ? String(p.label) : "";
      labelEl.textContent = label;
      labelEl.style.display = label ? "" : "none";
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { chip.remove(); }
    };
  }
};
