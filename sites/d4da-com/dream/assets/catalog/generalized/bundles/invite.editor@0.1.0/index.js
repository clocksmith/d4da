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
  async deriveOutputs({ node }) {
    return { design: node?.params?.design ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Invite editor"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    return {
      async update({ node, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const save = reqs.find((r) => r?.type === "Store.Write");
        const patch = reqs.find((r) => r?.type === "UI.Patch");
        pre.textContent = pretty({
          design: node?.params?.design ?? null,
          outcomes: {
            [save?.effectId || "e_draft_save"]: save?.effectId ? ctx?.outcomesByEffectId?.get?.(save.effectId) : null,
            [patch?.effectId || "e_preview_patch"]: patch?.effectId ? ctx?.outcomesByEffectId?.get?.(patch.effectId) : null
          }
        });
      }
    };
  }
};

export default withChoreography(bundle);
