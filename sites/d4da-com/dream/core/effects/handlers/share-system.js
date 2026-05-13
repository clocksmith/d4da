// Share.System: opens the OS-native share sheet via navigator.share.
// Required: navigator.share. The browser blocks navigator.share unless
// invoked from a recent user-gesture, which the policy boundary doesn't
// model; that constraint is enforced by the runtime, not the checker.

function readUpstreamForShare(ctx, sourceEffectId) {
  if (!sourceEffectId || !ctx?.getOutcome) return null;
  const outcome = ctx.getOutcome(String(sourceEffectId));
  if (!outcome || typeof outcome !== "object") return null;
  const value = outcome.value !== undefined ? outcome.value : outcome;
  if (!value || typeof value !== "object") return null;
  return value;
}

export function makeShareSystemHandler({ navigator: navInjected = null } = {}) {
  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    let title = typeof args.title === "string" ? args.title : "";
    let text = typeof args.text === "string" ? args.text : "";
    let shareUrl = typeof args.shareUrl === "string" ? args.shareUrl : "";

    if ((!text && !shareUrl) && args.sourceEffectId) {
      const upstream = readUpstreamForShare(ctx, args.sourceEffectId);
      if (upstream) {
        if (!text && typeof upstream.text === "string") text = upstream.text;
        if (!text && typeof upstream.plainText === "string") text = upstream.plainText;
        if (!shareUrl && typeof upstream.url === "string") shareUrl = upstream.url;
        if (!title && typeof upstream.title === "string") title = upstream.title;
      }
    }

    if (!title && !text && !shareUrl) {
      return { ok: false, error: { code: "share.no_input", message: "Share.System: at least one of title/text/shareUrl required" } };
    }

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (typeof nav?.share !== "function") {
      throw new Error("Share.System: navigator.share is unavailable in this runtime");
    }
    const payload = {};
    if (title) payload.title = title;
    if (text) payload.text = text;
    if (shareUrl) payload.url = shareUrl;
    await nav.share(payload);
    return { ok: true, shared: { hasTitle: !!title, hasText: !!text, hasUrl: !!shareUrl } };
  };
}
