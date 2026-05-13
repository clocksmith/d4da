// core/boundary/formal/proof-carrying-checker.js
//
// Independent proof-carrying verifier for boundary decisions. Instead of
// re-running the same JS-checker logic and asserting equality (the previous
// formal_v0 contract), this verifier encodes policy semantics as a flat
// table of propositional rules and walks each effect's decision through a
// small kernel that checks every premise → conclusion step locally.
//
// Soundness contract:
//   - For every "deny" decision the primary checker produces, the verifier
//     must construct a deny-proof (a chain of rule premises that fire under
//     the policy + effect). Otherwise the primary checker is unsound and we
//     surface a proof_unjustified_deny error.
//   - For every "accept" decision, the verifier must FAIL to construct a
//     deny-proof. Otherwise the primary checker missed a denial and we
//     surface a proof_missed_deny error.
//
// The encoding below is *independent* of `core/boundary/js/checker.js`: it
// reads policy + effect from first principles and evaluates each rule's
// guard predicates without invoking any code path the primary checker uses.

function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function asArray(v) { return Array.isArray(v) ? v : []; }
function asNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function asStr(v) { return typeof v === "string" ? v : null; }

// ─── Predicates ─────────────────────────────────────────────────────────
// Each predicate takes (effect, policy, envCaps) and returns true/false.
// Side-effect free; deterministic.

function modeIs(modeKey, value) {
  return ({ policy }) => String(policy?.modes?.[modeKey] || "deny") === value;
}
function effectTypeIs(typeName) {
  return ({ effect }) => effect?.type === typeName;
}
function effectTypeIn(typeNames) {
  const set = new Set(typeNames);
  return ({ effect }) => set.has(effect?.type);
}
function originAllowlistMiss() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Net.Fetch") return false;
    if (policy?.modes?.network !== "allowlist") return false;
    const origin = asStr(effect?.args?.origin);
    if (!origin) return true;
    const allow = asArray(policy?.allowlists?.origins);
    return !allow.includes(origin);
  };
}
function captureKindNotAllowlisted() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Capture.Photo" && effect?.type !== "Capture.Audio") return false;
    const allow = asArray(policy?.allowlists?.captureKinds);
    if (allow.length === 0) return false;
    const kind = effect.type === "Capture.Photo" ? "photo" : "audio";
    return !allow.includes(kind);
  };
}
function captureMaxBytesExceeded() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Capture.Photo" && effect?.type !== "Capture.Audio") return false;
    const max = asNum(policy?.limits?.maxCaptureBytes);
    const requested = asNum(effect?.args?.maxBytes);
    return max != null && requested != null && requested > max;
  };
}
function fileMimeNotAllowlisted() {
  return ({ effect, policy }) => {
    if (effect?.type !== "File.Pick") return false;
    const accepts = asArray(effect?.args?.accept);
    const allow = asArray(policy?.allowlists?.fileMimes);
    if (allow.length === 0 || accepts.length === 0) return false;
    return !accepts.every((m) => allow.includes(String(m)));
  };
}
function fileTotalBytesExceeded() {
  return ({ effect, policy }) => {
    if (effect?.type !== "File.Pick") return false;
    const max = asNum(policy?.limits?.maxFileBytes);
    const requested = asNum(effect?.args?.totalMaxBytes);
    return max != null && requested != null && requested > max;
  };
}
function locationFineUnderCoarseFloor() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Location.Now") return false;
    const floor = asStr(policy?.limits?.locationPrecisionFloor) || "coarse";
    return floor === "coarse" && asStr(effect?.args?.precision) === "fine";
  };
}
function fileSaveMimeNotAllowlisted() {
  return ({ effect, policy }) => {
    if (effect?.type !== "File.Save") return false;
    const allow = asArray(policy?.allowlists?.fileSaveMimes);
    if (allow.length === 0) return false;
    const mime = asStr(effect?.args?.mime);
    if (!mime) return false;
    return !allow.includes(mime);
  };
}
function fileSaveBytesExceeded() {
  return ({ effect, policy }) => {
    if (effect?.type !== "File.Save") return false;
    const max = asNum(policy?.limits?.maxFileSaveBytes);
    const requested = asNum(effect?.args?.bytes);
    return max != null && requested != null && requested > max;
  };
}
function clipboardFormatNotAllowlisted() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Clipboard.Read" && effect?.type !== "Clipboard.Write") return false;
    const allow = asArray(policy?.allowlists?.clipboardFormats);
    if (allow.length === 0) return false;
    const fmt = asStr(effect?.args?.format);
    if (!fmt) return false;
    return !allow.includes(fmt);
  };
}
function clipboardReadBytesExceeded() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Clipboard.Read") return false;
    const max = asNum(policy?.limits?.maxClipboardReadBytes);
    const requested = asNum(effect?.args?.maxReadBytes);
    return max != null && requested != null && requested > max;
  };
}
function streamOriginNotAllowlisted() {
  return ({ effect, policy }) => {
    if (effect?.type !== "Stream.Open") return false;
    if (policy?.modes?.stream !== "allowlist") return false;
    const url = asStr(effect?.args?.url);
    let host = "";
    try { host = url ? new URL(url).host : ""; } catch { host = ""; }
    const allow = asArray(policy?.allowlists?.streamOrigins);
    if (!allow.length) return true;
    return !host || !allow.includes(host);
  };
}

