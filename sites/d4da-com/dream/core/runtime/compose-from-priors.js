import { expandRecipeCandidates } from "../catalog/component-recipe.js";
import { completeCandidateDependencies } from "./compose-dependencies.js";
import { assertTaskCoverage } from "./task-coverage.js";
import { sha256HexJSON } from "../util/hash.js";
import { isObj, cloneJSON } from "../util/helpers.js";
import {
  applyComposeProfile,
  applyComposeProfileParamDefaults,
  applyComposeProfileEffectArgs,
  normalizeComposeProfiles
} from "./compose-profile.js";

const COMPOSER_VERSION = "dream.compose.v0";
const DEFAULT_MAX_NODES = 8;

function componentNamespace(componentId) {
  const id = String(componentId || "");
  const i = id.indexOf(".");
  return i >= 0 ? id.slice(0, i) : id;
}
const DEFAULT_STABLE_FRAMES = 6;

function effectAlias(type) {
  if (type === "Net.Fetch") return "fetch";
  if (type === "Auth.Token.Resolve") return "auth";
  if (type === "Provider.Read") return "provider";
  if (type === "Store.Read") return "read";
  if (type === "Store.Write") return "write";
  if (type === "Vault.Read") return "vault_read";
  if (type === "Vault.Write") return "vault_write";
  if (type === "Notify") return "notify";
  if (type === "UI.Patch") return "patch";
  if (type === "Compute.Run") return "compute";
  if (type === "Pack.Build") return "pack";
  if (type === "Pack.Import") return "import";
  if (type === "Share.Handoff") return "share";
  return "eff";
}

function firstOutputPortForType(manifest, type) {
  const ports = Array.isArray(manifest?.ports) ? manifest.ports : [];
  for (const p of ports) {
    if (p?.direction === "out" && p?.type === type) return p;
  }
  return null;
}

function inPorts(manifest) {
  const ports = Array.isArray(manifest?.ports) ? manifest.ports : [];
  return ports.filter((p) => p?.direction === "in" && typeof p?.type === "string");
}

function outPorts(manifest) {
  const ports = Array.isArray(manifest?.ports) ? manifest.ports : [];
  return ports.filter((p) => p?.direction === "out" && typeof p?.type === "string");
}

function defaultComponentParams(manifest) {
  const defaults = manifest?.params?.defaults;
  if (!isObj(defaults)) return {};
  return cloneJSON(defaults);
}

function pruneUnsatisfiedInputNodes(nodes, links) {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { nodes: [], links: [], droppedNodeIds: [] };
  }
  let activeNodes = Array.from(nodes);
  let activeLinks = Array.isArray(links) ? Array.from(links) : [];
  const droppedNodeIds = new Set();

  while (true) {
    const activeIdSet = new Set(activeNodes.map((n) => n.nodeId));
    activeLinks = activeLinks.filter((l) => activeIdSet.has(l?.from?.nodeId) && activeIdSet.has(l?.to?.nodeId));
    const incomingByPort = new Map();
    for (const link of activeLinks) {
      const toNodeId = String(link?.to?.nodeId || "");
      const toPortId = String(link?.to?.portId || "");
      if (!toNodeId || !toPortId) continue;
      incomingByPort.set(`${toNodeId}:${toPortId}`, true);
    }

    const toDrop = [];
    for (const node of activeNodes) {
      const requiredInputs = inPorts(node.manifest);
      if (!requiredInputs.length) continue;
      let missing = false;
      for (const port of requiredInputs) {
        if (!incomingByPort.has(`${node.nodeId}:${port.portId}`)) {
          missing = true;
          break;
        }
      }
      if (missing) toDrop.push(node.nodeId);
    }
    if (!toDrop.length) break;
    const dropSet = new Set(toDrop);
    for (const nodeId of dropSet) droppedNodeIds.add(nodeId);
    activeNodes = activeNodes.filter((n) => !dropSet.has(n.nodeId));
    if (!activeNodes.length) {
      activeLinks = [];
      break;
    }
  }

  return {
    nodes: activeNodes,
    links: activeLinks,
    droppedNodeIds: Array.from(droppedNodeIds).sort((a, b) => a.localeCompare(b))
  };
}

function storageNamespaceForComponent(componentId) {
  const ns = componentNamespace(componentId);
  if (ns === "data") return "data";
  if (ns === "thread" || ns === "decision") return "thread";
  if (ns === "feed" || ns === "digest") return "feed";
  if (ns === "group") return "group";
  if (ns === "travel") return "travel";
  if (ns === "invite") return "creative";
  if (ns === "subway") return "packs";
  return "data";
}

