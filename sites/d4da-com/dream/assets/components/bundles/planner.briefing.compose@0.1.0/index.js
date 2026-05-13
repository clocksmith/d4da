import { withChoreography } from "../_shared/choreography.js";
import {
  anyEffectFailed,
  countResolvedEffects,
  mountFlagshipPanel,
  summarizeEffectTypes,
  summarizeValue
} from "../_shared/flagship-panel.js";

function rowsForBriefing(briefing) {
  if (!briefing || typeof briefing !== "object") return [];
  const rows = [];
  if (briefing.summary) rows.push({ label: "summary", value: String(briefing.summary) });
  if (Array.isArray(briefing.events)) rows.push({ label: "events", value: String(briefing.events.length) });
  if (Array.isArray(briefing.actions)) rows.push({ label: "actions", value: String(briefing.actions.length) });
  if (Array.isArray(briefing.digest)) rows.push({ label: "digest", value: String(briefing.digest.length) });
  if (Array.isArray(briefing.sections)) {
    for (const section of briefing.sections.slice(0, 4)) {
      rows.push({
        label: String(section?.title || section?.label || "section"),
        value: String(section?.summary || section?.text || "")
      });
    }
  }
  return rows;
}

function statusFor({ briefing, reqs, ctx }) {
  if (anyEffectFailed(reqs, ctx?.outcomesByEffectId)) return "error";
  const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
  if (briefing) return "success";
  if (reqs.length > 0 && resolved < reqs.length) return "loading";
  return "empty";
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    const briefing = node?.params?.briefing ?? inputs?.briefing ?? null;
    return { briefing };
  },

  async mount({ root }) {
    const panel = mountFlagshipPanel(root, {
      family: "briefing",
      title: "Briefing",
      emptyText: "No briefing composed yet"
    });

    return {
      async update({ node, inputs, outputs, ctx }) {
        const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
        const briefing = outputs?.briefing ?? null;
        const resolved = countResolvedEffects(reqs, ctx?.outcomesByEffectId);
        const status = statusFor({ briefing, reqs, ctx });
        panel.update({
          title: briefing ? "Briefing ready" : "Briefing",
          subtitle: reqs.length ? `effects ${resolved}/${reqs.length}` : "events, actions, and digest",
          status,
          metrics: [
            { label: "briefing", value: summarizeValue(briefing) },
            { label: "effects", value: summarizeEffectTypes(reqs) },
            { label: "resolved", value: `${resolved}/${reqs.length}` }
          ],
          items: rowsForBriefing(briefing),
          emptyMessage: status === "loading" ? "Briefing composition is waiting on upstream context." : "No briefing rows yet.",
          debug: { inputs, outputs, effectRequests: reqs }
        });
      }
    };
  }
};

export default withChoreography(bundle);
