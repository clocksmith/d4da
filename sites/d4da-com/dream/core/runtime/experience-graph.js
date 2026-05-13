import { isObj } from "../util/helpers.js";
import {
  EXPERIENCE_GRAPH_SCHEMA_VERSION,
  assertExperienceGraph
} from "./experience-graph-shape.js";

function cgNodes(cg) {
  return Array.isArray(cg?.nodes) ? cg.nodes : [];
}

function nodeId(node, index = 0) {
  return String(node?.nodeId || `node_${index}`);
}

function isActionNode(node) {
  const id = String(node?.componentId || "").toLowerCase();
  if (id.includes("action") || id.includes("handoff") || id.includes("checkout")) return true;
  const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
  return reqs.some((req) => ["Share.Handoff", "Notify", "Store.Write", "Pay.Request"].includes(String(req?.type || "")));
}

function isStatusNode(node) {
  const id = String(node?.componentId || "").toLowerCase();
  return id.includes("state") || id.includes("status") || id.includes("track");
}

function isSourceNode(node) {
  return String(node?.componentId || "").toLowerCase().includes("source");
}

function resolveArchetype(taskContract) {
  return String(taskContract?.designIntent?.archetype || taskContract?.workflowArchetype || "").toLowerCase();
}

function resolveViewScope(taskContract) {
  return String(taskContract?.intentSignals?.viewScope?.mode || "default").toLowerCase();
}

export function noOpExperienceGraph(cg) {
  const nodes = cgNodes(cg);
  const ids = nodes.map(nodeId);
  const first = ids[0] || "node_0";
  return assertExperienceGraph({
    schemaVersion: EXPERIENCE_GRAPH_SCHEMA_VERSION,
    firstLandmarkNodeId: first,
    discoveryPath: ids.length ? ids : [first],
    revealOnAction: [],
    viewport: { layer: { fg: [], mg: ids.length ? ids : [first], bg: [] } },
    motionBeats: [],
    affordances: []
  }, "noOpExperienceGraph");
}

export function choreographComposition(cg, taskContract = null, conceptGraph = null) {
  if (!isObj(cg)) throw new Error("choreographComposition: composition graph required");
  const nodes = cgNodes(cg);
  if (!nodes.length) return noOpExperienceGraph(cg);
  const ids = nodes.map(nodeId);
  const action = nodes.find(isActionNode) || nodes[nodes.length - 1];
  const actionId = nodeId(action);
  const statusIds = nodes.filter(isStatusNode).map(nodeId);
  const sourceIds = nodes.filter(isSourceNode).map(nodeId);
  const archetype = resolveArchetype(taskContract);
  const viewScope = resolveViewScope(taskContract);

  let firstLandmarkNodeId = actionId;
  let discoveryPath = ids.slice();
  let revealOnAction = [];
  let viewport = {
    layer: {
      fg: Array.from(new Set([actionId, ...statusIds])).filter(Boolean),
      mg: ids.filter((id) => id !== actionId && !statusIds.includes(id)),
      bg: []
    }
  };
  let motionBeats = [
    { atState: "initial", nodeIds: [actionId], beatKind: "emphasis" }
  ];

  if (archetype.includes("dashboard") || viewScope === "overview") {
    firstLandmarkNodeId = sourceIds[0] || ids[0];
    discoveryPath = Array.from(new Set([firstLandmarkNodeId, ...statusIds, ...ids]));
    revealOnAction = ids
      .filter((id) => id !== firstLandmarkNodeId && id !== actionId)
      .slice(0, 8)
      .map((id) => ({ triggerNodeId: firstLandmarkNodeId, revealedNodeId: id, transition: "slide" }));
    motionBeats = [
      { atState: "initial", nodeIds: [firstLandmarkNodeId], beatKind: "settle" },
      { atState: "scroll", nodeIds: discoveryPath.slice(1, 6), beatKind: "reveal" }
    ];
  } else if (archetype.includes("decision") || archetype.includes("planner")) {
    firstLandmarkNodeId = actionId;
    discoveryPath = Array.from(new Set([actionId, ...ids]));
    revealOnAction = sourceIds.slice(0, 4).map((id) => ({
      triggerNodeId: actionId,
      revealedNodeId: id,
      transition: "fade"
    }));
  }

  const affordances = ids.map((id) => {
    const node = nodes.find((row) => nodeId(row) === id);
    const primary = id === actionId;
    return {
      nodeId: id,
      kind: primary ? "primary_action" : (isStatusNode(node) ? "status" : (isSourceNode(node) ? "content" : "secondary_action")),
      primary
    };
  });

  const graph = {
    schemaVersion: EXPERIENCE_GRAPH_SCHEMA_VERSION,
    firstLandmarkNodeId,
    discoveryPath,
    revealOnAction,
    viewport,
    motionBeats,
    affordances
  };
  return assertExperienceGraph(graph, "choreographComposition");
}