function resolveFixtureBaseUrl(origin) {
  const globalBase =
    typeof globalThis !== "undefined"
    && typeof globalThis.__DREAM_FIXTURES_BASE_URL__ === "string"
    ? globalThis.__DREAM_FIXTURES_BASE_URL__.trim()
    : "";
  if (globalBase) return globalBase.replace(/\/+$/, "");
  const o = String(origin || "${ORIGIN}").replace(/\/+$/, "");
  return `${o}/dream/app/fixtures`;
}

// Component-family-scoped fallbacks for Provider.Read args. The canonical
// path is for ComposeProfile.effectArgTemplates to inject these when the
// profile activates; this fallback only fires for components whose runtime
// data path is undefined without a Provider.Read (the friday.* family
// being the current case). It guarantees the friday-night journey produces
// hydratable tiles even when frame retrieval calibration is off and the
// dinner_movie profile fails to activate by exact frameId.
const FRIDAY_PROVIDER_READ_FALLBACKS = {
  "friday.movie": {
    provider: "web",
    resource: "web.friday.movies.search.v0",
    accountId: "public",
    query: { locationQuery: "san francisco", limit: 18 }
  },
  "friday.restaurant": {
    provider: "web",
    resource: "web.friday.restaurants.search.v0",
    accountId: "public",
    query: { locationQuery: "san francisco", limit: 24 }
  },
  "friday.map": {
    provider: "web",
    resource: "web.friday.route.eta.v0",
    accountId: "public",
    query: {
      locationQuery: "san francisco",
      mode: "driving",
      fromLat: 37.7849,
      fromLon: -122.4094,
      toLat: 37.7858,
      toLon: -122.4064
    }
  }
};

function defaultProviderReadArgs(componentId) {
  // Provider.Read args for specific components are normally declared as
  // effectArgTemplates in ComposeProfile assets. The friday.* family has
  // a baked-in fallback so the canonical journey still hydrates when the
  // profile fails to activate (e.g. embed-asset drift).
  const fallback = FRIDAY_PROVIDER_READ_FALLBACKS[String(componentId || "")];
  if (fallback) return JSON.parse(JSON.stringify(fallback));
  return null;
}

function defaultFetchUrl(componentId, origin) {
  const base = resolveFixtureBaseUrl(origin);
  if (componentId === "data.import") return `${base}/data/sample.csv`;
  if (componentId === "feed.fetch" || componentId === "subway.feed.fetch") return `${base}/feed/rss.json`;
  if (componentId === "group.options") return `${base}/group/options.json`;
  if (componentId === "group.booking") return `${base}/group/booking.json`;
  if (componentId === "travel.search") return `${base}/travel/flights.json`;
  if (componentId === "travel.booking") return `${base}/travel/holds.json`;
  if (componentId === "friday.movie") return `${base}/movies.json`;
  if (componentId === "friday.restaurant") return `${base}/restaurants.json`;
  if (componentId === "friday.map") return `${base}/directions.json`;
  return `${base}/feed/rss.json`;
}

function defaultStoreReadKey(componentId) {
  if (componentId === "thread.import") return "thread/latest";
  if (componentId === "data.import") return "file/sd_0006.csv";
  return "latest";
}

function buildRankedCandidates({ priors, componentRegistry }) {
  const inCands = Array.isArray(priors?.candidates) ? priors.candidates : [];
  const ranked = [];
  for (const c of inCands) {
    const componentId = String(c?.componentId || "");
    const version = String(c?.version || "");
    const manifest = componentRegistry.getManifest?.(componentId, version) || null;
    if (!manifest) continue;
    ranked.push({
      candidateId: String(c?.candidateId || `${componentId}@${version}`),
      componentId,
      version,
      score: Number.isFinite(c?.score) ? Number(c.score) : 0,
      stage: String(c?.stage || ""),
      synthesis: (c?.synthesis && typeof c.synthesis === "object") ? c.synthesis : null,
      manifest
    });
  }
  ranked.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  return ranked;
}

function requireManifestBundleHash({ manifest, candidateId }) {
  const bundleHash = manifest?.bundle?.bundleHash;
  const hex = String(bundleHash?.hex || "");
  if (bundleHash?.alg !== "sha256" || !hex) {
    throw new Error(`composeFromPriors: manifest bundleHash required for ${String(candidateId || "unknown")}`);
  }
  return { alg: "sha256", hex };
}

function choosePrimaryNamespace(ranked) {
  const weights = new Map();
  for (const r of ranked.slice(0, 24)) {
    const ns = componentNamespace(r.componentId);
    const w = Math.max(0, r.score) + 1e-6;
    weights.set(ns, (weights.get(ns) || 0) + w);
  }
  const entries = Array.from(weights.entries());
  if (!entries.length) return "";
  entries.sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  return entries[0][0];
}

