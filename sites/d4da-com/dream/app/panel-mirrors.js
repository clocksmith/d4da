function tryParseJSONText(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "—") return null;
  if (!(s.startsWith("{") || s.startsWith("["))) return null;
  try { return JSON.parse(s); } catch { return null; }
}

function shortHash(value) {
  const s = String(value || "");
  if (s.length <= 12) return s || "n/a";
  return `${s.slice(0, 8)}…${s.slice(-4)}`;
}

export function summarizePanelText(panelId, raw) {
  const text = String(raw || "").trim();
  if (!text || text === "—") return "—";

  const parsed = tryParseJSONText(text);
  if (!parsed) {
    return text.length > 220 ? `${text.slice(0, 217)}...` : text;
  }

  if (panelId === "livePrefillCandidatesText") {
    const top = Array.isArray(parsed?.top) ? parsed.top.slice(0, 3).map((x) => x?.candidateId || x?.componentId).filter(Boolean) : [];
    return `priors=${parsed?.priorsId || "n/a"} • top=${top.length ? top.join(", ") : "none"}`;
  }
  if (panelId === "intentSessionText") {
    return `dim=${parsed?.dim ?? "n/a"} • query=${shortHash(parsed?.queryEmbeddingHash?.hex)} • index=${shortHash(parsed?.indexHash?.hex)}`;
  }
  if (panelId === "prefillText") {
    const cands = Array.isArray(parsed?.candidates) ? parsed.candidates.length : 0;
    const nodes = Array.isArray(parsed?.priors?.nodes) ? parsed.priors.nodes.length : 0;
    const links = Array.isArray(parsed?.priors?.links) ? parsed.priors.links.length : 0;
    return `priors=${parsed?.priorsId || "n/a"} • candidates=${cands} • nodes=${nodes} • links=${links}`;
  }
  if (panelId === "pipelineTimelineText") {
    const done = Array.isArray(parsed?.stages)
      ? parsed.stages.filter((s) => s?.status === "done").length
      : 0;
    const blocked = Array.isArray(parsed?.stages)
      ? parsed.stages.filter((s) => s?.status === "blocked").length
      : 0;
    const total = Array.isArray(parsed?.stages) ? parsed.stages.length : 0;
    const range = parsed?.summary?.range;
    const rangeText = range ? `${range.startStage || "?"}->${range.endStage || "?"}` : "n/a";
    return `range=${rangeText} • done=${done}/${total || "?"} • blocked=${blocked}`;
  }
  if (panelId === "convergenceText") {
    return `step=${parsed?.step ?? "n/a"} • energy=${parsed?.energy ?? "n/a"} • violations=${JSON.stringify(parsed?.violations || {})}`;
  }
  if (panelId === "boundaryText") {
    if (parsed?.status === "accept") {
      const props = Array.isArray(parsed?.properties) ? parsed.properties.length : 0;
      return `accept • receipt=${parsed?.receiptId || "n/a"} • properties=${props}`;
    }
    if (parsed?.status === "reject") {
      const violations = Array.isArray(parsed?.violations) ? parsed.violations.length : 0;
      return `reject • trace=${parsed?.traceId || "n/a"} • violations=${violations}`;
    }
  }
  if (panelId === "outcomesText") {
    const outcomes = Array.isArray(parsed?.outcomes) ? parsed.outcomes.length : 0;
    const repairs = Array.isArray(parsed?.repairs) ? parsed.repairs.length : 0;
    return `effects=${outcomes} • repairs=${repairs}`;
  }
  if (panelId === "auditText") {
    return `audit=${shortHash(parsed?.auditHash)} • replay=${parsed?.replay?.cgMatch === true && parsed?.replay?.egMatch === true ? "match" : "n/a"}`;
  }
  if (panelId === "shadowText") {
    const ex = parsed?.executed?.decision || "n/a";
    const cf = parsed?.counterfactual?.final?.decision || "n/a";
    return `executed=${ex} • counterfactual=${cf}`;
  }
  if (panelId === "offlinePackText") {
    const items = Number(parsed?.manifest?.items?.length || 0);
    return `pack=${parsed?.packId || "n/a"} • items=${items}`;
  }
  const keys = Object.keys(parsed);
  return keys.length ? `keys: ${keys.slice(0, 5).join(", ")}` : "object";
}

function bindPanelMirror(sourceEl, viewEl, panelId) {
  if (!sourceEl || !viewEl) return;
  const apply = () => {
    viewEl.textContent = summarizePanelText(panelId, sourceEl.textContent);
  };
  const obs = new MutationObserver(apply);
  obs.observe(sourceEl, { childList: true, characterData: true, subtree: true });
  apply();
}

export function setupPanelMirrors(ui) {
  if (!ui || typeof ui !== "object") return;
  const pairs = [
    ["livePrefillCandidatesText", "livePrefillCandidatesView"],
    ["intentSessionText", "intentSessionView"],
    ["prefillText", "prefillView"],
    ["pipelineTimelineText", "pipelineTimelineView"],
    ["restaurantText", "restaurantView"],
    ["movieText", "movieView"],
    ["scheduleText", "scheduleView"],
    ["mapText", "mapView"],
    ["convergenceText", "convergenceView"],
    ["boundaryText", "boundaryView"],
    ["outcomesText", "outcomesView"],
    ["auditText", "auditView"],
    ["shadowText", "shadowView"],
    ["offlinePackText", "offlinePackView"]
  ];

  for (const [sourceId, viewId] of pairs) {
    const sourceEl = ui[sourceId];
    const viewEl = ui[viewId];
    bindPanelMirror(sourceEl, viewEl, sourceId);
  }
}
