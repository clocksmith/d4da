// Phase 4: Handoff.Typed effect handler.
//
// A typed cross-app handoff. The compiler validates that a contentTypeId and
// contentSchemaHash are present; the checker decides admissibility against
// policy.allowlists.handoffContentTypes; the handler records the handoff in
// the KV store under namespace "handoffs" so downstream surfaces can
// retrieve and verify the typed payload.
//
// Distinct from Share.Handoff (which is a download/share primitive): typed
// handoff is a structured cross-surface transfer with an explicit type id
// and schema hash committed at compile time.

export function makeHandoffTypedHandler({ kv } = {}) {
  if (!kv) throw new Error("makeHandoffTypedHandler: kv required");

  return async (eff) => {
    const args = eff?.args || {};
    const contentTypeId = String(args.contentTypeId || "");
    if (!contentTypeId) throw new Error("Handoff.Typed: args.contentTypeId required");
    const contentSchemaHash = args.contentSchemaHash;
    if (!contentSchemaHash || typeof contentSchemaHash !== "object" || !contentSchemaHash.hex) {
      throw new Error("Handoff.Typed: args.contentSchemaHash required");
    }
    const contentId = String(args.contentId || `handoff_${eff.effectId}`);
    const targetKind = args.targetKind ? String(args.targetKind) : null;
    const payloadHash = args.payloadHash || null;

    const record = {
      contentTypeId,
      contentSchemaHash,
      contentId,
      effectId: eff.effectId,
      ...(targetKind ? { targetKind } : {}),
      ...(payloadHash ? { payloadHash } : {}),
      recordedAt: new Date().toISOString()
    };

    await kv.set({ namespace: "handoffs", key: contentId, value: record });

    return {
      ok: true,
      contentTypeId,
      contentId,
      ...(targetKind ? { targetKind } : {}),
      contentSchemaHash
    };
  };
}
