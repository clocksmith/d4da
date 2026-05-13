import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import venueCard from "../../primitives/place.venue-card.js";
import etaPill from "../../primitives/time.eta-pill.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";

function asPlan(value) {
  if (!value || typeof value !== "object") return null;
  return value;
}

function planVenue(plan) {
  const v = plan?.destination || plan?.venue;
  if (v && typeof v === "object") {
    return {
      name: String(v.name || plan?.to || "Destination"),
      category: v.category ? String(v.category) : (plan?.mode ? String(plan.mode) : ""),
      address: v.address ? String(v.address) : "",
      distanceMeters: Number(v.distanceMeters ?? plan?.distanceMeters),
      etaMin: Number(v.etaMin ?? plan?.tripMinutes)
    };
  }
  if (plan?.to) {
    return {
      name: String(plan.to),
      category: plan?.mode ? String(plan.mode) : "",
      address: "",
      distanceMeters: Number(plan?.distanceMeters),
      etaMin: Number(plan?.tripMinutes)
    };
  }
  return { name: "Destination", category: "", address: "" };
}

function planParams(plan) {
  if (!plan || typeof plan !== "object") return [];
  const out = [];
  if (plan.routeId) out.push({ label: "route", value: String(plan.routeId) });
  if (plan.mode) out.push({ label: "mode", value: String(plan.mode) });
  if (plan.from) out.push({ label: "from", value: String(plan.from) });
  if (plan.to) out.push({ label: "to", value: String(plan.to) });
  if (plan.tripMinutes != null) out.push({ label: "trip", value: String(plan.tripMinutes) + " min" });
  if (plan.transfers != null) out.push({ label: "transfers", value: String(plan.transfers) });
  if (plan.fare != null) out.push({ label: "fare", value: String(plan.fare) });
  if (plan.departIso) out.push({ label: "depart", value: String(plan.departIso) });
  return out.slice(0, 8);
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
  row.style.gap = tokens.space[5] + "px";
  return row;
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

    const titleSlot = doc.createElement("div");
    panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Plan" });

    const venueSlot = doc.createElement("div");
    panel.appendChild(venueSlot);
    const venueHandle = venueCard.mount(venueSlot, { name: "Destination" });

    const etaRow = makeRow(doc, "flex-start");
    panel.appendChild(etaRow);
    const etaSlot = doc.createElement("div");
    etaRow.appendChild(etaSlot);
    const etaHandle = etaPill.mount(etaSlot, { label: "arrive" });

    const listSlot = doc.createElement("div");
    panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, {
      entries: [],
      emptyMessage: "no plan parameters yet"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "composing plan" });

    return {
      async update({ node, outputs, ctx }) {
        const plan = asPlan(outputs?.plan);
        const venue = planVenue(plan || {});
        const params = planParams(plan || {});
        const arrival = plan?.arriveIso || plan?.etaIso || null;

        titleHandle.update({
          level: 3,
          text: plan ? "Plan (" + params.length + " params)" : "Plan"
        });
        venueHandle.update(venue);
        etaHandle.update({
          etaIso: arrival || undefined,
          minutesAway: arrival ? undefined : Number(plan?.tripMinutes),
          label: "arrive",
          tone: arrival || Number.isFinite(Number(plan?.tripMinutes)) ? "default" : "muted"
        });
        listHandle.update({
          entries: params,
          emptyMessage: plan ? "plan has no recognized fields" : "no plan parameters yet"
        });
        statusHandle.update(readPlanStatus(node, ctx, plan));
      }
    };
  }
};

export default withChoreography(bundle);
