// InteractionBus connects primitive UI events to operator effect dispatch.
// It holds a registry of event->effect mappings per CG node, and dispatches
// interaction events by resolving args from the operator's data context.

import { isObj } from "../util/helpers.js";
import { resolveBindExpr } from "./bind-expr.js";

export class InteractionBus {
  constructor() {
    // Map<cgNodeId, Map<eventName, { effectType, argsPath, handler? }[]>>
    this._registry = new Map();
    // Event listeners: Map<string, Set<Function>>
    this._listeners = new Map();
  }

  // Register interaction mappings for a CG node from its manifest's effects.interactions[]
  registerNode({ cgNodeId, interactions, onDispatch } = {}) {
    if (!cgNodeId || typeof cgNodeId !== "string") {
      throw new Error("InteractionBus.registerNode: cgNodeId required");
    }
    if (!Array.isArray(interactions)) return;

    const nodeMap = new Map();
    for (const interaction of interactions) {
      if (!isObj(interaction)) continue;
      const event = String(interaction.event || "");
      const effectType = String(interaction.effectType || "");
      const argsPath = String(interaction.argsPath || "");
      if (!event || !effectType) continue;

      const list = nodeMap.get(event) || [];
      list.push({ effectType, argsPath, handler: onDispatch || null });
      nodeMap.set(event, list);
    }

    this._registry.set(cgNodeId, nodeMap);
  }

  // Unregister all interactions for a CG node
  unregisterNode(cgNodeId) {
    this._registry.delete(cgNodeId);
  }

  // Emit an interaction event from a primitive within a CG node's UIGraph.
  // context: { params, inputs, derived, ctx } for bind expression resolution.
  // Returns array of dispatched effect descriptors.
  emit({ cgNodeId, event, context } = {}) {
    if (!cgNodeId || !event) return [];

    const nodeMap = this._registry.get(cgNodeId);
    if (!nodeMap) return [];

    const mappings = nodeMap.get(event);
    if (!mappings || mappings.length === 0) return [];

    const dispatched = [];
    for (const mapping of mappings) {
      const args = mapping.argsPath
        ? resolveBindExpr(mapping.argsPath, context || {})
        : undefined;

      const descriptor = {
        cgNodeId,
        event,
        effectType: mapping.effectType,
        argsPath: mapping.argsPath,
        args,
      };

      // Call the handler if provided
      if (typeof mapping.handler === "function") {
        try {
          mapping.handler(descriptor);
        } catch {
          // Swallow handler errors — interaction dispatch must not crash the UI
        }
      }

      // Notify global listeners
      const listeners = this._listeners.get("dispatch") || new Set();
      for (const fn of listeners) {
        try { fn(descriptor); } catch { /* swallow */ }
      }

      dispatched.push(descriptor);
    }

    return dispatched;
  }

  // Add a global listener for interaction dispatches
  on(eventType, fn) {
    if (typeof fn !== "function") return;
    if (!this._listeners.has(eventType)) this._listeners.set(eventType, new Set());
    this._listeners.get(eventType).add(fn);
  }

  // Remove a global listener
  off(eventType, fn) {
    const set = this._listeners.get(eventType);
    if (set) set.delete(fn);
  }

  // List all registered nodes
  listRegisteredNodes() {
    return Array.from(this._registry.keys());
  }

  // Get interactions registered for a node
  getNodeInteractions(cgNodeId) {
    const nodeMap = this._registry.get(cgNodeId);
    if (!nodeMap) return [];
    const out = [];
    for (const [event, mappings] of nodeMap.entries()) {
      for (const m of mappings) {
        out.push({ event, effectType: m.effectType, argsPath: m.argsPath });
      }
    }
    return out;
  }

  // Clear all registrations
  clear() {
    this._registry.clear();
    this._listeners.clear();
  }
}
