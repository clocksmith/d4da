import { sha256HexJSON } from "../util/hash.js";
import { stableStringify } from "../util/stable-json.js";
import { getManifest, manifestAllowsEffect } from "../catalog/catalog.js";

// compileCGtoEG is the narrow waist: it makes effect intent explicit.
//
// v0 rule: effects are sourced from node params (untrusted) and constrained by manifests.
// Components request effects; only the dispatcher can execute them.
export function compileCGtoEG({ cg, manifests, nowIso = null }) {
  if (!cg || typeof cg !== "object") throw new Error("compileCGtoEG: cg required");
  if (!Array.isArray(cg.nodes)) throw new Error("compileCGtoEG: cg.nodes must be array");
  const manifestIndex = manifests;
  const effects = [];
  const edges = [];

  for (const node of cg.nodes) {
    const manifest = getManifest(manifestIndex, node.componentId, node.componentVersion);
    if (!manifest) {
      throw new Error(`compileCGtoEG: missing manifest for ${node.componentId}@${node.componentVersion}`);
    }

    if (manifest.recipe || manifest.synthLineage) {
      throw new Error("compileCGtoEG: synthesized recipes must expand to constituent nodes before compilation");
    }
    const reqs = node?.params?.effectRequests;
    if (!reqs) continue;
    if (!Array.isArray(reqs)) throw new Error("compileCGtoEG: params.effectRequests must be array");

    for (const r of reqs) {
      if (!r || typeof r !== "object") throw new Error("compileCGtoEG: effect request must be object");
      if (typeof r.effectId !== "string" || !r.effectId) throw new Error("compileCGtoEG: effectId required");
      if (typeof r.type !== "string" || !r.type) throw new Error("compileCGtoEG: effect type required");
      if (!manifestAllowsEffect(manifest, r.type)) {
        throw new Error(
          `compileCGtoEG: ${node.componentId}@${node.componentVersion} requested ${r.type} outside declared envelope`
        );
      }

      effects.push({
        effectId: r.effectId,
        type: r.type,
        args: normalizeEffectArgs({ effectType: r.type, args: r.args ?? {}, effectId: r.effectId })
      });

      if (Array.isArray(r.dependsOn)) {
        for (const dep of r.dependsOn) edges.push({ from: dep, to: r.effectId });
      }
    }
  }

  const createdAt = nowIso || new Date().toISOString();
  const eg = {
    graphId: `eg_${sha256HexJSON({ cg: cg.graphId, createdAt }).slice(0, 16)}`,
    createdAt,
    effects,
    edges,
    provenance: {
      compositionGraphHash: { alg: "sha256", hex: sha256HexJSON(cg) }
    }
  };

  return eg;
}

