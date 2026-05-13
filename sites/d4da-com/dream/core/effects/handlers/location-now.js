// Location.Now: one-shot geolocation read via navigator.geolocation. Per-call
// consent is the browser permission prompt. Coarse precision drops accuracy
// to ~city-block to discourage over-collection when fine isn't needed.

export function makeLocationNowHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const precision = args.precision === "fine" ? "fine" : "coarse";
    const timeoutMs = Number.isFinite(Number(args.timeoutMs)) ? Math.max(100, Math.floor(Number(args.timeoutMs))) : 10_000;
    const maximumAgeMs = Number.isFinite(Number(args.maximumAgeMs)) ? Math.max(0, Math.floor(Number(args.maximumAgeMs))) : 60_000;

    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav?.geolocation?.getCurrentPosition) {
      throw new Error("Location.Now: navigator.geolocation is unavailable in this runtime");
    }

    const position = await new Promise((resolve, reject) => {
      nav.geolocation.getCurrentPosition(
        (pos) => resolve(pos),
        (err) => reject(err),
        { enableHighAccuracy: precision === "fine", timeout: timeoutMs, maximumAge: maximumAgeMs }
      );
    });

    const c = position?.coords || {};
    let latitude = Number(c.latitude);
    let longitude = Number(c.longitude);
    let accuracy = Number(c.accuracy);
    if (precision === "coarse") {
      latitude = Number(latitude.toFixed(2));
      longitude = Number(longitude.toFixed(2));
      accuracy = Math.max(accuracy, 1000);
    }

    return {
      ok: true,
      precision,
      latitude,
      longitude,
      accuracy,
      altitude: Number.isFinite(c.altitude) ? c.altitude : null,
      heading: Number.isFinite(c.heading) ? c.heading : null,
      speed: Number.isFinite(c.speed) ? c.speed : null,
      capturedAt: position?.timestamp ? new Date(position.timestamp).toISOString() : new Date().toISOString()
    };
  };
}
