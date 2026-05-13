import { tokens } from "../../ui/tokens.js";

/**
 * SlotGrid
 * @typedef {Object} Slot
 * @property {string} time
 * @property {string} [id]
 * @property {('open'|'limited'|'full'|'blocked')} [state]
 * @property {string} [label]
 * @property {string} [priceLabel]
 *
 * @typedef {Object} SlotGridParams
 * @property {Slot[]} slots
 * @property {string} [selectedId]
 * @property {number} [columns]
 * @property {string} [onAction]
 */

const STATE_FG = {
  open: tokens.color.fgPrimary,
  limited: tokens.color.warning,
  full: tokens.color.fgTertiary,
  blocked: tokens.color.danger
};

const STATE_BG = {
  open: tokens.color.neutralBg,
  limited: tokens.color.warningBg,
  full: tokens.color.neutralBg,
  blocked: tokens.color.dangerBg
};

const STATE_BORDER = {
  open: tokens.color.borderHairline,
  limited: tokens.color.warning,
  full: tokens.color.borderHairline,
  blocked: tokens.color.danger
};

export default {
  mount(root, params) {
    const doc = root.ownerDocument;

    const wrap = doc.createElement("div");
    wrap.className = "prim-slot-grid";
    wrap.style.display = "grid";
    wrap.style.gap = tokens.space[3] + "px";

    function paintSlot(node, slot, isSelected, actionId) {
      const state = Object.prototype.hasOwnProperty.call(STATE_FG, slot?.state) ? slot.state : "open";
      const interactive = state === "open" || state === "limited";

      while (node.firstChild) node.removeChild(node.firstChild);
      node.style.display = "grid";
      node.style.gap = tokens.space[1] + "px";
      node.style.padding = tokens.space[4] + "px " + tokens.space[3] + "px";
      node.style.borderRadius = tokens.radius.md + "px";
      node.style.textAlign = "center";
      node.style.cursor = interactive && actionId ? "pointer" : "default";
      node.style.fontFamily = tokens.type.fontA;
      node.style.transition = "background "
        + tokens.motion.duration.fast + "ms "
        + tokens.motion.ease.standard
        + ", border-color "
        + tokens.motion.duration.fast + "ms "
        + tokens.motion.ease.standard;

      if (isSelected) {
        node.style.background = tokens.color.accent500;
        node.style.color = tokens.color.surfaceSunken;
        node.style.border = "1px solid " + tokens.color.accent500;
        node.style.opacity = "1";
      } else {
        node.style.background = STATE_BG[state];
        node.style.color = STATE_FG[state];
        node.style.border = "1px solid " + STATE_BORDER[state];
        node.style.opacity = (state === "blocked" || state === "full") ? "0.7" : "1";
      }

      if (interactive && actionId) {
        node.dataset.actionId = String(actionId);
        if (slot?.id != null) node.dataset.slotId = String(slot.id);
      } else {
        delete node.dataset.actionId;
        delete node.dataset.slotId;
      }
      node.dataset.slotState = state;

      const time = doc.createElement("div");
      time.textContent = String(slot?.time || "—");
      time.style.fontFamily = tokens.type.fontMono;
      time.style.fontSize = tokens.type.size.md + "px";
      time.style.fontWeight = String(tokens.type.weight.semibold);
      time.style.lineHeight = String(tokens.type.lineHeight.snug);
      time.style.fontVariantNumeric = "tabular-nums";
      node.appendChild(time);

      const labelText = slot?.label || slot?.priceLabel || "";
      if (labelText) {
        const label = doc.createElement("div");
        label.textContent = String(labelText);
        label.style.fontFamily = tokens.type.fontB;
        label.style.fontSize = tokens.type.size.xs + "px";
        label.style.fontWeight = String(tokens.type.weight.medium);
        label.style.lineHeight = String(tokens.type.lineHeight.snug);
        label.style.opacity = isSelected ? "0.85" : "0.7";
        node.appendChild(label);
      }
    }

    function apply(p) {
      const slots = Array.isArray(p?.slots) ? p.slots : [];
      const cols = Math.max(1, Math.floor(Number(p?.columns) || 4));
      wrap.style.gridTemplateColumns = "repeat(" + cols + ", minmax(0, 1fr))";

      while (wrap.children.length > slots.length) {
        wrap.removeChild(wrap.lastChild);
      }
      while (wrap.children.length < slots.length) {
        const btn = doc.createElement("button");
        btn.type = "button";
        wrap.appendChild(btn);
      }

      const selectedId = p?.selectedId != null ? String(p.selectedId) : "";
      slots.forEach((slot, i) => {
        const node = wrap.children[i];
        const sid = slot?.id != null ? String(slot.id) : null;
        const selected = sid != null && sid === selectedId;
        paintSlot(node, slot, selected, p?.onAction);
      });
    }

    apply(params || {});
    root.appendChild(wrap);

    return {
      update(next) { apply(next || {}); },
      destroy() { wrap.remove(); }
    };
  }
};
