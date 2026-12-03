import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import avatarStack from "../../primitives/social.avatar-stack.js";
import totalsBlock from "../../primitives/commerce.totals-block.js";
import splitBar from "../../primitives/commerce.split-bar.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asPlan(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function planParticipants(plan) {
  const list = Array.isArray(plan?.participants) ? plan.participants : [];
  return list.map((p) => {
    if (typeof p === "string") return { name: p };
    const out = { name: String(p?.name || p?.id || "guest") };
    if (p?.color) out.color = p.color;
    return out;
  });
}

function usualPeople(ctx) {
  const list = Array.isArray(ctx?.personalStateSnapshot?.usual_people)
    ? ctx.personalStateSnapshot.usual_people
    : [];
  return list.map((p) => {
    const out = { name: String(p?.name || "") };
    if (p?.color) out.color = p.color;
    return out;
  }).filter((p) => p.name);
}

function withUsualPeople(plan, ctx) {
  if (!plan || typeof plan !== "object") return plan;
  if (Array.isArray(plan.participants) && plan.participants.length > 0) return plan;
  const people = usualPeople(ctx);
  if (!people.length) return plan;
  return { ...plan, participants: people };
}

function planTotals(plan) {
  const t = plan?.totals && typeof plan.totals === "object" ? plan.totals : {};
  return {
    subtotal: Number(t?.subtotal),
    tax: Number(t?.tax),
    tip: Number(t?.tip),
    total: Number(t?.total ?? t?.totalAmount ?? plan?.total ?? plan?.totalAmount ?? 0),
    currency: String(t?.currency || plan?.currency || "USD")
  };
}

function planShares(plan) {
  const list = Array.isArray(plan?.splits) ? plan.splits
    : Array.isArray(plan?.shares) ? plan.shares
    : [];
  return list.map((s) => ({
    payer: String(s?.payer || s?.name || s?.payee || s?.toName || s?.id || "?"),
    amount: Number(s?.amount ?? s?.share ?? s?.total ?? 0),
    color: s?.color
  })).filter((s) => Number.isFinite(s.amount));
}

function readPlanStatus(node, ctx, plan) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!plan && !computeReq) return { state: "neutral", text: "awaiting ranked candidates" };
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

function makeRow(doc, justify) {
  const row = doc.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.justifyContent = justify || "space-between";
  row.style.gap = tokens.space[6] + "px";
  return row;
}

const bundle = {
  async deriveOutputs({ node, inputs, ctx }) {
    const plan = withUsualPeople(node?.params?.plan ?? inputs?.plan ?? null, ctx);
    return {
      plan
    };
  },

  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);

    const header = makeRow(doc, "space-between");
    panel.appendChild(header);

    const titleSlot = doc.createElement("div");
    header.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Plan" });

    const stackSlot = doc.createElement("div");
    header.appendChild(stackSlot);
    const stackHandle = avatarStack.mount(stackSlot, { people: [], max: 5, size: 26 });

    const totalsSlot = doc.createElement("div");
    panel.appendChild(totalsSlot);
    const totalsHandle = totalsBlock.mount(totalsSlot, { total: 0, currency: "USD" });

    const splitSlot = doc.createElement("div");
    panel.appendChild(splitSlot);
    const splitHandle = splitBar.mount(splitSlot, { shares: [], currency: "USD" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "composing plan" });

    return {
      async update({ node, outputs, ctx }) {
        const plan = asPlan(withUsualPeople(outputs?.plan, ctx));
        const totals = planTotals(plan || {});
        const participants = planParticipants(plan || {});
        const shares = planShares(plan || {});
        // Density signal biases avatar-stack max so a "dense" intent
        // shows more participant faces and "sparse" shows fewer.
        const signals = readSignals(node);
        const stackMax = pickListLimit(signals, { dense: 8, sparse: 3, compact: 4, detailed: 8, normal: 5 });
        stackHandle.update?.({ people: participants, max: stackMax, size: 26 });

        titleHandle.update({
          level: 3,
          text: plan ? "Plan (" + participants.length + " participants)" : "Plan"
        });
        stackHandle.update({ people: participants, max: 5, size: 26 });
        totalsHandle.update(totals);
        splitHandle.update({ shares, currency: totals.currency });
        statusHandle.update(readPlanStatus(node, ctx, plan));
      }
    };
  }
};

export default withChoreography(bundle);
