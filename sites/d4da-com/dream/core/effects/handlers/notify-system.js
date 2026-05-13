// Notify.System: shows an OS-level notification via the Notification API.
// Unlike the streaming effects, this is a one-shot effect, but it lives in
// the same "Phase 3 alert intent class" shipment as Stream.Open because
// notification + stream together unlock the chat / monitoring / alert use
// cases.

export function makeNotifySystemHandler({ NotificationCtor = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const title = String(args.title || "").trim();
    if (!title) {
      return { ok: false, error: { code: "notify_system.no_title", message: "Notify.System: args.title required" } };
    }
    const body = typeof args.text === "string" ? args.text : "";
    const tag = typeof args.tag === "string" ? args.tag : "";

    const Ctor = NotificationCtor || (typeof globalThis.Notification === "function" ? globalThis.Notification : null);
    if (typeof Ctor !== "function") {
      return { ok: false, error: { code: "notify_system.unavailable", message: "Notify.System: Notification API unavailable in this runtime" } };
    }
    const permission = String((Ctor.permission ?? "granted")).toLowerCase();
    if (permission !== "granted") {
      return { ok: false, error: { code: "notify_system.permission_denied", message: `Notify.System: permission='${permission}' (request via the browser before dispatch)` } };
    }
    const opts = {};
    if (body) opts.body = body;
    if (tag) opts.tag = tag;
    if (args.icon) opts.icon = String(args.icon);
    const notification = new Ctor(title, opts);
    return {
      ok: true,
      title,
      body,
      tag: notification?.tag || tag,
      shownAt: new Date().toISOString()
    };
  };
}
