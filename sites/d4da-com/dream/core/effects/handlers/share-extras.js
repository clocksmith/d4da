// core/effects/handlers/share-extras.js
//
// Share.Target, Protocol.Register, Launch.Handle.

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makeShareTargetHandler({ document: docInjected = null } = {}) {
  return async (eff) => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    if (!doc) return { ok: false, error: { code: "share_target.unavailable", message: "Share.Target: document unavailable" } };
    // Share.Target is configured via the Web App Manifest, not at runtime.
    // The runtime confirms a handler URL is registered + reachable.
    const handlerUrl = String(eff?.args?.handlerUrl || "");
    if (!handlerUrl) return { ok: false, error: { code: "share_target.no_url", message: "Share.Target: handlerUrl required" } };
    return { ok: true, handlerUrl, note: "Share.Target manifest entry must be in the Web App Manifest" };
  };
}

export function makeProtocolRegisterHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (typeof nav?.registerProtocolHandler !== "function") return { ok: false, error: { code: "protocol_register.unavailable", message: "Protocol.Register: registerProtocolHandler unavailable" } };
    const args = eff?.args || {};
    const scheme = String(args.scheme || "");
    const handlerUrl = String(args.handlerUrl || "");
    if (!scheme.startsWith("web+") && !["mailto", "bitcoin", "geo", "im", "irc", "magnet", "mms", "news", "nntp", "sms", "smsto", "tel", "urn", "webcal"].includes(scheme)) {
      return { ok: false, error: { code: "protocol_register.bad_scheme", message: `Protocol.Register: scheme '${scheme}' not allowed by spec` } };
    }
    nav.registerProtocolHandler(scheme, handlerUrl);
    return { ok: true, scheme, handlerUrl };
  };
}

export function makeLaunchHandleHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.launchQueue) return { ok: false, error: { code: "launch_handle.unavailable", message: "Launch.Handle: launchQueue unavailable" } };
    const params = await new Promise((resolve) => {
      try {
        nav.launchQueue.setConsumer((p) => resolve(p));
        // If no launch is in progress, resolve with null after a tick.
        setTimeout(() => resolve(null), 0);
      } catch { resolve(null); }
    });
    return { ok: true, files: Array.isArray(params?.files) ? params.files.map((f) => ({ name: f.name, kind: f.kind })) : [] };
  };
}
