import { tokens } from "../../ui/tokens.js";

/**
 * PriceChip
 * @typedef {Object} PriceChipParams
 * @property {number} amount
 * @property {string} [currency]
 * @property {string} [prefix]
 * @property {string} [suffix]
 * @property {('default'|'positive'|'warning'|'danger'|'muted')} [tone]
 * @property {('sm'|'md')} [size]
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

function fmtAmount(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return currency ? String(currency) + " —" : "—";
  const body = n.toFixed(2);
  return currency ? String(currency) + " " + body : body;
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const chip = doc.createElement("span");
    chip.style.display = "inline-flex";
    chip.style.alignItems = "baseline";
    chip.style.gap = tokens.space[1] + "px";
    chip.style.borderRadius = tokens.radius.pill + "px";
    chip.style.border = "1px solid " + tokens.color.borderHairline;
    chip.style.fontFamily = tokens.type.fontMono;
    chip.style.fontVariantNumeric = "tabular-nums";
    chip.style.fontWeight = String(tokens.type.weight.semibold);
    chip.style.lineHeight = String(tokens.type.lineHeight.tight);
    chip.style.whiteSpace = "nowrap";

    const prefixEl = doc.createElement("span");
    prefixEl.style.fontFamily = tokens.type.fontB;
    prefixEl.style.fontWeight = String(tokens.type.weight.regular);
    prefixEl.style.fontSize = tokens.type.size.xs + "px";
    prefixEl.style.color = tokens.color.fgTertiary;
    chip.appendChild(prefixEl);

    const amountEl = doc.createElement("span");
    chip.appendChild(amountEl);

    const suffixEl = doc.createElement("span");
    suffixEl.style.fontFamily = tokens.type.fontB;
    suffixEl.style.fontWeight = String(tokens.type.weight.regular);
    suffixEl.style.fontSize = tokens.type.size.xs + "px";
    suffixEl.style.color = tokens.color.fgTertiary;
    chip.appendChild(suffixEl);

    root.appendChild(chip);

    function apply(p) {
      const tone = p.tone && Object.prototype.hasOwnProperty.call(toneFg, p.tone) ? p.tone : "default";
      const size = p.size === "sm" ? "sm" : "md";
      chip.style.padding = (size === "sm" ? tokens.space[1] : tokens.space[2]) + "px " + (size === "sm" ? tokens.space[3] : tokens.space[5]) + "px";
      chip.style.fontSize = (size === "sm" ? tokens.type.size.xs : tokens.type.size.sm) + "px";
      chip.style.color = toneFg[tone];
      chip.style.background = toneBg[tone];

      prefixEl.textContent = p.prefix ? String(p.prefix) : "";
      prefixEl.style.display = p.prefix ? "" : "none";
      amountEl.textContent = fmtAmount(p.amount, p.currency);
      suffixEl.textContent = p.suffix ? String(p.suffix) : "";
      suffixEl.style.display = p.suffix ? "" : "none";
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { chip.remove(); }
    };
  }
};
