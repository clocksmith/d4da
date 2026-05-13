import { tokens } from "../../ui/tokens.js";

/**
 * Mention
 * @typedef {Object} MentionParams
 * @property {string} name
 * @property {('person'|'channel'|'role')} [kind]
 */

const kindPrefix = {
  person: "@",
  channel: "#",
  role: "&"
};

const kindFg = {
  person: tokens.color.accent300,
  channel: tokens.color.info,
  role: tokens.color.warning
};

function resolveKind(k) {
  return Object.prototype.hasOwnProperty.call(kindPrefix, k) ? k : "person";
}

export default {
  mount(root, params) {
    const doc = root.ownerDocument;
    const span = doc.createElement("span");
    span.style.display = "inline";
    span.style.padding = tokens.space[0] + "px " + tokens.space[2] + "px";
    span.style.borderRadius = tokens.radius.sm + "px";
    span.style.background = tokens.color.accentBg;
    span.style.fontFamily = tokens.type.fontB;
    span.style.fontWeight = String(tokens.type.weight.medium);
    span.style.fontSize = tokens.type.size.sm + "px";
    span.style.lineHeight = String(tokens.type.lineHeight.tight);
    span.style.whiteSpace = "nowrap";

    root.appendChild(span);

    function apply(p) {
      const kind = resolveKind(p.kind);
      span.textContent = kindPrefix[kind] + String(p.name ?? "");
      span.style.color = kindFg[kind];
    }
    apply(params || {});

    return {
      update(next) { apply(next || {}); },
      destroy() { span.remove(); }
    };
  }
};
