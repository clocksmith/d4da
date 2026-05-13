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
    return { digest: node?.params?.digest ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Rank + persist digest"));
    const pre = el("pre", "mono", "—");
    root.appendChild(pre);
    return {
      async update({ node, inputs, ctx }) {
        const saveReq = Array.isArray(node?.params?.effectRequests)
          ? node.params.effectRequests.find((r) => r?.type === "Store.Write")
          : null;
        const saveOutcome = saveReq?.effectId ? ctx?.outcomesByEffectId?.get?.(saveReq.effectId) : null;
        pre.textContent = pretty({
          inputs,
          digest: node?.params?.digest ?? null,
          outcomes: { [saveReq?.effectId || "e_digest_save"]: saveOutcome }
        });
      }
    };
  }
};

export default withChoreography(bundle);
