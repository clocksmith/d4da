import { cloneJSON } from "../util/helpers.js";

// A recipe references admitted implementations. It never invents a bundle.
export function buildComponentRecipe(manifests) {
  const nodes = manifests.map((manifest, i) => ({
    nodeId: `part${i + 1}`,
    componentId: manifest.componentId,
    componentVersion: manifest.version,
    componentBundleHash: cloneJSON(manifest.bundle.bundleHash),
    params: cloneJSON(manifest.params?.defaults || {})
  }));
  const links = [];
  const ports = [];
  manifests.forEach((manifest, i) => {
    for (const port of manifest.ports || []) {
      if (port.direction === "in") {
        const provider = manifests.slice(0, i).flatMap((m, j) => (m.ports || [])
          .filter(p => p.direction === "out" && p.type === port.type)
          .map(p => ({ nodeId: nodes[j].nodeId, portId: p.portId })))[0];
        if (provider) {
          links.push({ from: provider, to: { nodeId: nodes[i].nodeId, portId: port.portId } });
          continue;
        }
      }
      ports.push({ portId: `${nodes[i].nodeId}.${port.portId}`, direction: port.direction,
        type: port.type, nodeId: nodes[i].nodeId, nodePortId: port.portId });
    }
  });
  return { schemaVersion: 1, nodes, links, ports };
}

export function assertComponentRecipe(recipe, registry) {
  if (recipe?.schemaVersion !== 1 || !Array.isArray(recipe.nodes) || !recipe.nodes.length || recipe.nodes.length > 16
      || !Array.isArray(recipe.links) || !Array.isArray(recipe.ports)) {
    throw new Error("component recipe requires versioned nodes, links and ports");
  }
  const nodes = new Map();
  for (const node of recipe.nodes) {
    const manifest = registry.getManifest(node.componentId, node.componentVersion);
    if (nodes.has(node.nodeId) || !node.nodeId || !manifest || manifest.recipe || manifest.synthLineage
      || manifest.bundle?.bundleHash?.hex !== node.componentBundleHash?.hex
      || node.componentBundleHash?.alg !== "sha256" || !node.params || typeof node.params !== "object" || Array.isArray(node.params)) {
      throw new Error(`component recipe constituent identity invalid: ${node.nodeId}`);
    }
    nodes.set(node.nodeId, manifest);
  }
  const port = (nodeId, portId, direction) => nodes.get(nodeId)?.ports?.find(p => p.portId === portId && p.direction === direction);
  const incoming = new Set();
  const order = new Map(recipe.nodes.map((n, i) => [n.nodeId, i]));
  for (const edge of recipe.links) {
    const from = port(edge.from?.nodeId, edge.from?.portId, "out");
    const to = port(edge.to?.nodeId, edge.to?.portId, "in");
    const id = `${edge.to?.nodeId}:${edge.to?.portId}`;
    if (!from || !to || from.type !== to.type || incoming.has(id)
      || order.get(edge.from.nodeId) >= order.get(edge.to.nodeId)) throw new Error("component recipe edge is invalid or cyclic");
    incoming.add(id);
  }
  const exposed = new Set();
  for (const binding of recipe.ports) {
    const target = port(binding.nodeId, binding.nodePortId, binding.direction);
    if (!target || target.type !== binding.type || exposed.has(binding.portId)) throw new Error("component recipe port binding invalid");
    exposed.add(binding.portId);
    if (binding.direction === "in") incoming.add(`${binding.nodeId}:${binding.nodePortId}`);
  }
  for (const [id, manifest] of nodes) {
    for (const input of manifest.ports.filter(p => p.direction === "in")) {
      if (!incoming.has(`${id}:${input.portId}`)) throw new Error(`component recipe input unbound: ${id}:${input.portId}`);
    }
  }
}

export function expandRecipeCandidates(selected, registry) {
  const rows = [];
  const fixedLinks = [];
  for (const candidate of selected) {
    const recipe = candidate.manifest.recipe;
    if (!recipe) {
      if (candidate.manifest.synthLineage) throw new Error("synthesized component requires an executable recipe");
      rows.push(candidate);
      continue;
    }
    assertComponentRecipe(recipe, registry);
    const nodeIds = new Map();
    for (const part of recipe.nodes) {
      const manifest = registry.getManifest(part.componentId, part.componentVersion);
      nodeIds.set(part.nodeId, `n${rows.length + 1}`);
      rows.push({ ...candidate, componentId: part.componentId, version: part.componentVersion,
        manifest, recipeParams: cloneJSON(part.params),
        allowedEffects: candidate.manifest.effects.envelope });
    }
    for (const link of recipe.links) fixedLinks.push({
      from: { nodeId: nodeIds.get(link.from.nodeId), portId: link.from.portId },
      to: { nodeId: nodeIds.get(link.to.nodeId), portId: link.to.portId }
    });
  }
  return { rows, fixedLinks };
}
