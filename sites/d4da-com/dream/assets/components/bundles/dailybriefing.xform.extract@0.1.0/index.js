import { withChoreography } from "../_shared/choreography.js";
import {
  anyEffectFailed,
  countResolvedEffects,
  mountFlagshipPanel,
  rowsFromValue,
  summarizeEffectTypes,
  summarizeValue
} from "../_shared/flagship-panel.js";

function markdownSummary(reqs, outcomesByEffectId) {
  for (const req of reqs) {
    if (req?.type !== "Compute.Run") continue;
    if (String(req?.args?.opId || "") !== "markdown.parse.v0") continue;
    const out = outcomesByEffectId?.get?.(req.effectId);
    if (!out) return "markdown parse pending";
    const value = out?.outcome ?? out?.value ?? out;
    if (!value || value.ok === false) return "markdown parse failed";
    const headings = Array.isArray(value.headings) ? value.headings.length : 0;
    return `parsed ${headings} headings`;
  }
  return "";
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      signals: node?.params?.signals ?? inputs?.signals ?? null
    };
  },

  async mount({ root }) {
    const panel = mountFlagshipPanel(root, {
      family: "briefing",
      role: "xform.extract",
      title: "Briefing Extract",
      emptyText: "No briefing signals extracted yet"
    });

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const signals = outputs?.signals ?? null;
        const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
        const failed = anyEffectFailed(reqs, ctx?.outcomesByEffectId);
        const status = failed ? "error" : (signals ? "success" : (reqs.length > 0 && resolved < reqs.length ? "loading" : "empty"));
        const parseText = markdownSummary(reqs, ctx?.outcomesByEffectId);
        panel.update({
          title: signals ? "Briefing extract ready" : "Briefing Extract",
          subtitle: parseText || (reqs.length ? `effects ${resolved}/${reqs.length}` : "agenda and digest signals"),
          status,
          metrics: [
            { label: "signals", value: summarizeValue(signals) },
            { label: "effects", value: summarizeEffectTypes(reqs) },
            { label: "resolved", value: `${resolved}/${reqs.length}` }
          ],
          items: rowsFromValue(signals),
          emptyMessage: status === "loading" ? "Briefing extract is waiting on upstream documents." : "No signals yet.",
          debug: { inputs, outputs, effectRequests: reqs }
        });
      }
    };
  }
};

export default withChoreography(bundle);
