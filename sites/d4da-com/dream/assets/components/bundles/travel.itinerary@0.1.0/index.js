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

function findEffectRequest(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

const bundle = {
  async deriveOutputs({ node }) {
    return { itinerary: node?.params?.itinerary ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Itinerary builder"));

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

    const list = el("div");
    list.style.display = "grid";
    list.style.gap = "6px";
    card.appendChild(list);

    const status = el("div", "ui-row");
    status.appendChild(el("span", "ui-row-title", "Persist itinerary"));
    const statusMeta = el("span", "ui-row-meta", "pending");
    status.appendChild(statusMeta);
    card.appendChild(status);

    return {
      async update({ node, inputs, ctx }) {
        const req = findEffectRequest(node, "Store.Write");
        const outcome = req?.effectId ? ctx?.outcomesByEffectId?.get?.(req.effectId) : null;
        const itinerary = node?.params?.itinerary ?? null;
        const options = Array.isArray(inputs?.options) ? inputs.options : [];
        const legs = Array.isArray(itinerary?.legs) ? itinerary.legs : [];

        title.textContent = "Itinerary plan";
        subtitle.textContent = legs.length
          ? `${legs.length} legs planned`
          : `${options.length || 0} options available`;

        clearEl(list);
        if (legs.length) {
          for (const leg of legs) {
            const row = el("div", "ui-row");
            row.appendChild(el("span", "ui-row-title", `${leg?.kind || "leg"}: ${leg?.from || "?"} -> ${leg?.to || "?"}`));
            row.appendChild(el("span", "ui-row-meta", leg?.dateIso || ""));
            list.appendChild(row);
          }
        } else {
          list.appendChild(el("div", "ui-row-meta", "no itinerary legs yet"));
        }

        statusMeta.textContent = outcome ? "save: ok" : "save: pending";
      }
    };
  }
};

export default withChoreography(bundle);
