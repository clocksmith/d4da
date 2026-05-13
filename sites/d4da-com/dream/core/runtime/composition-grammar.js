import { isObj } from "../util/helpers.js";
import {
  assertPlacementShape,
  defaultPlacementForPrimitive,
  validatePlacementShape
} from "./composition-grammar-shape.js";

function nodeIdOf(node, index = 0) {
  return String(node?.nodeId || node?.id || node?.primitiveId || `node_${index}`);
}

export function normalizePlacement(placement, fallback = {}) {
  if (isObj(placement)) return assertPlacementShape(placement);
  return defaultPlacementForPrimitive(fallback);
}

export function validatePlacement(node, peers = []) {
  const reasons = [];
  const id = nodeIdOf(node);
  const placement = isObj(node?.placement)
    ? node.placement
    : defaultPlacementForPrimitive({
      primitiveId: node?.primitiveId || node?.type || "",
      role: node?.role || "content"
  });
  const shapeErrors = validatePlacementShape(placement, `${id}.placement`);
  reasons.push(...shapeErrors);

  const peerIds = new Set();
  for (let i = 0; i < peers.length; i++) {
    const peerId = nodeIdOf(peers[i], i);
    if (peerId) peerIds.add(peerId);
  }

  const clustersWith = Array.isArray(placement.clustersWith) ? placement.clustersWith : [];
  for (const clusterId of clustersWith) {
    if (clusterId === id) reasons.push(`${id}.placement.clustersWith cannot include self`);
    else if (!peerIds.has(clusterId)) reasons.push(`${id}.placement.clustersWith references unknown peer '${clusterId}'`);
  }

  if (placement.anchor === "primary") {
    const competing = peers.find((peer) => peer !== node && peer?.placement?.anchor === "primary");
    if (competing) reasons.push(`${id}.placement.anchor primary conflicts with ${nodeIdOf(competing)}`);
  }

  if (placement.layer === "bg" && placement.anchor === "primary") {
    reasons.push(`${id}.placement cannot use primary anchor on bg layer`);
  }

  return reasons;
}

export function validateUIGraphPlacements(uiGraph) {
  const nodes = [];
  function walk(node, path) {
    if (!isObj(node)) return;
    nodes.push({ ...node, nodeId: path });
    const children = Array.isArray(node.children) ? node.children : [];
    for (let i = 0; i < children.length; i++) walk(children[i], `${path}.${i}`);
    if (isObj(node.itemTemplate)) walk(node.itemTemplate, `${path}.itemTemplate`);
  }
  walk(uiGraph?.root, "root");
  const reasons = [];
  for (const node of nodes) {
    reasons.push(...validatePlacement(node, nodes.filter((peer) => peer !== node)));
  }
  return reasons;
}
