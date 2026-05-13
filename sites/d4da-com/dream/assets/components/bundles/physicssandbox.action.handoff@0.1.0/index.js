import { withChoreography } from "../_shared/choreography.js";
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = String(text);
  return e;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function summarizeEffectRequests(node) {
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const byType = new Map();
  for (const req of reqs) {
    const type = String(req?.type || "(unknown)");
    byType.set(type, (byType.get(type) || 0) + 1);
  }
  return {
    reqs,
    rows: Array.from(byType.entries()).map(([type, count]) => ({ type, count }))
  };
}

function getArtifact(outputs) {
  const artifact = outputs?.artifact;
  if (artifact == null) return null;
  if (typeof artifact === "object") return artifact;
  return { value: artifact };
}

function countResolvedOutcomes(reqs, outcomesByEffectId) {
  let resolved = 0;
  for (const req of reqs) {
    const effectId = String(req?.effectId || "");
    if (!effectId) continue;
    if (outcomesByEffectId?.get?.(effectId)) resolved += 1;
  }
  return resolved;
}

const bundle = {
  async deriveOutputs({ node, inputs }) {
    return {
      artifact: node?.params?.artifact ?? inputs?.artifact ?? null
    };
  },

  async mount({ root }) {
    root.appendChild(el("div", "ui-note", "Physicssandbox Action Handoff"));

    const card = el("section");
    card.style.display = "grid";
    card.style.gap = "10px";
    card.style.border = "1px solid rgba(233, 238, 247, 0.18)";
    card.style.borderRadius = "10px";
    card.style.padding = "12px";
    root.appendChild(card);

    const title = el("div");
    title.style.font = "600 16px/1.2 var(--font-a)";
    card.appendChild(title);

    const subtitle = el("div");
    subtitle.style.fontFamily = "var(--font-b)";
    subtitle.style.fontSize = "12px";
    subtitle.style.opacity = "0.82";
    card.appendChild(subtitle);

    const rows = el("div");
    rows.style.display = "grid";
    rows.style.gap = "6px";
    card.appendChild(rows);

    return {
      async update({ node, outputs, ctx }) {
        const { reqs, rows: byType } = summarizeEffectRequests(node);
        const artifact = getArtifact(outputs);
        const resolved = countResolvedOutcomes(reqs, ctx?.outcomesByEffectId);
        const isDispatchComplete = reqs.length > 0 && resolved >= reqs.length;

        title.textContent = artifact ? "Handoff artifact ready" : "Preparing handoff artifact";
        subtitle.textContent = isDispatchComplete
          ? ("dispatch complete (" + resolved + "/" + reqs.length + ")")
          : ("dispatch progress (" + resolved + "/" + reqs.length + ")");

        clearEl(rows);

        const artifactRow = el("div", "ui-row");
        artifactRow.appendChild(el("span", "ui-row-title", "Artifact"));
        artifactRow.appendChild(el("span", "ui-row-meta", artifact ? "ready" : "pending"));
        rows.appendChild(artifactRow);

        const effectsRow = el("div", "ui-row");
        effectsRow.appendChild(el("span", "ui-row-title", "Effects"));
        effectsRow.appendChild(el("span", "ui-row-meta", String(reqs.length)));
        rows.appendChild(effectsRow);

        const dispatchRow = el("div", "ui-row");
        dispatchRow.appendChild(el("span", "ui-row-title", "Dispatch"));
        dispatchRow.appendChild(el("span", "ui-row-meta", isDispatchComplete ? "complete" : "in progress"));
        rows.appendChild(dispatchRow);

        if (byType.length) {
          const envelopeRow = el("div", "ui-row");
          envelopeRow.appendChild(el("span", "ui-row-title", "Envelope"));
          envelopeRow.appendChild(
            el(
              "span",
              "ui-row-meta",
              byType
                .map((entry) => (entry.type + " x" + entry.count))
                .slice(0, 3)
                .join(" · ")
            )
          );
          rows.appendChild(envelopeRow);
        }

        if (artifact && typeof artifact === "object") {
          const keys = Object.keys(artifact);
          if (keys.length) {
            const keysRow = el("div", "ui-row");
            keysRow.appendChild(el("span", "ui-row-title", "Artifact keys"));
            keysRow.appendChild(el("span", "ui-row-meta", keys.slice(0, 4).join(", ")));
            rows.appendChild(keysRow);
          }
        }
      }
    };
  }
};

export default withChoreography(bundle);
