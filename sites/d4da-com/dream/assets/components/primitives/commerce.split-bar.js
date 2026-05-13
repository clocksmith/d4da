import { tokens } from "../../ui/tokens.js";

/**
 * SplitBar
 * @typedef {Object} SplitBarShare
 * @property {string} payer
 * @property {number} amount
 * @property {string} [color]
 *
 * @typedef {Object} SplitBarParams
 * @property {SplitBarShare[]} shares
 * @property {string} [currency]
 */

const segmentPalette = [
  tokens.color.accent500,
  tokens.color.positive,
  tokens.color.warning,
  tokens.color.info,
  tokens.color.danger
];

function fmt(amount, currency) {
  const n = Number(amount);
  const sym = currency ? String(currency) + " " : "";
  if (!Number.isFinite(n)) return sym + "—";
  return sym + n.toFixed(2);
}

function clearChildren(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = tokens.space[3] + "px";

    const bar = doc.createElement("div");
    bar.style.display = "flex";
    bar.style.width = "100%";
    bar.style.height = tokens.space[5] + "px";
    bar.style.borderRadius = tokens.radius.pill + "px";
    bar.style.overflow = "hidden";
    bar.style.background = tokens.color.neutralBg;
    bar.style.border = "1px solid " + tokens.color.borderHairline;

    const legend = doc.createElement("div");
    legend.style.display = "flex";
    legend.style.flexWrap = "wrap";
    legend.style.gap = tokens.space[3] + "px " + tokens.space[6] + "px";
    legend.style.fontFamily = tokens.type.fontB;
    legend.style.fontSize = tokens.type.size.xs + "px";
    legend.style.color = tokens.color.fgSecondary;

    wrap.appendChild(bar);
    wrap.appendChild(legend);
    root.appendChild(wrap);

    function apply(p) {
      const shares = Array.isArray(p.shares) ? p.shares : [];
      const total = shares.reduce((acc, s) => acc + Math.max(0, Number(s?.amount) || 0), 0);
      clearChildren(bar);
      clearChildren(legend);

      if (total <= 0 || shares.length === 0) {
        const empty = doc.createElement("div");
        empty.style.flex = "1";
        empty.style.background = tokens.color.neutralBg;
        bar.appendChild(empty);
        const note = doc.createElement("span");
        note.textContent = "no shares";
        note.style.color = tokens.color.fgTertiary;
        legend.appendChild(note);
        return;
      }

      shares.forEach((s, i) => {
        const value = Math.max(0, Number(s?.amount) || 0);
        const pct = (value / total) * 100;
        const seg = doc.createElement("div");
        seg.style.flex = String(value);
        seg.style.background = s?.color || segmentPalette[i % segmentPalette.length];
        seg.style.minWidth = pct > 0 ? "2px" : "0";
        bar.appendChild(seg);

        const item = doc.createElement("span");
        item.style.display = "inline-flex";
        item.style.alignItems = "center";
        item.style.gap = tokens.space[2] + "px";

        const swatch = doc.createElement("span");
        swatch.style.width = tokens.space[4] + "px";
        swatch.style.height = tokens.space[4] + "px";
        swatch.style.borderRadius = tokens.radius.sm + "px";
        swatch.style.background = s?.color || segmentPalette[i % segmentPalette.length];

        const text = doc.createElement("span");
        text.textContent = String(s?.payer || "—") + " " + fmt(value, p.currency);

        item.appendChild(swatch);
        item.appendChild(text);
        legend.appendChild(item);
      });
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
