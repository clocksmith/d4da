const SHELL_CACHE = "valera-shell-v9";
const CORE_ASSETS = [
  "/",
  "/open",
  "/index.html",
  "/review",
  "/review/",
  "/review/index.html",
  "/manifest.json",
  "/service-worker.js",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/open-96.png",
  "/screenshots/desktop-install.png",
  "/src/styles/tokens.css",
  "/src/styles/primitives.css",
  "/src/styles/components.css",
  "/src/styles/shell.css",
  "/src/presentation/loading-fx/svg/cell-material.css",
  "/src/styles/file-list-panel.css",
  "/src/styles/document-panel.css",
  "/src/styles/findings-panel.css",
  "/src/styles/inspector-panel.css",
  "/src/styles/session-record.css",
];

function isCacheableSameOriginPath(pathname) {
  if (pathname.startsWith("/doppler/")) return false;
  if (pathname.startsWith("/assets/")) return true;
  return CORE_ASSETS.includes(pathname);
}

function isLocalDevOrigin() {
  const hostname = String(self.location?.hostname || "").toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function shouldUseNetworkFirst(pathname) {
  return pathname.startsWith("/assets/")
    || pathname.startsWith("/src/styles/")
    || pathname.endsWith(".css")
    || pathname.endsWith(".js");
}

function expectsScriptOrStyle(pathname) {
  return pathname.startsWith("/assets/")
    || pathname.endsWith(".css")
    || pathname.endsWith(".js")
    || pathname.endsWith(".mjs");
}

function isHtmlResponse(response) {
  return String(response?.headers?.get?.("content-type") || "").toLowerCase().includes("text/html");
}

function assetMissResponse() {
  return new Response("", {
    status: 404,
    statusText: "Not Found",
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function expectsDocumentResponse(request) {
  const destination = String(request?.destination || "");
  const accept = String(request?.headers?.get?.("accept") || "").toLowerCase();
  return destination === "document" || accept.includes("text/html");
}

function extractShellAssetPaths(html) {
  const paths = new Set();
  const matches = html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi);
  for (const match of matches) {
    const raw = String(match[1] || "").trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("javascript:")) continue;
    try {
      const url = new URL(raw, self.location.origin);
      if (url.origin !== self.location.origin) continue;
      if (url.pathname.startsWith("/doppler/")) continue;
      paths.add(url.pathname);
    } catch {
      continue;
    }
  }
  return [...paths];
}

async function collectCoreAssets() {
  const assets = new Set(CORE_ASSETS);
  for (const shellPath of ["/index.html", "/review/index.html"]) {
    try {
      const response = await fetch(shellPath, { cache: "no-store" });
      if (response.ok) {
        const html = await response.text();
        for (const pathname of extractShellAssetPaths(html)) {
          assets.add(pathname);
        }
      }
    } catch {
      // Keep install best-effort when a shell HTML file is temporarily unavailable.
    }
  }
  return [...assets];
}

function shellFallbackPath(pathname) {
  if (pathname === "/open" || pathname === "/review" || pathname.startsWith("/review/")) {
    return "/review/index.html";
  }
  return "/index.html";
}

async function cacheCoreAssets(cache) {
  const assets = await collectCoreAssets();
  await Promise.all(assets.map(async (assetPath) => {
    try {
      const response = await fetch(assetPath, { cache: "no-store" });
      if (response?.ok) {
        await cache.put(assetPath, response);
      }
    } catch {
      // Missing build-only or source-only assets should not abort installation.
    }
  }));
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cacheCoreAssets(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Share Target file staging — Web Share Target POSTs multipart/form-data
// to /open per manifest.share_target. The browser's launchQueue does NOT
// auto-bridge POST share-target payloads (it only consumes file_handlers
// + drag/drop), so the SW intercepts the POST, stashes each shared file
// in a dedicated cache keyed by index + name, and redirects the client
// to /open?share-target=pending. bootstrap.tsx drains the cache on load
// and feeds the files through the same importController.handleImportedFiles
// path that launchQueue uses, then clears the cache.
const SHARE_TARGET_CACHE = "valera-share-target-v1";
const SHARE_TARGET_STAGING_PREFIX = "/share-target-staging/";

self.addEventListener("fetch", (event) => {
  if (isLocalDevOrigin()) return;
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/doppler/")) return;

  if (request.method === "POST" && url.pathname === "/open") {
    event.respondWith((async () => {
      try {
        const formData = await request.formData();
        const files = formData.getAll("files").filter((entry) => entry instanceof File);
        if (files.length) {
          const cache = await caches.open(SHARE_TARGET_CACHE);
          // Wipe any previous batch first — share-target is one-shot;
          // a stale batch would re-import on next /open visit.
          const existingKeys = await cache.keys();
          await Promise.all(existingKeys.map((key) => cache.delete(key)));
          await Promise.all(files.map(async (file, index) => {
            const key = `${SHARE_TARGET_STAGING_PREFIX}${index}-${encodeURIComponent(file.name || "shared")}`;
            await cache.put(key, new Response(file, {
              headers: {
                "content-type": file.type || "application/octet-stream",
                "x-share-target-name": file.name || "shared",
                "x-share-target-index": String(index),
              },
            }));
          }));
        }
      } catch {
        // Best-effort: a parse failure means we redirect to /open with
        // no staged files; the client treats that as a no-op share.
      }
      return Response.redirect("/open?share-target=pending", 303);
    })());
    return;
  }

  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        return (await caches.match(shellFallbackPath(url.pathname))) || Response.error();
      }
    })());
    return;
  }

  if (expectsDocumentResponse(request)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response?.ok) return response;
        return (await caches.match(shellFallbackPath(url.pathname))) || response || Response.error();
      } catch {
        return (await caches.match(shellFallbackPath(url.pathname))) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (shouldUseNetworkFirst(url.pathname)) {
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response?.ok && expectsScriptOrStyle(url.pathname) && isHtmlResponse(response)) {
          return cached || assetMissResponse();
        }
        if (response?.ok && isCacheableSameOriginPath(url.pathname)) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, response.clone());
        }
        return cached && !response?.ok ? cached : response;
      } catch {
        return cached || assetMissResponse();
      }
    }
    if (cached && isCacheableSameOriginPath(url.pathname)) return cached;
    try {
      const response = await fetch(request);
      if (!response || !response.ok) {
        return cached || response;
      }
      if (isCacheableSameOriginPath(url.pathname)) {
        const cache = await caches.open(SHELL_CACHE);
        cache.put(request, response.clone());
      }
      return response;
    } catch {
      return cached || assetMissResponse();
    }
  })());
});
