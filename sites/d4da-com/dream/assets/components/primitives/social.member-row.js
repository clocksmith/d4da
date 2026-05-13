import { tokens } from "../../ui/tokens.js";
import avatar from "./display.avatar.js";

/**
 * MemberRow
 * @typedef {Object} MemberBadge
 * @property {string} text
 * @property {('default'|'positive'|'warning'|'danger'|'info')} [tone]
 *
 * @typedef {Object} MemberRowParams
 * @property {string} name
 * @property {string} [role]
 * @property {string} [color]
 * @property {string} [src]
 * @property {MemberBadge} [badge]
 * @property {number} [size]
 */

const fallbackColors = [
  tokens.color.accent500,
  tokens.color.positive,
  tokens.color.warning,
  tokens.color.info,
  tokens.color.danger
];

const badgeFg = {
  default: tokens.color.fgPrimary,
  positive: tokens.color.positive,
  warning: tokens.color.warning,
  danger: tokens.color.danger,
  info: tokens.color.info
};

const badgeBg = {
  default: tokens.color.neutralBg,
  positive: tokens.color.positiveBg,
  warning: tokens.color.warningBg,
  danger: tokens.color.dangerBg,
  info: tokens.color.infoBg
};

function initialsFromName(name) {
  const s = String(name || "?").trim();
  if (!s) return "?";
  const parts = s.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function colorForName(name, override) {
  if (override) return override;
  const s = String(name || "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return fallbackColors[h % fallbackColors.length];
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const wrap = doc.createElement("div");
    wrap.style.display = "flex";
    wrap.style.alignItems = "center";
    wrap.style.gap = tokens.space[5] + "px";
    wrap.style.padding = tokens.space[3] + "px " + tokens.space[2] + "px";
    wrap.style.fontFamily = tokens.type.fontA;
    wrap.style.color = tokens.color.fgPrimary;

    const avatarSlot = doc.createElement("span");
    avatarSlot.style.flex = "0 0 auto";
    wrap.appendChild(avatarSlot);

    const text = doc.createElement("div");
    text.style.display = "flex";
    text.style.flexDirection = "column";
    text.style.gap = tokens.space[1] + "px";
    text.style.minWidth = "0";
    text.style.flex = "1 1 auto";

    const nameEl = doc.createElement("span");
    nameEl.style.fontSize = tokens.type.size.md + "px";
    nameEl.style.fontWeight = String(tokens.type.weight.medium);
    nameEl.style.color = tokens.color.fgPrimary;
    nameEl.style.overflow = "hidden";
    nameEl.style.textOverflow = "ellipsis";
    nameEl.style.whiteSpace = "nowrap";
    text.appendChild(nameEl);

    const roleEl = doc.createElement("span");
    roleEl.style.fontSize = tokens.type.size.xs + "px";
    roleEl.style.fontFamily = tokens.type.fontB;
    roleEl.style.color = tokens.color.fgTertiary;
    roleEl.style.overflow = "hidden";
    roleEl.style.textOverflow = "ellipsis";
    roleEl.style.whiteSpace = "nowrap";
    text.appendChild(roleEl);

    wrap.appendChild(text);

    const badgeEl = doc.createElement("span");
    badgeEl.style.flex = "0 0 auto";
    badgeEl.style.display = "none";
    badgeEl.style.padding = tokens.space[1] + "px " + tokens.space[3] + "px";
    badgeEl.style.borderRadius = tokens.radius.pill + "px";
    badgeEl.style.fontFamily = tokens.type.fontB;
    badgeEl.style.fontSize = tokens.type.size.xs + "px";
    badgeEl.style.fontWeight = String(tokens.type.weight.semibold);
    badgeEl.style.lineHeight = String(tokens.type.lineHeight.tight);
    wrap.appendChild(badgeEl);

    root.appendChild(wrap);

    let avatarHandle = null;

    function apply(p) {
      const size = Number.isFinite(Number(p.size)) ? Math.max(20, Math.floor(Number(p.size))) : 32;
      if (avatarHandle) {
        try { avatarHandle.destroy(); } catch (_) { /* noop */ }
      }
      while (avatarSlot.firstChild) avatarSlot.removeChild(avatarSlot.firstChild);
      avatarHandle = avatar.mount(avatarSlot, {
        size,
        initials: initialsFromName(p.name),
        background: colorForName(p.name, p.color),
        color: tokens.color.fgPrimary,
        src: p.src,
        alt: p.name || ""
      });

      nameEl.textContent = String(p.name ?? "");
      if (p.role) {
        roleEl.textContent = String(p.role);
        roleEl.style.display = "";
      } else {
        roleEl.textContent = "";
        roleEl.style.display = "none";
      }

      if (p.badge && p.badge.text) {
        const tone = p.badge.tone && Object.prototype.hasOwnProperty.call(badgeFg, p.badge.tone) ? p.badge.tone : "default";
        badgeEl.textContent = String(p.badge.text);
        badgeEl.style.color = badgeFg[tone];
        badgeEl.style.background = badgeBg[tone];
        badgeEl.style.display = "inline-block";
      } else {
        badgeEl.textContent = "";
        badgeEl.style.display = "none";
      }
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() {
        if (avatarHandle) {
          try { avatarHandle.destroy(); } catch (_) { /* noop */ }
        }
        wrap.remove();
      }
    };
  }
};
