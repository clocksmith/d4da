import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

const bundle = {
  async deriveOutputs({ node }) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    return { responses: reqs.map((r) => ({ effectId: r.effectId, url: r?.args?.url || "" })) };
  },

  async mount({ root }) {
    const list = el("div", "ui-list", "");
    root.appendChild(list);

    return {
      async update({ node, ctx }) {
        list.innerHTML = "";
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        for (const r of reqs) {
          const row = el("div", "ui-row", "");
          const url = String(r?.args?.url || "");
          const outcome = ctx?.outcomesByEffectId?.get?.(r.effectId);
          row.appendChild(el("div", "ui-row-title", url.split("/").slice(-2).join("/")));
          row.appendChild(el("div", "ui-row-meta", `${outcome?.ok ? "ok" : "—"} ${outcome?.status || ""}`.trim()));
          list.appendChild(row);
        }
      }
    };
  }
};

export default withChoreography(bundle);
