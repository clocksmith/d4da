(function initD4DACanvasCapabilities(global) {
  let probePromise = null;
  let lastResult = null;

  function baseResult() {
    return {
      secureContext: Boolean(global.isSecureContext),
      canvas2D: false,
      webgl: false,
      webgl2: false,
      webgpuApi: false,
      webgpuAdapter: false,
      webgpuDevice: false,
      webgpuContext: false,
      webgpuShaderF16: false,
      webgpuTimestampQuery: false,
      webgpuSubgroups: false,
      webgpuIndirectFirstInstance: false,
      webgpuMultiDrawIndirect: false,
      webgpuFeatures: '',
      drawElementImage: false,
      requestPaint: false,
      getElementTransform: false,
      captureElementImage: false,
      texElementImage2D: false,
      copyElementImageToTexture: false,
      htmlInCanvas2D: false,
      htmlInCanvasWebGL: false,
      htmlInCanvasWebGPU: false,
      htmlInCanvas: false,
    };
  }

  function createProbeCanvas() {
    if (!global.document || typeof global.document.createElement !== 'function') {
      return null;
    }
    return global.document.createElement('canvas');
  }

  async function runProbe() {
    const caps = baseResult();

    const canvas2D = createProbeCanvas();
    if (canvas2D) {
      try {
        const ctx = canvas2D.getContext('2d');
        caps.canvas2D = Boolean(ctx);
        caps.drawElementImage = typeof ctx?.drawElementImage === 'function';
        caps.requestPaint = typeof canvas2D.requestPaint === 'function';
        caps.getElementTransform = typeof canvas2D.getElementTransform === 'function';
        caps.captureElementImage = typeof canvas2D.captureElementImage === 'function';
        caps.htmlInCanvas2D = caps.canvas2D && caps.drawElementImage && caps.requestPaint;
      } catch {
        caps.canvas2D = false;
      }
    }

    const webglCanvas = createProbeCanvas();
    if (webglCanvas) {
      try {
        const gl2 = webglCanvas.getContext('webgl2');
        const gl = gl2 || webglCanvas.getContext('webgl');
        caps.webgl2 = Boolean(gl2);
        caps.webgl = Boolean(gl);
        caps.texElementImage2D = typeof gl?.texElementImage2D === 'function';
        caps.htmlInCanvasWebGL =
          caps.webgl && caps.texElementImage2D && caps.requestPaint && caps.getElementTransform;
      } catch {
        caps.webgl = false;
        caps.webgl2 = false;
      }
    }

    if (
      global.navigator &&
      global.navigator.gpu &&
      typeof global.navigator.gpu.requestAdapter === 'function'
    ) {
      caps.webgpuApi = true;
      let device = null;
      try {
        const adapter = await global.navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        caps.webgpuAdapter = Boolean(adapter);
        if (adapter) {
          const adapterFeatures =
            adapter.features && typeof adapter.features[Symbol.iterator] === 'function'
              ? Array.from(adapter.features)
              : [];
          caps.webgpuFeatures = adapterFeatures.sort().join(',');
          caps.webgpuShaderF16 = adapterFeatures.includes('shader-f16');
          caps.webgpuTimestampQuery = adapterFeatures.includes('timestamp-query');
          caps.webgpuSubgroups = adapterFeatures.includes('subgroups');
          caps.webgpuIndirectFirstInstance = adapterFeatures.includes('indirect-first-instance');
          caps.webgpuMultiDrawIndirect =
            adapterFeatures.includes('multi-draw-indirect') ||
            adapterFeatures.includes('chromium-experimental-multi-draw-indirect');
          device = await adapter.requestDevice();
          caps.webgpuDevice = Boolean(device);
          const webgpuCanvas = createProbeCanvas();
          caps.webgpuContext = Boolean(webgpuCanvas?.getContext('webgpu'));
          caps.copyElementImageToTexture =
            typeof device?.queue?.copyElementImageToTexture === 'function';
          caps.htmlInCanvasWebGPU =
            caps.webgpuDevice &&
            caps.webgpuContext &&
            caps.copyElementImageToTexture &&
            caps.requestPaint &&
            caps.getElementTransform;
        }
      } catch {
        caps.webgpuDevice = false;
      } finally {
        try {
          device?.destroy?.();
        } catch {
          // ignore
        }
      }
    }

    caps.htmlInCanvas = caps.htmlInCanvas2D || caps.htmlInCanvasWebGL || caps.htmlInCanvasWebGPU;
    lastResult = Object.freeze(caps);
    return lastResult;
  }

  function probe() {
    if (!probePromise) {
      probePromise = runProbe();
    }
    return probePromise;
  }

  function getLastResult() {
    return lastResult;
  }

  global.D4DACanvasCapabilities = Object.freeze({
    probe,
    getLastResult,
  });
})(window);
