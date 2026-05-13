import { bytesToBase64 } from "../../core/util/base64.js";
import { makeStoreReadHandler, makeStoreWriteHandler } from "../../core/effects/handlers/store-kv.js";
import { makeShareHandoffHandler } from "../../core/effects/handlers/share-handoff.js";
import { makeHandoffTypedHandler } from "../../core/effects/handlers/handoff-typed.js";
import { makeComputeRunHandler } from "../../core/effects/handlers/compute-run.js";
import { makePackBuildHandler } from "../../core/effects/handlers/pack-build.js";
import { makePackImportHandler } from "../../core/effects/handlers/pack-import.js";
import { makeAuthTokenResolveHandler } from "../../core/effects/handlers/auth-token-resolve.js";
import { makeProviderReadHandler } from "../../core/effects/handlers/provider-read.js";
import { makeVaultReadHandler, makeVaultWriteHandler } from "../../core/effects/handlers/vault-kv.js";
import { makeCapturePhotoHandler } from "../../core/effects/handlers/capture-photo.js";
import { makeCaptureAudioHandler } from "../../core/effects/handlers/capture-audio.js";
import { makeFilePickHandler } from "../../core/effects/handlers/file-pick.js";
import { makeLocationNowHandler } from "../../core/effects/handlers/location-now.js";
import { makeFileSaveHandler } from "../../core/effects/handlers/file-save.js";
import { makeClipboardReadHandler } from "../../core/effects/handlers/clipboard-read.js";
import { makeClipboardWriteHandler } from "../../core/effects/handlers/clipboard-write.js";
import { makeShareSystemHandler } from "../../core/effects/handlers/share-system.js";
import { makeWorkerRunHandler } from "../../core/effects/handlers/worker-run.js";
import { makeStreamOpenHandler } from "../../core/effects/handlers/stream-open.js";
import { makeNotifySystemHandler } from "../../core/effects/handlers/notify-system.js";
import { OAuth2ProviderRegistry } from "../../core/auth/provider-registry.js";
import { makeKvTokenStore, makeVaultTokenStore } from "../../core/auth/oauth2-token-store.js";
import * as sensors from "../../core/effects/handlers/sensors.js";
import * as devices from "../../core/effects/handlers/devices.js";
import * as mediaExtras from "../../core/effects/handlers/media-extras.js";
import * as outputEffects from "../../core/effects/handlers/output-effects.js";
import * as fileExtras from "../../core/effects/handlers/file-extras.js";
import * as authExtras from "../../core/effects/handlers/auth-extras.js";
import * as backgroundEffects from "../../core/effects/handlers/background.js";
import * as shareExtras from "../../core/effects/handlers/share-extras.js";
import * as computeExtras from "../../core/effects/handlers/compute-extras.js";
import * as permissions from "../../core/effects/handlers/permissions.js";
import * as streamsExtras from "../../core/effects/handlers/streams-extras.js";

