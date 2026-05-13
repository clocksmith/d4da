// core/runtime/receipt-ui-prompt.js
//
// Builds a "why is dream asking for X" prompt that the renderer surfaces
// before the browser's per-effect permission dialog fires. Inputs are the
// committed receipt + the effect about to dispatch; output is a structured
// reason payload the UI can render alongside the permission ask, plus a
// short, deterministic fallback message.

const REASON_BY_EFFECT_TYPE = Object.freeze({
  "Capture.Photo": "Capture a photo to extract structured data on this device.",
  "Capture.Audio": "Record a short clip to transcribe locally.",
  "Capture.Video": "Capture a short video clip for the active intent.",
  "Capture.Screen": "Capture a screen frame to extract content for the active intent.",
  "Capture.LiveFrames": "Stream camera frames for live extraction.",
  "Capture.SpeechRecognize": "Listen to your voice to drive the active intent.",
  "Capture.Continuous": "Open a long-lived microphone or camera stream for the active intent.",
  "Location.Now": "Read your current location to seed location-aware results.",
  "File.Pick": "Open files you choose so they can be processed locally.",
  "File.Save": "Export results to a file location you pick.",
  "File.Handle": "Register Dream to open files associated with the active intent.",
  "File.DragDrop": "Receive files dropped onto the active surface.",
  "Directory.Pick": "Read a folder you choose so its contents can be processed locally.",
  "Directory.Watch": "Watch a folder you chose for changes.",
  "Clipboard.Read": "Read the system clipboard so you can paste data into the active intent.",
  "Clipboard.Write": "Write the active result to the system clipboard.",
  "Share.System": "Open the system share sheet to send the active result to another app.",
  "Share.Target": "Receive content shared from another app.",
  "Notify.System": "Show an OS notification when the active intent has an update.",
  "Notify.Badge": "Update the app badge count.",
  "Speech.Speak": "Speak a result out loud.",
  "Vibrate.Pulse": "Pulse the device for haptic feedback.",
  "Display.Wake": "Keep the screen awake while the active intent is in progress.",
  "Display.Fullscreen": "Enter fullscreen for the active surface.",
  "Display.PictureInPicture": "Show the active surface in a floating window.",
  "Display.Orientation": "Lock screen orientation for the active surface.",
  "Sensor.Motion": "Read motion data to support the active intent.",
  "Sensor.Orientation": "Read orientation data to support the active intent.",
  "Sensor.Magnetometer": "Read magnetic-field data to support the active intent.",
  "Sensor.Light": "Read ambient light to support the active intent.",
  "Sensor.Battery": "Read battery state to support low-power-mode rendering.",
  "Sensor.Network": "Read network state to support data-saver-mode behaviour.",
  "Sensor.Idle": "Notice when you are away from the device.",
  "Bluetooth.Connect": "Pair with a Bluetooth device to drive the active intent.",
  "Bluetooth.Read": "Read data from a paired Bluetooth device.",
  "Bluetooth.Write": "Write data to a paired Bluetooth device.",
  "NFC.Read": "Read an NFC tag for the active intent.",
  "NFC.Write": "Write an NFC tag for the active intent.",
  "USB.Open": "Open a USB device for the active intent.",
  "Serial.Open": "Open a serial port for the active intent.",
  "HID.Open": "Open a HID device (gamepad, custom keypad) for the active intent.",
  "MIDI.Open": "Open MIDI devices for the active intent.",
  "Auth.Passkey": "Sign in with a passkey for the active intent.",
  "Auth.Credential": "Use a saved credential to sign you in.",
  "Auth.Federated": "Use a federated identity provider to sign you in.",
  "Pay.Request": "Process a payment for the active intent.",
  "Contact.Pick": "Pick a contact to send the active result to.",
  "Sync.Background": "Retry network work in the background when connectivity returns.",
  "Sync.Periodic": "Refresh data in the background on a schedule.",
  "Push.Subscribe": "Subscribe to server-initiated wake-ups for the active intent.",
  "Storage.Persist": "Mark this app's storage as persistent so the OS does not evict it.",
  "Storage.IndexedDB": "Store structured data locally for the active intent.",
  "Storage.Cache": "Cache assets locally to support offline use.",
  "Stream.Open": "Open a long-lived WebSocket connection for the active intent.",
  "Stream.Subscribe": "Subscribe to a server-sent-events stream for the active intent.",
  "Stream.Peer": "Open a peer-to-peer data channel for the active intent.",
  "Stream.Broadcast": "Synchronise across this app's open tabs.",
  "Stream.Background": "Resume a large download in the background.",
  "Visibility.Watch": "Notice when the tab becomes visible or hidden.",
  "Focus.Watch": "Notice when the window gains or loses focus.",
  "Permission.Query": "Inspect a permission state without prompting.",
  "Worker.Run": "Run compute off the main thread to keep the UI responsive.",
  "Codec.Encode": "Encode media for the active intent.",
  "Codec.Decode": "Decode media for the active intent.",
  "GPU.Run": "Run a GPU compute kernel for the active intent.",
  "GL.Run": "Run a WebGL compute kernel for the active intent.",
  "WASM.Run": "Run a WebAssembly module for the active intent.",
  "NN.Run": "Run a neural-network inference for the active intent.",
  "XR.Frame": "Open an XR session for the active intent.",
  "OffscreenRender": "Render off the main thread to keep the UI responsive.",
  "Protocol.Register": "Register Dream as a handler for a custom protocol.",
  "Launch.Handle": "Resume on app launch with the file or URL that started this session."
});

function describeIntent(receipt) {
  const reqs = receipt?.inputs?.intentRevisionHash;
  return typeof reqs === "string" && reqs ? `intent revision ${reqs.slice(0, 12)}...` : "the active intent";
}

export function buildReceiptUiPrompt({ effect, receipt, intentText = null } = {}) {
  if (!effect || typeof effect !== "object") {
    throw new Error("buildReceiptUiPrompt: effect required");
  }
  const type = String(effect.type || "");
  const reason = REASON_BY_EFFECT_TYPE[type] || `Run an effect of type '${type}' for the active intent.`;
  const intentLabel = intentText && typeof intentText === "string" && intentText.trim()
    ? intentText.trim()
    : describeIntent(receipt);
  return {
    effectType: type,
    effectId: String(effect.effectId || ""),
    intentLabel,
    reason,
    detail: `Dream is asking for "${type}" because of ${intentLabel}.`,
    receiptId: String(receipt?.receiptId || ""),
    intentRevisionHash: String(receipt?.inputs?.intentRevisionHash || ""),
    actions: ["allow", "deny", "deny_and_explain"]
  };
}
