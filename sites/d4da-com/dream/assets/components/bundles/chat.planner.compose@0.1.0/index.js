import { withChoreography } from "../_shared/choreography.js";
import { tokens } from "../../../ui/tokens.js";
import heading from "../../primitives/text.heading.js";
import keyValueList from "../../primitives/data.key-value-list.js";
import { readSignals, pickListLimit } from "../_shared/intent-signal-helpers.js";

function summarizePlan(value, replyChars = 120) {
  if (!value || typeof value !== "object") return [];
  const entries = [];
  if (typeof value.replyDraft === "string") entries.push({ key: "reply", value: value.replyDraft.slice(0, replyChars) });
  if (typeof value.priority === "string") entries.push({ key: "priority", value: value.priority });
  if (typeof value.action === "string") entries.push({ key: "action", value: value.action });
  if (Array.isArray(value.tags)) entries.push({ key: "tags", value: value.tags.join(", ") });
  return entries;
}

function makePanel(doc) {
  const panel = doc.createElement("section");
  panel.dataset.bundleRole = "planner.compose";
  panel.style.display = "flex"; panel.style.flexDirection = "column";
  panel.style.gap = tokens.space[6] + "px"; panel.style.padding = tokens.space[7] + "px";
  panel.style.borderRadius = tokens.radius.lg + "px"; panel.style.border = "1px solid " + tokens.color.borderDefault;
  panel.style.background = tokens.color.surface;
  return panel;
}

const bundle = {
  async deriveOutputs({ node, inputs }) { return { plan: node?.params?.plan ?? inputs?.plan ?? null }; },
  async mount({ root }) {
    const doc = root.ownerDocument;
    const panel = makePanel(doc);
    root.appendChild(panel);
    const titleSlot = doc.createElement("div"); panel.appendChild(titleSlot);
    const titleHandle = heading.mount(titleSlot, { level: 3, text: "Plan" });
    const listSlot = doc.createElement("div"); panel.appendChild(listSlot);
    const listHandle = keyValueList.mount(listSlot, { entries: [], emptyMessage: "no plan yet" });
    return {
      async update({ node, outputs }) {
        const signals = readSignals(node);
        const replyChars = pickListLimit(signals, { dense: 240, sparse: 60, compact: 80, detailed: 200, normal: 120 });
        const entries = summarizePlan(outputs?.plan, replyChars);
        titleHandle.update({ level: 3, text: entries.length ? `Plan (${entries.length})` : "Plan" });
        listHandle.update({ entries, emptyMessage: "no plan yet" });
      }
    };
  }
};

export default withChoreography(bundle);
