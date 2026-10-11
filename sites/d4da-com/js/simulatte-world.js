(() => {
  const CAPABILITIES_SRC = '/js/d4da-canvas-capabilities.js';
  const CORE_SRC = '/js/simulatte-world-core.js?v=crystal-terrain-20261011';
  const BACKEND_SRC = '/js/simulatte-world-backends.js?v=crystal-terrain-20261011';
  const RENDER_SRC = '/js/simulatte-world-rendering.js?v=crystal-terrain-20261011';

  function scriptAlreadyPresent(src) {
    const needle = src.replace('./', '/');
    return Array.from(document.scripts).some((script) => {
      const current = script.getAttribute('src') || '';
      return current === src || current.endsWith(needle);
    });
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (scriptAlreadyPresent(src)) {
        resolve();
        return;
      }

      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.defer = true;
      script.dataset.simulatteSrc = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed loading ${src}`));
      document.head.appendChild(script);
    });
  }

  async function ensureRuntime() {
    if (window.SimulatteWorldRuntime && typeof window.SimulatteWorldRuntime.start === 'function') {
      return window.SimulatteWorldRuntime;
    }

    await loadScript(CAPABILITIES_SRC);
    await loadScript(CORE_SRC);
    await import(BACKEND_SRC);
    await loadScript(RENDER_SRC);

    if (!window.SimulatteWorldRuntime || typeof window.SimulatteWorldRuntime.start !== 'function') {
      throw new Error('SimulatteWorldRuntime not available after loading scripts');
    }
    return window.SimulatteWorldRuntime;
  }

  const api = window.SimulatteWorld && typeof window.SimulatteWorld === 'object'
    ? window.SimulatteWorld
    : {};

  api.ensureLoaded = ensureRuntime;
  api.start = async () => {
    const runtime = await ensureRuntime();
    await runtime.start();
    return runtime;
  };
  api.isStarted = () =>
    Boolean(
      window.SimulatteWorldRuntime &&
        typeof window.SimulatteWorldRuntime.isStarted === 'function' &&
        window.SimulatteWorldRuntime.isStarted()
    );

  window.SimulatteWorld = api;

  api.start().catch((error) => {
    console.error('[d4da.com] boot failed', error);
  });
})();
