// Helpers for surfacing browser-sensor effect outcomes in Layer 3 bundles.
// Centralizes the formatted text that `lifecycle.status-pill` displays so all
// sensor-claiming bundles surface consistent, test-stable strings.

export function findSensorEffect(node, type) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.find((r) => r?.type === type) || null;
}

function unwrapOutcome(raw) {
  if (!raw) return null;
  return raw.outcome != null ? raw.outcome : raw;
}

export function describeSensorOutcome(effectType, rawOutcome) {
  const o = unwrapOutcome(rawOutcome);
  if (effectType === "Capture.Photo") {
    if (!rawOutcome) return { state: "pending", text: "ready to capture" };
    if (o?.ok === false) return { state: "err", text: "capture failed" };
    const bytes = Number(o?.bytes);
    return Number.isFinite(bytes) && bytes > 0
      ? { state: "ok", text: "captured " + (bytes / 1_048_576).toFixed(1) + " MB image" }
      : { state: "ok", text: "image captured" };
  }
  if (effectType === "Capture.Audio") {
    if (!rawOutcome) return { state: "pending", text: "ready to record" };
    if (o?.ok === false) return { state: "err", text: "capture failed" };
    const dur = Number(o?.durationMs);
    return Number.isFinite(dur) && dur > 0
      ? { state: "ok", text: "audio recorded " + (dur / 1000).toFixed(1) + "s" }
      : { state: "ok", text: "audio recorded" };
  }
  if (effectType === "File.Pick") {
    if (!rawOutcome) return { state: "pending", text: "ready to pick files" };
    if (o?.ok === false) return { state: "err", text: "file pick failed" };
    const count = Number(o?.count) || (Array.isArray(o?.files) ? o.files.length : 0);
    return { state: "ok", text: "files: " + count };
  }
  if (effectType === "Location.Now") {
    if (!rawOutcome) return { state: "pending", text: "ready to locate" };
    if (o?.ok === false) return { state: "err", text: "location failed" };
    const lat = Number(o?.latitude);
    const lon = Number(o?.longitude);
    return Number.isFinite(lat) && Number.isFinite(lon)
      ? { state: "ok", text: "near " + lat.toFixed(2) + "," + lon.toFixed(2) }
      : { state: "ok", text: "location captured" };
  }
  return null;
}

const SENSOR_TYPES = ["Capture.Photo", "Capture.Audio", "File.Pick", "Location.Now"];

export function describeAllSensorOutcomes(node, ctx) {
  const out = [];
  for (const type of SENSOR_TYPES) {
    const eff = findSensorEffect(node, type);
    if (!eff) continue;
    const raw = eff.effectId ? ctx?.outcomesByEffectId?.get?.(eff.effectId) : null;
    const desc = describeSensorOutcome(type, raw);
    if (desc) out.push({ type, effectId: eff.effectId, ...desc });
  }
  return out;
}

// Action-id format for click-to-retrigger. Composing here keeps the string
// stable across the panel and any bundle that wires its own pill (e.g.
// billsplit's syncSensorPills) and keeps the InteractionBus event name
// derivable from the sensor type alone.
export function retriggerActionIdFor(sensorType) {
  return "sensor.retrigger." + String(sensorType || "");
}

// Wires a span (or any element) to fire a bubbling CustomEvent
// "dream:sensor-retrigger" on click, with detail = { type, effectId, actionId }.
// Sets dataset.actionId so external delegation (InteractionBus, app-level
// listener) can route without the helper knowing the destination. Idempotent —
// re-attaching to the same element replaces any prior listener.
export function attachClickRetrigger(el, sensorType, effectId) {
  const actionId = retriggerActionIdFor(sensorType);
  el.dataset.actionId = actionId;
  el.style.cursor = "pointer";
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  if (el.__sensorRetriggerHandler) {
    el.removeEventListener("click", el.__sensorRetriggerHandler);
  }
  const handler = () => {
    const Ev = el.ownerDocument?.defaultView?.CustomEvent
      || (typeof CustomEvent === "function" ? CustomEvent : null);
    if (!Ev) return;
    el.dispatchEvent(new Ev("dream:sensor-retrigger", {
      bubbles: true,
      detail: { type: sensorType, effectId: effectId || null, actionId }
    }));
  };
  el.__sensorRetriggerHandler = handler;
  el.addEventListener("click", handler);
}

// Lightweight sensor panel for bundles that don't compose the lifecycle.status-pill
// primitive themselves (older shim-style bundles). Renders one inline span per
// sensor outcome with the canonical text from describeSensorOutcome. Each pill
// is clickable: a click dispatches a bubbling CustomEvent("dream:sensor-retrigger")
// with detail = { type, effectId, actionId }, and the pill carries
// dataset.actionId = "sensor.retrigger.<SensorType>" so an InteractionBus or
// app-level listener can route the retrigger.
export function attachSensorPanel(doc, parent) {
  const div = doc.createElement("div");
  div.dataset.sensorPanel = "true";
  div.style.display = "flex";
  div.style.flexWrap = "wrap";
  div.style.gap = "8px";
  div.style.marginTop = "6px";
  div.style.fontSize = "12px";
  parent.appendChild(div);
  return {
    update(node, ctx) {
      const descs = describeAllSensorOutcomes(node, ctx);
      while (div.firstChild) div.removeChild(div.firstChild);
      for (const d of descs) {
        const span = doc.createElement("span");
        span.dataset.sensorState = d.state;
        span.dataset.sensorType = d.type;
        span.textContent = d.text;
        attachClickRetrigger(span, d.type, d.effectId);
        div.appendChild(span);
      }
    },
    destroy() { div.remove(); }
  };
}