// ─── Deny rules ─────────────────────────────────────────────────────────
// Each rule is { ruleId, code, applies, fires }. `applies` narrows the
// effect type; `fires` is the actual deny condition. Order matters only
// for tie-breaking which deny code surfaces first; the soundness check is
// scope-symmetric (any rule firing => deny).

const DENY_RULES = Object.freeze([
  { ruleId: "mode.network_deny", code: "network.deny", applies: effectTypeIs("Net.Fetch"), fires: modeIs("network", "deny") },
  { ruleId: "mode.network_origin", code: "network.origin", applies: effectTypeIs("Net.Fetch"), fires: originAllowlistMiss() },
  { ruleId: "mode.capture_deny", code: "capture.deny", applies: effectTypeIn(["Capture.Photo", "Capture.Audio", "Capture.Screen", "Capture.Video", "Capture.LiveFrames", "Capture.SpeechRecognize", "Capture.Continuous"]), fires: modeIs("capture", "deny") },
  { ruleId: "capture.kind_allowlist", code: "capture.kind", applies: effectTypeIn(["Capture.Photo", "Capture.Audio"]), fires: captureKindNotAllowlisted() },
  { ruleId: "capture.max_bytes", code: "capture.max_bytes", applies: effectTypeIn(["Capture.Photo", "Capture.Audio"]), fires: captureMaxBytesExceeded() },
  { ruleId: "mode.file_deny", code: "file.deny", applies: effectTypeIn(["File.Pick", "Directory.Pick", "Directory.Watch", "File.DragDrop", "File.Handle"]), fires: modeIs("file", "deny") },
  { ruleId: "file.mime_allowlist", code: "file.mime", applies: effectTypeIs("File.Pick"), fires: fileMimeNotAllowlisted() },
  { ruleId: "file.max_bytes", code: "file.max_bytes", applies: effectTypeIs("File.Pick"), fires: fileTotalBytesExceeded() },
  { ruleId: "mode.location_deny", code: "location.deny", applies: effectTypeIs("Location.Now"), fires: modeIs("location", "deny") },
  { ruleId: "location.precision_floor", code: "location.precision", applies: effectTypeIs("Location.Now"), fires: locationFineUnderCoarseFloor() },
  { ruleId: "mode.file_save_deny", code: "file_save.deny", applies: effectTypeIs("File.Save"), fires: modeIs("fileSave", "deny") },
  { ruleId: "file_save.mime_allowlist", code: "file_save.mime", applies: effectTypeIs("File.Save"), fires: fileSaveMimeNotAllowlisted() },
  { ruleId: "file_save.max_bytes", code: "file_save.max_bytes", applies: effectTypeIs("File.Save"), fires: fileSaveBytesExceeded() },
  { ruleId: "mode.clipboard_deny", code: "clipboard.deny", applies: effectTypeIn(["Clipboard.Read", "Clipboard.Write"]), fires: modeIs("clipboard", "deny") },
  { ruleId: "clipboard.format_allowlist", code: "clipboard.format", applies: effectTypeIn(["Clipboard.Read", "Clipboard.Write"]), fires: clipboardFormatNotAllowlisted() },
  { ruleId: "clipboard.max_read_bytes", code: "clipboard.max_read_bytes", applies: effectTypeIs("Clipboard.Read"), fires: clipboardReadBytesExceeded() },
  { ruleId: "mode.share_deny", code: "share.deny", applies: effectTypeIn(["Share.System", "Share.Target", "Protocol.Register", "Launch.Handle"]), fires: modeIs("share", "deny") },
  { ruleId: "mode.stream_deny", code: "stream.deny", applies: effectTypeIn(["Stream.Open", "Stream.Subscribe", "Stream.Peer", "Stream.Broadcast", "Stream.Background"]), fires: modeIs("stream", "deny") },
  { ruleId: "stream.origin_allowlist", code: "stream.origin", applies: effectTypeIs("Stream.Open"), fires: streamOriginNotAllowlisted() },
  { ruleId: "mode.notify_deny", code: "notify.deny", applies: effectTypeIs("Notify.System"), fires: modeIs("notify", "deny") },
  { ruleId: "mode.sensor_deny", code: "sensor.deny", applies: effectTypeIn(["Sensor.Motion", "Sensor.Orientation", "Sensor.Magnetometer", "Sensor.Light", "Sensor.Battery", "Sensor.Network", "Sensor.Idle"]), fires: modeIs("sensor", "deny") },
  { ruleId: "mode.device_deny", code: "device.deny", applies: effectTypeIn(["Bluetooth.Connect", "Bluetooth.Read", "Bluetooth.Write", "NFC.Read", "NFC.Write", "USB.Open", "Serial.Open", "HID.Open", "MIDI.Open"]), fires: modeIs("device", "deny") },
  { ruleId: "mode.output_deny", code: "output.deny", applies: effectTypeIn(["Speech.Speak", "Notify.Badge", "Vibrate.Pulse", "Display.Wake", "Display.Fullscreen", "Display.PictureInPicture", "Display.Orientation"]), fires: modeIs("output", "deny") },
  { ruleId: "mode.auth_deny", code: "auth.deny", applies: effectTypeIn(["Auth.Passkey", "Auth.Credential", "Auth.Federated", "Pay.Request", "Contact.Pick"]), fires: modeIs("auth", "deny") },
  { ruleId: "mode.background_deny", code: "background.deny", applies: effectTypeIn(["Sync.Background", "Sync.Periodic", "Push.Subscribe", "Storage.Persist", "Storage.IndexedDB", "Storage.Cache"]), fires: modeIs("background", "deny") },
  { ruleId: "mode.introspect_deny", code: "introspect.deny", applies: effectTypeIn(["Permission.Query", "Visibility.Watch", "Focus.Watch"]), fires: modeIs("introspect", "deny") },
  { ruleId: "mode.compute_deny", code: "compute.deny", applies: effectTypeIn(["Codec.Encode", "Codec.Decode", "GPU.Run", "GL.Run", "WASM.Run", "NN.Run", "XR.Frame", "OffscreenRender"]), fires: modeIs("compute", "deny") }
]);

