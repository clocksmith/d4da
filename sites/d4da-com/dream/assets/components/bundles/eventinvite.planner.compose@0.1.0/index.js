import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import timelineStep from "../../primitives/time.timeline-step.js";
import slotGrid from "../../primitives/time.slot-grid.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import avatarStack from "../../primitives/social.avatar-stack.js";
import { readSignals, pickListLimit, moodTone, applyMoodToneCss } from "../_shared/intent-signal-helpers.js";

function asPlan(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  return null;
}

function asTimeline(plan) {
  const list = Array.isArray(plan?.timeline) ? plan.timeline
    : Array.isArray(plan?.steps) ? plan.steps
    : [];
  return list.map((step, i, arr) => ({
    title: String(step?.title ?? step?.label ?? "step"),
    timestamp: step?.whenIso || step?.timestamp || step?.iso || undefined,
    time: step?.time || undefined,
    state: ["done", "active", "pending", "skipped", "error"].includes(step?.state) ? step.state : "pending",
    note: step?.note ? String(step.note) : undefined,
    isFirst: i === 0,
    isLast: i === arr.length - 1
  }));
}

function asSlots(plan) {
  const raw = Array.isArray(plan?.slots) ? plan.slots
    : Array.isArray(plan?.alternateSlots) ? plan.alternateSlots
    : [];
  return raw.map((slot, i) => {
    const time = slot?.time || (slot?.whenIso ? new Date(slot.whenIso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—");
    const state = slot?.available === false ? "blocked" : (slot?.available === true ? "open" : (slot?.state || "open"));
    return {
      id: String(slot?.id ?? i),
      time,
      state,
      label: slot?.label ? String(slot.label) : undefined
    };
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

function asAttendees(plan, ctx) {
  const raw = Array.isArray(plan?.attendees) ? plan.attendees
    : Array.isArray(plan?.invitees) ? plan.invitees
    : [];
  const explicit = raw.map((p) => {
    if (typeof p === "string") return { name: p };
    const out = { name: String(p?.name || p?.id || "") };
    if (p?.color) out.color = p.color;
    return out;
  }).filter((p) => p.name);
  return explicit.length ? explicit : usualPeople(ctx);
}

function withUsualPeople(plan, ctx) {
  if (!plan || typeof plan !== "object") return plan;
  if ((Array.isArray(plan.attendees) && plan.attendees.length) || (Array.isArray(plan.invitees) && plan.invitees.length)) return plan;
  const attendees = usualPeople(ctx);
  return attendees.length ? { ...plan, attendees } : plan;
}

function readComposeStatus(node, ctx, hasPlan) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const computeReq = reqs.find((r) => r?.type === "Compute.Run") || null;
  if (!computeReq) {
    return hasPlan
      ? { state: "ok", text: "plan ready" }
      : { state: "neutral", text: "awaiting plan request" };
  }
  const out = computeReq?.effectId ? ctx?.outcomesByEffectId?.get?.(computeReq.effectId) : null;
  if (!out) return { state: "pending", text: "composing plan" };
  if (out?.ok === false) return { state: "err", text: "compose failed" };
  return { state: "ok", text: hasPlan ? "plan ready" : "plan ready (empty)" };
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

    const headerSlot = doc.createElement("div");
    panel.appendChild(headerSlot);
    const titleHandle = heading.mount(headerSlot, { level: 3, text: "Plan" });

    const attendeeSlot = doc.createElement("div");
    panel.appendChild(attendeeSlot);
    const attendeeHandle = avatarStack.mount(attendeeSlot, { people: [], max: 6, size: 26 });
    const attendeeNames = doc.createElement("div");
    attendeeNames.style.fontSize = "12px";
    attendeeNames.style.color = tokens.color.fgMuted;
    attendeeNames.style.marginTop = "4px";
    attendeeSlot.appendChild(attendeeNames);

    const timelineSlot = doc.createElement("ul");
    timelineSlot.style.listStyle = "none";
    timelineSlot.style.margin = "0";
    timelineSlot.style.padding = "0";
    panel.appendChild(timelineSlot);

    const slotsSlot = doc.createElement("div");
    panel.appendChild(slotsSlot);
    const slotsHandle = slotGrid.mount(slotsSlot, { slots: [], columns: 4 });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "composing plan" });

    let stepHandles = [];

    return {
      async update({ node, outputs, ctx }) {
        const plan = asPlan(withUsualPeople(outputs?.plan, ctx));
        const steps = asTimeline(plan);
        const slots = asSlots(plan);
        const attendees = asAttendees(plan, ctx);

        const signals = readSignals(node);
        const attendeeMax = pickListLimit(signals, { dense: 10, sparse: 3, compact: 4, detailed: 9, normal: 6 });
        const slotColumns = pickListLimit(signals, { dense: 6, sparse: 2, compact: 3, detailed: 5, normal: 4 });
        applyMoodToneCss(panel, moodTone(signals));

        for (const h of stepHandles) {
          try { h.destroy(); } catch (_) { /* noop */ }
        }
        stepHandles = [];
        while (timelineSlot.firstChild) timelineSlot.removeChild(timelineSlot.firstChild);

        for (const step of steps) {
          stepHandles.push(timelineStep.mount(timelineSlot, step));
        }

        slotsHandle.update({ slots, columns: slotColumns });
        attendeeHandle.update({ people: attendees, max: attendeeMax, size: 26 });
        attendeeNames.textContent = attendees.map((p) => p.name).join(", ");

        titleHandle.update({
          level: 3,
          text: plan ? "Plan (" + steps.length + " steps, " + attendees.length + " people)" : "Plan"
        });
        statusHandle.update(readComposeStatus(node, ctx, !!plan));
      }
    };
  }
};

export default withChoreography(bundle);
