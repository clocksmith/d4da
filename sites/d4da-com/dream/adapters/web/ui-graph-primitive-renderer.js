// UIGraph primitive renderer: walks a UIGraph tree depth-first,
// instantiating primitives from a PrimitiveRegistry and wiring
// onAction events to the InteractionBus.
//
// Each primitive bundle exports { mount(root, params) -> { update(params), destroy() } }.

import { isObj } from "../../core/util/helpers.js";
import { resolveBindExpr } from "../../core/runtime/bind-expr.js";
import { applyPrimitivePlacement } from "../../core/runtime/primitive-renderer.js";

/**
 * Resolve all bind expressions in a node's bind map against the data context.
 * Merge resolved values with static params (bind wins over static).
 */
function resolveParams(node, dataContext) {
  const staticParams = isObj(node.params) ? { ...node.params } : {};
  const bind = isObj(node.bind) ? node.bind : {};

  for (const [key, expr] of Object.entries(bind)) {
    const resolved = resolveBindExpr(expr, dataContext);
    if (resolved !== undefined) {
      staticParams[key] = resolved;
    }
  }

  return staticParams;
}

/**
 * Fallback primitive that renders a placeholder DOM node
 * when a real bundle is unavailable or fails to load.
 */
function fallbackPrimitive(primitiveId) {
  return {
    mount(root, params) {
      const el = root.ownerDocument.createElement("div");
      el.className = "ui-prim-fallback";
      el.dataset.primitiveId = primitiveId;
      el.textContent = `[${primitiveId}]`;
      root.appendChild(el);
      return {
        el,
        update(nextParams) {
          const text = nextParams.text ?? nextParams.label ?? nextParams.message ?? nextParams.title ?? null;
          if (text !== null) el.textContent = String(text);
        },
        destroy() {
          el.remove();
        }
      };
    }
  };
}

/**
 * Walk the UIGraph tree depth-first, instantiating primitives.
 * Appends mounted DOM elements to parentEl.
 * Pushes instance records into the shared `instances` array.
 */
async function walkAndMount({
  node,
  parentEl,
  dataContext,
  primitiveRegistry,
  interactionBus,
  cgNodeId,
  loadPrimitive,
  instances
}) {
  if (!isObj(node)) return null;

  const primitiveId = String(node.primitiveId || "");
  if (!primitiveId) return null;

  const resolvedParams = resolveParams(node, dataContext);

  // Look up manifest and load bundle (or fall back).
  const manifest = primitiveRegistry?.getManifest?.(primitiveId, "0.1.0") || null;
  let primModule;
  if (typeof loadPrimitive === "function") {
    try {
      primModule = await loadPrimitive(primitiveId, manifest);
    } catch {
      primModule = fallbackPrimitive(primitiveId);
    }
  } else {
    primModule = fallbackPrimitive(primitiveId);
  }

  // Create container element for the primitive.
  const container = parentEl.ownerDocument.createElement("div");
  container.className = "ui-prim";
  container.dataset.primitiveId = primitiveId;
  applyPrimitivePlacement(container, {
    node,
    experienceGraph: dataContext?.ctx?.experienceGraph || null
  });
  parentEl.appendChild(container);

  // Mount the primitive into the container.
  let instance;
  try {
    instance = await primModule.mount(container, resolvedParams);
  } catch {
    container.textContent = `[${primitiveId} mount error]`;
    instance = { update() {}, destroy() {} };
  }

  const record = {
    primitiveId,
    node,
    instance,
    container,
    children: []
  };
  instances.push(record);

  // Wire onAction events to the interaction bus.
  if (isObj(node.onAction) && interactionBus) {
    for (const [paramEvent, busEvent] of Object.entries(node.onAction)) {
      // If the primitive instance exposes an event emitter, subscribe.
      if (instance.on && typeof instance.on === "function") {
        instance.on(paramEvent, () => {
          interactionBus.emit({ cgNodeId, event: busEvent, context: dataContext });
        });
      }
    }
    // Attach a DOM click handler for button-like primitives with click/action mappings.
    if (node.onAction.click || node.onAction.action) {
      container.addEventListener("click", () => {
        const eventName = node.onAction.click || node.onAction.action;
        interactionBus.emit({ cgNodeId, event: eventName, context: dataContext });
      });
    }
  }

  // Mount children recursively.
  if (Array.isArray(node.children)) {
    // Data-driven list: replicate itemTemplate for each item.
    if (node.itemTemplate && node.bind?.items) {
      const items = resolveBindExpr(node.bind.items, dataContext);
      if (Array.isArray(items)) {
        for (let i = 0; i < items.length; i++) {
          const itemContext = {
            ...dataContext,
            derived: { ...(dataContext.derived || {}), item: items[i], itemIndex: i }
          };
          const child = await walkAndMount({
            node: node.itemTemplate,
            parentEl: container,
            dataContext: itemContext,
            primitiveRegistry,
            interactionBus,
            cgNodeId,
            loadPrimitive,
            instances
          });
          if (child) record.children.push(child);
        }
      }
    }

    // Static children.
    for (const childNode of node.children) {
      const child = await walkAndMount({
        node: childNode,
        parentEl: container,
        dataContext,
        primitiveRegistry,
        interactionBus,
        cgNodeId,
        loadPrimitive,
        instances
      });
      if (child) record.children.push(child);
    }
  }

  return record;
}

/**
 * Render a UIGraph for a single CG node.
 *
 * @param {object} opts
 * @param {Element}    opts.root              - DOM element to mount into
 * @param {object}     opts.uiGraph           - UIGraph object with .cgNodeId and .root tree
 * @param {object}     opts.dataContext        - { params, inputs, derived, ctx }
 * @param {object}     [opts.primitiveRegistry] - PrimitiveRegistry instance
 * @param {object}     [opts.interactionBus]   - InteractionBus instance
 * @param {Function}   [opts.loadPrimitive]    - async (primitiveId, manifest) => bundle
 * @returns {{ instances, update, destroy }}
 */
export async function renderUIGraph({
  root,
  uiGraph,
  dataContext,
  primitiveRegistry,
  interactionBus,
  loadPrimitive
} = {}) {
  if (!root) throw new Error("renderUIGraph: root element required");
  if (!isObj(uiGraph)) throw new Error("renderUIGraph: uiGraph required");

  const cgNodeId = String(uiGraph.cgNodeId || "");
  const instances = [];

  await walkAndMount({
    node: uiGraph.root,
    parentEl: root,
    dataContext: dataContext || { params: {}, inputs: {}, derived: {}, ctx: {} },
    primitiveRegistry,
    interactionBus,
    cgNodeId,
    loadPrimitive,
    instances
  });

  async function update(newDataContext) {
    for (const rec of instances) {
      const resolvedParams = resolveParams(rec.node, newDataContext || dataContext);
      if (rec.instance && typeof rec.instance.update === "function") {
        try {
          await rec.instance.update(resolvedParams);
        } catch { /* primitive update failure must not crash the tree */ }
      }
    }
  }

  function destroy() {
    for (const rec of instances) {
      try { rec.instance?.destroy?.(); } catch { /* swallow */ }
    }
    while (root.firstChild) root.removeChild(root.firstChild);
    instances.length = 0;
  }

  return { instances, update, destroy };
}
