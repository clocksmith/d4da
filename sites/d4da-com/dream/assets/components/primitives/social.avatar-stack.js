import { tokens } from "../../ui/tokens.js";
import avatar from "./display.avatar.js";

/**
 * AvatarStack
 * @typedef {Object} StackPerson
 * @property {string} name
 * @property {string} [color]
 * @property {string} [src]
 *
 * @typedef {Object} AvatarStackParams
 * @property {StackPerson[]} people
 * @property {number} [max]
 * @property {number} [size]
 */

const fallbackColors = [
  tokens.color.accent500,
  tokens.color.positive,
  tokens.color.warning,
  tokens.color.info,
  tokens.color.danger
];

function initialsFromName(name) {
  const s = String(name || "?").trim();
  if (!s) return "?";
  const parts = s.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function clearChildren(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "inline-flex";
    wrap.style.alignItems = "center";
    wrap.style.gap = tokens.space[2] + "px";

    const stack = doc.createElement("div");
    stack.style.display = "inline-flex";
    stack.style.alignItems = "center";

    const overflow = doc.createElement("span");
    overflow.style.fontFamily = tokens.type.fontB;
    overflow.style.fontSize = tokens.type.size.xs + "px";
    overflow.style.color = tokens.color.fgSecondary;

    wrap.appendChild(stack);
    wrap.appendChild(overflow);
    root.appendChild(wrap);

    const handles = [];

    function apply(p) {
      while (handles.length) {
        const h = handles.pop();
        try { h.destroy(); } catch (_) { /* noop */ }
      }
      clearChildren(stack);

      const max = Number.isFinite(Number(p.max)) ? Math.max(1, Math.floor(Number(p.max))) : 5;
      const size = Number.isFinite(Number(p.size)) ? Math.max(16, Math.floor(Number(p.size))) : 28;
      const people = Array.isArray(p.people) ? p.people : [];
      const visible = people.slice(0, max);
      const extra = people.length - visible.length;

      visible.forEach((person, i) => {
        const slot = doc.createElement("span");
        slot.style.display = "inline-flex";
        slot.style.marginLeft = i === 0 ? "0" : ("-" + Math.round(size * 0.32) + "px");
        slot.style.borderRadius = "50%";
        slot.style.boxShadow = "0 0 0 2px " + tokens.color.surface;
        stack.appendChild(slot);
        const handle = avatar.mount(slot, {
          size,
          initials: initialsFromName(person?.name),
          background: person?.color || fallbackColors[i % fallbackColors.length],
          color: tokens.color.fgPrimary,
          src: person?.src,
          alt: person?.name || ""
        });
        handles.push(handle);
      });

      if (extra > 0) {
        overflow.textContent = "+" + extra;
        overflow.style.display = "";
      } else {
        overflow.textContent = "";
        overflow.style.display = "none";
      }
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