// Lifecycle roles the catalog uses for its 6-role family template:
// source.collect -> xform.extract -> xform.score -> planner.compose -> action.handoff (+ state.track)
// A composition graph that omits a role typically renders as a cluster of
// disconnected panels, since downstream nodes have no upstream output ports
// to consume from. Enforcing role variety in selection makes the link-builder
// produce a real wired graph instead of a forest of source-only components.
const LIFECYCLE_ROLES = Object.freeze([
  "source.collect",
  "xform.extract",
  "xform.score",
  "planner.compose",
  "action.handoff",
  "state.track"
]);

// Resolve a component's lifecycle role. Prefers the canonical `manifest.role`
// field (declared, manifest-checked) and falls back to suffix parsing of
// componentId for legacy manifests that haven't been updated yet.
function roleOfComponent(componentId, manifest = null) {
  const declared = String(manifest?.role || "").trim();
  if (declared && LIFECYCLE_ROLES.includes(declared)) return declared;
  const id = String(componentId || "");
  for (const role of LIFECYCLE_ROLES) {
    if (id.endsWith(`.${role}`) || id === role) return role;
  }
  return null;
}

// Reorder `selected` so that, where the candidate pool allows, the picked set
// covers the lifecycle roles. We respect score ordering within each role bucket
// and never grow past `limit`. When a role is missing, swap the lowest-scoring
// over-represented candidate for the highest-scoring missing-role candidate.
function enforceRoleCompleteness({ selected, ranked, limit }) {
  if (selected.length === 0) return selected;
  const selectedKeys = new Set(selected.map((s) => `${s.componentId}@${s.version}`));
  const presentRoles = new Set(selected.map((s) => roleOfComponent(s.componentId, s.manifest)).filter(Boolean));

  const candidatesByRole = new Map();
  for (const r of ranked) {
    const role = roleOfComponent(r.componentId, r.manifest);
    if (!role) continue;
    const key = `${r.componentId}@${r.version}`;
    if (selectedKeys.has(key)) continue;
    if (!candidatesByRole.has(role)) candidatesByRole.set(role, []);
    candidatesByRole.get(role).push(r);
  }

  // Required roles in priority order. source/xform.score/planner/action are
  // the minimum spine that produces a wired graph (data in -> processed ->
  // planned -> actioned). state.track and xform.extract are extras.
  const requiredOrder = ["source.collect", "xform.score", "planner.compose", "action.handoff"];
  for (const needRole of requiredOrder) {
    if (presentRoles.has(needRole)) continue;
    const replacement = (candidatesByRole.get(needRole) || [])[0];
    if (!replacement) continue;
    // Find the worst-scoring selected candidate whose role is over-represented
    // (or has no role at all) and swap it out.
    const roleCounts = new Map();
    for (const s of selected) {
      const r = roleOfComponent(s.componentId, s.manifest);
      roleCounts.set(r, (roleCounts.get(r) || 0) + 1);
    }
    let dropIdx = -1;
    let dropScore = Infinity;
    for (let i = 0; i < selected.length; i++) {
      const s = selected[i];
      const r = roleOfComponent(s.componentId, s.manifest);
      const isOverRep = r === null || (roleCounts.get(r) || 0) > 1;
      if (!isOverRep) continue;
      if (s.score < dropScore) {
        dropScore = s.score;
        dropIdx = i;
      }
    }
    if (selected.length < limit) {
      // Room exists, just append.
      selected.push(replacement);
      selectedKeys.add(`${replacement.componentId}@${replacement.version}`);
      presentRoles.add(needRole);
    } else if (dropIdx >= 0) {
      const dropped = selected[dropIdx];
      selected.splice(dropIdx, 1, replacement);
      selectedKeys.delete(`${dropped.componentId}@${dropped.version}`);
      selectedKeys.add(`${replacement.componentId}@${replacement.version}`);
      presentRoles.delete(roleOfComponent(dropped.componentId, dropped.manifest));
      presentRoles.add(needRole);
    }
  }
  return selected;
}

