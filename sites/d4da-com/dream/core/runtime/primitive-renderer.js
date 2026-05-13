import { isObj } from "../util/helpers.js";

const ANCHOR_ALIGN = Object.freeze({
  top: { alignSelf: "start", justifySelf: "stretch" },
  bottom: { alignSelf: "end", justifySelf: "stretch" },
  left: { alignSelf: "stretch", justifySelf: "start" },
  right: { alignSelf: "stretch", justifySelf: "end" },
  center: { alignSelf: "center", justifySelf: "center" },
  primary: { alignSelf: "end", justifySelf: "stretch" },
  secondary: { alignSelf: "center", justifySelf: "stretch" },
  footer: { alignSelf: "end", justifySelf: "stretch" }
});

const LAYER_Z = Object.freeze({ bg: 0, mg: 10, fg: 20 });

function text(value, fallback = "") {
  const out = String(value == null ? fallback : value).trim();
  return out || fallback;
}

function nodeRole(componentId) {
  const id = text(componentId);
  if (id.includes(".source.")) return "source";
  if (id.includes(".xform.")) return "transform";
  if (id.includes(".state.")) return "state";
  if (id.includes(".action.") || id.startsWith("action.")) return "action";
  if (id.includes(".planner.") || id.startsWith("planner.")) return "planner";
  return "component";
}

function placementFor(node) {
  const p = isObj(node?.placement) ? node.placement : {};
  return {
    anchor: text(p.anchor, "secondary"),
    rhythm: isObj(p.rhythm) ? p.rhythm : { period: 1, axis: "y" },
    symmetry: text(p.symmetry, "none"),
    layer: text(p.layer, "mg"),
    revealsWhen: p.revealsWhen ?? null,
    clustersWith: Array.isArray(p.clustersWith) ? p.clustersWith.map(String) : []
  };
}

export function viewportLayerForNode(nodeId, experienceGraph, placement = null) {
  const id = text(nodeId);
  const viewport = experienceGraph?.viewport?.layer || {};
  for (const layer of ["fg", "mg", "bg"]) {
    if (Array.isArray(viewport[layer]) && viewport[layer].map(String).includes(id)) return layer;
  }
  return text(placement?.layer, "mg");
}

export function applyPrimitivePlacement(container, { node = null, experienceGraph = null } = {}) {
  if (!container || !isObj(container.style)) return;
  const placement = placementFor(node || {});
  const layer = viewportLayerForNode(node?.nodeId || node?.id || "", experienceGraph, placement);
  const align = ANCHOR_ALIGN[placement.anchor] || ANCHOR_ALIGN.secondary;
  container.dataset.anchor = placement.anchor;
  container.dataset.layer = layer;
  container.dataset.symmetry = placement.symmetry;
  container.style.position = container.style.position || "relative";
  container.style.zIndex = String(LAYER_Z[layer] ?? LAYER_Z.mg);
  container.style.alignSelf = align.alignSelf;
  container.style.justifySelf = align.justifySelf;
  if (placement.rhythm?.axis) container.dataset.rhythmAxis = String(placement.rhythm.axis);
  if (Number.isFinite(Number(placement.rhythm?.period))) {
    container.dataset.rhythmPeriod = String(Number(placement.rhythm.period));
  }
}

export function primitiveUIGraphForComponentNode({ node, manifest = null } = {}) {
  if (!isObj(node)) throw new Error("primitiveUIGraphForComponentNode: node required");
  const componentId = text(node.componentId, "component.unknown");
  const title = text(manifest?.displayName, componentId);
  const role = nodeRole(componentId);
  const effectRequests = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  const hasAction = role === "action" || effectRequests.some((effect) =>
    ["Share.Handoff", "Handoff.Typed", "File.Save", "Store.Write", "Notify"].includes(String(effect?.type || "")));
  const children = [
    {
      primitiveId: "text.heading",
      params: { level: 3, text: title }
    },
    {
      primitiveId: "feedback.status-row",
      params: {
        label: `${role} ready`,
        tone: "neutral"
      }
    }
  ];
  if (effectRequests.length) {
    children.push({
      primitiveId: "data.bullets",
      params: {
        items: effectRequests.map((effect) => text(effect.type, "Effect"))
      }
    });
  }
  if (hasAction) {
    children.push({
      primitiveId: "input.button",
      params: {
        label: text(node?.params?.label, "Continue"),
        variant: "primary"
      },
      onAction: { click: "primary_action" }
    });
  }
  return {
    schemaVersion: "dream.ui_graph.v1",
    uiGraphId: `uig_primitive_${text(node.nodeId, componentId).replace(/[^a-z0-9_:-]+/gi, "_")}`,
    cgNodeId: text(node.nodeId, componentId),
    root: {
      primitiveId: "layout.col",
      placement: placementFor(node),
      params: { gap: 8, padded: true },
      children
    },
    provenance: {
      modelId: "primitive-renderer-v0",
      modelHash: {
        alg: "sha256",
        hex: "b2a8432eb7244cd1bbead71f6f8fce7723c27e14ea805c049a5f2152a341d89a"
      }
    }
  };
}
