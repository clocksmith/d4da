import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAnalytics,
  isSupported,
  logEvent,
  setUserProperties,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js";
import { probeWebGPU, probeDeviceContext } from "/js/d4da-webgpu-probe.js";

const CAPABILITY_SESSION_KEY = "d4da:capabilities-reported:v1";

const firebaseConfig = {
  apiKey: "AIzaSyCX8E-lGifzJ-5bVgxZwhSPnjYyE0I4vBg",
  authDomain: "d4da-21169.firebaseapp.com",
  projectId: "d4da-21169",
  storageBucket: "d4da-21169.firebasestorage.app",
  messagingSenderId: "1076226048608",
  appId: "1:1076226048608:web:03fa958ccea0e43c5cf905",
  measurementId: "G-8QPKEV06ZP",
};

let analytics = null;
let ready = false;
const pending = [];

function flushPending() {
  while (pending.length) {
    const [name, params] = pending.shift();
    try {
      logEvent(analytics, name, params);
    } catch (err) {
      console.warn("[d4da-analytics] logEvent failed", err);
    }
  }
}

function track(name, params) {
  const safeParams = params || {};
  if (!ready || !analytics) {
    pending.push([name, safeParams]);
    return;
  }
  try {
    logEvent(analytics, name, safeParams);
  } catch (err) {
    console.warn("[d4da-analytics] logEvent failed", err);
  }
}

function getRouteId() {
  const cfg = window.D4DARouteConfig;
  if (cfg && typeof cfg.getRouteIdFromPath === "function") {
    try {
      return cfg.getRouteIdFromPath(window.location.pathname);
    } catch {
      return null;
    }
  }
  return null;
}

function pageViewParams(extra) {
  return {
    page_location: window.location.href,
    page_path: window.location.pathname + window.location.search,
    page_title: document.title,
    route_id: getRouteId() || "unknown",
    ...(extra || {}),
  };
}

(async function initAnalytics() {
  try {
    if (!(await isSupported())) {
      console.info("[d4da-analytics] analytics not supported in this environment");
      return;
    }
    const app = initializeApp(firebaseConfig);
    analytics = getAnalytics(app);
    ready = true;
    setUserProperties(analytics, {
      site: "d4da-com",
      entry_route: getRouteId() || "unknown",
    });
    flushPending();
    reportCapabilitiesOnce();
  } catch (err) {
    console.warn("[d4da-analytics] init failed", err);
  }
})();

