import { offlinePackImport } from "../../offline/pack-ops.js";

// Pack.Import effect handler.
//
// Contract:
// - Reads an export artifact from KV (typically namespace "imports") by contentId.
// - Validates blob hashes, writes blobs into the content-addressed blob store (dedupe).
// - Writes the manifest into KV under the provided destination (args.outputs.manifest).
//
// This is the "unpack" path to install an exported pack for offline use.

export function makePackImportHandler({ kv, blobs } = {}) {
  if (!kv) throw new Error("makePackImportHandler: kv required");
  if (!blobs) throw new Error("makePackImportHandler: blobs required");

  return async (eff) => {
    return await offlinePackImport({ args: eff?.args || {}, kv, blobs });
  };
}
