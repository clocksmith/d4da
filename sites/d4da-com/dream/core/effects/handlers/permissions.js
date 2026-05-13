// core/effects/handlers/permissions.js
//
// Permission.Query (one-shot), Visibility.Watch (streaming),
// Focus.Watch (streaming).

import { EffectStream } from "../effect-stream.js";

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makePermissionQueryHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (typeof nav?.permissions?.query !== "function") {
      return { ok: false, error: { code: "permission_query.unavailable", message: "Permission.Query: navigator.permissions unavailable" } };
    }
    const permission = String(eff?.args?.permission || "");
    if (!permission) return { ok: false, error: { code: "permission_query.no_name", message: "Permission.Query: args.permission required" } };
    try {
      const status = await nav.permissions.query({ name: permission });
      return { ok: true, permission, state: String(status?.state || "prompt") };
    } catch (err) {
      return { ok: false, error: { code: "permission_query.failed", message: `Permission.Query: ${String(err?.message || err)}` } };
    }
  };
}

export function makeVisibilityWatchHandler({ document: docInjected = null } = {}) {
  return async (eff) => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    if (!doc) return { ok: false, error: { code: "visibility_watch.unavailable", message: "Visibility.Watch: document unavailable" } };
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Visibility.Watch" });
    stream.setMeta({ initial: doc.visibilityState });
    const fn = () => stream.emit({ kind: "visibilitychange", at: new Date().toISOString(), state: doc.visibilityState });
    fn();
    doc.addEventListener?.("visibilitychange", fn);
    return { ok: true, stream, cancel: (reason = "cancel") => { doc.removeEventListener?.("visibilitychange", fn); stream.close(reason); } };
  };
}

export function makeFocusWatchHandler({ window: winInjected = null } = {}) {
  return async (eff) => {
    const w = winInjected || (typeof window !== "undefined" ? window : null);
    if (!w?.addEventListener) return { ok: false, error: { code: "focus_watch.unavailable", message: "Focus.Watch: window unavailable" } };
    const stream = new EffectStream({ effectId: String(eff?.effectId || ""), type: "Focus.Watch" });
    stream.setMeta({ initial: w.document?.hasFocus?.() });
    const onFocus = () => stream.emit({ kind: "focus", at: new Date().toISOString(), focused: true });
    const onBlur = () => stream.emit({ kind: "blur", at: new Date().toISOString(), focused: false });
    w.addEventListener("focus", onFocus);
    w.addEventListener("blur", onBlur);
    return { ok: true, stream, cancel: (reason = "cancel") => { w.removeEventListener("focus", onFocus); w.removeEventListener("blur", onBlur); stream.close(reason); } };
  };
}
