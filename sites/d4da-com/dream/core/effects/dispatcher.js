import { sha256HexJSON } from "../util/hash.js";
import { EffectStream, EffectStreamRegistry, isStreamingEffectType } from "./effect-stream.js";
import { pickRetryPolicy, computeBackoffMs, isRetryableOutcome, DEFAULT_RETRY_POLICY } from "./retry-policy.js";
import { CostMeter } from "./cost-meter.js";

// Resolve a dotted field path (e.g. "latitude" or "coords.lat") against an
// outcome value. Returns the resolved primitive value, or null if any step is
// missing/non-object.
function resolveBindingField(value, field) {
  if (!value || typeof value !== "object") return null;
  const parts = String(field || "").split(".");
  let cur = value;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return null;
    cur = cur[p];
  }
  return cur;
}

// Substitute ${ref} placeholders in a Net.Fetch urlTemplate using upstream
// outcomes. Returns the resolved URL string, throwing on any failure (the
// checker has already validated structure; failures here are runtime drift).
function resolveUrlTemplate({ effect, outcomesById }) {
  const args = effect?.args || {};
  const tpl = String(args.urlTemplate || "");
  const bindings = Array.isArray(args.urlTemplateBindings) ? args.urlTemplateBindings : [];
  let resolved = tpl;
  for (const b of bindings) {
    const ref = String(b?.ref || "");
    const sourceEffectId = String(b?.sourceEffectId || "");
    const field = String(b?.field || "");
    const entry = outcomesById.get(sourceEffectId);
    if (!entry) {
      throw new Error(`dispatch: urlTemplate binding sourceEffectId '${sourceEffectId}' has no upstream outcome`);
    }
    const raw = resolveBindingField(entry.outcome, field);
    if (raw === null || raw === undefined) {
      throw new Error(`dispatch: urlTemplate binding '${ref}' resolved to null/undefined for ${sourceEffectId}.${field}`);
    }
    if (typeof raw === "object") {
      throw new Error(`dispatch: urlTemplate binding '${ref}' must resolve to a primitive, got ${typeof raw}`);
    }
    if (typeof raw === "string" && raw.length > 1024) {
      throw new Error(`dispatch: urlTemplate binding '${ref}' value exceeds 1024 chars`);
    }
    const encoded = encodeURIComponent(String(raw));
    resolved = resolved.split("${" + ref + "}").join(encoded);
  }
  if (resolved.includes("${")) {
    throw new Error("dispatch: urlTemplate contains unresolved placeholders after substitution");
  }
  return resolved;
}

// If an effect is a Net.Fetch with a urlTemplate, return a shallow-cloned
// effect whose args.url is the substituted concrete URL. Otherwise return the
// original effect unchanged.
function withResolvedFetchUrl(effect, outcomesById) {
  if (effect?.type !== "Net.Fetch") return effect;
  if (!effect?.args?.urlTemplate) return effect;
  const url = resolveUrlTemplate({ effect, outcomesById });
  return { ...effect, args: { ...effect.args, url } };
}

// EffectDispatcher: the only choke point for side effects.
// In production, handlers live in adapters (DOM, fetch, OPFS, etc).
//
// Revision binding (Phase 1): when the caller supplies an
// `expectedIntentRevisionHash`, the dispatcher requires a CommittedReceipt —
// scope === "committed" plus matching intentRevisionHash / effectGraphHash /
// policyHash in receipt.inputs. This is the only path that grants authority
// to a speculatively-pre-planned revision.
//
// Independent of the binding check, any receipt carrying scope === "speculative"
// is hard-rejected. Speculation never dispatches, regardless of caller opt-in.
export class EffectDispatcher {
  constructor({ handlers, auditSink, sandbox, streamRegistry, retryPolicy, costMeter } = {}) {
    this.handlers = handlers || {};
    this.auditSink = auditSink || null;
    this.sandbox = normalizeSandboxConfig(sandbox);
    this.streamRegistry = streamRegistry instanceof EffectStreamRegistry
      ? streamRegistry
      : new EffectStreamRegistry();
    this.defaultRetryPolicy = retryPolicy || DEFAULT_RETRY_POLICY;
    this.costMeter = costMeter instanceof CostMeter ? costMeter : new CostMeter();
  }

  // Registry exposed for callers that want to subscribe to streaming effect
  // outcomes (UIGraph rendering, cancel propagation on unmount, audit
  // visibility into open long-lived effects). closeAll(reason) is the cancel
  // path: the renderer should call it on unmount.
  get streams() { return this.streamRegistry; }
  get costs() { return this.costMeter; }

