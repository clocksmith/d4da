import { getManifest } from "../../core/catalog/catalog.js";
import {
  applyPrimitivePlacement,
  primitiveUIGraphForComponentNode
} from "../../core/runtime/primitive-renderer.js";

function stableNodeIndexMap(cg) {
  const m = new Map();
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (let i = 0; i < nodes.length; i++) m.set(nodes[i]?.nodeId, i);
  return m;
}

function topoSortNodes(cg) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  const links = Array.isArray(cg?.links) ? cg.links : [];
  const idx = stableNodeIndexMap(cg);

  const indeg = new Map(nodes.map((n) => [n.nodeId, 0]));
  const out = new Map(nodes.map((n) => [n.nodeId, new Set()]));

  for (const l of links) {
    const a = l?.from?.nodeId;
    const b = l?.to?.nodeId;
    if (!a || !b) continue;
    if (!out.has(a) || !indeg.has(b)) continue;
    if (out.get(a).has(b)) continue;
    out.get(a).add(b);
    indeg.set(b, (indeg.get(b) || 0) + 1);
  }

  const q = nodes
    .filter((n) => (indeg.get(n.nodeId) || 0) === 0)
    .sort((a, b) => (idx.get(a.nodeId) - idx.get(b.nodeId)));

  const ordered = [];
  while (q.length) {
    const n = q.shift();
    ordered.push(n);
    for (const m of out.get(n.nodeId) || []) {
      indeg.set(m, (indeg.get(m) || 0) - 1);
      if ((indeg.get(m) || 0) === 0) {
        const node = nodes.find((x) => x.nodeId === m);
        if (node) q.push(node);
        q.sort((a, b) => (idx.get(a.nodeId) - idx.get(b.nodeId)));
      }
    }
  }

  // If there are cycles/missing nodes, fall back to declared order.
  if (ordered.length !== nodes.length) return nodes;
  return ordered;
}

function computeInputsByNode(cg, outputsByNode) {
  const links = Array.isArray(cg?.links) ? cg.links : [];
  const inputsByNode = new Map();
  for (const n of cg?.nodes || []) inputsByNode.set(n.nodeId, {});

  for (const l of links) {
    const fromNode = l?.from?.nodeId;
    const fromPort = l?.from?.portId;
    const toNode = l?.to?.nodeId;
    const toPort = l?.to?.portId;
    if (!fromNode || !fromPort || !toNode || !toPort) continue;

    const v = outputsByNode.get(fromNode)?.[fromPort];
    const inObj = inputsByNode.get(toNode) || {};
    if (toPort in inObj) {
      const cur = inObj[toPort];
      inObj[toPort] = Array.isArray(cur) ? [...cur, v] : [cur, v];
    } else {
      inObj[toPort] = v;
    }
    inputsByNode.set(toNode, inObj);
  }

  return inputsByNode;
}

