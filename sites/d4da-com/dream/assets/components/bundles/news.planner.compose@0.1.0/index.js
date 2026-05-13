import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import bullets from "../../primitives/data.bullets.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asPlan(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function digestBullets(plan) {
  if (!plan) return [];
  const raw = Array.isArray(plan.digest) ? plan.digest
    : Array.isArray(plan.bullets) ? plan.bullets
    : Array.isArray(plan.entries) ? plan.entries
    : Array.isArray(plan.items) ? plan.items
    : [];
  const out = [];
  for (const r of raw) {
    if (r == null) continue;
    if (typeof r === "string") { out.push({ text: r, kind: "insight" }); continue; }
    if (typeof r !== "object") continue;
    const text = String(r.text ?? r.title ?? r.headline ?? r.label ?? "").trim();
    if (!text) continue;
    const hint = r.source ? String(r.source) : (r.hint != null ? String(r.hint) : "");
    out.push({ text, kind: r.kind || "insight", hint });
  }
  return out.slice(0, 8);
}

function deliveryEntries(plan) {
  if (!plan) return [];
  const out = [];
  if (plan.id) out.push({ label: "plan id", value: String(plan.id) });
  if (plan.channel) out.push({ label: "channel", value: String(plan.channel) });
  if (plan.cadence) out.push({ label: "cadence", value: String(plan.cadence) });
  if (plan.deliverAt) out.push({ label: "deliver at", value: String(plan.deliverAt) });
  if (plan.recipient) out.push({ label: "recipient", value: String(plan.recipient) });
  if (plan.itemCount != null) out.push({ label: "items", value: String(plan.itemCount) });
  if (plan.tone) out.push({ label: "tone", value: String(plan.tone) });
  return out.slice(0, 6);
}

function readPlanStatus(node, ctx, hasPlan) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!hasPlan && !computeReq) return { state: "neutral", text: "awaiting ranked feed" };
  if (computeReq) {
    const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
    if (!out) return { state: "pending", text: "composing digest plan" };
    if (out?.ok === false) return { state: "err", text: "compose failed" };
  }
  return hasPlan ? { state: "ok", text: "digest plan ready" } : { state: "warn", text: "plan empty" };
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

    const digestSlot = doc.createElement("div");
    panel.appendChild(digestSlot);
    const digestHandle = bullets.mount(digestSlot, {
      items: [],
      emptyMessage: "no digest items"
    });

    const deliverySlot = doc.createElement("div");
    panel.appendChild(deliverySlot);
    const deliveryHandle = keyValueList.mount(deliverySlot, {
      entries: [],
      emptyMessage: "no delivery params"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "composing digest plan" });

    return {
      async update({ node, outputs, ctx }) {
        const plan = asPlan(outputs?.plan);
        const items = digestBullets(plan);
        const params = deliveryEntries(plan);

        titleHandle.update({
          level: 3,
          text: plan ? "Plan (" + items.length + " items)" : "Plan"
        });
        digestHandle.update({
          items,
          emptyMessage: plan ? "plan has no digest items" : "no digest plan yet"
        });
        deliveryHandle.update({
          entries: params,
          emptyMessage: plan ? "plan has no delivery params" : "no delivery params"
        });
        statusHandle.update(readPlanStatus(node, ctx, !!plan));
      }
    };
  }
};

export default withChoreography(bundle);
