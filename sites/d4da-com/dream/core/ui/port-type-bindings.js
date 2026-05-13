// Maps a port type string (e.g. "billsplit.items.v0") to the primitiveId most
// appropriate for rendering values of that type. Resolution order:
// 1. exact-type override (full type string)
// 2. suffix family ("*.items.v0", "*.signals.v0", ...)
// 3. category fallback (none -> null; bundles must opt in explicitly).
//
// The mapping is data; keep behaviour out of this module beyond lookup.

const exactTypeBindings = Object.freeze({
  "billsplit.items.v0": "commerce.charge-list",
  "billsplit.signals.v0": "data.key-value-list",
  "billsplit.ranked.v0": "data.key-value-list",
  "billsplit.plan.v0": "data.key-value-list",
  "billsplit.artifact.v0": "data.key-value-list",
  "billsplit.state.v0": "lifecycle.status-pill"
});

const suffixBindings = Object.freeze({
  "items.v0": "data.table",
  "signals.v0": "data.table",
  "ranked.v0": "data.key-value-list",
  "plan.v0": "data.key-value-list",
  "artifact.v0": "data.key-value-list",
  "state.v0": "lifecycle.status-pill",
  "constraints.v0": "data.key-value-list",
  "text.v0": "text.body",
  "money.v0": "commerce.money-row",
  "totals.v0": "commerce.totals-block",
  "split.v0": "commerce.split-bar",
  "people.v0": "social.avatar-stack",
  "status.v0": "lifecycle.status-pill"
});

function suffixFor(portType) {
  const s = String(portType || "");
  const i = s.indexOf(".");
  if (i < 0) return s;
  return s.slice(i + 1);
}

export function getDefaultPrimitiveForPortType(portType) {
  const t = String(portType || "");
  if (!t) return null;
  if (exactTypeBindings[t]) return exactTypeBindings[t];
  const suffix = suffixFor(t);
  if (suffixBindings[suffix]) return suffixBindings[suffix];
  return null;
}

export function listPortTypeBindings() {
  return {
    exact: { ...exactTypeBindings },
    suffix: { ...suffixBindings }
  };
}

export default { getDefaultPrimitiveForPortType, listPortTypeBindings };
