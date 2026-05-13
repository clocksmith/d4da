import { withChoreography } from "../_shared/choreography.js";
import {
  anyEffectFailed,
  countResolvedEffects,
  mountFlagshipPanel,
  summarizeEffectTypes,
  summarizeValue
} from "../_shared/flagship-panel.js";

function briefingRows(plan) {
  if (!plan || typeof plan !== "object") return [];
  const rows = [];
  if (plan.title) rows.push({ label: "title", value: String(plan.title) });
  if (plan.summary) rows.push({ label: "summary", value: String(plan.summary) });
  if (Array.isArray(plan.sections)) {
    for (const section of plan.sections.slice(0, 5)) {
      rows.push({
        label: String(section?.title || section?.label || "section"),
        value: String(section?.summary || section?.text || "")
      });
    }
  }
  if (Array.isArray(plan.actions)) rows.push({ label: "actions", value: String(plan.actions.length) });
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
      family: "briefing",
      title: "Daily Briefing",
      emptyText: "No briefing plan yet"
    });

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const plan = outputs?.plan ?? null;
        const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
        const status = statusFor({ plan, reqs, ctx });
        panel.update({
          title: plan ? "Daily briefing ready" : "Daily Briefing",
          subtitle: reqs.length ? `effects ${resolved}/${reqs.length}` : "agenda, digest, and actions",
          status,
          metrics: [
            { label: "briefing", value: summarizeValue(plan) },
            { label: "effects", value: summarizeEffectTypes(reqs) },
            { label: "resolved", value: `${resolved}/${reqs.length}` }
          ],
          items: briefingRows(plan),
          emptyMessage: status === "loading" ? "Briefing composition is waiting on upstream context." : "No sections composed yet.",
          debug: { inputs, outputs, effectRequests: reqs }
        });
      }
    };
  }
};

export default withChoreography(bundle);
