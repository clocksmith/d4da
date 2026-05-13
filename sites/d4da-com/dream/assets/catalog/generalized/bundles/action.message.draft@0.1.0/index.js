import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function firstText(values) {
  for (const value of values) {
    const text = String(value == null ? "" : value).trim();
    if (text) return text;
  }
  return "";
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    const draft = node?.params?.draft ?? inputs?.draft ?? null;
    return { draft };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Draft message"));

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

    const preview = el("div");
    preview.style.whiteSpace = "pre-wrap";
    preview.style.fontFamily = "var(--font-b)";
    preview.style.fontSize = "13px";
    preview.style.lineHeight = "1.35";
    preview.style.padding = "8px";
    preview.style.border = "1px solid rgba(233, 238, 247, 0.12)";
    preview.style.borderRadius = "8px";
    card.appendChild(preview);

    const rows = el("div");
    rows.style.display = "grid";
    rows.style.gap = "6px";
    card.appendChild(rows);

    const effectsRow = el("div", "ui-row");
    effectsRow.appendChild(el("span", "ui-row-title", "Effects"));
    const effectsMeta = el("span", "ui-row-meta", "0");
    effectsRow.appendChild(effectsMeta);
    rows.appendChild(effectsRow);

    const persistRow = el("div", "ui-row");
    persistRow.appendChild(el("span", "ui-row-title", "Persist"));
    const persistMeta = el("span", "ui-row-meta", "pending");
    persistRow.appendChild(persistMeta);
    rows.appendChild(persistRow);

    const patchRow = el("div", "ui-row");
    patchRow.appendChild(el("span", "ui-row-title", "UI patch"));
    const patchMeta = el("span", "ui-row-meta", "pending");
    patchRow.appendChild(patchMeta);
    rows.appendChild(patchRow);

    const chips = el("div");
    chips.style.display = "flex";
    chips.style.flexWrap = "wrap";
    chips.style.gap = "8px";
    card.appendChild(chips);

    return {
      async update({ node, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const draft = outputs?.draft && typeof outputs.draft === "object" ? outputs.draft : null;
        const draftText = firstText([
          draft?.text,
          draft?.message,
          draft?.body,
          draft?.draft,
          draft?.preview
        ]);
        title.textContent = draft ? "Draft available" : "Draft pending";
        subtitle.textContent = draftText ? "Message preview" : "Waiting for drafted message content";
        preview.textContent = draftText || "No draft body available.";

        effectsMeta.textContent = String(reqs.length);
        const writeReq = reqs.find((r) => r?.type === "Store.Write") || null;
        const patchReq = reqs.find((r) => r?.type === "UI.Patch") || null;
        const writeOut = writeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(writeReq.effectId)?.outcome : null;
        const patchOut = patchReq?.effectId ? ctx?.outcomesByEffectId?.get?.(patchReq.effectId)?.outcome : null;
        persistMeta.textContent = !writeReq ? "not requested" : (writeOut?.ok === false ? "error" : (writeOut ? "ok" : "pending"));
        patchMeta.textContent = !patchReq ? "not requested" : (patchOut?.ok === false ? "error" : (patchOut ? "ok" : "pending"));

        clear(chips);
        if (draft?.intentHash) chips.appendChild(el("span", "ui-row-meta", `intent ${String(draft.intentHash).slice(0, 10)}…`));
        if (draft?.createdAt) chips.appendChild(el("span", "ui-row-meta", `created ${String(draft.createdAt)}`));
      }
    };
  }
};

export default withChoreography(bundle);