function clearEl(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function setText(el, txt) {
  el.textContent = String(txt == null ? "" : txt);
}

function normalizeThemeTokens(cg) {
  const tokens = cg?.layout?.theme?.tokens;
  if (!tokens || typeof tokens !== "object" || Array.isArray(tokens)) return {};
  const out = {};
  for (const [key, rawValue] of Object.entries(tokens)) {
    const token = String(key || "").trim();
    if (!/^--[a-z0-9_-]+$/i.test(token)) continue;
    const value = String(rawValue == null ? "" : rawValue).trim();
    if (!value) continue;
    out[token] = value;
  }
  return out;
}

function applyGraphTheme({ root, host, cg, previousKeys }) {
  const nextTokens = normalizeThemeTokens(cg);
  const nextKeys = new Set(Object.keys(nextTokens));

  for (const key of previousKeys) {
    if (nextKeys.has(key)) continue;
    host.style.removeProperty(key);
    root.style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(nextTokens)) {
    host.style.setProperty(key, value);
    root.style.setProperty(key, value);
  }

  const themeId = String(cg?.layout?.theme?.selectedThemeId || "").trim();
  if (themeId) {
    host.dataset.theme = themeId;
    root.dataset.theme = themeId;
  } else {
    delete host.dataset.theme;
    delete root.dataset.theme;
  }

  previousKeys.clear();
  for (const key of nextKeys) previousKeys.add(key);
}

export async function mountCompositionGraph({
  root,
  cg,
  manifests,
  kv = null,
  blobs = null,
  outcomes = null,
  nowIso = null,
  uiGraphs = null,
  experienceGraph = null,
  personalState = null,
  personalStateSnapshot = null,
  primitiveRegistry = null,
  interactionBus = null,
  loadPrimitive = null,
  // Phase 4 / intent->UI: optional component-bundle loader. When supplied,
  // each CG node tries its catalog bundle first (rich, hand-written UI for
  // that component). UIGraph rendering is the fallback when a node has no
  // bundle.
  loadComponentBundle = null,
  // Optional bundle-replay recorder. When supplied, every successful
  // hand-written bundle mount/update emits a structural fingerprint of
  // the resulting DOM into the recorder. Operators harvest the buffered
  // batches into the ui-composer corpus periodically. Strictly opt-in.
  bundleReplayRecorder = null,
  // Optional context describing the run that triggered this render.
  // Threaded into recorder pairs so corpus rows are attributable.
  replayContext = null,
  // Optional UIGraph generator: ({ node, manifest, dataContext }) => UIGraph.
  // When neither a hand-written bundle nor a pre-computed uiGraph exists
  // for a CG node, the renderer falls through to this generator instead
  // of throwing. Used to wire the trained ui-composer-diffusion-v0 model
  // as the universal renderer for catalog components without rich
  // bundles. Strictly opt-in: omit and the legacy throw-on-missing
  // behavior is preserved.
  composeUiGraphAtRender = null
} = {}) {
  if (!root) throw new Error("mountCompositionGraph: root required");
  if (!cg) throw new Error("mountCompositionGraph: cg required");
  if (!manifests) throw new Error("mountCompositionGraph: manifests required");
  if (!primitiveRegistry) throw new Error("mountCompositionGraph: primitiveRegistry required");

  const ctx = {
    kv,
    blobs,
    nowIso,
    experienceGraph,
    personalState,
    personalStateSnapshot,
    outcomesByEffectId: new Map((Array.isArray(outcomes) ? outcomes : []).map((o) => [o.effectId, o]))
  };

  const nodesById = new Map((cg.nodes || []).map((n) => [n.nodeId, n]));
  const ordered = topoSortNodes(cg);

  // Compute a set of {componentId@version} present in the CG so we can drop
  // synth nodes whose lineage seed is already mounted (would render the same
  // bundle twice via the lineage fallback).
  const presentKeys = new Set(
    (cg.nodes || [])
      .filter((n) => n?.componentId && n?.componentVersion)
      .map((n) => `${n.componentId}@${n.componentVersion}`)
  );

  function isSynthDuplicateOfPresentSeed(manifest) {
    const lineage = manifest?.synthLineage;
    if (!lineage?.base?.componentId || !lineage.base.version) return false;
    const baseKey = `${lineage.base.componentId}@${lineage.base.version}`;
    return presentKeys.has(baseKey);
  }

  // Standard pipeline-infra roles never need a user-facing panel.
  const INFRA_ROLE_RE = /\.(source|xform|planner|action|state)\.[a-z][a-z0-9]*$/i;

  function manifestIsInternal(manifest, componentId) {
    if (!manifest) return false;
    const explicit = manifest.ui?.displayKind;
    if (explicit === "internal") return true;
    if (explicit === "panel") return false;
    return INFRA_ROLE_RE.test(String(componentId || manifest.componentId || ""));
  }

  function isInternalNode(manifest, componentId) {
    if (manifestIsInternal(manifest, componentId)) return true;
    // Synth nodes inherit the lineage base's display kind: a synth-of-infra
    // is itself infra and must not produce a panel.
    const baseLineage = manifest?.synthLineage?.base;
    if (baseLineage?.componentId && baseLineage.version) {
      const baseManifest = getManifest(manifests, baseLineage.componentId, baseLineage.version);
      if (manifestIsInternal(baseManifest, baseLineage.componentId)) return true;
    }
    return false;
  }

  clearEl(root);
  const host = document.createElement("div");
  host.className = "ui-graph";
  root.appendChild(host);
  const appliedThemeKeys = new Set();
  applyGraphTheme({ root, host, cg, previousKeys: appliedThemeKeys });

  const instances = new Map(); // nodeId -> { manifest, component, instance, panel, content }
  const outputsByNode = new Map();
  const inputsByNode = new Map();

  async function ensureNodeMounted(node) {
    const nodeId = node.nodeId;
    const manifest = getManifest(manifests, node.componentId, node.componentVersion);
    if (!manifest) throw new Error(`ui: missing manifest for ${node.componentId}@${node.componentVersion}`);

    // Skip nodes that should not produce a user-facing panel: synth
    // duplicates of a present seed (#2), or components flagged as
    // infra-only (#4). They still participate in IO computation, so we
    // record an empty instance rather than mounting a panel.
    if (isSynthDuplicateOfPresentSeed(manifest) || isInternalNode(manifest, node.componentId)) {
      instances.set(nodeId, { manifest, component: null, instance: null, panel: null, content: null });
      return;
    }

    const panel = document.createElement("article");
    panel.className = "panel";
    panel.dataset.nodeId = nodeId;
    applyPrimitivePlacement(panel, { node, experienceGraph });

    const h = document.createElement("h2");
    h.className = "ui-node-title";
    setText(h, manifest.displayName || node.componentId);
    panel.appendChild(h);

    const content = document.createElement("div");
    content.className = "ui-node";
    panel.appendChild(content);
    host.appendChild(panel);

    // Phase 4 / intent->UI: prefer the catalog component's own bundle when
    // one exists. The bundles produce real, hand-written UI for that
    // component; UIGraph rendering is the fallback when no bundle ships.
    let bundleModule = null;
    if (typeof loadComponentBundle === "function") {
      try {
        bundleModule = await loadComponentBundle(node.componentId, node.componentVersion, manifest);
      } catch {
        bundleModule = null;
      }
    }

    if (bundleModule && typeof bundleModule.mount === "function") {
      let bundleInstance = null;
      let mountedSuccessfully = false;
      try {
        const mountResult = await bundleModule.mount({ root: content, node, ctx, inputs: inputsByNode.get(nodeId) || {} });
        bundleInstance = mountResult || null;
        if (bundleInstance && typeof bundleInstance.update === "function") {
          await bundleInstance.update({ node, inputs: inputsByNode.get(nodeId) || {}, ctx });
        }
        mountedSuccessfully = true;
      } catch (e) {
        clearEl(content);
        const pre = document.createElement("pre");
        pre.className = "mono";
        pre.style.color = "var(--bad)";
        pre.textContent = `Failed to mount bundle for ${node.componentId}@${node.componentVersion}:\n${String(e?.message || e)}`;
        content.appendChild(pre);
      }
      if (mountedSuccessfully && bundleReplayRecorder && typeof bundleReplayRecorder.record === "function") {
        try {
          bundleReplayRecorder.record({
            componentId: node.componentId,
            componentVersion: node.componentVersion,
            role: replayContext?.role || null,
            intentText: replayContext?.intentText || null,
            designArchetype: replayContext?.designArchetype || null,
            primaryAction: replayContext?.primaryAction || null,
            dataSchema: replayContext?.dataSchema || null,
            cgNodeId: node.nodeId,
            cgNodeParams: node.params || null,
            conceptGraph: cg,
            experienceGraph,
            uiGraph: null,
            placement: node.placement || null,
            outcomesByEffectId: ctx.outcomesByEffectId,
            rootEl: content,
            bundleHash: node.componentBundleHash || null,
            revision: replayContext?.revision || null
          });
        } catch {
          // Recorder must never affect render correctness.
        }
      }
      instances.set(nodeId, { manifest, component: bundleModule, instance: bundleInstance, panel, content });
      return;
    }

    let nodeUIGraph = uiGraphs?.get?.(nodeId) || null;
    const dataContext = {
      params: node.params || {},
      inputs: inputsByNode.get(nodeId) || {},
      derived: outputsByNode.get(nodeId) || {},
      ctx
    };
    if (!nodeUIGraph && typeof composeUiGraphAtRender === "function") {
      try {
        const composed = await composeUiGraphAtRender({ node, manifest, dataContext });
        if (composed && composed.root) {
          nodeUIGraph = composed;
        }
      } catch {
        nodeUIGraph = null;
      }
    }
    if (!nodeUIGraph) {
      nodeUIGraph = primitiveUIGraphForComponentNode({ node, manifest });
    }

    const { renderUIGraph } = await import("./ui-graph-primitive-renderer.js");

    let uigInstance = null;
    try {
      uigInstance = await renderUIGraph({
        root: content,
        uiGraph: nodeUIGraph,
        dataContext,
        primitiveRegistry,
        interactionBus: interactionBus || null,
        loadPrimitive: loadPrimitive || null
      });
    } catch (e) {
      clearEl(content);
      const pre = document.createElement("pre");
      pre.className = "mono";
      pre.style.color = "var(--bad)";
      pre.textContent = `Failed to render UIGraph:\n${String(e?.message || e)}`;
      content.appendChild(pre);
    }

    instances.set(nodeId, { manifest, component: null, instance: uigInstance, panel, content });
  }

  async function recomputeIO(nextCG) {
    // Compute outputs in topo order, then inputs via links.
    outputsByNode.clear();
    const ordered2 = topoSortNodes(nextCG);
    // best-effort: compute outputs from component bundles if they expose deriveOutputs().
    for (const node of ordered2) {
      const inst = instances.get(node.nodeId);
      const component = inst?.component;
      const inputs = inputsByNode.get(node.nodeId) || {};
      let outs = {};
      if (component && typeof component.deriveOutputs === "function") {
        try {
          outs = await component.deriveOutputs({ node, manifest: inst.manifest, inputs, ctx });
        } catch {
          outs = {};
        }
      }
      outputsByNode.set(node.nodeId, outs && typeof outs === "object" ? outs : {});
    }
    const in2 = computeInputsByNode(nextCG, outputsByNode);
    inputsByNode.clear();
    for (const [k, v] of in2.entries()) inputsByNode.set(k, v);
  }

  // First pass: mount in declared order, then compute IO and update.
  for (const node of ordered) await ensureNodeMounted(node);
  await recomputeIO(cg);
  for (const node of ordered) {
    const inst = instances.get(node.nodeId);
    if (!inst?.instance?.update) continue;
    try {
      await inst.instance.update({
        params: node.params || {},
        inputs: inputsByNode.get(node.nodeId) || {},
        derived: outputsByNode.get(node.nodeId) || {},
        ctx
      });
    } catch {
      // ignore component update failures
    }
  }

  async function update({ cg: nextCG, outcomes: nextOutcomes = null, nowIso: nextNow = null } = {}) {
    if (!nextCG) return;
    ctx.nowIso = nextNow || ctx.nowIso;
    if (personalStateSnapshot) ctx.personalStateSnapshot = personalStateSnapshot;
    if (nextOutcomes) ctx.outcomesByEffectId = new Map(nextOutcomes.map((o) => [o.effectId, o]));
    applyGraphTheme({ root, host, cg: nextCG, previousKeys: appliedThemeKeys });

    const nextNodes = Array.isArray(nextCG.nodes) ? nextCG.nodes : [];
    const nextIds = new Set(nextNodes.map((n) => n.nodeId));

    // Remove deleted nodes.
    for (const [nodeId, inst] of instances.entries()) {
      if (nextIds.has(nodeId)) continue;
      try { inst.instance?.unmount?.(); } catch {}
      inst.panel?.remove?.();
      instances.delete(nodeId);
    }

    // Mount new nodes (preserve order by clearing and remounting is simpler, but keep stable DOM when possible).
    for (const n of nextNodes) {
      if (!instances.has(n.nodeId)) await ensureNodeMounted(n);
    }

    await recomputeIO(nextCG);

    for (const n of nextNodes) {
      const inst = instances.get(n.nodeId);
      if (!inst?.instance?.update) continue;
      try {
        await inst.instance.update({
          params: n.params || {},
          inputs: inputsByNode.get(n.nodeId) || {},
          derived: outputsByNode.get(n.nodeId) || {},
          ctx
        });
      } catch {}
    }
  }

  function destroy() {
    for (const inst of instances.values()) {
      try { inst.instance?.unmount?.(); } catch {}
    }
    applyGraphTheme({ root, host, cg: null, previousKeys: appliedThemeKeys });
    delete host.dataset.theme;
    delete root.dataset.theme;
    instances.clear();
    clearEl(root);
  }

  return { update, destroy };
}