  dispatchSync({ policy, eg, receipt, expectedIntentRevisionHash, experienceGraph = null }) {
    if (!receipt || receipt.status !== "accept" && receipt.status !== "accept_with_warnings") {
      throw new Error("dispatch: receipt required");
    }
    assertDispatchableScope(receipt);
    const egHash = sha256HexJSON(eg);
    if (receipt?.inputs?.effectGraphHash && receipt.inputs.effectGraphHash !== egHash) {
      throw new Error("dispatch: receipt does not match effect graph");
    }
    const policyHash = sha256HexJSON(policy);
    if (receipt?.policy?.policyHash && receipt.policy.policyHash !== policyHash) {
      throw new Error("dispatch: receipt does not match policy");
    }
    if (receipt?.inputs?.policyHash && receipt.inputs.policyHash !== policyHash) {
      throw new Error("dispatch: receipt inputs.policyHash does not match policy");
    }
    assertRevisionBinding({ receipt, expectedIntentRevisionHash });

    const outcomes = [];
    const outcomesById = new Map();
    for (const rawEffect of orderedEffects(eg)) {
      assertSandboxEffectAllowed(rawEffect, this.sandbox);
      const handler = this.handlers[rawEffect.type];
      if (!handler) throw new Error(`dispatch: no handler for ${rawEffect.type}`);
      const ctx = makeDispatchContext({ policy, eg, receipt, outcomesById, experienceGraph });
      const effect = withResolvedFetchUrl(rawEffect, outcomesById);
      const outcome = handler(effect, ctx);
      if (outcome && typeof outcome.then === "function") {
        throw new Error(`dispatchSync: handler for ${effect.type} returned Promise; use dispatch()`);
      }
      let serializableOutcome = outcome;
      if (outcome && typeof outcome === "object" && outcome.stream instanceof EffectStream) {
        // Streaming-effect path: register the live EffectStream and replace
        // it in the downstream outcome with a serializable handle. Cancel is
        // dropped from the outcome too (the registry holds the cancel via
        // EffectStream.close), so sandbox serialization stays clean.
        this.streamRegistry.add(outcome.stream);
        const { stream, cancel: _cancel, ...rest } = outcome;
        serializableOutcome = {
          ...rest,
          stream: { effectId: stream.effectId, type: stream.type, meta: stream.meta || null }
        };
      } else if (isStreamingEffectType(effect.type) && outcome && typeof outcome === "object" && outcome.ok !== false) {
        // Streaming-typed effects must produce a stream handle; reject otherwise.
        throw new Error(`dispatch: streaming effect ${effect.type}/${effect.effectId} must return { stream: EffectStream }`);
      }
      const entry = {
        effectId: effect.effectId,
        type: effect.type,
        ok: true,
        outcome: serializeSandboxOutcome(serializableOutcome, { sandbox: this.sandbox, effect })
      };
      outcomes.push(entry);
      outcomesById.set(effect.effectId, entry);
      this.auditSink?.({ at: Date.now(), kind: "effect_outcome", effectId: effect.effectId, type: effect.type, ok: true });
    }

    return outcomes;
  }

