import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import avatarStack from "../../primitives/social.avatar-stack.js";
import whenCaption from "../../primitives/time.when-caption.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { attachSensorPanel } from "../../../../core/util/sensor-outcomes.js";

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.invitees)) return value.invitees;
    if (Array.isArray(value.guests)) return value.guests;
  }
  return [];
}

function pickEvent(items) {
  for (const item of items) {
    if (item && typeof item === "object" && (item.title || item.eventId || item.whenIso || item.when)) {
      return item;
    }
  }
  return items[0] && typeof items[0] === "object" ? items[0] : null;
}

function gatherInvitees(items, event) {
  if (event && Array.isArray(event.invitees)) return event.invitees;
  if (event && Array.isArray(event.guests)) return event.guests;
  return items
    .filter((it) => it && typeof it === "object" && (it.name || it.guest || it.invitee))
    .map((it) => ({ name: String(it.name || it.guest || it.invitee || "guest") }));
}

function eventMeta(event) {
  if (!event || typeof event !== "object") return [];
  const out = [];
  if (event.title) out.push({ label: "event", value: String(event.title) });
  if (event.host) out.push({ label: "host", value: String(event.host) });
  if (event.location) out.push({ label: "where", value: String(event.location) });
  if (event.rsvpBy) out.push({ label: "rsvp by", value: String(event.rsvpBy) });
  if (event.capacity != null) out.push({ label: "capacity", value: String(event.capacity) });
  return out.slice(0, 6);
}

function readSourceStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const readReq = reqs.find((r) => r?.type === "Store.Read" || r?.type === "Net.Fetch") || null;
  if (!readReq) return { state: "neutral", text: "no source request" };
  const out = readReq?.effectId ? ctx?.outcomesByEffectId?.get?.(readReq.effectId) : null;
  if (!out) return { state: "pending", text: "fetching invite" };
  if (out?.ok === false) return { state: "err", text: "source error" };
  return { state: "ok", text: "invite loaded" };
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "source.collect";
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
  async deriveOutputs({ node, inputs }) {
    return {
      items: node?.params?.items ?? inputs?.items ?? null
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
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Invite" });

    const stackSlot = doc.createElement("div");
    header.appendChild(stackSlot);
    const stackHandle = avatarStack.mount(stackSlot, { people: [], max: 5, size: 26 });

    const whenSlot = doc.createElement("div");
    panel.appendChild(whenSlot);
    const whenHandle = whenCaption.mount(whenSlot, { iso: "", mode: "auto" });

    const metaSlot = doc.createElement("div");
    panel.appendChild(metaSlot);
    const metaHandle = keyValueList.mount(metaSlot, { entries: [], emptyMessage: "waiting for invite" });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "fetching invite" });

    const sensorPanel = attachSensorPanel(doc, panel);

    return {
      async update({ node, outputs, ctx }) {
        const items = asArray(outputs?.items);
        const event = pickEvent(items);
        const invitees = gatherInvitees(items, event);
        const whenIso = event?.whenIso || event?.when || event?.startsAt || "";
        const nowIso = node?.params?.nowIso;

        titleHandle.update({
          level: 3,
          text: event?.title ? "Invite — " + String(event.title) : (items.length ? "Invite (" + items.length + " items)" : "Invite")
        });
        stackHandle.update({ people: invitees, max: 5, size: 26 });
        whenHandle.update({ iso: whenIso, nowIso, mode: "auto" });
        metaHandle.update({ entries: eventMeta(event), emptyMessage: "no event metadata yet" });
        statusHandle.update(readSourceStatus(node, ctx));
        sensorPanel.update(node, ctx);
      }
    };
  }
};

export default withChoreography(bundle);
