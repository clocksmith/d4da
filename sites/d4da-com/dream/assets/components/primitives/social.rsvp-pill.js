import { tokens } from "../../ui/tokens.js";

/**
 * RsvpPill
 * @typedef {Object} RsvpPillParams
 * @property {('yes'|'no'|'maybe'|'pending')} status
 * @property {string} [name]
 * @property {number} [count]
 */

const statusGlyph = {
  yes: "\u25CF",
  no: "\u2612",
  maybe: "\u25D0",
  pending: "\u25CB"
};

const statusLabel = {
  yes: "going",
  no: "not going",
  maybe: "maybe",
  pending: "no reply"
};

const statusFg = {
  yes: tokens.color.positive,
  no: tokens.color.danger,
  maybe: tokens.color.warning,
  pending: tokens.color.fgSecondary
};

const statusBg = {
  yes: tokens.color.positiveBg,
  no: tokens.color.dangerBg,
  maybe: tokens.color.warningBg,
  pending: tokens.color.neutralBg
};

function resolveStatus(s) {
  return Object.prototype.hasOwnProperty.call(statusGlyph, s) ? s : "pending";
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
    pill.appendChild(glyph);

    const nameEl = doc.createElement("span");
    nameEl.style.color = tokens.color.fgPrimary;
    nameEl.style.fontWeight = String(tokens.type.weight.semibold);
    pill.appendChild(nameEl);

    const labelEl = doc.createElement("span");
    pill.appendChild(labelEl);

    const countEl = doc.createElement("span");
    countEl.style.fontFamily = tokens.type.fontMono;
    countEl.style.fontVariantNumeric = "tabular-nums";
    countEl.style.color = tokens.color.fgTertiary;
    pill.appendChild(countEl);

    root.appendChild(pill);

    function apply(p) {
      const status = resolveStatus(p.status);
      glyph.textContent = statusGlyph[status];
      glyph.style.color = statusFg[status];
      labelEl.textContent = statusLabel[status];
      labelEl.style.color = statusFg[status];
      pill.style.background = statusBg[status];
      pill.style.color = statusFg[status];

      if (p.name) {
        nameEl.textContent = String(p.name);
        nameEl.style.display = "";
      } else {
        nameEl.textContent = "";
        nameEl.style.display = "none";
      }

      if (Number.isFinite(Number(p.count)) && Number(p.count) > 0) {
        countEl.textContent = "(" + Math.floor(Number(p.count)) + ")";
        countEl.style.display = "";
      } else {
        countEl.textContent = "";
        countEl.style.display = "none";
      }
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { pill.remove(); }
    };
  }
};
