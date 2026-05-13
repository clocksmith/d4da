import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function pretty(x) {
  try { return JSON.stringify(x, null, 2); } catch { return String(x); }
}

const bundle = {
  async deriveOutputs({ node, ctx }) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    const items = reqs.map((r) => {
      const outcome = r?.effectId ? ctx?.outcomesByEffectId?.get?.(r.effectId) : null;
      return { effectId: r?.effectId || null, url: r?.args?.url || null, ok: outcome?.ok ?? null, status: outcome?.status ?? null };
    });
    return { items };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Fetch multiple feeds"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    return {
      async update({ node, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const outs = reqs.map((r) => ({
          effectId: r.effectId,
          url: r?.args?.url || null,
          outcome: ctx?.outcomesByEffectId?.get?.(r.effectId) ?? null
        }));
        pre.textContent = pretty(outs);
      }
    };
  }
};

export default withChoreography(bundle);