function alreadyReportedCapabilities() {
  try {
    return window.sessionStorage?.getItem(CAPABILITY_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

function markCapabilitiesReported() {
  try {
    window.sessionStorage?.setItem(CAPABILITY_SESSION_KEY, "1");
  } catch {
    // ignore (private mode etc.)
  }
}

function chunkObject(obj, maxKeys) {
  const entries = Object.entries(obj);
  const chunks = [];
  for (let i = 0; i < entries.length; i += maxKeys) {
    chunks.push(Object.fromEntries(entries.slice(i, i + maxKeys)));
  }
  return chunks;
}

async function reportCapabilitiesOnce() {
  if (alreadyReportedCapabilities()) return;
  markCapabilitiesReported();
  try {
    const device = probeDeviceContext();
    chunkObject(device, 24).forEach((chunk, idx) => {
      track("device_info", { chunk_index: idx, ...chunk });
    });
    if (analytics && device.user_agent) {
      try {
        setUserProperties(analytics, {
          platform: (device.platform || "").slice(0, 36) || "unknown",
          screen_class:
            device.screen_w >= 1600 ? "xl" :
            device.screen_w >= 1200 ? "lg" :
            device.screen_w >= 768 ? "md" : "sm",
        });
      } catch (err) {
        console.warn("[d4da-analytics] setUserProperties device failed", err);
      }
    }
  } catch (err) {
    console.warn("[d4da-analytics] device probe failed", err);
  }
  try {
    const gpu = await probeWebGPU();
    chunkObject(gpu, 24).forEach((chunk, idx) => {
      track("webgpu_capability", { chunk_index: idx, ...chunk });
    });
    if (analytics) {
      try {
        setUserProperties(analytics, {
          has_webgpu: gpu.webgpu_api ? "yes" : "no",
          gpu_vendor: (gpu.adapter_vendor || "unknown").slice(0, 36),
          gpu_architecture: (gpu.adapter_architecture || "unknown").slice(0, 36),
          gpu_compat_mode: gpu.compat_mode ? "yes" : "no",
        });
      } catch (err) {
        console.warn("[d4da-analytics] setUserProperties gpu failed", err);
      }
    }
  } catch (err) {
    console.warn("[d4da-analytics] webgpu probe failed", err);
  }
}

window.addEventListener("d4da:routechange", function (event) {
  const detail = event.detail || {};
  track("page_view", pageViewParams({
    route_id: detail.routeId || getRouteId() || "unknown",
    previous_route_id: detail.previousRouteId || undefined,
    navigation_kind: "spa_route",
  }));
  track("route_change", {
    route_id: detail.routeId || null,
    previous_route_id: detail.previousRouteId || null,
    page_path: window.location.pathname,
  });
});

window.addEventListener("d4da:nodechange", function (event) {
  const detail = event.detail || {};
  if (!detail.nodeId) return;
  track("node_select", {
    route_id: detail.routeId || null,
    node_id: detail.nodeId,
    previous_node_id: detail.previousNodeId || null,
    page_path: window.location.pathname,
  });
});

window.addEventListener("d4da:productevent", function (event) {
  const detail = event.detail || {};
  if (!detail.action) return;
  track("product_action", {
    ...detail,
    page_path: window.location.pathname,
  });
});

document.addEventListener("click", function (event) {
  const el = event.target instanceof Element ? event.target : null;
  if (!el) return;

  if (el.closest("#contact-copy")) {
    track("contact_copy", { page_path: window.location.pathname });
    return;
  }
  const modeBtn = el.closest(".mode-control");
  if (modeBtn) {
    track("mode_change", {
      mode: modeBtn.dataset.mode || null,
      step: Number(modeBtn.dataset.step) || 0,
      page_path: window.location.pathname,
    });
    return;
  }
  const alphaBtn = el.closest(".alpha-mode");
  if (alphaBtn) {
    track("alpha_mode_change", {
      alpha: alphaBtn.dataset.alphaMode || null,
      page_path: window.location.pathname,
    });
    return;
  }
  const rendererBtn = el.closest(".renderer-mode");
  if (rendererBtn) {
    track("renderer_mode_change", {
      renderer: rendererBtn.dataset.rendererMode || null,
      page_path: window.location.pathname,
    });
    return;
  }
  if (el.closest("#jitter")) {
    track("jitter_click", { page_path: window.location.pathname });
    return;
  }
  if (el.closest("#reset-energy")) {
    track("reset_energy_click", { page_path: window.location.pathname });
    return;
  }
  const anchor = el.closest("a[href]");
  if (anchor) {
    const href = anchor.getAttribute("href") || "";
    const isMailto = href.startsWith("mailto:");
    const isBlank = anchor.target === "_blank";
    const isExternal = anchor.dataset.external === "true";
    let crossOrigin = false;
    try {
      const url = new URL(anchor.href, window.location.href);
      crossOrigin = url.origin !== window.location.origin;
    } catch {
      crossOrigin = false;
    }
    if (isMailto || isBlank || isExternal || crossOrigin) {
      track("outbound_link", {
        href: anchor.href,
        link_text: (anchor.textContent || "").trim().slice(0, 80),
        link_target: anchor.target || "_self",
        link_kind: isMailto ? "mailto" : crossOrigin ? "external" : "internal_blank",
        page_path: window.location.pathname,
      });
    }
  }
}, true);

document.addEventListener("DOMContentLoaded", function () {
  const advancedDetails = document.querySelector("details.advanced-controls");
  if (advancedDetails) {
    advancedDetails.addEventListener("toggle", function () {
      track("advanced_controls_toggle", {
        open: advancedDetails.open,
        page_path: window.location.pathname,
      });
    });
  }
});

let lastVisibilityState = document.visibilityState;
document.addEventListener("visibilitychange", function () {
  const next = document.visibilityState;
  if (next === lastVisibilityState) return;
  track("visibility_change", {
    state: next,
    page_path: window.location.pathname,
  });
  lastVisibilityState = next;
});

window.D4DAAnalytics = {
  track,
  isReady: () => ready,
  pageView: (extra) => track("page_view", pageViewParams(extra)),
};
