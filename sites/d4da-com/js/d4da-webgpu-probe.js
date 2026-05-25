// Adapted from webgpureport.org (https://github.com/webgpu/webgpureport.org)
// Probes the browser for WebGPU adapter info, features, limits, WGSL features,
// fallback availability, and basic device/browser context. Returns plain
// objects suitable for emitting as analytics event parameters.

const ADAPTER_LIMIT_KEYS = [
  "maxTextureDimension1D",
  "maxTextureDimension2D",
  "maxTextureDimension3D",
  "maxTextureArrayLayers",
  "maxBindGroups",
  "maxBindingsPerBindGroup",
  "maxUniformBufferBindingSize",
  "maxStorageBufferBindingSize",
  "maxBufferSize",
  "maxVertexBuffers",
  "maxVertexAttributes",
  "maxColorAttachments",
  "maxComputeWorkgroupStorageSize",
  "maxComputeInvocationsPerWorkgroup",
  "maxComputeWorkgroupSizeX",
  "maxComputeWorkgroupSizeY",
  "maxComputeWorkgroupSizeZ",
  "maxComputeWorkgroupsPerDimension",
];

function safeString(value, max = 100) {
  if (value == null) return "";
  return String(value).slice(0, max);
}

function safeArray(iterable, max = 30) {
  try {
    const arr = [...iterable];
    return arr.slice(0, max);
  } catch {
    return [];
  }
}

async function isXRSupported(mode) {
  try {
    if (!navigator.xr?.isSessionSupported) return false;
    return Boolean(await navigator.xr.isSessionSupported(mode));
  } catch {
    return false;
  }
}

function probeHtmlInCanvas() {
  const out = {
    html_canvas_2d: false,
    html_canvas_webgl: false,
    html_canvas_webgpu: false,
  };

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    out.html_canvas_2d =
      typeof ctx?.drawElementImage === "function" &&
      typeof canvas.requestPaint === "function";
  } catch {
    // ignore
  }

  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    out.html_canvas_webgl =
      Boolean(gl) &&
      typeof gl.texElementImage2D === "function" &&
      typeof canvas.requestPaint === "function" &&
      typeof canvas.getElementTransform === "function";
  } catch {
    // ignore
  }

  return out;
}

export async function probeWebGPU() {
  const out = {
    ...probeHtmlInCanvas(),
    webgpu_api: false,
    adapter_obtained: false,
    device_obtained: false,
  };

  if (!navigator.gpu || typeof navigator.gpu.requestAdapter !== "function") {
    return out;
  }
  out.webgpu_api = true;

  try {
    out.preferred_canvas_format = navigator.gpu.getPreferredCanvasFormat();
  } catch {
    // ignore
  }

  try {
    const wgsl = navigator.gpu.wgslLanguageFeatures;
    if (wgsl) {
      const arr = safeArray(wgsl, 40);
      out.wgsl_features_count = arr.length;
      out.wgsl_features = safeString(arr.join(","));
    }
  } catch {
    // ignore
  }

  let adapter = null;
  try {
    adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch (err) {
    out.adapter_error = safeString(err?.message || err);
  }
  if (!adapter) {
    try {
      adapter = await navigator.gpu.requestAdapter();
    } catch (err) {
      out.adapter_error = out.adapter_error || safeString(err?.message || err);
    }
  }

  if (adapter) {
    out.adapter_obtained = true;
    const info = adapter.info || {};
    out.adapter_vendor = safeString(info.vendor);
    out.adapter_architecture = safeString(info.architecture);
    out.adapter_device = safeString(info.device);
    out.adapter_description = safeString(info.description);
    out.adapter_is_fallback = Boolean(info.isFallbackAdapter);

    try {
      const features = safeArray(adapter.features, 60);
      out.adapter_features_count = features.length;
      out.adapter_features = safeString(features.join(","));
    } catch {
      // ignore
    }

    const limits = adapter.limits || {};
    for (const key of ADAPTER_LIMIT_KEYS) {
      const v = limits[key];
      if (typeof v === "number") {
        out["lim_" + key] = v;
      }
    }

    try {
      const device = await adapter.requestDevice();
      if (device) {
        out.device_obtained = true;
        try {
          const hasCoreFeatures = device.features.has("core-features-and-limits");
          const compatLikely =
            !hasCoreFeatures && device.limits.maxStorageBuffersInVertexStage === 0;
          out.compat_mode = Boolean(compatLikely);
        } catch {
          // ignore
        }
        try {
          out.html_canvas_webgpu =
            typeof device.queue?.copyElementImageToTexture === "function" &&
            typeof document.createElement("canvas").requestPaint === "function";
        } catch {
          // ignore
        }
        try {
          device.destroy?.();
        } catch {
          // ignore
        }
      }
    } catch (err) {
      out.device_error = safeString(err?.message || err);
    }
  }

  try {
    const fallback = await navigator.gpu.requestAdapter({ forceFallbackAdapter: true });
    out.has_fallback_adapter = Boolean(fallback);
  } catch {
    out.has_fallback_adapter = false;
  }

  if ("XRGPUBinding" in window) {
    const [vr, ar] = await Promise.all([
      isXRSupported("immersive-vr"),
      isXRSupported("immersive-ar"),
    ]);
    out.webxr_vr = vr;
    out.webxr_ar = ar;
  } else {
    out.webxr_vr = false;
    out.webxr_ar = false;
  }

  return out;
}

export function probeDeviceContext() {
  const out = {};
  try {
    out.screen_w = window.screen.width;
    out.screen_h = window.screen.height;
    out.viewport_w = window.innerWidth;
    out.viewport_h = window.innerHeight;
    out.dpr = window.devicePixelRatio;
    out.color_depth = window.screen.colorDepth;
    out.orientation = safeString(window.screen.orientation?.type);
  } catch {
    // ignore
  }
  try {
    out.cores = navigator.hardwareConcurrency || 0;
    out.device_memory_gb = navigator.deviceMemory ?? 0;
    out.online = Boolean(navigator.onLine);
    out.language = safeString(navigator.language);
    out.languages = safeString((navigator.languages || []).join(","));
    out.platform = safeString(navigator.platform);
    out.user_agent = safeString(navigator.userAgent);
    out.webdriver = Boolean(navigator.webdriver);
  } catch {
    // ignore
  }
  try {
    const conn = navigator.connection;
    if (conn) {
      out.conn_effective_type = safeString(conn.effectiveType);
      out.conn_downlink = conn.downlink ?? 0;
      out.conn_rtt = conn.rtt ?? 0;
      out.conn_save_data = Boolean(conn.saveData);
    }
  } catch {
    // ignore
  }
  try {
    out.has_webgl2 = !!document.createElement("canvas").getContext("webgl2");
  } catch {
    out.has_webgl2 = false;
  }
  try {
    out.has_offscreen_canvas = typeof OffscreenCanvas !== "undefined";
  } catch {
    out.has_offscreen_canvas = false;
  }
  try {
    out.has_shared_array_buffer = typeof SharedArrayBuffer !== "undefined";
  } catch {
    out.has_shared_array_buffer = false;
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions();
    out.timezone = safeString(tz.timeZone);
  } catch {
    // ignore
  }
  try {
    out.prefers_reduced_motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    out.prefers_color_scheme_dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    out.prefers_contrast_more = window.matchMedia("(prefers-contrast: more)").matches;
  } catch {
    // ignore
  }
  return out;
}
