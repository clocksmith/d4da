import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function findRequests(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.filter((r) => r?.type === type);
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      state: node?.params?.state ?? inputs?.state ?? null
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Creator State Track"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const rows = el("div");
    rows.style.display = "grid";
    rows.style.gap = "6px";
    card.appendChild(rows);

    return {
      async update({ node, ctx }) {
        const writes = findRequests(node, "Store.Write");
        const notifies = findRequests(node, "Notify");
        const writeOutcome = writes[0]?.effectId ? ctx?.outcomesByEffectId?.get?.(writes[0].effectId) : null;
        const notifyOutcome = notifies[0]?.effectId ? ctx?.outcomesByEffectId?.get?.(notifies[0].effectId) : null;

        title.textContent = "State tracker";
        subtitle.textContent = "Track lifecycle and notifications";

        clearEl(rows);

        const rowWrite = el("div", "ui-row");
        rowWrite.appendChild(el("span", "ui-row-title", "State persisted"));
        rowWrite.appendChild(el("span", "ui-row-meta", writeOutcome ? "ok" : "pending"));
        rows.appendChild(rowWrite);

        const rowNotify = el("div", "ui-row");
        rowNotify.appendChild(el("span", "ui-row-title", "Notification"));
        rowNotify.appendChild(el("span", "ui-row-meta", notifyOutcome ? "ok" : "pending"));
        rows.appendChild(rowNotify);
      }
    };
  }
};

export default withChoreography(bundle);
