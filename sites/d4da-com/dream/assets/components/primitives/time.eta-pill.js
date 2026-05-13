import { tokens } from "../../ui/tokens.js";

/**
 * EtaPill
 * @typedef {Object} EtaPillParams
 * @property {string} [etaIso]
 * @property {number} [minutesAway]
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

function fmtClock(iso) {
  if (typeof iso !== "string" || !iso) return "";
  const d = new Date(iso);
  const t = d.getTime();
  if (!Number.isFinite(t)) return "";
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  const mm = m < 10 ? "0" + m : String(m);
  return h + ":" + mm + " " + ampm;
}

function fmtRelative(min) {
  const n = Number(min);
  if (!Number.isFinite(n)) return "";
  const v = Math.max(0, Math.round(n));
  if (v < 1) return "now";
  if (v < 60) return "in " + v + " min";
  const h = Math.floor(v / 60);
  const r = v % 60;
  return r ? "in " + h + "h " + r + "m" : "in " + h + "h";
}

function resolveBody(p) {
  const clock = fmtClock(p?.etaIso);
  if (clock) return clock;
  const rel = fmtRelative(p?.minutesAway);
  if (rel) return rel;
  return "—";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const pill = doc.createElement("span");
    pill.className = "prim-eta-pill";
    pill.style.display = "inline-flex";
    pill.style.alignItems = "baseline";
    pill.style.gap = tokens.space[2] + "px";
    pill.style.padding = tokens.space[2] + "px " + tokens.space[5] + "px";
    pill.style.borderRadius = tokens.radius.pill + "px";
    pill.style.border = "1px solid " + tokens.color.borderHairline;
    pill.style.fontFamily = tokens.type.fontMono;
    pill.style.fontVariantNumeric = "tabular-nums";
    pill.style.fontWeight = String(tokens.type.weight.semibold);
    pill.style.fontSize = tokens.type.size.sm + "px";
    pill.style.lineHeight = String(tokens.type.lineHeight.tight);
    pill.style.whiteSpace = "nowrap";

    const glyph = doc.createElement("span");
    glyph.textContent = "\u25CB";
    glyph.style.fontFamily = tokens.type.fontB;
    glyph.style.fontSize = tokens.type.size.xs + "px";
    pill.appendChild(glyph);

    const labelEl = doc.createElement("span");
    labelEl.style.fontFamily = tokens.type.fontB;
    labelEl.style.fontWeight = String(tokens.type.weight.regular);
    labelEl.style.fontSize = tokens.type.size.xs + "px";
    labelEl.style.color = tokens.color.fgTertiary;
    pill.appendChild(labelEl);

    const bodyEl = doc.createElement("span");
    pill.appendChild(bodyEl);

    root.appendChild(pill);

    function apply(p) {
      const tone = p?.tone && Object.prototype.hasOwnProperty.call(toneFg, p.tone) ? p.tone : "default";
      pill.style.color = toneFg[tone];
      pill.style.background = toneBg[tone];
      glyph.style.color = toneFg[tone];

      const label = p?.label == null ? "ETA" : String(p.label);
      labelEl.textContent = label;
      labelEl.style.display = label ? "" : "none";

      bodyEl.textContent = resolveBody(p || {});
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { pill.remove(); }
    };
  }
};
