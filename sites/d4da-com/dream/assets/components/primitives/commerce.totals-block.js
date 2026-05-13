import { tokens } from "../../ui/tokens.js";

/**
 * TotalsBlock
 * @typedef {Object} TotalsBlockParams
 * @property {number} [subtotal]
 * @property {number} [tip]
 * @property {number} [tax]
 * @property {number} total
 * @property {string} [currency]
 */

function fmt(amount, currency) {
  const n = Number(amount);
  const sym = currency ? String(currency) + " " : "";
  if (!Number.isFinite(n)) return sym + "—";
  return sym + n.toFixed(2);
}

function makeRow(doc, key) {
  const row = doc.createElement("div");
  row.style.display = "flex";
  row.style.justifyContent = "space-between";
  row.style.alignItems = "baseline";
  row.style.gap = tokens.space[6] + "px";
  row.style.padding = tokens.space[2] + "px 0";

  const label = doc.createElement("span");
  label.dataset.field = key + "-label";
  label.style.color = tokens.color.fgSecondary;
  label.style.fontFamily = tokens.type.fontB;
  label.style.fontSize = tokens.type.size.sm + "px";

  const value = doc.createElement("span");
  value.dataset.field = key + "-value";
  value.style.fontFamily = tokens.type.fontMono;
  value.style.fontVariantNumeric = "tabular-nums";
  value.style.color = tokens.color.fgPrimary;
  value.style.fontSize = tokens.type.size.sm + "px";

  row.appendChild(label);
  row.appendChild(value);
  return { row, label, value };
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = tokens.space[1] + "px";
    wrap.style.padding = tokens.space[5] + "px " + tokens.space[6] + "px";
    wrap.style.borderRadius = tokens.radius.md + "px";
    wrap.style.background = tokens.color.surfaceElevated;
    wrap.style.border = "1px solid " + tokens.color.borderHairline;

    const subtotal = makeRow(doc, "subtotal");
    subtotal.label.textContent = "Subtotal";
    const tax = makeRow(doc, "tax");
    tax.label.textContent = "Tax";
    const tip = makeRow(doc, "tip");
    tip.label.textContent = "Tip";

    const divider = doc.createElement("div");
    divider.style.height = "1px";
    divider.style.background = tokens.color.borderHairline;
    divider.style.margin = tokens.space[3] + "px 0";

    const total = makeRow(doc, "total");
    total.label.textContent = "Total";
    total.label.style.color = tokens.color.fgPrimary;
    total.label.style.fontWeight = String(tokens.type.weight.semibold);
    total.label.style.fontSize = tokens.type.size.md + "px";
    total.value.style.color = tokens.color.fgPrimary;
    total.value.style.fontWeight = String(tokens.type.weight.semibold);
    total.value.style.fontSize = tokens.type.size.lg + "px";

    wrap.appendChild(subtotal.row);
    wrap.appendChild(tax.row);
    wrap.appendChild(tip.row);
    wrap.appendChild(divider);
    wrap.appendChild(total.row);

    root.appendChild(wrap);

    function apply(p) {
      const cur = p.currency;
      function setOptional(rowGroup, n) {
        const has = Number.isFinite(Number(n));
        rowGroup.row.style.display = has ? "" : "none";
        rowGroup.value.textContent = fmt(n, cur);
      }
      setOptional(subtotal, p.subtotal);
      setOptional(tax, p.tax);
      setOptional(tip, p.tip);
      total.value.textContent = fmt(p.total, cur);
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