export const PLATFORM_EFFECT_TYPES = Object.freeze([
  "Net.Fetch",
  "Auth.Token.Resolve",
  "Provider.Read",
  "Store.Read",
  "Store.Write",
  "Vault.Read",
  "Vault.Write",
  "Notify",
  "UI.Patch",
  "Compute.Run",
  "Pack.Build",
  "Pack.Import",
  "Share.Handoff",
  "Handoff.Typed",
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

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isUnsupportedAuthResolverError(error) {
  const message = String(error?.message || error || "");
  return /unsupported provider|no resolver configured|no OAuth2 provider registered/i.test(message);
}

function composeAuthTokenResolvers(primary, fallback) {
  const primaryFn = typeof primary === "function" ? primary : null;
  const fallbackFn = typeof fallback === "function" ? fallback : null;
  if (!primaryFn) return fallbackFn;
  if (!fallbackFn) return primaryFn;
  return async function resolveAuthToken(input, ctx) {
    try {
      return await primaryFn(input, ctx);
    } catch (error) {
      if (!isUnsupportedAuthResolverError(error)) throw error;
      return fallbackFn(input, ctx);
    }
  };
}

export function buildEffectInputsFromCG(cg) {
  const storeWrites = new Map();
  const vaultWrites = new Map();
  const providerReadQueries = new Map();
  const notifies = new Map();
  const uiPatches = new Map();
  for (const node of Array.isArray(cg?.nodes) ? cg.nodes : []) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    for (const req of reqs) {
      if (req?.type === "Store.Write" && isObj(req?.args) && "value" in req.args) {
        storeWrites.set(String(req.effectId), req.args.value);
      }
      if (req?.type === "Notify" && isObj(req?.args) && "payload" in req.args) {
        notifies.set(String(req.effectId), req.args.payload);
      }
      if (req?.type === "UI.Patch" && isObj(req?.args) && "patch" in req.args) {
        uiPatches.set(String(req.effectId), req.args.patch);
      }
      if (req?.type === "Vault.Write" && isObj(req?.args) && "value" in req.args) {
        vaultWrites.set(String(req.effectId), req.args.value);
      }
      if (req?.type === "Provider.Read" && isObj(req?.args) && "query" in req.args) {
        providerReadQueries.set(String(req.effectId), req.args.query);
      }
    }
  }
  return { storeWrites, vaultWrites, providerReadQueries, notifies, uiPatches };
}

function createWebFetchHandler() {
  if (typeof fetch !== "function") {
    throw new Error("createPlatformEffectHandlers: global fetch is not available in this runtime");
  }
  return async (eff) => {
    const url = String(eff?.args?.url || "");
    const method = String(eff?.args?.method || "GET");
    const res = await fetch(url, { method });
    const contentType = res.headers.get("content-type") || "";
    const ab = await res.arrayBuffer();
    const bytes = new Uint8Array(ab);
    const bytesBase64 = bytesToBase64(bytes);
    let text = null;
    if (contentType.startsWith("text/") || contentType.includes("json") || url.endsWith(".html")) {
      try {
        text = new TextDecoder().decode(bytes);
      } catch {
        text = null;
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      mime: contentType,
      bytesBase64,
      ...(text ? { text } : {})
    };
  };
}

async function resolveNodeFetchHandler({
  netFetchHandler = null,
  origin = "",
  repoRootDir = "",
  nodeFetchMode = "fixture"
} = {}) {
  if (typeof netFetchHandler === "function") return netFetchHandler;
  const mode = String(nodeFetchMode || "fixture").trim().toLowerCase();
  if (mode === "live") {
    const { makeNodeLiveFetchHandler } = await import("../node/live-fetch.js");
    return makeNodeLiveFetchHandler();
  }
  if (!origin || !repoRootDir) {
    throw new Error("createPlatformEffectHandlers: node platform requires origin + repoRootDir or netFetchHandler");
  }
  const { makeNodeFixtureFetchHandler } = await import("../node/fixture-fetch.js");
  return makeNodeFixtureFetchHandler({ origin, repoRootDir });
}

export async function createPlatformEffectHandlers({
  platform = "web",
  kv,
  blobs,
  cg = null,
  effectInputs = null,
  netFetchHandler = null,
  nodeFetchMode = "fixture",
  authTokenResolver = null,
  providerReadAdapter = null,
  vault = null,
  vaultNamespace = "vault",
  origin = "",
  repoRootDir = "",
  resolveStoreWriteValue = null,
  resolveVaultWriteValue = null,
  resolveProviderReadQuery = null,
  embedProvider = null,
  ocrProvider = null,
  audioTranscribeProvider = null,
  audioDecodeProvider = null,
  personalState = null,
  workerComputeProvider = null,
  oauth2Providers = null,
  oauth2RedirectFlow = null,
  oauth2TokenStore = null,
  oauth2FetchImpl = null
} = {}) {
  if (!kv) throw new Error("createPlatformEffectHandlers: kv store is required");
  if (!blobs) throw new Error("createPlatformEffectHandlers: blob store is required");

  const selectedPlatform = String(platform || "web").trim().toLowerCase();
  const inputs = effectInputs || buildEffectInputsFromCG(cg);
  const resolveValue = (typeof resolveStoreWriteValue === "function")
    ? resolveStoreWriteValue
    : (eff) => inputs.storeWrites.get(String(eff?.effectId || "")) ?? null;
  const resolveVaultValue = (typeof resolveVaultWriteValue === "function")
    ? resolveVaultWriteValue
    : (eff) => inputs.vaultWrites.get(String(eff?.effectId || "")) ?? null;
  const resolveProviderQuery = (typeof resolveProviderReadQuery === "function")
    ? resolveProviderReadQuery
    : (eff) => inputs.providerReadQueries.get(String(eff?.effectId || "")) ?? null;

  let fetchHandler = netFetchHandler;
  if (!fetchHandler) {
    if (selectedPlatform === "web") {
      fetchHandler = createWebFetchHandler();
    } else if (selectedPlatform === "node") {
      fetchHandler = await resolveNodeFetchHandler({ netFetchHandler, origin, repoRootDir, nodeFetchMode });
    } else {
      throw new Error(`createPlatformEffectHandlers: unsupported platform '${selectedPlatform}'`);
    }
  }

  // OAuth2 generic registry: when oauth2Providers is supplied, build the
  // resolver + reader from it and use them as the default
  // authTokenResolver / providerReadAdapter unless an explicit one is
  // injected. The caller-injected functions still win, so the existing
  // Google connector keeps working until a deliberate cutover.
  let oauth2ResolveToken = null;
  let oauth2ReadProvider = null;
  if (oauth2Providers instanceof OAuth2ProviderRegistry) {
    const tokenStore = oauth2TokenStore || (vault ? makeVaultTokenStore({ vault }) : makeKvTokenStore({ kv }));
    oauth2ResolveToken = oauth2Providers.buildResolveToken({
      tokenStore,
      fetchImpl: oauth2FetchImpl,
      redirectFlow: oauth2RedirectFlow
    });
    oauth2ReadProvider = oauth2Providers.buildReadProvider({ fetchImpl: oauth2FetchImpl });
  }

  const resolveTokenFn = composeAuthTokenResolvers(authTokenResolver, oauth2ResolveToken);
  const authTokenResolveHandler = typeof resolveTokenFn === "function"
    ? makeAuthTokenResolveHandler({ resolveToken: resolveTokenFn })
    : async () => {
      throw new Error(
        "Auth.Token.Resolve: no authTokenResolver configured. " +
        "Pass createPlatformEffectHandlers({ authTokenResolver }) or { oauth2Providers } to enable OAuth/account token resolution."
      );
    };

  const providerReadFn = (typeof providerReadAdapter === "function")
    ? providerReadAdapter
    : oauth2ReadProvider;
  const providerReadHandler = typeof providerReadFn === "function"
    ? makeProviderReadHandler({ readProvider: providerReadFn, resolveQuery: resolveProviderQuery })
    : async () => {
      throw new Error(
        "Provider.Read: no providerReadAdapter configured. " +
        "Pass createPlatformEffectHandlers({ providerReadAdapter }) or { oauth2Providers } to enable provider connectors."
      );
    };

  return {
    "Net.Fetch": fetchHandler,
    "Auth.Token.Resolve": authTokenResolveHandler,
    "Provider.Read": providerReadHandler,
    "Store.Read": makeStoreReadHandler({ kv }),
    "Store.Write": makeStoreWriteHandler({ kv, resolveValue }),
    "Vault.Read": makeVaultReadHandler({ vault, kv, namespace: vaultNamespace }),
    "Vault.Write": makeVaultWriteHandler({ vault, kv, namespace: vaultNamespace, resolveValue: resolveVaultValue }),
    "Notify": async (eff) => ({ ok: true, payload: inputs.notifies.get(String(eff?.effectId || "")) ?? null }),
    "UI.Patch": async (eff) => ({ ok: true, patch: inputs.uiPatches.get(String(eff?.effectId || "")) ?? null }),
    "Compute.Run": makeComputeRunHandler({
      kv,
      blobs,
      embedProvider,
      ocrProvider,
      audioTranscribeProvider,
      audioDecodeProvider,
      personalState,
      workerComputeProvider
    }),
    "Pack.Build": makePackBuildHandler({ kv, blobs }),
    "Pack.Import": makePackImportHandler({ kv, blobs }),
    "Share.Handoff": makeShareHandoffHandler({ kv }),
    "Handoff.Typed": makeHandoffTypedHandler({ kv }),
    "Capture.Photo": makeCapturePhotoHandler(),
    "Capture.Audio": makeCaptureAudioHandler(),
    "File.Pick": makeFilePickHandler(),
    "Location.Now": makeLocationNowHandler(),
    "File.Save": makeFileSaveHandler(),
    "Clipboard.Read": makeClipboardReadHandler(),
    "Clipboard.Write": makeClipboardWriteHandler(),
    "Share.System": makeShareSystemHandler(),
    "Worker.Run": makeWorkerRunHandler({ workerComputeProvider }),
    "Stream.Open": makeStreamOpenHandler(),
    "Notify.System": makeNotifySystemHandler(),
    "Sensor.Motion": sensors.makeSensorMotionHandler(),
    "Sensor.Orientation": sensors.makeSensorOrientationHandler(),
    "Sensor.Magnetometer": sensors.makeSensorMagnetometerHandler(),
    "Sensor.Light": sensors.makeSensorLightHandler(),
    "Sensor.Battery": sensors.makeSensorBatteryHandler(),
    "Sensor.Network": sensors.makeSensorNetworkHandler(),
    "Sensor.Idle": sensors.makeSensorIdleHandler(),
    "Bluetooth.Connect": devices.makeBluetoothConnectHandler(),
    "Bluetooth.Read": devices.makeBluetoothReadHandler(),
    "Bluetooth.Write": devices.makeBluetoothWriteHandler(),
    "NFC.Read": devices.makeNFCReadHandler(),
    "NFC.Write": devices.makeNFCWriteHandler(),
    "USB.Open": devices.makeUSBOpenHandler(),
    "Serial.Open": devices.makeSerialOpenHandler(),
    "HID.Open": devices.makeHIDOpenHandler(),
    "MIDI.Open": devices.makeMIDIOpenHandler(),
    "Capture.Screen": mediaExtras.makeCaptureScreenHandler(),
    "Capture.Video": mediaExtras.makeCaptureVideoHandler(),
    "Capture.LiveFrames": mediaExtras.makeCaptureLiveFramesHandler(),
    "Capture.SpeechRecognize": mediaExtras.makeCaptureSpeechRecognizeHandler(),
    "Capture.Continuous": mediaExtras.makeCaptureContinuousHandler(),
    "Codec.Encode": mediaExtras.makeCodecEncodeHandler(),
    "Codec.Decode": mediaExtras.makeCodecDecodeHandler(),
    "Speech.Speak": outputEffects.makeSpeechSpeakHandler(),
    "Notify.Badge": outputEffects.makeNotifyBadgeHandler(),
    "Vibrate.Pulse": outputEffects.makeVibratePulseHandler(),
    "Display.Wake": outputEffects.makeDisplayWakeHandler(),
    "Display.Fullscreen": outputEffects.makeDisplayFullscreenHandler(),
    "Display.PictureInPicture": outputEffects.makeDisplayPictureInPictureHandler(),
    "Display.Orientation": outputEffects.makeDisplayOrientationHandler(),
    "Directory.Pick": fileExtras.makeDirectoryPickHandler(),
    "Directory.Watch": fileExtras.makeDirectoryWatchHandler(),
    "File.DragDrop": fileExtras.makeFileDragDropHandler(),
    "File.Handle": fileExtras.makeFileHandleHandler(),
    "Auth.Passkey": authExtras.makeAuthPasskeyHandler(),
    "Auth.Credential": authExtras.makeAuthCredentialHandler(),
    "Auth.Federated": authExtras.makeAuthFederatedHandler(),
    "Pay.Request": authExtras.makePayRequestHandler(),
    "Contact.Pick": authExtras.makeContactPickHandler(),
    "Sync.Background": backgroundEffects.makeSyncBackgroundHandler(),
    "Sync.Periodic": backgroundEffects.makeSyncPeriodicHandler(),
    "Push.Subscribe": backgroundEffects.makePushSubscribeHandler(),
    "Storage.Persist": backgroundEffects.makeStoragePersistHandler(),
    "Storage.IndexedDB": backgroundEffects.makeStorageIndexedDBHandler(),
    "Storage.Cache": backgroundEffects.makeStorageCacheHandler(),
    "Share.Target": shareExtras.makeShareTargetHandler(),
    "Protocol.Register": shareExtras.makeProtocolRegisterHandler(),
    "Launch.Handle": shareExtras.makeLaunchHandleHandler(),
    "GPU.Run": computeExtras.makeGPURunHandler(),
    "GL.Run": computeExtras.makeGLRunHandler(),
    "WASM.Run": computeExtras.makeWASMRunHandler(),
    "NN.Run": computeExtras.makeNNRunHandler(),
    "XR.Frame": computeExtras.makeXRFrameHandler(),
    "OffscreenRender": computeExtras.makeOffscreenRenderHandler(),
    "Permission.Query": permissions.makePermissionQueryHandler(),
    "Visibility.Watch": permissions.makeVisibilityWatchHandler(),
    "Focus.Watch": permissions.makeFocusWatchHandler(),
    "Stream.Subscribe": streamsExtras.makeStreamSubscribeHandler(),
    "Stream.Peer": streamsExtras.makeStreamPeerHandler(),
    "Stream.Broadcast": streamsExtras.makeStreamBroadcastHandler(),
    "Stream.Background": streamsExtras.makeStreamBackgroundHandler()
  };
}
