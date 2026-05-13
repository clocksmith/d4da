import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import gauge from "../../primitives/data.gauge.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asPlan(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function planEntries(plan) {
  if (!plan) return [];
  const out = [];
  if (plan.bestWindow) out.push({ label: "best window", value: String(plan.bestWindow) });
  else if (plan.window) out.push({ label: "window", value: String(plan.window) });
  if (plan.startsAt) out.push({ label: "starts", value: String(plan.startsAt) });
  if (plan.endsAt) out.push({ label: "ends", value: String(plan.endsAt) });
  if (plan.location) out.push({ label: "location", value: String(plan.location) });
  if (plan.activity) out.push({ label: "activity", value: String(plan.activity) });
  if (plan.summary) out.push({ label: "summary", value: String(plan.summary) });
  if (plan.advisory) out.push({ label: "advisory", value: String(plan.advisory), tone: "warning" });
  return out.slice(0, 6);
}

function planSuitability(plan) {
  const n = Number(plan?.suitability ?? plan?.score);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : null;
}

function readPlanStatus(node, ctx, plan) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!plan && !computeReq) return { state: "neutral", text: "awaiting ranked windows" };
  if (computeReq) {
    const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
    if (!out) return { state: "pending", text: "composing plan" };
    if (out?.ok === false) return { state: "err", text: "compose failed" };
  }
  return plan ? { state: "ok", text: "plan ready" } : { state: "warn", text: "plan empty" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "planner.compose";
  panel.style.display = "flex";
  panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px";
  panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px";
  panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      plan: node?.params?.plan ?? inputs?.plan ?? null
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Plan" });

    const fieldsSlot = doc.createElement("div");
    panel.appendChild(fieldsSlot);
    const fieldsHandle = keyValueList.mount(fieldsSlot, {
      entries: [],
      emptyMessage: "no plan composed yet"
    });

    const gaugeSlot = doc.createElement("div");
    panel.appendChild(gaugeSlot);
    const gaugeHandle = gauge.mount(gaugeSlot, {
      value: 0, min: 0, max: 1, label: "suitability"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "composing plan" });

    return {
      async update({ node, outputs, ctx }) {
        const plan = asPlan(outputs?.plan);
        const entries = planEntries(plan);
        const suit = planSuitability(plan);

        titleHandle.update({
          level: 3,
          text: plan ? "Plan (" + entries.length + " fields)" : "Plan"
        });
        fieldsHandle.update({
          entries,
          emptyMessage: plan ? "plan has no recognized fields" : "no plan composed yet"
        });
        gaugeHandle.update({
          value: suit == null ? 0 : suit,
          min: 0, max: 1,
          label: suit == null ? "no suitability" : "suitability",
          tone: suit == null ? "neutral" : (suit >= 0.66 ? "up" : (suit >= 0.33 ? "highlight" : "down"))
        });
        statusHandle.update(readPlanStatus(node, ctx, plan));
      }
    };
  }
};

export default withChoreography(bundle);
