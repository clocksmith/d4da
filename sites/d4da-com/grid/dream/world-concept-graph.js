export const WORLD_CONCEPT_GRAPH_SCHEMA_VERSION = 'grid.world-concept-graph.v1';

export const WORLD_CONCEPT_NODE_TYPES = Object.freeze([
  'place',
  'object',
  'creature',
  'interior',
  'event',
  'abstract',
  'action',
  'relationship',
]);

export const WORLD_CONCEPT_EDGE_TYPES = Object.freeze([
  'composedOf',
  'requires',
  'canAdd',
  'adjacentTo',
  'behindOf',
  'partOf',
  'targetOf',
  'whenOf',
  'constraintOn',
]);

const NODE_TYPE_SET = new Set(WORLD_CONCEPT_NODE_TYPES);
const EDGE_TYPE_SET = new Set(WORLD_CONCEPT_EDGE_TYPES);

export function validateWorldConceptGraph(graph) {
  const errors = [];
  if (!graph || typeof graph !== 'object') {
    return { ok: false, errors: ['graph must be an object'] };
  }
  if (graph.schemaVersion !== WORLD_CONCEPT_GRAPH_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${WORLD_CONCEPT_GRAPH_SCHEMA_VERSION}`);
  }
  if (!isString(graph.id)) errors.push('id must be a string');
  if (graph.rootConceptId !== null && graph.rootConceptId !== undefined && !isString(graph.rootConceptId)) {
    errors.push('rootConceptId must be a string or null');
  }
  if (!Array.isArray(graph.nodes)) errors.push('nodes must be an array');
  if (!Array.isArray(graph.edges)) errors.push('edges must be an array');
  const nodeIds = new Set();
  for (const [index, node] of (graph.nodes || []).entries()) {
    if (!node || typeof node !== 'object') {
      errors.push(`nodes[${index}] must be an object`);
      continue;
    }
    if (!isString(node.id)) errors.push(`nodes[${index}].id must be a string`);
    else if (nodeIds.has(node.id)) errors.push(`duplicate node id: ${node.id}`);
    else nodeIds.add(node.id);
    if (!NODE_TYPE_SET.has(node.type)) errors.push(`nodes[${index}].type must be one of ${WORLD_CONCEPT_NODE_TYPES.join(', ')}`);
    if (!isString(node.conceptId)) errors.push(`nodes[${index}].conceptId must be a string`);
    if (!isString(node.objectId)) errors.push(`nodes[${index}].objectId must be a string`);
    if (!isString(node.blueprintId)) errors.push(`nodes[${index}].blueprintId must be a string`);
    if (!Array.isArray(node.parts)) errors.push(`nodes[${index}].parts must be an array`);
    if (!Array.isArray(node.requiredParts)) errors.push(`nodes[${index}].requiredParts must be an array`);
    if (!Array.isArray(node.varyingParts)) errors.push(`nodes[${index}].varyingParts must be an array`);
    if (!Array.isArray(node.reducers)) errors.push(`nodes[${index}].reducers must be an array`);
    for (const [partIndex, part] of (node.parts || []).entries()) {
      if (!part || typeof part !== 'object') {
        errors.push(`nodes[${index}].parts[${partIndex}] must be an object`);
        continue;
      }
      if (!isString(part.id)) errors.push(`nodes[${index}].parts[${partIndex}].id must be a string`);
      if (!isString(part.type)) errors.push(`nodes[${index}].parts[${partIndex}].type must be a string`);
      if (typeof part.required !== 'boolean') errors.push(`nodes[${index}].parts[${partIndex}].required must be boolean`);
    }
  }
  if (graph.rootConceptId && !nodeIds.has(graph.rootConceptId)) {
    errors.push(`rootConceptId is not present in nodes: ${graph.rootConceptId}`);
  }
  for (const [index, edge] of (graph.edges || []).entries()) {
    if (!edge || typeof edge !== 'object') {
      errors.push(`edges[${index}] must be an object`);
      continue;
    }
    if (!isString(edge.from)) errors.push(`edges[${index}].from must be a string`);
    else if (!nodeIds.has(edge.from) && !edge.from.includes(':part:')) errors.push(`edges[${index}].from references unknown node: ${edge.from}`);
    if (!isString(edge.to)) errors.push(`edges[${index}].to must be a string`);
    else if (!nodeIds.has(edge.to) && !edge.to.includes(':part:')) errors.push(`edges[${index}].to references unknown node: ${edge.to}`);
    if (!EDGE_TYPE_SET.has(edge.relation)) errors.push(`edges[${index}].relation must be one of ${WORLD_CONCEPT_EDGE_TYPES.join(', ')}`);
  }
  if (!graph.provenance || typeof graph.provenance !== 'object') errors.push('provenance must be an object');
  return { ok: errors.length === 0, errors };
}

export function assertWorldConceptGraph(graph) {
  const result = validateWorldConceptGraph(graph);
  if (!result.ok) {
    const error = new Error(`Invalid WorldConceptGraph: ${result.errors.join('; ')}`);
    error.validation = result;
    throw error;
  }
  return graph;
}

export function summarizeWorldConceptGraph(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const requiredPartCount = nodes.reduce((sum, node) => sum + (node.requiredParts?.length || 0), 0);
  const groundedPartCount = nodes.reduce((sum, node) => {
    const coverage = node.capabilityCoverage || {};
    return sum + (coverage.coveredRequiredParts || 0);
  }, 0);
  return {
    schemaVersion: graph?.schemaVersion || null,
    nodeCount: nodes.length,
    edgeCount: Array.isArray(graph?.edges) ? graph.edges.length : 0,
    requiredPartCount,
    groundedPartCount,
    groundedRatio: requiredPartCount ? Number((groundedPartCount / requiredPartCount).toFixed(3)) : 1,
    rootConceptId: graph?.rootConceptId || null,
  };
}

export function conceptNodeTypeForObject(obj) {
  const assembly = String(obj?.assembly || '');
  const kind = String(obj?.kind || '');
  if (assembly === 'creature' || kind === 'creature') return 'creature';
  if (['room_set', 'lab', 'corridor'].includes(assembly)) return 'interior';
  if (['urban_block', 'terminal', 'fortified', 'house', 'industrial', 'sacred', 'market'].includes(assembly)) return 'place';
  return 'object';
}

function isString(value) {
  return typeof value === 'string' && value.length > 0;
}