function selectCandidates(ranked, { maxNodes = DEFAULT_MAX_NODES } = {}) {
  const limit = Math.max(2, Math.min(16, Math.floor(maxNodes)));
  if (!ranked.length) return [];

  const primaryNs = choosePrimaryNamespace(ranked);
  const selected = [];
  const selectedIds = new Set();

  // Step 1: seed selection with one candidate per required lifecycle role,
  // preferring the primary namespace but accepting cross-namespace fallback.
  // This runs BEFORE the namespace filter saturates the slot budget so role
  // coverage is guaranteed even when the top of `ranked` is dominated by a
  // single role (e.g. eight `*.source.collect` candidates).
  const requiredRoles = ["source.collect", "xform.score", "planner.compose", "action.handoff"];
  for (const role of requiredRoles) {
    const inPrimary = ranked.find((r) => roleOfComponent(r.componentId) === role
      && componentNamespace(r.componentId) === primaryNs);
    const fallback = ranked.find((r) => roleOfComponent(r.componentId) === role);
    const pick = inPrimary || fallback || null;
    if (!pick) continue;
    const key = `${pick.componentId}@${pick.version}`;
    if (selectedIds.has(key)) continue;
    if (selected.length >= limit) break;
    selected.push(pick);
    selectedIds.add(key);
  }

  // Step 2: top up from the primary namespace by score for remaining slots.
  for (const r of ranked) {
    if (selected.length >= limit) break;
    if (componentNamespace(r.componentId) !== primaryNs) continue;
    const key = `${r.componentId}@${r.version}`;
    if (selectedIds.has(key)) continue;
    selected.push(r);
    selectedIds.add(key);
  }

  if (!selected.length) {
    selected.push(ranked[0]);
    selectedIds.add(`${ranked[0].componentId}@${ranked[0].version}`);
  }

  // Step 3: ensure providers exist for required input types in the current selection.
  const missingTypes = new Set();
  const outTypes = new Set();
  for (const s of selected) {
    for (const p of outPorts(s.manifest)) outTypes.add(p.type);
  }
  for (const s of selected) {
    for (const p of inPorts(s.manifest)) {
      if (!outTypes.has(p.type)) missingTypes.add(p.type);
    }
  }
  for (const t of missingTypes) {
    if (selected.length >= limit) break;
    const provider = ranked.find((r) => {
      const key = `${r.componentId}@${r.version}`;
      if (selectedIds.has(key)) return false;
      return outPorts(r.manifest).some((p) => p.type === t);
    });
    if (!provider) continue;
    selected.push(provider);
    selectedIds.add(`${provider.componentId}@${provider.version}`);
    for (const p of outPorts(provider.manifest)) outTypes.add(p.type);
  }

  // Step 4: fill remaining slots with best available while preserving determinism.
  for (const r of ranked) {
    if (selected.length >= limit) break;
    const key = `${r.componentId}@${r.version}`;
    if (selectedIds.has(key)) continue;
    selected.push(r);
    selectedIds.add(key);
  }

  // Step 5: belt-and-suspenders. If any required role is still missing
  // because Step 1 had no candidate (or got displaced by Step 2's namespace
  // pull), swap one over-represented selection for the missing role.
  enforceRoleCompleteness({ selected, ranked, limit });

  selected.sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
  return selected.slice(0, limit);
}

function buildLinks(nodes) {
  const order = new Map(nodes.map((node, i) => [node.nodeId, i]));
  const providersByType = new Map();
  for (const n of nodes) {
    for (const p of outPorts(n.manifest)) {
      if (!providersByType.has(p.type)) providersByType.set(p.type, []);
      providersByType.get(p.type).push({ node: n, port: p });
    }
  }
  for (const providers of providersByType.values()) {
    providers.sort((a, b) => (b.node.score - a.node.score) || a.node.nodeId.localeCompare(b.node.nodeId));
  }

  const links = [];
  for (const n of nodes) {
    const usedByType = new Map();
    for (const p of inPorts(n.manifest)) {
      const providers = (providersByType.get(p.type) || []).filter((x) => order.get(x.node.nodeId) < order.get(n.nodeId));
      if (!providers.length) continue;
      const used = usedByType.get(p.type) || new Set();
      let chosen = providers.find((x) => !used.has(x.node.nodeId)) || providers[0];
      used.add(chosen.node.nodeId);
      usedByType.set(p.type, used);
      links.push({
        from: { nodeId: chosen.node.nodeId, portId: chosen.port.portId },
        to: { nodeId: n.nodeId, portId: p.portId }
      });
    }
  }
  return links;
}

function addEffectRequest(requests, nodeId, type, args = {}, dependsOn = []) {
  const idx = requests.length + 1;
  const effectId = `${nodeId}_${effectAlias(type)}_${idx}`;
  const req = { effectId, type, args };
  if (Array.isArray(dependsOn) && dependsOn.length) req.dependsOn = Array.from(new Set(dependsOn));
  requests.push(req);
  return effectId;
}

