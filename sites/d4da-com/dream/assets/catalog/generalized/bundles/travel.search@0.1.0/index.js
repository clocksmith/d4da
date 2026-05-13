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

// Phase 1A: surface "reranked N candidates" once a text.rerank.v0
// outcome arrives. The bundle reads `outcomesByEffectId` for any
// Compute.Run request whose opId is text.rerank.v0.
function summarizeRerankStatus(reqs, outcomesByEffectId) {
  for (const req of reqs) {
    if (req?.type !== "Compute.Run") continue;
    if (String(req?.args?.opId || "") !== "text.rerank.v0") continue;
    const out = outcomesByEffectId?.get?.(req.effectId);
    if (!out) return "reranking pending";
    const value = out?.outcome ?? out?.value ?? out;
    if (!value || value.ok === false) return "rerank failed";
    const ranked = Array.isArray(value.ranked) ? value.ranked : [];
    return `reranked ${ranked.length} candidates`;
  }
  return "";
}

const bundle = {
  async deriveOutputs({ node }) {
    return { options: node?.params?.query ?? null };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Search travel options"));
    const status = el("div");
    status.style.fontFamily = "var(--font-b)";
    status.style.fontSize = "12px";
    status.style.opacity = "0.82";
    root.appendChild(status);
    const pre = el("pre", "mono", "\u2014");
    root.appendChild(pre);
    return {
      async update({ node, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const rerankStatus = summarizeRerankStatus(reqs, ctx?.outcomesByEffectId);
        status.textContent = rerankStatus || "awaiting search";
        const outs = reqs.map((r) => ({
          effectId: r.effectId,
          url: r?.args?.url || null,
          outcome: ctx?.outcomesByEffectId?.get?.(r.effectId) ?? null
        }));
        pre.textContent = pretty({ query: node?.params?.query ?? null, fetches: outs });
      }
    };
  }
};

export default withChoreography(bundle);