  async dispatch({ policy, eg, receipt, expectedIntentRevisionHash, experienceGraph = null }) {
    if (!receipt || receipt.status !== "accept" && receipt.status !== "accept_with_warnings") {
      throw new Error("dispatch: receipt required");
    }
    assertDispatchableScope(receipt);
    const egHash = sha256HexJSON(eg);
    if (receipt?.inputs?.effectGraphHash && receipt.inputs.effectGraphHash !== egHash) {
      throw new Error("dispatch: receipt does not match effect graph");
    }
    const policyHash = sha256HexJSON(policy);
    if (receipt?.policy?.policyHash && receipt.policy.policyHash !== policyHash) {
      throw new Error("dispatch: receipt does not match policy");
    }
    if (receipt?.inputs?.policyHash && receipt.inputs.policyHash !== policyHash) {
      throw new Error("dispatch: receipt inputs.policyHash does not match policy");
    }
    assertRevisionBinding({ receipt, expectedIntentRevisionHash });

    const outcomes = [];
    const outcomesById = new Map();
    for (const rawEffect of orderedEffects(eg)) {
      assertSandboxEffectAllowed(rawEffect, this.sandbox);
      const handler = this.handlers[rawEffect.type];
      if (!handler) throw new Error(`dispatch: no handler for ${rawEffect.type}`);
      const ctx = makeDispatchContext({ policy, eg, receipt, outcomesById, experienceGraph });
      const retryPolicy = pickRetryPolicy({ effect: rawEffect, defaultPolicy: this.defaultRetryPolicy });
      const effect = withResolvedFetchUrl(rawEffect, outcomesById);
      let attempt = 0;
      let outcome;
      while (true) {
        attempt += 1;
        const promise = Promise.resolve().then(() => handler(effect, ctx));
        outcome = await withTimeout(promise, {
          timeoutMs: this.sandbox.timeoutMs,
          effect
        });
        if (!isRetryableOutcome(outcome, retryPolicy) || attempt > retryPolicy.maxRetries) break;
        const backoff = computeBackoffMs(attempt, retryPolicy);
        this.auditSink?.({ at: Date.now(), kind: "effect_retry", effectId: effect.effectId, type: effect.type, attempt, backoffMs: backoff, code: outcome?.error?.code || null });
        if (backoff > 0) await new Promise((r) => setTimeout(r, backoff));
      }
      let serializableOutcome = outcome;
      if (outcome && typeof outcome === "object" && outcome.stream instanceof EffectStream) {
        // Streaming-effect path: register the live EffectStream and replace
        // it in the downstream outcome with a serializable handle. Cancel is
        // dropped from the outcome too (the registry holds the cancel via
        // EffectStream.close), so sandbox serialization stays clean.
        this.streamRegistry.add(outcome.stream);
        const { stream, cancel: _cancel, ...rest } = outcome;
        serializableOutcome = {
          ...rest,
          stream: { effectId: stream.effectId, type: stream.type, meta: stream.meta || null }
        };
      } else if (isStreamingEffectType(effect.type) && outcome && typeof outcome === "object" && outcome.ok !== false) {
        // Streaming-typed effects must produce a stream handle; reject otherwise.
        throw new Error(`dispatch: streaming effect ${effect.type}/${effect.effectId} must return { stream: EffectStream }`);
      }
      // Cost meter: record per-effect costs (network bytes, capture seconds,
      // compute units). Aggregated totals are exposed via dispatcher.costs.
      const cost = this.costMeter.record({ effectId: effect.effectId, type: effect.type, outcome: serializableOutcome });
      const entry = {
        effectId: effect.effectId,
        type: effect.type,
        ok: true,
        outcome: serializeSandboxOutcome(serializableOutcome, { sandbox: this.sandbox, effect })
      };
      outcomes.push(entry);
      outcomesById.set(effect.effectId, entry);
      this.auditSink?.({ at: Date.now(), kind: "effect_outcome", effectId: effect.effectId, type: effect.type, ok: true, attempts: attempt, cost });
    }

    return outcomes;
  }
}

function makeDispatchContext({ policy, eg, receipt, outcomesById, experienceGraph = null }) {
  return {
    policy,
    eg,
    receipt,
    experienceGraph,
    // Returns the previously-produced outcome entry for an effectId, or null.
    getOutcomeEntry: (effectId) => outcomesById.get(effectId) || null,
    // Returns the outcome payload for an effectId, or null.
    getOutcome: (effectId) => outcomesById.get(effectId)?.outcome ?? null
  };
}

function orderedEffects(eg) {
  const effects = Array.isArray(eg?.effects) ? eg.effects : [];
  const edges = Array.isArray(eg?.edges) ? eg.edges : [];
  if (!edges.length) return effects;

  const byId = new Map();
  for (const e of effects) byId.set(e.effectId, e);

  const inDeg = new Map();
  const outs = new Map();
  for (const e of effects) {
    inDeg.set(e.effectId, 0);
    outs.set(e.effectId, []);
  }

  for (const ed of edges) {
    const from = ed?.from;
    const to = ed?.to;
    if (!byId.has(from) || !byId.has(to)) {
      throw new Error(`dispatch: edge references missing effectId (${from} -> ${to})`);
    }
    outs.get(from).push(to);
    inDeg.set(to, (inDeg.get(to) || 0) + 1);
  }

  // Stable Kahn: seed queue in original effect order.
  const queue = [];
  for (const e of effects) {
    if ((inDeg.get(e.effectId) || 0) === 0) queue.push(e.effectId);
  }

  const out = [];
  const pushed = new Set(queue);
  while (queue.length) {
    const id = queue.shift();
    out.push(byId.get(id));
    for (const nxt of outs.get(id) || []) {
      inDeg.set(nxt, (inDeg.get(nxt) || 0) - 1);
      if ((inDeg.get(nxt) || 0) === 0 && !pushed.has(nxt)) {
        queue.push(nxt);
        pushed.add(nxt);
      }
    }
  }

  if (out.length !== effects.length) {
    throw new Error("dispatch: effect dependency cycle (or disconnected in-degree state)");
  }

  return out;
}