function buildNodeEffects({ node, intentText, createdAt, origin, graphHash }) {
  const componentId = node.componentId;
  const envelope = Array.isArray(node.manifest?.effects?.envelope) ? node.manifest.effects.envelope : [];
  const namespace = storageNamespaceForComponent(componentId);
  const requests = [];
  const hints = { primaryFetchEffectId: null, packBuildEffectId: null, packExportContentId: null, wantsShare: false };
  const providerReadDefaults = defaultProviderReadArgs(componentId, { intentText, createdAt });
  const preferProviderRead = !!providerReadDefaults && envelope.includes("Provider.Read");

  // Component-specialized defaults where the effect handler requires specific args.
  if (componentId === "data.import") {
    const fetchId = addEffectRequest(requests, node.nodeId, "Net.Fetch", {
      origin,
      url: defaultFetchUrl(componentId, origin),
      method: "GET"
    });
    addEffectRequest(requests, node.nodeId, "Compute.Run", {
      opId: "data.ingest.v0",
      params: { sourceEffectId: fetchId, format: "auto", maxRows: 1000 }
    }, [fetchId]);
    hints.primaryFetchEffectId = fetchId;
    return { requests, hints };
  }

  for (const type of envelope) {
    if (type === "Provider.Read") {
      const args = providerReadDefaults;
      if (!args) continue;
      addEffectRequest(requests, node.nodeId, "Provider.Read", args);
      continue;
    }
    if (type === "Net.Fetch") {
      if (preferProviderRead) continue;
      const fetchId = addEffectRequest(requests, node.nodeId, "Net.Fetch", {
        origin,
        url: defaultFetchUrl(componentId, origin),
        method: "GET"
      });
      if (!hints.primaryFetchEffectId) hints.primaryFetchEffectId = fetchId;
      continue;
    }
    if (type === "Store.Read") {
      addEffectRequest(requests, node.nodeId, "Store.Read", {
        namespace,
        key: defaultStoreReadKey(componentId)
      });
      continue;
    }
    if (type === "Store.Write") {
      addEffectRequest(requests, node.nodeId, "Store.Write", {
        namespace,
        key: `${componentId}/${graphHash.slice(0, 12)}`,
        value: {
          componentId,
          nodeId: node.nodeId,
          intentHash: sha256HexJSON(String(intentText || "")),
          createdAt
        }
      });
      continue;
    }
    if (type === "Notify") {
      addEffectRequest(requests, node.nodeId, "Notify", {
        payload: { componentId, message: "Dream composed and executed." }
      });
      continue;
    }
    if (type === "UI.Patch") {
      addEffectRequest(requests, node.nodeId, "UI.Patch", {
        patch: { nodeId: node.nodeId, state: "ready" }
      });
      continue;
    }
    if (type === "Pack.Build") {
      // Pack.Build is generated in a second pass once fetch dependencies are known.
      continue;
    }
    if (type === "Share.Handoff") {
      hints.wantsShare = true;
      continue;
    }
    // Pack.Import and unknown Compute.Run ops are intentionally skipped in generic compose.
  }

  return { requests, hints };
}

function patchPackBuildAndShare({ nodes, links, createdAt, origin, graphHash }) {
  const nodeById = new Map(nodes.map((n) => [n.nodeId, n]));
  const incomingByNode = new Map();
  for (const l of links) {
    if (!incomingByNode.has(l.to.nodeId)) incomingByNode.set(l.to.nodeId, []);
    incomingByNode.get(l.to.nodeId).push(l.from.nodeId);
  }

  // Pack.Build: if a node allows it and has an upstream Net.Fetch producer, wire a valid pack request.
  for (const n of nodes) {
    const env = Array.isArray(n.manifest?.effects?.envelope) ? n.manifest.effects.envelope : [];
    if (!env.includes("Pack.Build")) continue;
    const incoming = incomingByNode.get(n.nodeId) || [];
    let fetchProducer = null;
    for (const fromId of incoming) {
      const p = nodeById.get(fromId);
      if (!p?.hints?.primaryFetchEffectId) continue;
      fetchProducer = p;
      break;
    }
    if (!fetchProducer) {
      fetchProducer = nodes.find((x) => x?.hints?.primaryFetchEffectId) || null;
    }
    if (!fetchProducer?.hints?.primaryFetchEffectId) continue;

    const fetchEffectId = fetchProducer.hints.primaryFetchEffectId;
    const exportKey = `export:${graphHash.slice(0, 12)}`;
    const packEffectId = addEffectRequest(n.effectRequests, n.nodeId, "Pack.Build", {
      packId: `pack_${graphHash.slice(0, 8)}`,
      createdAt,
      budget: { totalMaxBytes: 512 * 1024, perItemMaxBytes: 256 * 1024, maxItems: 8 },
      sources: [
        {
          fetchEffectId,
          url: defaultFetchUrl(fetchProducer.componentId, origin),
          title: "Source",
          mime: "application/octet-stream",
          priority: 1
        }
      ],
      outputs: {
        manifest: { namespace: "packs", key: `pack:${graphHash.slice(0, 12)}`, maxBytes: 128 * 1024 },
        export: {
          namespace: "exports",
          key: exportKey,
          maxBytes: 2 * 1024 * 1024,
          filename: `dream_pack_${graphHash.slice(0, 8)}.dreampack.json`,
          mime: "application/dream-pack+json; charset=utf-8"
        }
      }
    }, [fetchEffectId]);
    n.hints.packBuildEffectId = packEffectId;
    n.hints.packExportContentId = exportKey;
  }

  // Share.Handoff: connect to upstream Pack.Build export artifact when available.
  for (const n of nodes) {
    if (!n.hints.wantsShare) continue;
    const incoming = incomingByNode.get(n.nodeId) || [];
    let producer = null;
    for (const fromId of incoming) {
      const p = nodeById.get(fromId);
      if (p?.hints?.packBuildEffectId && p?.hints?.packExportContentId) {
        producer = p;
        break;
      }
    }
    if (!producer) {
      producer = nodes.find((x) => x?.hints?.packBuildEffectId && x?.hints?.packExportContentId) || null;
    }
    if (!producer) continue;
    addEffectRequest(n.effectRequests, n.nodeId, "Share.Handoff", {
      target: "download",
      contentId: producer.hints.packExportContentId
    }, [producer.hints.packBuildEffectId]);
  }
}