// ─── Verifier kernel ────────────────────────────────────────────────────

function deriveDenyProof({ effect, policy, envCaps }) {
  for (const rule of DENY_RULES) {
    if (!rule.applies({ effect, policy, envCaps })) continue;
    if (rule.fires({ effect, policy, envCaps })) {
      return {
        ruleId: rule.ruleId,
        code: rule.code,
        premises: ["applies(effect.type)", `fires(rule=${rule.ruleId})`],
        conclusion: "deny"
      };
    }
  }
  return null;
}

export function verifyDecision({ policy, eg, decision }) {
  const effects = asArray(eg?.effects);
  const proofs = [];
  const traceViolations = asArray(decision?.trace?.violations);
  const deniedInTrace = new Map();
  for (const v of traceViolations) {
    if (typeof v?.effectId === "string") deniedInTrace.set(v.effectId, v);
  }

  let unjustifiedDenies = 0;
  let missedDenies = 0;
  for (const eff of effects) {
    const proof = deriveDenyProof({ effect: eff, policy, envCaps: null });
    const denyRow = deniedInTrace.get(eff.effectId);
    if (denyRow && !proof) {
      unjustifiedDenies++;
    }
    if (!denyRow && proof) {
      missedDenies++;
    }
    proofs.push({
      effectId: eff.effectId,
      type: eff.type,
      verifierAction: proof ? "deny" : "allow",
      proof: proof || { ruleId: null, code: null, premises: [], conclusion: "allow" },
      primaryAction: denyRow ? "deny" : "allow",
      primaryCode: denyRow?.code || null
    });
  }

  if (unjustifiedDenies > 0) {
    throw new Error(`proof-carrying-checker: ${unjustifiedDenies} primary-deny effect(s) lack a verifier-derivable rule firing (proof_unjustified_deny)`);
  }
  if (missedDenies > 0) {
    throw new Error(`proof-carrying-checker: ${missedDenies} effect(s) the verifier denies were not denied by primary checker (proof_missed_deny)`);
  }

  return {
    theoremId: decision?.kind === "accept" ? "policy_soundness_accept" : "policy_soundness_reject",
    passed: true,
    proofs,
    independentRuleCount: DENY_RULES.length,
    coveredEffectCount: effects.length
  };
}

export { DENY_RULES };
