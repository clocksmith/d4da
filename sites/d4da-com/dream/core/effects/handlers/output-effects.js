// core/effects/handlers/output-effects.js
//
// Speech.Speak, Notify.Badge, Vibrate.Pulse, Display.Wake,
// Display.Fullscreen, Display.PictureInPicture, Display.Orientation.

export function makeSpeechSpeakHandler({ synthesis: synInjected = null, UtteranceCtor = null } = {}) {
  return async (eff) => {
    const args = eff?.args || {};
    const text = typeof args.text === "string" ? args.text : "";
    if (!text) return { ok: false, error: { code: "speech_speak.no_text", message: "Speech.Speak: args.text required" } };
    const syn = synInjected || (typeof speechSynthesis !== "undefined" ? speechSynthesis : null);
    const Utterance = UtteranceCtor || (typeof SpeechSynthesisUtterance === "function" ? SpeechSynthesisUtterance : null);
    if (!syn || typeof Utterance !== "function") return { ok: false, error: { code: "speech_speak.unavailable", message: "Speech.Speak: speechSynthesis unavailable" } };
    const utt = new Utterance(text);
    if (args.languageCode) utt.lang = String(args.languageCode);
    if (args.rate != null) utt.rate = Number(args.rate);
    if (args.pitch != null) utt.pitch = Number(args.pitch);
    if (args.volume != null) utt.volume = Number(args.volume);
    syn.speak(utt);
    return { ok: true, queued: true, text };
  };
}

export function makeNotifyBadgeHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    const count = Number(eff?.args?.count);
    if (!Number.isFinite(count) || count < 0) return { ok: false, error: { code: "notify_badge.bad_count", message: "Notify.Badge: count must be a non-negative integer" } };
    if (count === 0 && typeof nav?.clearAppBadge === "function") {
      await nav.clearAppBadge();
      return { ok: true, count: 0, mode: "clear" };
    }
    if (typeof nav?.setAppBadge === "function") {
      await nav.setAppBadge(count);
      return { ok: true, count, mode: "set" };
    }
    return { ok: false, error: { code: "notify_badge.unavailable", message: "Notify.Badge: Badging API unavailable" } };
  };
}

export function makeVibratePulseHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (typeof nav?.vibrate !== "function") return { ok: false, error: { code: "vibrate.unavailable", message: "Vibrate.Pulse: navigator.vibrate unavailable" } };
    const pattern = Array.isArray(eff?.args?.pattern) ? eff.args.pattern.map((n) => Math.max(0, Math.floor(Number(n) || 0))) : [];
    if (!pattern.length) return { ok: false, error: { code: "vibrate.bad_pattern", message: "Vibrate.Pulse: pattern must be a non-empty integer array" } };
    const ok = nav.vibrate(pattern);
    return { ok: !!ok, pattern };
  };
}

export function makeDisplayWakeHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = navInjected || (typeof navigator !== "undefined" ? navigator : null);
    if (!nav?.wakeLock?.request) return { ok: false, error: { code: "display_wake.unavailable", message: "Display.Wake: WakeLock unavailable" } };
    const sentinel = await nav.wakeLock.request("screen");
    return { ok: true, sentinelId: sentinel?.type || "screen", released: false };
  };
}

export function makeDisplayFullscreenHandler({ document: docInjected = null } = {}) {
  return async () => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    const el = doc?.documentElement;
    if (!el?.requestFullscreen) return { ok: false, error: { code: "display_fullscreen.unavailable", message: "Display.Fullscreen: requestFullscreen unavailable" } };
    await el.requestFullscreen();
    return { ok: true, mode: "fullscreen" };
  };
}

export function makeDisplayPictureInPictureHandler({ document: docInjected = null } = {}) {
  return async () => {
    const doc = docInjected || (typeof document !== "undefined" ? document : null);
    const video = doc?.querySelector?.("video");
    if (!video || typeof video.requestPictureInPicture !== "function") {
      return { ok: false, error: { code: "display_pip.unavailable", message: "Display.PictureInPicture: no <video> element to PiP" } };
    }
    const pipWindow = await video.requestPictureInPicture();
    return { ok: true, width: pipWindow?.width || null, height: pipWindow?.height || null };
  };
}

export function makeDisplayOrientationHandler({ screen: screenInjected = null } = {}) {
  return async (eff) => {
    const scr = screenInjected || (typeof screen !== "undefined" ? screen : null);
    if (!scr?.orientation?.lock) return { ok: false, error: { code: "display_orientation.unavailable", message: "Display.Orientation: screen.orientation.lock unavailable" } };
    const target = String(eff?.args?.orientation || "natural");
    await scr.orientation.lock(target);
    return { ok: true, locked: target };
  };
}