function projectComposedCG(finalCG, { nodeCount, linkCount }) {
  const fullNodes = Array.isArray(finalCG?.nodes) ? finalCG.nodes : [];
  const fullLinks = Array.isArray(finalCG?.links) ? finalCG.links : [];
  const nodeLimit = Math.max(1, Math.min(fullNodes.length, Math.floor(nodeCount)));
  const linkLimit = Math.max(0, Math.min(fullLinks.length, Math.floor(linkCount)));

  const nodes = fullNodes.slice(0, nodeLimit).map((n) => ({
    nodeId: n.nodeId,
    componentId: n.componentId,
    componentVersion: n.componentVersion,
    componentBundleHash: n.componentBundleHash,
    params: n.params
  }));
  const nodeIds = new Set(nodes.map((n) => n.nodeId));
  const links = [];
  for (const l of fullLinks) {
    if (links.length >= linkLimit) break;
    const fromId = l?.from?.nodeId;
    const toId = l?.to?.nodeId;
    if (!nodeIds.has(fromId) || !nodeIds.has(toId)) continue;
    links.push(l);
  }

  return {
    graphId: finalCG.graphId,
    createdAt: finalCG.createdAt,
    ...(finalCG.title ? { title: finalCG.title } : {}),
    ...(finalCG.policyRef ? { policyRef: finalCG.policyRef } : {}),
    ...(finalCG.provenance ? { provenance: finalCG.provenance } : {}),
    nodes,
    links
  };
}

function createComposeRefine({ finalCG, stableFrames = DEFAULT_STABLE_FRAMES } = {}) {
  if (!finalCG || typeof finalCG !== "object") throw new Error("createComposeRefine: finalCG required");
  const totalNodes = Array.isArray(finalCG.nodes) ? finalCG.nodes.length : 0;
  const totalLinks = Array.isArray(finalCG.links) ? finalCG.links.length : 0;
  if (totalNodes < 1) throw new Error("createComposeRefine: finalCG.nodes[] required");
  const stableCount = Math.max(4, Math.min(16, Math.floor(stableFrames)));

  return async function* refine() {
    let step = 0;
    let activatedSynthCount = 0;
    const totalSynthCount = fullNodeSourceCounts(finalCG).synthesis;

    for (let nodeCount = 1; nodeCount <= totalNodes; nodeCount++) {
      const projection = projectComposedCG(finalCG, { nodeCount, linkCount: 0 });
      const missingNodes = totalNodes - nodeCount;
      const missingLinks = totalLinks;
      const addedNode = projection.nodes[projection.nodes.length - 1] || null;
      const addedSource = nodeSource(addedNode);
      const addedCandidateId = String(addedNode?.params?.provenance?.candidateId || "");
      const addedSynthOperator = String(addedNode?.params?.provenance?.synthOperator || "");

      if (addedSource === "synthesis") activatedSynthCount += 1;
      const pendingSynth = Math.max(0, totalSynthCount - activatedSynthCount);
      const localPending = missingNodes;

      const energyBreakdown = {
        E_synth: Number((pendingSynth * 1.5).toFixed(6)),
        E_global: Number((missingNodes * 6).toFixed(6)),
        E_local: Number((localPending * 1).toFixed(6)),
        E_consistency: Number((missingLinks * 2).toFixed(6)),
        E_policy: 0.25
      };
      const energy = Number(
        (
          energyBreakdown.E_synth +
          energyBreakdown.E_global +
          energyBreakdown.E_local +
          energyBreakdown.E_consistency +
          energyBreakdown.E_policy
        ).toFixed(6)
      );
      const synthDeltas = [];
      if (addedSource === "synthesis") {
        synthDeltas.push({
          kind: "candidate_activated",
          candidateId: addedCandidateId || null,
          nodeId: addedNode?.nodeId || null,
          operator: addedSynthOperator || null
        });
      }
      yield {
        step: step++,
        energy,
        violations: {
          missing_nodes: missingNodes,
          missing_links: missingLinks
        },
        ops: [
          { op: "add_node", scope: "global", nodeId: projection.nodes[projection.nodes.length - 1]?.nodeId || null },
          { op: "param_edit", scope: "local", nodeId: projection.nodes[projection.nodes.length - 1]?.nodeId || null }
        ],
        energyBreakdown,
        ...(synthDeltas.length ? { synthDeltas } : {}),
        projection,
        projectionHash: sha256HexJSON(projection)
      };
    }

    for (let linkCount = 1; linkCount <= totalLinks; linkCount++) {
      const projection = projectComposedCG(finalCG, { nodeCount: totalNodes, linkCount });
      const missingLinks = totalLinks - linkCount;
      const energyBreakdown = {
        E_synth: 0,
        E_global: Number((missingLinks * 1.5).toFixed(6)),
        E_local: 0,
        E_consistency: Number((missingLinks * 0.5).toFixed(6)),
        E_policy: 0.1
      };
      const energy = Number(
        (
          energyBreakdown.E_synth +
          energyBreakdown.E_global +
          energyBreakdown.E_local +
          energyBreakdown.E_consistency +
          energyBreakdown.E_policy
        ).toFixed(6)
      );
      yield {
        step: step++,
        energy,
        violations: {
          missing_nodes: 0,
          missing_links: missingLinks
        },
        ops: [{ op: "add_link", scope: "global", linkIndex: linkCount - 1 }],
        energyBreakdown,
        projection,
        projectionHash: sha256HexJSON(projection)
      };
    }

    const settled = projectComposedCG(finalCG, { nodeCount: totalNodes, linkCount: totalLinks });
    const settledHash = sha256HexJSON(settled);
    for (let i = 0; i < stableCount; i++) {
      yield {
        step: step++,
        energy: 0,
        violations: { missing_nodes: 0, missing_links: 0 },
        ops: [{ op: "stable", detail: "projection settled" }],
        energyBreakdown: {
          E_synth: 0,
          E_global: 0,
          E_local: 0,
          E_consistency: 0,
          E_policy: 0
        },
        projection: settled,
        projectionHash: settledHash
      };
    }
  };
}

