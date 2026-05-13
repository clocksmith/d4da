import { withChoreography } from "../_shared/choreography.js";
import {
  anyEffectFailed,
  countResolvedEffects,
  mountFlagshipPanel,
  summarizeEffectTypes,
  summarizeValue
} from "../_shared/flagship-panel.js";

function captionRows(plan) {
  if (!plan || typeof plan !== "object") return [];
  const rows = [];
  const captionText = String(plan.caption || plan.title || plan.summary || "");
  if (captionText) rows.push({ label: "caption", value: captionText });
  if (Array.isArray(plan.segments)) {
    for (const seg of plan.segments.slice(0, 4)) {
      rows.push({
        label: String(seg?.speaker || seg?.start || "segment"),
        value: String(seg?.text || seg?.caption || "")
      });
    }
  }
  if (Array.isArray(plan.actions)) {
    rows.push({ label: "actions", value: String(plan.actions.length) });
  }
  return rows;
}

function statusFor({ plan, reqs, ctx }) {
  if (anyEffectFailed(reqs, ctx?.outcomesByEffectId)) return "error";
  const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
  if (plan) return "success";
  if (reqs.length > 0 && resolved < reqs.length) return "loading";
  return "empty";
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      plan: node?.params?.plan ?? inputs?.plan ?? null
    };
  },

  async mount({ root }) {
    const panel = mountFlagshipPanel(root, {
      family: "captions",
      title: "Captions",
      emptyText: "No caption plan yet"
    });

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const plan = outputs?.plan ?? null;
        const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
        const status = statusFor({ plan, reqs, ctx });
        const rows = captionRows(plan);
        panel.update({
          title: plan ? "Captions ready" : "Captions",
          subtitle: reqs.length ? `effects ${resolved}/${reqs.length}` : "local caption composition",
          status,
          metrics: [
            { label: "plan", value: summarizeValue(plan) },
            { label: "effects", value: summarizeEffectTypes(reqs) },
            { label: "resolved", value: `${resolved}/${reqs.length}` }
          ],
          items: rows,
          emptyMessage: status === "loading" ? "Caption composition is waiting on upstream media." : "No caption segments yet.",
          debug: { inputs, outputs, effectRequests: reqs }
        });
      }
    };
  }
};

export default withChoreography(bundle);
