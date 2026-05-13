import { tokens } from "../../ui/tokens.js";
import moneyRow from "./commerce.money-row.js";

/**
 * ChargeList
 * @typedef {Object} ChargeItem
 * @property {string} label
 * @property {number} amount
 * @property {string} [payer]
 * @property {string} [currency]
 *
 * @typedef {Object} ChargeListParams
 * @property {ChargeItem[]} items
 * @property {string} [currency]
 * @property {string} [emptyMessage]
 */

function clearChildren(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.borderRadius = tokens.radius.md + "px";
    wrap.style.background = tokens.color.surfaceSunken;
    wrap.style.border = "1px solid " + tokens.color.borderHairline;
    wrap.style.overflow = "hidden";
    root.appendChild(wrap);

    const handles = [];

    function apply(p) {
      while (handles.length) {
        const h = handles.pop();
        try { h.destroy(); } catch (_) { /* noop */ }
      }
      clearChildren(wrap);
      const items = Array.isArray(p.items) ? p.items : [];
      if (!items.length) {
        const empty = doc.createElement("div");
        empty.style.padding = tokens.space[7] + "px " + tokens.space[6] + "px";
        empty.style.color = tokens.color.fgTertiary;
        empty.style.fontFamily = tokens.type.fontB;
        empty.style.fontSize = tokens.type.size.sm + "px";
        empty.textContent = String(p.emptyMessage || "no charges");
        wrap.appendChild(empty);
        return;
      }

      items.forEach((item, i) => {
        const slot = doc.createElement("div");
        if (i > 0) slot.style.borderTop = "1px solid " + tokens.color.borderHairline;
        slot.style.padding = "0 " + tokens.space[6] + "px";
        wrap.appendChild(slot);
        const handle = moneyRow.mount(slot, {
          label: item?.label,
          amount: item?.amount,
          currency: item?.currency || p.currency,
          payer: item?.payer
        });
        handles.push(handle);
      });
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() {
        while (handles.length) {
          const h = handles.pop();
          try { h.destroy(); } catch (_) { /* noop */ }
        }
        wrap.remove();
      }
    };
  }
};