function normalizeEffectArgs({ effectType, args, effectId }) {
  // EffectGraph args are intentionally strict:
  // - Prefer hashes over raw payloads.
  // - Allow raw values to exist in the CG (UI state), but do not embed them in the EG.
  const a = (args && typeof args === "object") ? args : {};

  if (effectType === "Net.Fetch") {
    // If headers/body are provided, hash them and drop raw.
    const out = {};
    if (a.origin != null) out.origin = a.origin;
    if (a.url != null) out.url = a.url;
    if (a.method != null) out.method = a.method;
    if (a.headersHash) out.headersHash = a.headersHash;
    else if (a.headers) out.headersHash = { alg: "sha256", hex: sha256HexJSON(a.headers) };
    if (a.bodyHash) out.bodyHash = a.bodyHash;
    else if (a.body) out.bodyHash = { alg: "sha256", hex: sha256HexJSON(a.body) };
    return out;
  }

  if (effectType === "Store.Read") {
    if (a.namespace == null || a.key == null) {
      throw new Error(`compileCGtoEG: Store.Read ${effectId} requires args.namespace and args.key`);
    }
    return { namespace: a.namespace, key: a.key };
  }

  if (effectType === "Auth.Token.Resolve") {
    const provider = String(a.provider || "");
    if (!provider) {
      throw new Error(`compileCGtoEG: Auth.Token.Resolve ${effectId} requires args.provider`);
    }
    const out = { provider };
    if (a.accountId != null) out.accountId = String(a.accountId);
    if (a.scopesHash) out.scopesHash = a.scopesHash;
    else if (Array.isArray(a.scopes)) {
      const scopes = a.scopes.map((x) => String(x || "").trim()).filter(Boolean).sort((x, y) => x.localeCompare(y));
      out.scopesHash = { alg: "sha256", hex: sha256HexJSON(scopes) };
    }
    if (a.interactive != null) out.interactive = !!a.interactive;
    if (a.audience != null) out.audience = String(a.audience);
    if (a.prompt != null) out.prompt = String(a.prompt);
    return out;
  }

  if (effectType === "Provider.Read") {
    const provider = String(a.provider || "");
    const resource = String(a.resource || "");
    if (!provider) throw new Error(`compileCGtoEG: Provider.Read ${effectId} requires args.provider`);
    if (!resource) throw new Error(`compileCGtoEG: Provider.Read ${effectId} requires args.resource`);
    const out = { provider, resource };
    if (a.accountId != null) out.accountId = String(a.accountId);
    if (a.authEffectId != null) out.authEffectId = String(a.authEffectId);
    if (a.queryHash) out.queryHash = a.queryHash;
    else if ("query" in a) out.queryHash = { alg: "sha256", hex: sha256HexJSON(a.query) };
    return out;
  }

  if (effectType === "Store.Write") {
    // Support authoring CGs with either (valueHash+bytes) or raw value.
    // EG always contains only hashes + sizes.
    let valueHash = a.valueHash;
    let bytes = a.bytes;
    if (!valueHash) {
      if (!("value" in a)) {
        throw new Error(`compileCGtoEG: Store.Write ${effectId} requires args.valueHash or args.value`);
      }
      valueHash = { alg: "sha256", hex: sha256HexJSON(a.value) };
    }
    if (!Number.isFinite(bytes)) {
      if ("value" in a) bytes = stableStringify(a.value).length;
    }
    if (!Number.isFinite(bytes)) {
      throw new Error(`compileCGtoEG: Store.Write ${effectId} requires args.bytes (or args.value to compute bytes)`);
    }
    if (a.namespace == null || a.key == null) {
      throw new Error(`compileCGtoEG: Store.Write ${effectId} requires args.namespace and args.key`);
    }
    return { namespace: a.namespace, key: a.key, valueHash, bytes };
  }

  if (effectType === "Vault.Read") {
    const key = String(a.key || "");
    if (!key) throw new Error(`compileCGtoEG: Vault.Read ${effectId} requires args.key`);
    return { key };
  }

  if (effectType === "Vault.Write") {
    let valueHash = a.valueHash;
    let bytes = a.bytes;
    if (!valueHash) {
      if (!("value" in a)) {
        throw new Error(`compileCGtoEG: Vault.Write ${effectId} requires args.valueHash or args.value`);
      }
      valueHash = { alg: "sha256", hex: sha256HexJSON(a.value) };
    }
    if (!Number.isFinite(bytes)) {
      if ("value" in a) bytes = stableStringify(a.value).length;
    }
    if (!Number.isFinite(bytes)) {
      throw new Error(`compileCGtoEG: Vault.Write ${effectId} requires args.bytes (or args.value to compute bytes)`);
    }
    const key = String(a.key || "");
    if (!key) throw new Error(`compileCGtoEG: Vault.Write ${effectId} requires args.key`);
    const out = { key, valueHash, bytes };
    if (a.ttlSec != null) out.ttlSec = a.ttlSec;
    return out;
  }

  if (effectType === "Notify") {
    const out = {};
    if (a.payloadHash) out.payloadHash = a.payloadHash;
    else if ("payload" in a) out.payloadHash = { alg: "sha256", hex: sha256HexJSON(a.payload) };
    return out;
  }

  if (effectType === "UI.Patch") {
    const out = {};
    if (a.patchHash) out.patchHash = a.patchHash;
    else if ("patch" in a) out.patchHash = { alg: "sha256", hex: sha256HexJSON(a.patch) };
    return out;
  }

  if (effectType === "Share.Handoff") {
    const out = {};
    if (a.target) out.target = a.target;
    if (a.contentId) out.contentId = a.contentId;
    return out;
  }

  // Phase 4: typed handoff effect. Carries a content-type identifier and a
  // schema hash so the receiving surface can validate the payload shape
  // before it lands. Distinct from Share.Handoff (which is a download/share
  // primitive) because typed handoff is a structured cross-app transfer.
  if (effectType === "Handoff.Typed") {
    const contentTypeId = String(a.contentTypeId || "");
    if (!contentTypeId) {
      throw new Error(`compileCGtoEG: Handoff.Typed ${effectId} requires args.contentTypeId`);
    }
    let contentSchemaHash = a.contentSchemaHash;
    if (!contentSchemaHash) {
      if (!("contentSchema" in a)) {
        throw new Error(`compileCGtoEG: Handoff.Typed ${effectId} requires args.contentSchemaHash or args.contentSchema`);
      }
      contentSchemaHash = { alg: "sha256", hex: sha256HexJSON(a.contentSchema) };
    }
    const out = { contentTypeId, contentSchemaHash };
    if (a.targetKind != null) out.targetKind = String(a.targetKind);
    if (a.contentId != null) out.contentId = String(a.contentId);
    if (a.payloadHash) out.payloadHash = a.payloadHash;
    else if ("payload" in a) out.payloadHash = { alg: "sha256", hex: sha256HexJSON(a.payload) };
    return out;
  }

  if (effectType === "Pack.Build") {
    const out = {};
    if (a.packId != null) out.packId = a.packId;
    if (a.createdAt != null) out.createdAt = a.createdAt;

    if (a.budget && typeof a.budget === "object") {
      out.budget = {
        ...(a.budget.totalMaxBytes != null ? { totalMaxBytes: a.budget.totalMaxBytes } : {}),
        ...(a.budget.perItemMaxBytes != null ? { perItemMaxBytes: a.budget.perItemMaxBytes } : {}),
        ...(a.budget.maxItems != null ? { maxItems: a.budget.maxItems } : {})
      };
    }
    // For safety: Pack.Build writes blobs implicitly; require an explicit total budget.
    if (!Number.isFinite(out?.budget?.totalMaxBytes)) {
      throw new Error(`compileCGtoEG: Pack.Build ${effectId} requires args.budget.totalMaxBytes`);
    }

    // Sources: explicit mapping of upstream fetch effectIds to user-visible metadata.
    if (Array.isArray(a.sources)) {
      out.sources = a.sources.map((s) => ({
        fetchEffectId: s?.fetchEffectId,
        url: s?.url,
        ...(s?.title != null ? { title: s.title } : {}),
        ...(s?.mime != null ? { mime: s.mime } : {}),
        ...(s?.priority != null ? { priority: s.priority } : {})
      }));
    }

    // Outputs: explicit write plan (namespaces/keys + per-artifact maxBytes).
    if (a.outputs && typeof a.outputs === "object") {
      const o = {};
      if (a.outputs.manifest) {
        o.manifest = {
          namespace: a.outputs.manifest.namespace,
          key: a.outputs.manifest.key,
          maxBytes: a.outputs.manifest.maxBytes
        };
      }
      if (a.outputs.export) {
        o.export = {
          namespace: a.outputs.export.namespace,
          key: a.outputs.export.key,
          maxBytes: a.outputs.export.maxBytes,
          ...(a.outputs.export.mime != null ? { mime: a.outputs.export.mime } : {}),
          ...(a.outputs.export.filename != null ? { filename: a.outputs.export.filename } : {}),
          ...(a.outputs.export.title != null ? { title: a.outputs.export.title } : {})
        };
      }
      out.outputs = o;
    }

    return out;
  }

  if (effectType === "Pack.Import") {
    const out = {};
    if (a.contentId != null) out.contentId = a.contentId;
    if (a.source && typeof a.source === "object") {
      out.source = { ...(a.source.namespace != null ? { namespace: a.source.namespace } : {}) };
    }
    if (a.budget && typeof a.budget === "object") {
      out.budget = {
        ...(a.budget.totalMaxBytes != null ? { totalMaxBytes: a.budget.totalMaxBytes } : {}),
        ...(a.budget.perItemMaxBytes != null ? { perItemMaxBytes: a.budget.perItemMaxBytes } : {}),
        ...(a.budget.maxItems != null ? { maxItems: a.budget.maxItems } : {})
      };
    }
    if (!Number.isFinite(out?.budget?.totalMaxBytes)) {
      throw new Error(`compileCGtoEG: Pack.Import ${effectId} requires args.budget.totalMaxBytes`);
    }
    if (a.outputs && typeof a.outputs === "object" && a.outputs.manifest) {
      out.outputs = {
        manifest: {
          namespace: a.outputs.manifest.namespace,
          key: a.outputs.manifest.key,
          maxBytes: a.outputs.manifest.maxBytes
        }
      };
    }
    return out;
  }

  if (effectType === "Compute.Run") {
    const opId = String(a.opId || "");
    if (!opId) throw new Error(`compileCGtoEG: Compute.Run ${effectId} requires args.opId`);

    const params = (a.params && typeof a.params === "object") ? a.params : {};
    const out = { opId };

    // Keep params explicit and reasonably bounded. Compute.Run is reserved for deterministic
    // dataflow ops (no side-effect semantics beyond what is declared in args.plan).
    if (opId === "data.ingest.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} data.ingest.v0 requires params.sourceEffectId`);
      out.params = {
        sourceEffectId: src,
        ...(params.format != null ? { format: String(params.format) } : {}),
        ...(params.maxRows != null ? { maxRows: params.maxRows } : {})
      };
    } else if (opId === "xform.map.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.map.v0 requires params.sourceEffectId`);
      out.params = {
        sourceEffectId: src,
        ...(Array.isArray(params.select) ? { select: params.select.map(String) } : {})
      };
    } else if (opId === "xform.filter.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.filter.v0 requires params.sourceEffectId`);
      out.params = {
        sourceEffectId: src,
        ...(Array.isArray(params.where) ? { where: params.where } : {})
      };
    } else if (opId === "xform.dedupe.v0") {
      const src = String(params.sourceEffectId || "");
      const keyField = String(params.keyField || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.dedupe.v0 requires params.sourceEffectId`);
      if (!keyField) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.dedupe.v0 requires params.keyField`);
      out.params = { sourceEffectId: src, keyField };
    } else if (opId === "xform.schema_map.v0") {
      const src = String(params.sourceEffectId || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.schema_map.v0 requires params.sourceEffectId`);
      const fields = (params.fields && typeof params.fields === "object") ? params.fields : {};
      out.params = { sourceEffectId: src, fields };
    } else if (opId === "xform.join.v0") {
      const leftEffectId = String(params.leftEffectId || "");
      const rightEffectId = String(params.rightEffectId || "");
      const on = (params.on && typeof params.on === "object") ? params.on : {};
      const leftKey = String(on.leftKey || "");
      const rightKey = String(on.rightKey || "");
      if (!leftEffectId || !rightEffectId) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.join.v0 requires leftEffectId/rightEffectId`);
      if (!leftKey || !rightKey) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.join.v0 requires on.leftKey/on.rightKey`);
      out.params = {
        leftEffectId,
        rightEffectId,
        on: { leftKey, rightKey },
        ...(params.how != null ? { how: String(params.how) } : {}),
        ...(Array.isArray(params.suffixes) ? { suffixes: params.suffixes.map(String) } : {})
      };
    } else if (opId === "xform.aggregate.v0") {
      const src = String(params.sourceEffectId || "");
      const groupBy = String(params.groupBy || "");
      if (!src) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.aggregate.v0 requires params.sourceEffectId`);
      if (!groupBy) throw new Error(`compileCGtoEG: Compute.Run ${effectId} xform.aggregate.v0 requires params.groupBy`);
      out.params = {
        sourceEffectId: src,
        groupBy,
        ...(Array.isArray(params.metrics) ? { metrics: params.metrics } : {})
      };
    } else {
      // Unknown opId is allowed but params are dropped to keep EG stable.
      out.params = {};
    }

    // Plan is what the policy boundary checks for Compute.Run (writes + budgets).
    const p = (a.plan && typeof a.plan === "object") ? a.plan : null;
    if (p) {
      const plan = {};
      if (Array.isArray(p.writes)) {
        plan.writes = p.writes.map((w) => ({
          namespace: w?.namespace,
          key: w?.key,
          maxBytes: w?.maxBytes
        }));
      }
      if (p.budget && typeof p.budget === "object") {
        plan.budget = {
          ...(p.budget.totalMaxBytes != null ? { totalMaxBytes: p.budget.totalMaxBytes } : {}),
          ...(p.budget.perItemMaxBytes != null ? { perItemMaxBytes: p.budget.perItemMaxBytes } : {}),
          ...(p.budget.maxItems != null ? { maxItems: p.budget.maxItems } : {})
        };
      }
      out.plan = plan;
    }

    return out;
  }

  // Unknown effect type (should not happen due to manifest envelope enum, but keep defensive).
  return {};
}
