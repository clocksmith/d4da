import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function setChip(container, label, value) {
  const chip = el("span");
  chip.style.display = "inline-flex";
  chip.style.alignItems = "center";
  chip.style.padding = "4px 8px";
  chip.style.border = "1px solid rgba(233, 238, 247, 0.2)";
  chip.style.borderRadius = "999px";
  chip.style.fontFamily = "var(--font-b)";
  chip.style.fontSize = "11px";
  chip.textContent = `${label}: ${value}`;
  container.appendChild(chip);
}

function outcomeSummary(outcomeEntry, fallback) {
  if (!outcomeEntry) return `${fallback}: pending`;
  if (outcomeEntry?.ok === false) return `${fallback}: error`;
  return `${fallback}: ok`;
}

const bundle = {
  async deriveOutputs({ node }) {
    return { poll: node?.params?.poll ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Create poll + notify"));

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

    const chips = el("div");
    chips.style.display = "flex";
    chips.style.flexWrap = "wrap";
    chips.style.gap = "8px";
    card.appendChild(chips);

    const status = el("div");
    status.style.display = "grid";
    status.style.gap = "6px";
    card.appendChild(status);

    const saveRow = el("div", "ui-row");
    const saveTitle = el("span", "ui-row-title", "Save poll");
    const saveMeta = el("span", "ui-row-meta", "pending");
    saveRow.appendChild(saveTitle);
    saveRow.appendChild(saveMeta);
    status.appendChild(saveRow);

    const notifyRow = el("div", "ui-row");
    const notifyTitle = el("span", "ui-row-title", "Notify group");
    const notifyMeta = el("span", "ui-row-meta", "pending");
    notifyRow.appendChild(notifyTitle);
    notifyRow.appendChild(notifyMeta);
    status.appendChild(notifyRow);

    return {
      async update({ node, inputs, ctx }) {
        const options = Array.isArray(inputs?.options) ? inputs.options : [];
        const poll = node?.params?.poll ?? null;

        title.textContent = "Poll + decide";
        subtitle.textContent = poll?.question
          ? poll.question
          : "Create options and collect votes";

        chips.textContent = "";
        setChip(chips, "options", options.length || "—");
        setChip(chips, "poll id", String(poll?.pollId || "draft"));
        setChip(chips, "state", String(poll?.status || "draft"));

        const saveReq = findEffectRequest(node, "Store.Write");
        const notifyReq = findEffectRequest(node, "Notify");
        const saveOutcome = saveReq?.effectId ? ctx?.outcomesByEffectId?.get?.(saveReq.effectId) : null;
        const notifyOutcome = notifyReq?.effectId ? ctx?.outcomesByEffectId?.get?.(notifyReq.effectId) : null;

        saveMeta.textContent = outcomeSummary(saveOutcome, "save");
        notifyMeta.textContent = outcomeSummary(notifyOutcome, "notify");
      }
    };
  }
};

export default withChoreography(bundle);
