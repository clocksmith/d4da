// Hard requirements come from structured contracts, never relevance scores.
// This checks declared coverage before execution; it is not outcome proof.
export function assertTaskCoverage({ cg, taskContract, conceptGraph, manifests } = {}) {
  if (!taskContract && !conceptGraph) return;
  const nodes = cg?.nodes || [];
  const missing = [];
  const effects = nodes.flatMap((node) => (node.params?.effectRequests || [])
    .map((request) => ({ node, request })));
  const hasEffect = (type, componentId, version) => effects.some(({ node, request }) =>
    request.type === type && (!componentId || node.componentId === componentId)
    && (!version || node.componentVersion === version));
  for (const ref of taskContract?.manifestEnvelopeRefs || []) {
    if (ref.required === false) continue;
    if (!hasEffect(ref.effectType, ref.componentId, ref.version)) {
      missing.push(`manifest:${ref.refId || ref.componentId || ref.effectType}`);
    }
  }
  for (const ref of taskContract?.capabilityRefs || []) {
    if (ref.required === true && !hasEffect(ref.effectType)) missing.push(`capability:${ref.capabilityRefId}`);
  }
  for (const cap of taskContract?.requiredCaps || []) {
    for (const type of cap.effectTypes || []) {
      if (!hasEffect(type)) missing.push(`effect:${type}`);
    }
  }
  const covered = new Set();
  for (const node of nodes) {
    const manifest = manifests?.get(`${node.componentId}@${node.componentVersion}`);
    for (const part of manifest?.partsCovered || []) covered.add(part);
  }
  for (const concept of conceptGraph?.nodes || []) {
    for (const part of concept.requiredParts || []) {
      if (!covered.has(part)) missing.push(`part:${concept.conceptId}:${part}`);
    }
  }
  if (missing.length) {
    const error = new Error(`Composition does not cover required task goals: ${missing.join(", ")}`);
    error.code = "TASK_COVERAGE_INCOMPLETE";
    error.requirements = missing;
    throw error;
  }
}