function normalizeSandboxConfig(sandbox) {
  if (!sandbox || typeof sandbox !== "object") {
    return {
      enabled: false,
      allowEffectTypes: null,
      timeoutMs: 0,
      serializeOutcomes: false,
      maxOutcomeBytes: 0
    };
  }
  const src = (sandbox && typeof sandbox === "object") ? sandbox : {};
  const allowEffectTypes = Array.isArray(src.allowEffectTypes)
    ? Array.from(new Set(src.allowEffectTypes.map(String).filter(Boolean)))
    : null;
  return {
    enabled: true,
    allowEffectTypes,
    timeoutMs: Number.isFinite(src.timeoutMs) ? Math.max(0, Math.floor(Number(src.timeoutMs))) : 0,
    serializeOutcomes: src.serializeOutcomes !== false,
    maxOutcomeBytes: Number.isFinite(src.maxOutcomeBytes)
      ? Math.max(0, Math.floor(Number(src.maxOutcomeBytes)))
      : 0
  };
}

function assertSandboxEffectAllowed(effect, sandbox) {
  if (!sandbox?.enabled) return;
  if (!sandbox?.allowEffectTypes) return;
  if (!sandbox.allowEffectTypes.includes(effect.type)) {
    throw new Error(`dispatch: sandbox blocked effect type ${effect.type}`);
  }
}

function sandboxReplacer(_key, value) {
  if (typeof value === "function") {
    throw new Error("sandbox outcome serialization failed: function values are not allowed");
  }
  if (typeof value === "symbol") {
    throw new Error("sandbox outcome serialization failed: symbol values are not allowed");
  }
  if (typeof value === "bigint") {
    throw new Error("sandbox outcome serialization failed: bigint values are not allowed");
  }
  if (value instanceof ArrayBuffer) {
    return Array.from(new Uint8Array(value));
  }
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return Array.from(value);
  }
  return value;
}

function serializeSandboxOutcome(outcome, { sandbox, effect }) {
  if (!sandbox?.enabled) return outcome;
  if (!sandbox?.serializeOutcomes) return outcome;
  if (outcome == null || typeof outcome === "string" || typeof outcome === "number" || typeof outcome === "boolean") {
    return outcome;
  }
  let encoded = "";
  try {
    encoded = JSON.stringify(outcome, sandboxReplacer);
  } catch (e) {
    throw new Error(`dispatch: sandbox serialization failed for ${effect.type}/${effect.effectId}: ${String(e?.message || e)}`);
  }
  if (typeof encoded !== "string") return null;
  if (sandbox.maxOutcomeBytes > 0 && encoded.length > sandbox.maxOutcomeBytes) {
    throw new Error(
      `dispatch: sandbox outcome exceeds maxOutcomeBytes for ${effect.type}/${effect.effectId} (${encoded.length} > ${sandbox.maxOutcomeBytes})`
    );
  }
  return JSON.parse(encoded);
}

// Hard-rejects any receipt declaring itself speculative. Committed or
// untagged receipts continue through the existing hash guards.
function assertDispatchableScope(receipt) {
  const scope = receipt?.scope;
  if (scope === "speculative") {
    throw new Error("dispatch: speculative receipts are not dispatchable");
  }
  if (scope && scope !== "committed") {
    throw new Error(`dispatch: unknown receipt scope '${scope}'`);
  }
}

// Enforces revision binding when the caller opts in with
// `expectedIntentRevisionHash`. Also verifies that any committed-scoped
// receipt carries the bound hash in its inputs block.
function assertRevisionBinding({ receipt, expectedIntentRevisionHash }) {
  if (expectedIntentRevisionHash != null) {
    if (typeof expectedIntentRevisionHash !== "string" || !/^[0-9a-f]{64}$/.test(expectedIntentRevisionHash)) {
      throw new Error("dispatch: expectedIntentRevisionHash must be sha256 hex");
    }
    if (receipt?.scope !== "committed") {
      throw new Error("dispatch: committed receipt required when expectedIntentRevisionHash is provided");
    }
    const bound = receipt?.inputs?.intentRevisionHash;
    if (!bound) {
      throw new Error("dispatch: committed receipt missing inputs.intentRevisionHash");
    }
    if (bound !== expectedIntentRevisionHash) {
      throw new Error("dispatch: receipt does not match expected intent revision");
    }
  } else if (receipt?.scope === "committed") {
    // Committed receipts always self-describe their revision binding. If the
    // caller didn't ask for revision verification we still verify internal
    // consistency so a malformed commit surfaces immediately.
    if (!receipt?.inputs?.intentRevisionHash) {
      throw new Error("dispatch: committed receipt missing inputs.intentRevisionHash");
    }
  }
}

async function withTimeout(promise, { timeoutMs = 0, effect } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`dispatch: sandbox timeout for ${effect.type}/${effect.effectId} after ${timeoutMs}ms`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer != null) clearTimeout(timer);
  }
}