function nodeSource(node) {
  return String(node?.params?.provenance?.candidateSource || "catalog");
}

function fullNodeSourceCounts(cg) {
  const counts = { catalog: 0, synthesis: 0 };
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (const node of nodes) {
    const source = nodeSource(node);
    if (source === "synthesis") counts.synthesis += 1;
    else counts.catalog += 1;
  }
  return counts;
}

export function composeFromPriors({
  intentText,
  nowIso,
  origin,
  policy,
  priors,
  taskContract = null,
  conceptGraph = null,
  componentRegistry,
  composeProfiles = null,
  // Back-compat:
  catalogProvider,
  maxNodes = DEFAULT_MAX_NODES
} = {}) {
  const resolvedRegistry = componentRegistry ?? catalogProvider;
  if (!resolvedRegistry) throw new Error("composeFromPriors: componentRegistry required");
  const baseRanked = buildRankedCandidates({ priors, componentRegistry: resolvedRegistry });
  if (!baseRanked.length) {
    throw new Error("composeFromPriors: no ranked candidates with matching manifests");
  }
  const profiles = normalizeComposeProfiles(composeProfiles);
  let ranked = baseRanked;
  let appliedProfileIds = [];
  for (const profile of profiles) {
    const out = applyComposeProfile({
      profile,
      ranked,
      componentRegistry: resolvedRegistry
    });
    ranked = out.ranked;
    appliedProfileIds.push(out.profileId);
  }

  const proposed = selectCandidates(ranked, { maxNodes });
  const requiredParts = new Set((conceptGraph?.nodes || []).flatMap((node) => node.requiredParts || []));
  const requiredIds = new Set((taskContract?.manifestEnvelopeRefs || [])
    .filter((ref) => ref.required !== false).map((ref) => ref.componentId).filter(Boolean));
  const required = ranked.filter((row) => requiredIds.has(row.componentId)
    || (row.manifest.partsCovered || []).some((part) => requiredParts.has(part)));
  const selected = completeCandidateDependencies({
    selected: [...required, ...proposed, ...ranked], ranked, maxNodes
  });
  const createdAt = String(nowIso || new Date().toISOString());
  const baseOrigin = String(origin || "${ORIGIN}");
  const graphHash = sha256HexJSON({
    intentText: String(intentText || ""),
    priorsId: String(priors?.priorsId || ""),
    componentKeys: selected.map((s) => `${s.componentId}@${s.version}`)
  });

  const expanded = expandRecipeCandidates(selected, resolvedRegistry);
  if (expanded.rows.length > maxNodes) throw new Error("composeFromPriors: recipe exceeds node budget");
  const nodes = expanded.rows.map((s, i) => {
    const nodeId = `n${i + 1}`;
    const candidateSource = s.stage === "synth"
      ? "synthesis"
      : (s.stage === "intent_profile" ? "intent_profile" : "catalog");
    const synthOperator = String(s?.synthesis?.operator || "");
    const built = buildNodeEffects({
      node: { ...s, nodeId },
      intentText,
      createdAt,
      origin: baseOrigin,
      graphHash
    });
    if (s.allowedEffects) built.requests = built.requests.filter(r => s.allowedEffects.includes(r.type));
    const componentParams = s.recipeParams || defaultComponentParams(s.manifest);
    return {
      nodeId,
      componentId: s.componentId,
      componentVersion: s.version,
      componentBundleHash: requireManifestBundleHash({
        manifest: s.manifest,
        candidateId: s.candidateId
      }),
      componentParams,
      manifest: s.manifest,
      score: s.score,
      candidateId: s.candidateId,
      candidateSource,
      ...(synthOperator ? { synthOperator } : {}),
      effectRequests: built.requests,
      hints: built.hints
    };
  });

  for (const profile of profiles) {
    applyComposeProfileParamDefaults({ profile, nodes });
    applyComposeProfileEffectArgs({
      profile,
      nodes,
      addEffectRequest,
      taskContract
    });
  }

  const withRecipeLinks = (nodes) => {
    const ids = new Set(nodes.map(n => n.nodeId));
    const fixed = expanded.fixedLinks.filter(l => ids.has(l.from.nodeId) && ids.has(l.to.nodeId));
    return [...buildLinks(nodes).filter(l => !fixed.some(f => f.to.nodeId === l.to.nodeId && f.to.portId === l.to.portId)), ...fixed];
  };
  const linksInitial = withRecipeLinks(nodes);
  const pruned = pruneUnsatisfiedInputNodes(nodes, linksInitial);
  if (!pruned.nodes.length) {
    throw new Error(
      "composeFromPriors: selected candidates produced no viable graph after required-input pruning"
    );
  }
  const activeNodes = pruned.nodes;
  const links = withRecipeLinks(activeNodes);
  patchPackBuildAndShare({ nodes: activeNodes, links, createdAt, origin: baseOrigin, graphHash });

  const cg = {
    graphId: `cg_compose_${graphHash.slice(0, 12)}`,
    createdAt,
    title: "Composed Experience",
    ...(policy?.policyId ? { policyRef: { policyId: String(policy.policyId), version: String(policy.version || "0.0.0") } } : {}),
    provenance: {
      intentText: String(intentText || ""),
      priorsId: String(priors?.priorsId || ""),
      composerVersion: COMPOSER_VERSION,
      componentSources: fullNodeSourceCounts({
        nodes: activeNodes.map((n) => ({
          params: {
            provenance: {
              candidateSource: n.candidateSource
            }
          }
        }))
      }),
      ...(appliedProfileIds.length ? { composeProfileIds: appliedProfileIds.slice() } : {})
    },
    nodes: activeNodes.map((n) => {
      const componentParams = isObj(n.componentParams) ? cloneJSON(n.componentParams) : {};
      delete componentParams.effectRequests;
      delete componentParams.provenance;
      // Intent signals propagate from TaskContract to every node's params
      // so bundles can vary list sizes (density), tone (mood), copy
      // density (viewScope) without re-deriving from the contract. The
      // signals are read-only data — bundles consume them as hints, not
      // requirements.
      const intentSignals = isObj(taskContract?.intentSignals)
        ? cloneJSON(taskContract.intentSignals)
        : null;
      return ({
      nodeId: n.nodeId,
      componentId: n.componentId,
      componentVersion: n.componentVersion,
      componentBundleHash: n.componentBundleHash,
      params: {
        ...componentParams,
        effectRequests: n.effectRequests,
        ...(intentSignals ? { intentSignals } : {}),
        provenance: {
          candidateId: n.candidateId,
          candidateSource: n.candidateSource,
          ...(n.synthOperator ? { synthOperator: n.synthOperator } : {})
        }
      }
    });
    }),
    links
  };
  assertTaskCoverage({ cg, taskContract, conceptGraph, manifests: resolvedRegistry.manifestsByKey });
  const commitSources = fullNodeSourceCounts(cg);

  return {
    composition: {
      mode: "refine.compose-from-priors",
      composerVersion: COMPOSER_VERSION,
      primaryNamespace: choosePrimaryNamespace(ranked),
      selectedCandidates: activeNodes.length,
      links: links.length,
      commitSources,
      ...(appliedProfileIds.length ? { composeProfileIds: appliedProfileIds.slice() } : {}),
      ...(pruned.droppedNodeIds.length ? { prunedNodeIds: pruned.droppedNodeIds } : {}),
      targetCgHash: sha256HexJSON(cg)
    },
    refine: createComposeRefine({ finalCG: cg })
  };
}
