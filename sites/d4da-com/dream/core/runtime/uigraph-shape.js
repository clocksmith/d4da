import { cloneJSON, isObj } from "../util/helpers.js";
import { defaultPlacementForPrimitive } from "./composition-grammar-shape.js";
import { validateUIGraphPlacements } from "./composition-grammar.js";

export const UI_GRAPH_SCHEMA_VERSION = "dream.ui_graph.v1";

function migrateNode(node, depth) {
  if (!isObj(node)) return node;
  const out = { ...node };
  if (!isObj(out.placement)) {
    out.placement = defaultPlacementForPrimitive({
      primitiveId: out.primitiveId,
      depth
    });
  }
  if (Array.isArray(out.children)) {
    out.children = out.children.map((child) => migrateNode(child, depth + 1));
  }
  if (isObj(out.itemTemplate)) {
    out.itemTemplate = migrateNode(out.itemTemplate, depth + 1);
  }
  return out;
}

export function migrateUIGraphPlacement(uiGraph) {
  if (!isObj(uiGraph)) throw new Error("migrateUIGraphPlacement: uiGraph object required");
  const out = cloneJSON(uiGraph);
  out.schemaVersion = UI_GRAPH_SCHEMA_VERSION;
  out.root = migrateNode(out.root, 0);
  return out;
}

export function assertUIGraphPlacement(uiGraph) {
  const graph = migrateUIGraphPlacement(uiGraph);
  const reasons = validateUIGraphPlacements(graph);
  if (reasons.length) {
    throw new Error(`assertUIGraphPlacement: ${reasons.join("; ")}`);
  }
  return graph;
}
