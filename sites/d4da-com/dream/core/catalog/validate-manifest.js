const ALLOWED_EFFECT_TYPES = new Set([
  "Net.Fetch",
  "Auth.Token.Resolve",
  "Provider.Read",
  "Store.Read",
  "Store.Write",
  "Vault.Read",
  "Vault.Write",
  "UI.Patch",
  "Share.Handoff",
  "Notify",
  "Pack.Build",
  "Pack.Import",
  "Compute.Run",
  "Capture.Photo",
  "Capture.Audio",
  "File.Pick",
  "Location.Now",
  "File.Save",
  "Clipboard.Read",
  "Clipboard.Write",
  "Share.System",
  "Worker.Run",
  "Stream.Open",
  "Notify.System",
  "Sensor.Motion",
  "Sensor.Orientation",
  "Sensor.Magnetometer",
  "Sensor.Light",
  "Sensor.Battery",
  "Sensor.Network",
  "Sensor.Idle",
  "Bluetooth.Connect",
  "Bluetooth.Read",
  "Bluetooth.Write",
  "NFC.Read",
  "NFC.Write",
  "USB.Open",
  "Serial.Open",
  "HID.Open",
  "MIDI.Open",
  "Capture.Screen",
  "Capture.Video",
  "Capture.LiveFrames",
  "Capture.SpeechRecognize",
  "Capture.Continuous",
  "Codec.Encode",
  "Codec.Decode",
  "Speech.Speak",
  "Notify.Badge",
  "Vibrate.Pulse",
  "Display.Wake",
  "Display.Fullscreen",
  "Display.PictureInPicture",
  "Display.Orientation",
  "Directory.Pick",
  "Directory.Watch",
  "File.DragDrop",
  "File.Handle",
  "Auth.Passkey",
  "Auth.Credential",
  "Auth.Federated",
  "Pay.Request",
  "Contact.Pick",
  "Sync.Background",
  "Sync.Periodic",
  "Push.Subscribe",
  "Storage.Persist",
  "Storage.IndexedDB",
  "Storage.Cache",
  "Share.Target",
  "Protocol.Register",
  "Launch.Handle",
  "GPU.Run",
  "GL.Run",
  "WASM.Run",
  "NN.Run",
  "XR.Frame",
  "OffscreenRender",
  "Permission.Query",
  "Visibility.Watch",
  "Focus.Watch",
  "Stream.Subscribe",
  "Stream.Peer",
  "Stream.Broadcast",
  "Stream.Background"
]);

import { isObj } from "../util/helpers.js";

const ALLOWED_PORT_DIRECTIONS = new Set(["in", "out", "event_in", "event_out"]);
const ARGS_PATH_RE = /^\$\.(params|inputs|derived|ctx)(\.[a-zA-Z_][a-zA-Z0-9_]*|\[[0-9]+\])*$/;

function isNonEmptyString(x) {
  return typeof x === "string" && x.length > 0;
}

export function validateComponentManifest(manifest) {
  const errors = [];
  const m = manifest;

  if (!isObj(m)) {
    return { ok: false, errors: ["manifest must be an object"] };
  }
  if (!isNonEmptyString(m.componentId) || m.componentId.length < 3) {
    errors.push("componentId must be a string length>=3");
  }
  if (!isNonEmptyString(m.version)) errors.push("version must be a string");

  if (m.partsCovered !== undefined) {
    if (!Array.isArray(m.partsCovered)) {
      errors.push("partsCovered must be an array");
    } else {
      const seenParts = new Set();
      for (let i = 0; i < m.partsCovered.length; i++) {
        const partId = m.partsCovered[i];
        if (!isNonEmptyString(partId)) {
          errors.push(`partsCovered[${i}] must be a non-empty string`);
          continue;
        }
        if (seenParts.has(partId)) {
          errors.push(`partsCovered[${i}] duplicates '${partId}'`);
        }
        seenParts.add(partId);
      }
    }
  }

  if (!isObj(m.bundle)) errors.push("bundle must be an object");
  else {
    if (!isObj(m.bundle.bundleHash)) errors.push("bundle.bundleHash must be an object");
    else {
      if (m.bundle.bundleHash.alg !== "sha256") errors.push("bundle.bundleHash.alg must be 'sha256'");
      if (!isNonEmptyString(m.bundle.bundleHash.hex) || m.bundle.bundleHash.hex.length < 32) {
        errors.push("bundle.bundleHash.hex must be a hex string length>=32");
      }
    }
    if (!isNonEmptyString(m.bundle.entry)) errors.push("bundle.entry must be a string");
  }

  if (!Array.isArray(m.ports) || m.ports.length < 1) errors.push("ports must be a non-empty array");
  else {
    for (const p of m.ports) {
      if (!isObj(p)) { errors.push("ports[] entries must be objects"); continue; }
      if (!isNonEmptyString(p.portId)) errors.push("ports[].portId must be a string");
      if (!isNonEmptyString(p.direction) || !ALLOWED_PORT_DIRECTIONS.has(p.direction)) {
        errors.push(`ports[].direction must be one of ${Array.from(ALLOWED_PORT_DIRECTIONS).join(", ")}`);
      }
      if (!isNonEmptyString(p.type)) errors.push("ports[].type must be a string");
    }
  }

  if (!isObj(m.params) || !isObj(m.params.schema)) errors.push("params.schema must be an object (JSON Schema fragment)");

  if (!isObj(m.effects) || !Array.isArray(m.effects.envelope)) errors.push("effects.envelope must be an array");
  else {
    for (const t of m.effects.envelope) {
      if (!isNonEmptyString(t) || !ALLOWED_EFFECT_TYPES.has(t)) {
        errors.push(`effects.envelope contains unknown effect type '${String(t)}'`);
      }
    }
  }

  if (isObj(m.effects) && m.effects.interactions !== undefined) {
    if (!Array.isArray(m.effects.interactions)) {
      errors.push("effects.interactions must be an array");
    } else {
      const envelope = new Set(Array.isArray(m.effects?.envelope) ? m.effects.envelope : []);
      for (let i = 0; i < m.effects.interactions.length; i++) {
        const ix = m.effects.interactions[i];
        const prefix = `effects.interactions[${i}]`;
        if (!isObj(ix)) { errors.push(`${prefix} must be an object`); continue; }
        if (!isNonEmptyString(ix.event)) errors.push(`${prefix}.event must be a non-empty string`);
        if (!isNonEmptyString(ix.effectType)) {
          errors.push(`${prefix}.effectType must be a non-empty string`);
        } else if (!envelope.has(ix.effectType)) {
          errors.push(`${prefix}.effectType '${ix.effectType}' is not declared in effects.envelope`);
        }
        if (!isNonEmptyString(ix.argsPath)) {
          errors.push(`${prefix}.argsPath must be a non-empty string`);
        } else if (!ARGS_PATH_RE.test(ix.argsPath)) {
          errors.push(`${prefix}.argsPath '${ix.argsPath}' does not match binding expression pattern`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
