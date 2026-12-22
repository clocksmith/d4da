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
    start: () => starting ||= (async () => {
      let milestones;
      try { milestones = window.D4DAAnalytics?.beginWorld?.(); } catch {}
      try {
        const runtime = await ensureLoaded();
        const result = await runtime.start();
        try {
          if (milestones && runtime.isStarted()) milestones.ready(runtime.getRendererCapability());
        } catch {}
        return result;
      } catch (error) {
        try { milestones?.failed(); } catch {}
        throw error;
      }
    })(),
    isStarted: () => Boolean(window.SimulatteWorldRuntime?.isStarted()),
  };
  window.SimulatteWorld = api;
  // A failed start must not be a dead end: show the same plain index a visitor without scripts gets.
  // The cause is not known here (a blocked request, an offline moment, a browser limit), so the notice names none.
  const START_FAILED = 'The interactive world could not start.';
  function showStaticIndex() {
    const fallback = document.getElementById('shell-fallback');
    if (fallback) { fallback.hidden = false; fallback.textContent = START_FAILED; }
    if (document.querySelector('.static-index')) return;
    // With scripts on, a <noscript> block is unparsed text: parse it in an inert document.
    let parsed = null;
    for (const source of document.querySelectorAll('noscript')) {
      parsed = new DOMParser().parseFromString(source.textContent, 'text/html').querySelector('.noscript-fallback');
      if (parsed) break;
    }
    if (!parsed) return;
    const index = document.createElement('div');
    index.className = 'static-index';
    index.setAttribute('role', 'region');
    index.setAttribute('aria-label', 'Site index');
    index.innerHTML = parsed.innerHTML;
    const notice = document.createElement('p');
    notice.className = 'static-index-notice';
    notice.setAttribute('role', 'status');
    const retry = document.createElement('a');
    retry.href = location.href;
    retry.textContent = 'Try again';
    notice.append(START_FAILED + ' ', retry, ', or use the index below.');
    index.prepend(notice);
    document.body.classList.add('world-start-failed');
    document.body.prepend(index);
  }
  api.start().catch(error => {
    showStaticIndex();
    console.error('[d4da.com] boot failed', error);
  });
})();
