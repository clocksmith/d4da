import { tokens } from "../../ui/tokens.js";

/**
 * StatusPill
 * @typedef {Object} StatusPillParams
 * @property {('ok'|'warn'|'err'|'pending'|'neutral')} state
 * @property {string} text
 */

const stateGlyph = {
  ok: "\u25CF",
  warn: "\u25B2",
  err: "\u2612",
  pending: "\u25CB",
  neutral: "\u25D0"
};

const stateColors = {
  ok: { fg: tokens.color.positive, bg: tokens.color.positiveBg },
  warn: { fg: tokens.color.warning, bg: tokens.color.warningBg },
  err: { fg: tokens.color.danger, bg: tokens.color.dangerBg },
  pending: { fg: tokens.color.fgSecondary, bg: tokens.color.neutralBg },
  neutral: { fg: tokens.color.info, bg: tokens.color.infoBg }
};

function resolveState(s) {
  return Object.prototype.hasOwnProperty.call(stateColors, s) ? s : "neutral";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const pill = doc.createElement("span");
    pill.style.display = "inline-flex";
    pill.style.alignItems = "center";
    pill.style.gap = tokens.space[2] + "px";
    pill.style.padding = tokens.space[2] + "px " + tokens.space[5] + "px";
    pill.style.borderRadius = tokens.radius.pill + "px";
    pill.style.border = "1px solid " + tokens.color.borderHairline;
    pill.style.fontFamily = tokens.type.fontB;
    pill.style.fontSize = tokens.type.size.xs + "px";
    pill.style.fontWeight = String(tokens.type.weight.medium);
    pill.style.lineHeight = String(tokens.type.lineHeight.tight);
    pill.style.whiteSpace = "nowrap";

    const glyph = doc.createElement("span");
    glyph.style.fontSize = tokens.type.size.sm + "px";
    glyph.style.lineHeight = "1";

    const text = doc.createElement("span");

    pill.appendChild(glyph);
    pill.appendChild(text);
    root.appendChild(pill);

    function apply(p) {
      const state = resolveState(p.state);
      const colors = stateColors[state];
      glyph.textContent = stateGlyph[state];
      glyph.style.color = colors.fg;
      text.textContent = String(p.text ?? "");
      pill.style.color = colors.fg;
      pill.style.background = colors.bg;
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { pill.remove(); }
    };
  }
};
