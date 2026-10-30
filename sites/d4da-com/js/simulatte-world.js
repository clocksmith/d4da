(() => {
  if (window.SimulatteWorld?.ensureLoaded) return;
  const scripts = new Map();
  function loadScript(src) {
    if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Failed loading required asset: ' + src));
      document.head.appendChild(script);
    }));
    return scripts.get(src);
  }
  async function ensureStyles() {
    const links = [...document.querySelectorAll('link[rel="stylesheet"]')];
    await Promise.all(links.map(link => {
      if (link.sheet) return;
      return new Promise((resolve, reject) => {
        const retry = link.cloneNode(false);
        retry.onload = resolve;
        retry.onerror = () => reject(new Error('Failed loading required stylesheet: ' + link.href));
        link.replaceWith(retry);
      });
    }));
  }
  let loading, starting;
  function ensureLoaded() {
    return loading ||= (async () => {
      await ensureStyles();
      if (!window.D4DARouteConfig) await loadScript('/js/d4da-route-config.js');
      if (!window.D4DARouteConfig?.atmosphereTiming) throw new Error('Incomplete D4DA route configuration.');
      await loadScript('/js/d4da-card-shimmer.js');
      if (!window.D4DARouteShell) await loadScript('/js/d4da-spa.js');
      if (!window.D4DACanvasCapabilities) await loadScript('/js/d4da-canvas-capabilities.js');
      await import('/js/simulatte-world-backends.js');
      await loadScript('/js/simulatte-world-runtime.js');
      if (!window.SimulatteWorldRuntime?.start) throw new Error('World runtime did not initialize.');
      return window.SimulatteWorldRuntime;
    })();
  }
  const api = { ensureLoaded,
    start: () => starting ||= ensureLoaded().then(runtime => runtime.start()),
    isStarted: () => Boolean(window.SimulatteWorldRuntime?.isStarted()),
  };
  window.SimulatteWorld = api;
  api.start().catch(error => {
    const fallback = document.getElementById('shell-fallback');
    if (fallback) { fallback.hidden = false; fallback.textContent = 'World could not start. Reload after the local server is available.'; }
    console.error('[d4da.com] boot failed', error);
  });
})();
