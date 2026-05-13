import { tokens } from "../../ui/tokens.js";

/**
 * MoneyRow
 * @typedef {Object} MoneyRowParams
 * @property {string} label
 * @property {number} amount
 * @property {string} [currency]
 * @property {string} [payer]
 * @property {('default'|'positive'|'warning'|'danger'|'muted')} [tone]
 */

const toneFg = {
  default: tokens.color.fgPrimary,
  positive: tokens.color.positive,
  warning: tokens.color.warning,
  danger: tokens.color.danger,
  muted: tokens.color.fgTertiary
};

function fmtAmount(amount, currency) {
  const n = Number(amount);
  const sym = currency ? String(currency) + " " : "";
  if (!Number.isFinite(n)) return sym + "—";
  return sym + n.toFixed(2);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "flex";
    wrap.style.alignItems = "baseline";
    wrap.style.justifyContent = "space-between";
    wrap.style.gap = tokens.space[6] + "px";
    wrap.style.padding = tokens.space[3] + "px " + tokens.space[2] + "px";
    wrap.style.fontFamily = tokens.type.fontA;
    wrap.style.fontSize = tokens.type.size.md + "px";
    wrap.style.lineHeight = String(tokens.type.lineHeight.normal);
    wrap.style.color = tokens.color.fgPrimary;

    const left = doc.createElement("div");
    left.style.display = "flex";
    left.style.flexDirection = "column";
    left.style.gap = tokens.space[1] + "px";
    left.style.minWidth = "0";

    const labelEl = doc.createElement("span");
    labelEl.style.color = tokens.color.fgPrimary;
    labelEl.style.fontWeight = String(tokens.type.weight.medium);
    labelEl.style.overflow = "hidden";
    labelEl.style.textOverflow = "ellipsis";
    left.appendChild(labelEl);

    const payerEl = doc.createElement("span");
    payerEl.style.color = tokens.color.fgTertiary;
    payerEl.style.fontSize = tokens.type.size.xs + "px";
    payerEl.style.fontFamily = tokens.type.fontB;
    left.appendChild(payerEl);

    const amountEl = doc.createElement("span");
    amountEl.style.fontFamily = tokens.type.fontMono;
    amountEl.style.fontVariantNumeric = "tabular-nums";
    amountEl.style.fontSize = tokens.type.size.md + "px";
    amountEl.style.fontWeight = String(tokens.type.weight.semibold);
    amountEl.style.whiteSpace = "nowrap";

    wrap.appendChild(left);
    wrap.appendChild(amountEl);
    root.appendChild(wrap);

    function apply(p) {
      const tone = toneFg[p.tone] || toneFg.default;
      labelEl.textContent = String(p.label ?? "");
      payerEl.textContent = p.payer ? "paid by " + String(p.payer) : "";
      payerEl.style.display = p.payer ? "" : "none";
      amountEl.textContent = fmtAmount(p.amount, p.currency);
      amountEl.style.color = tone;
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
