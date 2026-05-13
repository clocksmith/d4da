import { offlinePackBuild } from "../../offline/pack-ops.js";

// Pack.Build effect handler.
//
// Contract:
// - Reads Net.Fetch outcomes from dispatch context by effectId.
// - Stores each included item as a content-addressed blob (sha256(bytes)).
// - Writes a pack manifest to KV (namespace/key in args.outputs.manifest).
// - Writes a portable export artifact to KV (namespace/key in args.outputs.export) that Share.Handoff can download.
//
// This is the "offline pack" implementation:
// - Supports binary media (images/audio/video) by embedding base64 blobs in the export payload.
// - Dedupe is automatic via content-addressed blob IDs (sha256 hex).
// - Progressive packing trims items to satisfy the provided budgets.

export function makePackBuildHandler({ kv, blobs } = {}) {
  if (!kv) throw new Error("makePackBuildHandler: kv required");
  if (!blobs) throw new Error("makePackBuildHandler: blobs required");

  return async (eff, ctx) => {
    return await offlinePackBuild({ args: eff?.args || {}, ctx, kv, blobs });
  };
}
