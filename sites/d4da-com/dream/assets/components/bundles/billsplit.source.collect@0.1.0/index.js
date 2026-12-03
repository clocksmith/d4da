import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import avatarStack from "../../primitives/social.avatar-stack.js";
import chargeList from "../../primitives/commerce.charge-list.js";
import statusPill from "../../primitives/lifecycle.status-pill.js";
import { attachClickRetrigger, describeAllSensorOutcomes } from "../../../../core/util/sensor-outcomes.js";

function syncSensorPills(doc, container, handles, descs) {
  while (handles.length > descs.length) {
    const h = handles.pop();
    try { h.handle.destroy(); } catch (_) { /* noop */ }
    try { h.slot.remove(); } catch (_) { /* noop */ }
  }
  for (let i = 0; i < descs.length; i++) {
    const d = descs[i];
    if (handles[i]) {
      handles[i].handle.update({ state: d.state, text: d.text });
      handles[i].slot.dataset.sensorType = d.type;
      handles[i].slot.dataset.sensorState = d.state;
      attachClickRetrigger(handles[i].slot, d.type, d.effectId);
    } else {
      const slot = doc.createElement("span");
      slot.dataset.sensorType = d.type;
      slot.dataset.sensorState = d.state;
      container.appendChild(slot);
      const handle = statusPill.mount(slot, { state: d.state, text: d.text });
      attachClickRetrigger(slot, d.type, d.effectId);
      handles.push({ slot, handle });
    }
  }
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.items)) return value.items;
    if (Array.isArray(value.rows)) return value.rows;
  }
  return [];
}

function normalizeItem(raw, fallbackCurrency) {
  const label = String(raw?.label ?? raw?.title ?? raw?.name ?? raw?.merchant ?? raw?.id ?? "item");
  const amount = Number(raw?.amount ?? raw?.value ?? raw?.price ?? raw?.total);
  const payer = raw?.payer ? String(raw.payer) : (raw?.paidBy ? String(raw.paidBy) : undefined);
  const currency = raw?.currency ? String(raw.currency) : fallbackCurrency;
  return { label, amount: Number.isFinite(amount) ? amount : 0, payer, currency };
}

function distinctParticipants(items) {
  const seen = new Map();
  for (const it of items) {
    const name = it?.payer;
    if (!name || seen.has(name)) continue;
    seen.set(name, { name });
  }
  return Array.from(seen.values());
}

function readSourceStatus(node, ctx) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const readReq = reqs.find((r) => r?.type === "Store.Read" || r?.type === "Net.Fetch") || null;
  if (!readReq) return { state: "neutral", text: "no source request" };
  const out = readReq?.effectId ? ctx?.outcomesByEffectId?.get?.(readReq.effectId) : null;
  if (!out) return { state: "pending", text: "fetching source" };
  if (out?.ok === false) return { state: "err", text: "source error" };
  return { state: "ok", text: "source loaded" };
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
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Bill" });

    const stackSlot = doc.createElement("div");
    header.appendChild(stackSlot);
    const stackHandle = avatarStack.mount(stackSlot, { people: [], max: 5, size: 26 });

    const chargesSlot = doc.createElement("div");
    panel.appendChild(chargesSlot);
    const chargesHandle = chargeList.mount(chargesSlot, {
      items: [],
      currency: "USD",
      emptyMessage: "waiting for source"
    });

    const statusSlot = doc.createElement("div");
    panel.appendChild(statusSlot);
    const statusHandle = statusPill.mount(statusSlot, { state: "pending", text: "fetching source" });

    const sensorContainer = doc.createElement("div");
    sensorContainer.style.display = "flex";
    sensorContainer.style.flexWrap = "wrap";
    sensorContainer.style.gap = tokens.space[3] + "px";
    panel.appendChild(sensorContainer);
    const sensorHandles = [];

    return {
      async update({ node, outputs, ctx }) {
        const fallbackCurrency = node?.params?.currency || "USD";
        const items = asArray(outputs?.items).map((it) => normalizeItem(it, fallbackCurrency));
        const participants = distinctParticipants(items);

        titleHandle.update({
          level: 3,
          text: items.length ? "Bill (" + items.length + " items)" : "Bill"
        });
        stackHandle.update({ people: participants, max: 5, size: 26 });
        chargesHandle.update({
          items,
          currency: fallbackCurrency,
          emptyMessage: "no items collected yet"
        });
        statusHandle.update(readSourceStatus(node, ctx));
        syncSensorPills(doc, sensorContainer, sensorHandles, describeAllSensorOutcomes(node, ctx));
      }
    };
  }
};

export default withChoreography(bundle);
