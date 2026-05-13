function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function nodeIdOf(node) {
  return String(node?.nodeId || "");
}

function classAdd(panel, name) {
  if (!panel || !name) return;
  if (panel.classList && typeof panel.classList.add === "function") panel.classList.add(name);
  else {
    const existing = String(panel.className || "");
    if (!existing.split(/\s+/).includes(name)) panel.className = `${existing} ${name}`.trim();
  }
}

function setData(panel, key, value) {
  if (!panel || !key) return;
  if (!panel.dataset) panel.dataset = {};
  panel.dataset[key] = String(value);
}

export function applyMotionBeats(panel, beats = []) {
  const rows = asArray(beats);
  if (!panel || !rows.length) return panel;
  classAdd(panel, "dream-motion");
  setData(panel, "motionBeats", rows.map((beat) => beat.beatKind).filter(Boolean).join(" "));
  if (panel.style) {
    panel.style.animationDuration = panel.style.animationDuration || "280ms";
    panel.style.animationTimingFunction = panel.style.animationTimingFunction || "ease-out";
  }
  return panel;
}

export function wireRevealOnAction(panel, reveals = []) {
  const rows = asArray(reveals);
  if (!panel || !rows.length) return panel;
  classAdd(panel, "dream-reveal-host");
  setData(panel, "revealCount", rows.length);
  if (typeof panel.addEventListener === "function" && !panel.__dreamRevealWired) {
    panel.__dreamRevealWired = true;
    panel.addEventListener("click", (event) => {
      const trigger = event?.target?.dataset?.nodeId || panel.dataset?.nodeId || "";
      const matched = rows.filter((row) => String(row.triggerNodeId || "") === String(trigger));
      for (const row of matched) {
        setData(panel, `revealed${String(row.revealedNodeId || "").replace(/[^a-z0-9]/gi, "_")}`, row.transition || "instant");
      }
    });
  }
  return panel;
}

export function applyViewportLayer(panel, layer = "mg") {
  const depth = ["fg", "mg", "bg"].includes(String(layer)) ? String(layer) : "mg";
  if (!panel) return panel;
  classAdd(panel, `dream-layer-${depth}`);
  setData(panel, "viewportLayer", depth);
  if (panel.style) {
    panel.style.zIndex = depth === "fg" ? "30" : (depth === "bg" ? "0" : "10");
    if (depth === "bg") panel.style.transform = panel.style.transform || "translateZ(-1px)";
  }
  return panel;
}

function layerForNode(experienceGraph, nodeId) {
  const layers = experienceGraph?.viewport?.layer || {};
  for (const layer of ["fg", "mg", "bg"]) {
    if (asArray(layers[layer]).includes(nodeId)) return layer;
  }
  return "mg";
}

function beatsForNode(experienceGraph, nodeId) {
  return asArray(experienceGraph?.motionBeats)
    .filter((beat) => asArray(beat.nodeIds).includes(nodeId));
}

function revealsForNode(experienceGraph, nodeId) {
  return asArray(experienceGraph?.revealOnAction)
    .filter((row) => String(row.triggerNodeId || "") === nodeId || String(row.revealedNodeId || "") === nodeId);
}

export function applyChoreography(panel, { node, ctx, experienceGraph } = {}) {
  const graph = experienceGraph || ctx?.experienceGraph || node?.params?.experienceGraph || null;
  if (!graph || !panel) return panel;
  const nodeId = nodeIdOf(node);
  setData(panel, "nodeId", nodeId);
  applyViewportLayer(panel, layerForNode(graph, nodeId));
  applyMotionBeats(panel, beatsForNode(graph, nodeId));
  wireRevealOnAction(panel, revealsForNode(graph, nodeId));
  return panel;
}

export function withChoreography(bundle) {
  if (!bundle || typeof bundle.mount !== "function") return bundle;
  return {
    ...bundle,
    async mount(args = {}) {
      const mounted = await bundle.mount(args);
      applyChoreography(args.root, args);
      if (!mounted || typeof mounted.update !== "function") return mounted;
      return {
        ...mounted,
        async update(updateArgs = {}) {
          const result = await mounted.update(updateArgs);
          applyChoreography(args.root, { ...args, ...updateArgs });
          return result;
        }
      };
    }
  };
}
