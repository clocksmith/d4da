// Per-view renderer selection. Both renderers share scales and selection; this decides
// which one draws the marks. SVG remains the accessible, themeable default and the
// fallback for forced colors, context loss and small slices.
export const DENSE_THRESHOLD = 200;

export function chooseRenderer({ count, preferDense = false, webgl2 = true, forcedColors = false, contextLost = false, threshold = DENSE_THRESHOLD, force = null }) {
  if (forcedColors) return { renderer: 'svg', reason: 'forced-colors active: marks must take system colors' };
  if (contextLost) return { renderer: 'svg', reason: 'WebGL2 context lost: falling back to SVG marks' };
  if (!webgl2) return { renderer: 'svg', reason: 'WebGL2 unavailable on this device' };
  // The parity fixture forces each renderer over the same data; safety rules above still win.
  if (force === 'svg') return { renderer: 'svg', reason: 'renderer forced to SVG by query' };
  if (force === 'webgl2') return { renderer: 'webgl2', reason: 'renderer forced to WebGL2 by query' };
  if (!preferDense) return { renderer: 'svg', reason: 'view declared SVG as its primary renderer' };
  if (count < threshold) return { renderer: 'svg', reason: `${count} marks is under the dense threshold of ${threshold}` };
  return { renderer: 'webgl2', reason: `${count} marks drawn by the instanced WebGL2 layer` };
}

export function detectWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function forcedColorsActive() {
  return typeof matchMedia === 'function' && matchMedia('(forced-colors: active)').matches;
}

export function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
