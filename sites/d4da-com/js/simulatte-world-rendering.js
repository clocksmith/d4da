const rendererContract = window.SimulatteWorldRendererFactory;
const meshVertexStride = rendererContract.meshVertexStride;
const paletteSize = rendererContract.paletteSize;

let sceneRenderer = null;
let sceneRendererCapability = null;
let simulatteWorldStarted = false;
let simulatteWorldStartPromise = null;
const rendererPreferenceStorageKey = 'd4da-renderer-preference';
let sceneRendererPreference = 'auto';
let sceneRendererTransition = Promise.resolve();
let sceneRendererRecoveryAttempts = 0;
const shellFallbackEl = document.getElementById('shell-fallback');
let canvasCapabilitySnapshot = null;
let nodeSurfaceLabelsPurged = false;

const htmlCanvasLabelLayer = {
  active: false,
  snapshotReady: false,
  paintPending: false,
  failCount: 0,
  labels: new Map(),

  init(caps) {
    if (!caps?.htmlInCanvas2D || !overlayCanvas || !ctx) {
      return false;
    }
    this.active = true;
    overlayCanvas.setAttribute('layoutsubtree', '');
    overlayCanvas.dataset.htmlInCanvas = 'labels';
    overlayCanvas.addEventListener('paint', () => {
      this.snapshotReady = true;
      this.paintPending = false;
    });
    try {
      overlayCanvas.layoutSubtree = true;
    } catch {
      // Attribute support is enough for current Chromium origin-trial builds.
    }
    this.requestSnapshot();
    return true;
  },

  requestSnapshot() {
    if (!this.active || this.paintPending || typeof overlayCanvas.requestPaint !== 'function') {
      return;
    }
    this.paintPending = true;
    overlayCanvas.requestPaint();
  },

  getLabel(key, text, kind, variant) {
    let element = this.labels.get(key);
    if (!element) {
      element = document.createElement('span');
      element.className = `html-canvas-label html-canvas-label-${kind}`;
      element.setAttribute('aria-hidden', 'true');
      element.style.transform = 'translate3d(-10000px, -10000px, 0)';
      overlayCanvas.appendChild(element);
      this.labels.set(key, element);
      this.requestSnapshot();
    }
    if (element.textContent !== text) {
      element.textContent = text;
      this.requestSnapshot();
    }
    if (element.dataset.variant !== variant) {
      element.dataset.variant = variant;
      this.requestSnapshot();
    }
    return element;
  },

  draw(key, text, kind, variant, centerX, centerY) {
    if (!this.active || !Number.isFinite(centerX) || !Number.isFinite(centerY)) {
      return false;
    }
    const element = this.getLabel(key, text, kind, variant);
    if (!this.snapshotReady || typeof ctx.drawElementImage !== 'function') {
      this.requestSnapshot();
      return false;
    }

    try {
      const rect = element.getBoundingClientRect();
      const elementWidth = element.offsetWidth || rect.width || 1;
      const elementHeight = element.offsetHeight || rect.height || 1;
      const transform = ctx.drawElementImage(
        element,
        centerX - elementWidth * 0.5,
        centerY - elementHeight * 0.5
      );
      if (transform) {
        element.style.transform = transform.toString();
      }
      this.failCount = 0;
      return true;
    } catch (error) {
      this.snapshotReady = false;
      this.requestSnapshot();
      this.failCount += 1;
      if (this.failCount > 8) {
        this.disable(error);
      }
      return false;
    }
  },

  removeByPrefix(prefix) {
    for (const [key, element] of this.labels.entries()) {
      if (!key.startsWith(prefix)) continue;
      element.remove();
      this.labels.delete(key);
      this.requestSnapshot();
    }
  },

  disable(error) {
    if (!this.active) return;
    console.warn('[d4da.com] HTML-in-Canvas labels disabled; using canvas overlay labels.', error);
    this.active = false;
    this.snapshotReady = false;
    this.paintPending = false;
    overlayCanvas.removeAttribute('layoutsubtree');
    delete overlayCanvas.dataset.htmlInCanvas;
    try {
      overlayCanvas.layoutSubtree = false;
    } catch {
      // ignore
    }
    for (const element of this.labels.values()) {
      element.remove();
    }
    this.labels.clear();
  },
};

function rendererModeAvailable(mode, caps) {
  return rendererContract.modeAvailable(mode, caps);
}

function loadRendererPreference() {
  try {
    const stored = window.localStorage.getItem(rendererPreferenceStorageKey);
    if (stored === 'auto' || stored === 'webgpu' || stored === 'webgl') {
      return stored;
    }
  } catch {}
  return 'auto';
}

function persistRendererPreference(preference) {
  try {
    window.localStorage.setItem(rendererPreferenceStorageKey, preference);
  } catch {}
}

function syncRendererModeButtons(preference) {
  rendererModeButtons.forEach((button) => {
    const mode = button.dataset.rendererMode || 'auto';
    const available = rendererModeAvailable(mode, canvasCapabilitySnapshot);
    button.setAttribute('aria-pressed', String(mode === preference));
    button.disabled = !available;
    button.setAttribute('aria-disabled', String(!available));
    if (!available) {
      button.title = `${rendererContract.backendLabel(mode)} is unavailable in this browser; Auto will use the best supported renderer.`;
    } else {
      button.removeAttribute('title');
    }
  });
}

function reconcileRendererPreference(caps) {
  if (!rendererModeAvailable(sceneRendererPreference, caps)) {
    sceneRendererPreference = 'auto';
    persistRendererPreference(sceneRendererPreference);
  }
}

async function loadCanvasCapabilities() {
  const probe = window.D4DACanvasCapabilities;
  if (!probe || typeof probe.probe !== 'function') {
    canvasCapabilitySnapshot = null;
    return null;
  }
  canvasCapabilitySnapshot = await probe.probe();
  document.documentElement.classList.toggle('has-html-in-canvas', Boolean(canvasCapabilitySnapshot.htmlInCanvas));
  document.documentElement.classList.toggle('has-html-in-canvas-2d', Boolean(canvasCapabilitySnapshot.htmlInCanvas2D));
  document.documentElement.classList.toggle('has-html-in-canvas-webgl', Boolean(canvasCapabilitySnapshot.htmlInCanvasWebGL));
  document.documentElement.classList.toggle('has-html-in-canvas-webgpu', Boolean(canvasCapabilitySnapshot.htmlInCanvasWebGPU));
  reconcileRendererPreference(canvasCapabilitySnapshot);
  syncRendererModeButtons(sceneRendererPreference);
  return canvasCapabilitySnapshot;
}

function attachCanvasInteractionListeners(targetCanvas) {
  targetCanvas.addEventListener('pointerdown', handlePointerDown, { passive: false });
  targetCanvas.addEventListener('pointermove', handlePointerMove, { passive: false });
  targetCanvas.addEventListener('pointerup', handlePointerUp, { passive: false });
  targetCanvas.addEventListener('pointercancel', handlePointerCancel, { passive: false });
  targetCanvas.addEventListener('pointerleave', handlePointerCancel, { passive: false });
  targetCanvas.addEventListener('pointerout', handlePointerCancel, { passive: false });
}

async function replaceFieldCanvas() {
  await sceneRenderer?.dispose?.();
  sceneRenderer = null;
  sceneRendererCapability = null;
  const nextCanvas = canvas.cloneNode(false);
  nextCanvas.width = canvas.width;
  nextCanvas.height = canvas.height;
  nextCanvas.className = canvas.className;
  nextCanvas.id = canvas.id;
  nextCanvas.setAttribute('aria-label', canvas.getAttribute('aria-label') || 'D4DA world field');
  delete nextCanvas.dataset.renderer;
  canvas.replaceWith(nextCanvas);
  setPrimaryCanvas(nextCanvas);
  attachCanvasInteractionListeners(nextCanvas);
  return nextCanvas;
}

async function initializeSceneRenderer(preferredCapability = sceneRendererPreference) {
  sceneRenderer = await rendererContract.createSceneRenderer({
    canvas,
    geometry: getMeshGeometry(),
    preferredCapability,
    replaceCanvas: replaceFieldCanvas,
  });
  const renderer = sceneRenderer;
  renderer.onLoss = (info) => {
    if (sceneRenderer !== renderer) return;
    const recovery = sceneRendererTransition.then(() => recoverSceneRenderer(renderer, info));
    sceneRendererTransition = recovery.catch((error) => {
      console.error('[d4da.com] Renderer recovery failed.', error);
    });
  };
  sceneRenderer.resize(canvas.width, canvas.height);
  sceneRendererCapability = sceneRenderer.capability;
  canvas.dataset.renderer = sceneRendererCapability;
  if (shellFallbackEl) {
    shellFallbackEl.hidden = sceneRendererCapability !== 'fallback';
  }
  if (renderer.lossInfo) renderer.onLoss(renderer.lossInfo);
}

async function rebuildSceneRenderer(preferredCapability) {
  await replaceFieldCanvas();
  resize();
  await initializeSceneRenderer(preferredCapability);
}

async function recoverSceneRenderer(renderer, info) {
  if (sceneRenderer !== renderer) return;
  const label = rendererContract.backendLabel(renderer.capability);
  console.warn(`[d4da.com] ${label} renderer lost.`, info.message);
  setStatusText(`${label} renderer lost. Restoring the scene.`);
  const modes = rendererContract.recoveryModes(renderer.capability, sceneRendererRecoveryAttempts++);
  let lastError;
  for (const mode of modes) {
    if (!rendererModeAvailable(mode, canvasCapabilitySnapshot)) continue;
    try {
      await rebuildSceneRenderer(mode);
      sceneRendererPreference = mode === 'fallback' ? 'auto' : mode;
      persistRendererPreference(sceneRendererPreference);
      syncRendererModeButtons(sceneRendererPreference);
      setStatusText(mode === 'fallback'
        ? 'Graphics recovery failed. Showing the limited Canvas2D fallback; retry a renderer in Advanced controls.'
        : `Scene restored using ${rendererContract.backendLabel(sceneRendererCapability)}.`);
      return;
    } catch (error) {
      lastError = error;
      console.warn(`[d4da.com] ${rendererContract.backendLabel(mode)} recovery failed.`, error);
    }
  }
  await sceneRenderer?.dispose?.();
  sceneRenderer = null;
  sceneRendererCapability = null;
  delete canvas.dataset.renderer;
  setStatusText('Renderer recovery failed. Select a renderer in Advanced controls or reload.');
  if (shellFallbackEl) shellFallbackEl.hidden = false;
  throw lastError || new Error('No renderer is available.');
}

function setSceneRendererPreference(preference) {
  const transition = sceneRendererTransition.then(() => applySceneRendererPreference(preference));
  // A failed transition must not prevent the next selection from running.
  sceneRendererTransition = transition.catch(() => {});
  return transition;
}

async function applySceneRendererPreference(preference) {
  if (preference !== 'auto' && preference !== 'webgpu' && preference !== 'webgl') {
    return;
  }
  if (!rendererModeAvailable(preference, canvasCapabilitySnapshot)) {
    syncRendererModeButtons(sceneRendererPreference);
    return;
  }
  if (sceneRendererPreference === preference && sceneRenderer) {
    syncRendererModeButtons(sceneRendererPreference);
    return;
  }

  const previousPreference = sceneRendererPreference;
  sceneRendererRecoveryAttempts = 0;
  sceneRendererPreference = preference;
  persistRendererPreference(sceneRendererPreference);
  syncRendererModeButtons(sceneRendererPreference);

  if (!simulatteWorldStarted) {
    return;
  }

  try {
    await rebuildSceneRenderer(sceneRendererPreference);
  } catch (error) {
    sceneRendererPreference = previousPreference;
    persistRendererPreference(sceneRendererPreference);
    syncRendererModeButtons(sceneRendererPreference);
    await rebuildSceneRenderer(sceneRendererPreference);
    throw error;
  }
}

function initMeshFrameData() {
  if (meshRender.vertices) {
    return;
  }

  meshRender.count = mesh.lines;
  meshRender.min = -mesh.horizonHalfRange;
  meshRender.step = (2 * mesh.horizonHalfRange) / (meshRender.count - 1);
  meshRender.vertexStride = meshVertexStride;
  meshRender.worldPositions = new Float32Array(meshRender.count * meshRender.count * 2);
  meshRender.vertices = new Float32Array(meshRender.count * meshRender.count * meshVertexStride);
  meshRender.heights = new Float32Array(meshRender.count * meshRender.count);
  meshRender.baseHeights = new Float32Array(meshRender.count * meshRender.count);
  meshRender.centralMultipliers = new Float32Array(meshRender.count * meshRender.count);
  meshRender.horizonFades = new Float32Array(meshRender.count * meshRender.count);
  meshRender.paletteColors = new Float32Array(paletteSize * 4);
  meshRender.glowCenter = new Float32Array(2);

  for (let ix = 0; ix < meshRender.count; ix += 1) {
    const x = meshRender.min + ix * meshRender.step;
    for (let iz = 0; iz < meshRender.count; iz += 1) {
      const vertexIndex = ix * meshRender.count + iz;
      const worldIndex = vertexIndex * 2;
      const z = meshRender.min + iz * meshRender.step;
      const centralMultiplier = terrainCentralMultiplierAt(x, z);
      meshRender.worldPositions[worldIndex] = x;
      meshRender.worldPositions[worldIndex + 1] = z;
      meshRender.centralMultipliers[vertexIndex] = centralMultiplier;
      meshRender.baseHeights[vertexIndex] = fieldBaseHeightStatic(x, z, centralMultiplier);
      meshRender.horizonFades[vertexIndex] = clamp01(horizonFade(x, z));
    }
  }

  const triangleIndices = [];
  for (let ix = 0; ix < meshRender.count - 1; ix += 1) {
    for (let iz = 0; iz < meshRender.count - 1; iz += 1) {
      const a = ix * meshRender.count + iz;
      const b = (ix + 1) * meshRender.count + iz;
      const c = (ix + 1) * meshRender.count + (iz + 1);
      const d = ix * meshRender.count + (iz + 1);
      triangleIndices.push(a, b, c, a, c, d);
    }
  }

  const lineIndices = [];
  for (let iz = 0; iz < meshRender.count; iz += 1) {
    for (let ix = 0; ix < meshRender.count - 1; ix += 1) {
      lineIndices.push(ix * meshRender.count + iz, (ix + 1) * meshRender.count + iz);
    }
  }
  for (let ix = 0; ix < meshRender.count; ix += 1) {
    for (let iz = 0; iz < meshRender.count - 1; iz += 1) {
      lineIndices.push(ix * meshRender.count + iz, ix * meshRender.count + (iz + 1));
    }
  }

  meshRender.triangleIndices = new Uint16Array(triangleIndices);
  meshRender.lineIndices = new Uint16Array(lineIndices);
}

function getMeshGeometry() {
  initMeshFrameData();
  return {
    vertexCapacity: meshRender.vertices.length,
    triangleIndices: meshRender.triangleIndices,
    lineIndices: meshRender.lineIndices,
  };
}

function clampSceneDepth(depth) {
  return clamp(depth, 0, 0.995);
}

function buildPalette(atmosphereVisual) {
  const palette = atmosphereVisual && atmosphereVisual.palette ? atmosphereVisual.palette : [];
  for (let index = 0; index < paletteSize; index += 1) {
    const offset = index * 4;
    if (index < palette.length) {
      meshRender.paletteColors[offset] = palette[index][0];
      meshRender.paletteColors[offset + 1] = palette[index][1];
      meshRender.paletteColors[offset + 2] = palette[index][2];
      meshRender.paletteColors[offset + 3] = 1;
    } else {
      meshRender.paletteColors[offset] = 0;
      meshRender.paletteColors[offset + 1] = 0;
      meshRender.paletteColors[offset + 2] = 0;
      meshRender.paletteColors[offset + 3] = 0;
    }
  }

  return palette.length;
}

function updateMeshFrame(nowMs) {
  initMeshFrameData();
  const widthCss = Math.max(width(), 1);
  const heightCss = Math.max(height(), 1);
  const inv2s = 0.5 / meshRender.step;
  const includePeaks = hasActivePeaks();
  let hMin = Infinity;
  let hMax = -Infinity;

  for (let ix = 0; ix < meshRender.count; ix += 1) {
    for (let iz = 0; iz < meshRender.count; iz += 1) {
      const vertexIndex = ix * meshRender.count + iz;
      const worldIndex = vertexIndex * 2;
      const x = meshRender.worldPositions[worldIndex];
      const z = meshRender.worldPositions[worldIndex + 1];
      const h = energyField(
        x,
        z,
        {
          modeAware: true,
          includePeaks,
          baseHeight: meshRender.baseHeights[vertexIndex],
          centralMultiplier: meshRender.centralMultipliers[vertexIndex],
        }
      );
      meshRender.heights[vertexIndex] = h;
      {
        const terms = projectScreenTerms(
          x,
          z,
          h,
          state.rotation,
          state.pitch,
          worldProjection.cameraScale,
          worldProjection.ySlopeScale
        );
        const sx = widthCss * 0.5 + worldProjection.xOffset + terms.x;
        const sy = heightCss * worldProjection.yOffset + terms.y;
        const vertexOffset = vertexIndex * meshVertexStride;
        meshRender.vertices[vertexOffset] = (sx / widthCss) * 2 - 1;
        meshRender.vertices[vertexOffset + 1] = 1 - (sy / heightCss) * 2;
        meshRender.vertices[vertexOffset + 2] = clampSceneDepth(terms.depth);
        meshRender.vertices[vertexOffset + 3] = h;
        meshRender.vertices[vertexOffset + 4] = 0;
        meshRender.vertices[vertexOffset + 5] = meshRender.horizonFades[vertexIndex];
        meshRender.vertices[vertexOffset + 6] = x;
        meshRender.vertices[vertexOffset + 7] = z;
      }
      if (h < hMin) hMin = h;
      if (h > hMax) hMax = h;
    }
  }

  for (let ix = 0; ix < meshRender.count; ix += 1) {
    for (let iz = 0; iz < meshRender.count; iz += 1) {
      const vertexIndex = ix * meshRender.count + iz;
      const hLeft = meshRender.heights[(ix > 0 ? ix - 1 : ix) * meshRender.count + iz];
      const hRight = meshRender.heights[(ix < meshRender.count - 1 ? ix + 1 : ix) * meshRender.count + iz];
      const hDown = meshRender.heights[ix * meshRender.count + (iz > 0 ? iz - 1 : iz)];
      const hUp = meshRender.heights[ix * meshRender.count + (iz < meshRender.count - 1 ? iz + 1 : iz)];
      const slope = Math.hypot(
        (hRight - hLeft) * inv2s,
        (hUp - hDown) * inv2s
      );
      meshRender.vertices[vertexIndex * meshVertexStride + 4] = slope;
    }
  }

  meshRender.heightMin = hMin;
  meshRender.heightMax = hMax;

  const routeVisual = getRouteVisual();
  const theme = routeVisual.theme;
  const atmosphereVisual = getAtmosphereVisual();
  const paletteCount = buildPalette(atmosphereVisual);
  const focusNodePoint =
    state.selectedNodeId && worldNodes[state.selectedNodeId]
      ? worldNodes[state.selectedNodeId].point
      : null;
  const hoverPoint = focusNodePoint || (state.hoverAnchor ? anchorPoints[state.hoverAnchor] : null);
  meshRender.glowCenter[0] = hoverPoint ? hoverPoint.x : 0;
  meshRender.glowCenter[1] = hoverPoint ? hoverPoint.z : 0;

  return {
    clearColor: theme.baseDark,
    mesh: {
      vertexData: meshRender.vertices,
      heightMin: meshRender.heightMin,
      heightMax: meshRender.heightMax,
      tint: atmosphereVisual ? atmosphereVisual.tint : theme.accent,
      lineTint: theme.line,
      tintStrength: atmosphereVisual ? atmosphereVisual.tintStrength : routeVisual.mesh.tintStrength,
      paletteStrength: atmosphereVisual ? atmosphereVisual.paletteStrength || 0 : 0,
      paletteCount,
      paletteColors: meshRender.paletteColors,
      glowCenter: meshRender.glowCenter,
      glowStrength: hoverPoint ? 1.0 : 0.0,
      tileAlpha: renderSettings.tileAlpha,
      lineAlpha: renderSettings.lineAlpha * renderSettings.tileAlpha,
      timeSec: nowMs * 0.001,
    },
  };
}

// Keep integration and trail sampling independent of the display refresh rate.
const marblePhysicsStep = 1 / 60;
const marblePhysicsFrame = {
  accumulator: 0,
  previousX: 0,
  previousZ: 0,
  currentX: NaN,
  currentZ: NaN,
};

function advanceMarblePhysics(dt) {
  const frame = marblePhysicsFrame;
  if (state.phase !== 'field' || frame.currentX !== state.x || frame.currentZ !== state.z) {
    // A reset or navigation transition must not interpolate from an old position.
    frame.accumulator = 0;
    frame.previousX = frame.currentX = state.x;
    frame.previousZ = frame.currentZ = state.z;
  }
  if (state.phase !== 'field') return;

  frame.accumulator += dt;
  while (frame.accumulator >= marblePhysicsStep) {
    frame.previousX = state.x;
    frame.previousZ = state.z;
    stepPhysics(marblePhysicsStep);
    frame.accumulator -= marblePhysicsStep;
  }
  frame.currentX = state.x;
  frame.currentZ = state.z;
}

function getInterpolatedMarblePoint() {
  const frame = marblePhysicsFrame;
  if (state.phase !== 'field' || frame.currentX !== state.x || frame.currentZ !== state.z) {
    return { x: state.x, z: state.z };
  }
  const blend = frame.accumulator / marblePhysicsStep;
  return {
    x: frame.previousX + (frame.currentX - frame.previousX) * blend,
    z: frame.previousZ + (frame.currentZ - frame.previousZ) * blend,
  };
}

function getMarbleOverlayState() {
  const isPortal = state.phase === 'portal';
  const dropSample = state.phase === 'drop' ? getNavigationDropSample(state.navigationDrop) : null;
  if (state.phase === 'drop' && !dropSample) return null;
  const portalPoint = isPortal ? state.portalSettlePoint || state.portalTarget : null;
  const metrics = isPortal ? state.portalTargetMetrics : null;
  const marblePoint = dropSample
    ? { x: dropSample.x, z: dropSample.z }
    : portalPoint
    ? { x: portalPoint.x, z: portalPoint.z }
    : getInterpolatedMarblePoint();

  const h =
    dropSample && Number.isFinite(dropSample.h)
      ? dropSample.h
      : metrics && Number.isFinite(metrics.h) ? metrics.h : fieldHeightStatic(marblePoint.x, marblePoint.z);
  const rawSlope =
    metrics && Number.isFinite(metrics.slopeX) && Number.isFinite(metrics.slopeZ)
      ? { x: metrics.slopeX, z: metrics.slopeZ }
      : staticHeightGradient(marblePoint.x, marblePoint.z, dynamics.normalSampleEps);

  const slope = isPortal
    ? rawSlope
    : (() => {
        const normalBlend = 1 - Math.exp(-state.frameDt * dynamics.normalSmoothing);
        state.marbleSlopeX += (rawSlope.x - state.marbleSlopeX) * normalBlend;
        state.marbleSlopeZ += (rawSlope.z - state.marbleSlopeZ) * normalBlend;
        return { x: state.marbleSlopeX, z: state.marbleSlopeZ };
      })();

  const marbleTerms = projectMarbleScreenTerms(
    marblePoint.x,
    marblePoint.z,
    h,
    state.rotation,
    state.pitch,
    worldProjection.cameraScale,
    worldProjection.ySlopeScale,
    null
  );

  const targetScreenX = (width() * 0.5 + worldProjection.xOffset + marbleTerms.xTerm) * dpr;
  const targetScreenY =
    (height() * worldProjection.yOffset + marbleTerms.yTerm + (dropSample?.screenSink || 0)) * dpr;
  const renderBlend = isPortal || dropSample ? 1 : 1 - Math.exp(-state.frameDt * dynamics.renderSmoothing);

  if (!Number.isFinite(state.marbleRenderX)) {
    state.marbleRenderX = targetScreenX;
    state.marbleRenderY = targetScreenY;
    state.marbleRenderDepth = marbleTerms.depth;
  } else {
    state.marbleRenderX += (targetScreenX - state.marbleRenderX) * renderBlend;
    state.marbleRenderY += (targetScreenY - state.marbleRenderY) * renderBlend;
    state.marbleRenderDepth += (marbleTerms.depth - state.marbleRenderDepth) * renderBlend;
  }

  return {
    screenXDevice: state.marbleRenderX,
    screenYDevice: state.marbleRenderY,
    screenX: state.marbleRenderX / Math.max(dpr, 1e-6),
    screenY: state.marbleRenderY / Math.max(dpr, 1e-6),
    radiusDevice: marbleTerms.radius * (dropSample?.radiusScale || 1),
    radius: (marbleTerms.radius * (dropSample?.radiusScale || 1)) / Math.max(dpr, 1e-6),
    shadowRadiusDevice: marbleTerms.radius * 1.4 * (dropSample?.radiusScale || 1),
    shadowRadius: (marbleTerms.radius * 1.4 * (dropSample?.radiusScale || 1)) / Math.max(dpr, 1e-6),
    depth: state.marbleRenderDepth,
    slope,
    opacity: dropSample?.opacity ?? 1,
  };
}

function buildMarbleFrameState(marbleVisual) {
  if (!marbleVisual) return null;
  return {
    centerX: marbleVisual.screenXDevice,
    centerY: marbleVisual.screenYDevice,
    radius: marbleVisual.radiusDevice,
    depth: clampSceneDepth(marbleVisual.depth),
    shadowCenterX: marbleVisual.screenXDevice,
    shadowCenterY: marbleVisual.screenYDevice + marbleVisual.radiusDevice * 0.18,
    shadowRadiusX: marbleVisual.shadowRadiusDevice,
    shadowRadiusY: marbleVisual.shadowRadiusDevice * 0.42,
    shadowDepth: clampSceneDepth(marbleVisual.depth + 0.002),
    slopeX: marbleVisual.slope.x,
    slopeZ: marbleVisual.slope.z,
    opacity: marbleVisual.opacity,
  };
}

function drawMarbleShadowOverlay(marbleVisual) {
  ctx.save();
  ctx.translate(marbleVisual.screenX, marbleVisual.screenY + marbleVisual.radius * 0.18);
  ctx.scale(1, 0.42);
  const shadowGradient = ctx.createRadialGradient(
    0,
    0,
    marbleVisual.shadowRadius * 0.12,
    0,
    0,
    marbleVisual.shadowRadius
  );
  shadowGradient.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
  shadowGradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGradient;
  ctx.beginPath();
  ctx.arc(0, 0, marbleVisual.shadowRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMarbleOverlay(marbleVisual) {
  const highlightX = marbleVisual.screenX - marbleVisual.radius * (0.34 + marbleVisual.slope.x * 0.16);
  const highlightY = marbleVisual.screenY - marbleVisual.radius * (0.48 + marbleVisual.slope.z * 0.12);
  const sphereGradient = ctx.createRadialGradient(
    highlightX,
    highlightY,
    marbleVisual.radius * 0.16,
    marbleVisual.screenX,
    marbleVisual.screenY,
    marbleVisual.radius
  );
  sphereGradient.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  sphereGradient.addColorStop(0.24, 'rgba(212, 216, 226, 0.98)');
  sphereGradient.addColorStop(0.7, 'rgba(60, 63, 74, 0.98)');
  sphereGradient.addColorStop(1, 'rgba(18, 19, 24, 1)');

  ctx.fillStyle = sphereGradient;
  ctx.beginPath();
  ctx.arc(marbleVisual.screenX, marbleVisual.screenY, marbleVisual.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 1;
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.14 * marbleVisual.opacity})`;
  ctx.stroke();
}

function getAnchorHitFromClient(clientX, clientY) {
  let winner = null;
  let winnerScore = Infinity;

  for (const anchor of Object.values(anchors)) {
    const marker = holeCenters[anchor.id] || anchor.point;
    const h = fieldHeightStatic(marker.x, marker.z);
    const center = toScreen(marker.x, marker.z, h);
    const edgeX = marker.x + anchor.spread * 1.8;
    const edgeH = fieldHeightStatic(edgeX, marker.z);
    const edgeScreen = toScreen(edgeX, marker.z, edgeH);
    const hitRadius = Math.max(64, Math.hypot(edgeScreen.x - center.x, edgeScreen.y - center.y));
    const distance = Math.hypot(clientX - center.x, clientY - center.y);
    if (distance > hitRadius) continue;

    const score = distance / hitRadius;
    if (score < winnerScore) {
      winner = anchor.id;
      winnerScore = score;
    }
  }

  return winner;
}

const pointerInteraction = {
  pointerId: -1,
  anchorKey: null,
  startX: 0,
  startY: 0,
  tapCandidate: false,
};

const pointerTapMoveTolerance = 10;

function handleCanvasClick(event) {
  const key = getAnchorHitFromClient(event.clientX, event.clientY);
  if (!key) {
    if (state.phase === 'field') {
      setSelectedRoute(getCurrentRoute().mesh.focusAnchor || null);
      setSelectedNode(null);
    }
    detailEl.hidden = true;
    detailEl.classList.remove('visible');
    return;
  }

  markUserInteraction();
  engageArrival(key, anchorPoints[key]);
}

function clearPointerInteraction() {
  pointerInteraction.pointerId = -1;
  pointerInteraction.anchorKey = null;
  pointerInteraction.startX = 0;
  pointerInteraction.startY = 0;
  pointerInteraction.tapCandidate = false;
}

function handlePointerDown(event) {
  const key = state.phase === 'field' ? getAnchorHitFromClient(event.clientX, event.clientY) : null;
  if (key) {
    if (event.cancelable) event.preventDefault();
    markUserInteraction();
    pointerInteraction.pointerId = event.pointerId;
    pointerInteraction.anchorKey = key;
    pointerInteraction.startX = event.clientX;
    pointerInteraction.startY = event.clientY;
    pointerInteraction.tapCandidate = true;
    return;
  }

  clearPointerInteraction();
  startRotation(event);
}

function handlePointerMove(event) {
  if (pointerInteraction.pointerId === event.pointerId && pointerInteraction.anchorKey) {
    const distance = Math.hypot(
      event.clientX - pointerInteraction.startX,
      event.clientY - pointerInteraction.startY
    );
    if (distance > pointerTapMoveTolerance) {
      pointerInteraction.tapCandidate = false;
    }
    return;
  }

  updateRotation(event);
}

function handlePointerUp(event) {
  if (pointerInteraction.pointerId === event.pointerId && pointerInteraction.anchorKey) {
    if (event.cancelable) event.preventDefault();
    const key = getAnchorHitFromClient(event.clientX, event.clientY);
    if (pointerInteraction.tapCandidate && key === pointerInteraction.anchorKey) {
      handleCanvasClick(event);
    }
    clearPointerInteraction();
    return;
  }

  endRotation(event);
}

function handlePointerCancel(event) {
  if (pointerInteraction.pointerId === event.pointerId) {
    clearPointerInteraction();
  }
  endRotation(event);
}

function drawContourRing(cx, cz, radius, samples, alpha, lineW) {
  ctx.beginPath();
  for (let index = 0; index <= samples; index += 1) {
    const theta = (index / samples) * Math.PI * 2;
    const rx = cx + radius * Math.cos(theta);
    const rz = cz + radius * Math.sin(theta);
    const h = fieldHeightStatic(rx, rz);
    const point = toScreen(rx, rz, h);
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }
  ctx.closePath();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineW || 0.8;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawMarbleTrail() {
  const trail = state.marbleTrail;
  if (!trail || trail.length < 2) return;
  const length = trail.length;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let index = 1; index < length; index += 1) {
    const alpha = (index / length) * 0.35;
    const point = trail[index];
    const previous = trail[index - 1];
    const from = toScreen(previous.x, previous.z, previous.h);
    const to = toScreen(point.x, point.z, point.h);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = 1 + (index / length) * 0.6;
    ctx.stroke();
  }
}

function drawNavigationDropHoles() {
  const drop = state.navigationDrop;
  if (!drop) return;
  const sample = getNavigationDropSample(drop);
  const buildT = navigationDropBuildT(drop);
  const raw = sample ? sample.raw : 0;
  const holes = drop.holes && drop.holes.length ? drop.holes : [{ x: drop.targetX, z: drop.targetZ, selected: true }];

  for (const hole of holes) {
    const h = fieldHeightStatic(hole.x, hole.z);
    const center = toScreen(hole.x, hole.z, h);
    const selected = hole.selected || hole.id === drop.routeId;
    const radius = (selected ? 14 : 10) + buildT * (selected ? 13 : 8) + raw * (selected ? 7 : 2);
    const inner = Math.max(4, radius * 0.4);
    const alpha = buildT * (selected ? 1 : 0.58);

    ctx.save();
    ctx.translate(center.x, center.y + buildT * 2 + raw * 2);
    ctx.scale(1.25, 0.54);

    const glow = ctx.createRadialGradient(0, 0, inner, 0, 0, radius * 1.55);
    glow.addColorStop(0, `rgba(0, 0, 0, ${alpha * (selected ? 0.7 : 0.42)})`);
    glow.addColorStop(0.48, `rgba(255, 255, 255, ${alpha * (selected ? 0.2 : 0.1)})`);
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.55, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(0, 0, 0, ${alpha * (selected ? 0.72 : 0.46)})`;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * (selected ? 0.46 : 0.24)})`;
    ctx.lineWidth = selected ? 1.5 : 1.0;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawAnchors() {
  const routeVisual = getRouteVisual();
  const routeMesh = routeVisual.mesh;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!nodeSurfaceLabelsPurged) {
    htmlCanvasLabelLayer.removeByPrefix('node:');
    nodeSurfaceLabelsPurged = true;
  }

  for (const anchor of Object.values(anchors)) {
    const marker = holeCenters[anchor.id] || anchor.point;
    const isSelected = state.selectedAnchor === anchor.id || state.arrivalRouteId === anchor.id;

    const bias =
      (routeMesh.anchorBias[anchor.id] || 0) +
      (routeMesh.focusAnchor === anchor.id ? 0.08 : 0) +
      (isSelected ? anchorInteraction.selectedDepthGain : 0) +
      (state.dwellBias[anchor.id] || 0);
    const effectiveDepth = anchor.depth * (1 + bias) * mesh.anchorScale;
    const ringCount = Math.max(2, Math.min(6, Math.round(effectiveDepth * 0.8)));

    ctx.strokeStyle = isSelected ? 'rgba(255, 255, 255, 0.7)' : 'rgba(255, 255, 255, 0.35)';

    for (let ring = 1; ring <= ringCount; ring += 1) {
      const ringRadius = anchor.spread * (ring / ringCount) * 1.6;
      const ringAlpha = isSelected
        ? 0.18 + 0.4 * (1 - ring / ringCount)
        : 0.08 + 0.18 * (1 - ring / ringCount);
      drawContourRing(marker.x, marker.z, ringRadius, 28, ringAlpha, isSelected ? 1.2 : 0.7);
    }

    const center = toScreen(marker.x, marker.z, fieldHeightStatic(marker.x, marker.z));
    if (
      !htmlCanvasLabelLayer.draw(
        `anchor:${anchor.id}`,
        anchor.label.toUpperCase(),
        'anchor',
        isSelected ? 'selected' : 'idle',
        center.x,
        center.y - 2
      )
    ) {
      ctx.font = '10px "SF Mono", "Menlo", "Consolas", monospace';
      ctx.fillStyle = isSelected ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.46)';
      ctx.fillText(anchor.label.toUpperCase(), center.x, center.y - 2);
    }
  }

}

function render(nowMs) {
  if (!sceneRenderer) return;
  const marbleVisual = getMarbleOverlayState();
  const frame = updateMeshFrame(nowMs);
  frame.marble = buildMarbleFrameState(marbleVisual);
  sceneRenderer.draw(frame);

  ctx.clearRect(0, 0, width(), height());
  drawMarbleTrail();
  drawNavigationDropHoles();
  drawAnchors();
  if (state.phase === 'drop' && marbleVisual) {
    drawMarbleShadowOverlay(marbleVisual);
    drawMarbleOverlay(marbleVisual);
  }

  if (state.phase === 'portal' || !detailEl.hidden) {
    syncArrivalDetailPosition();
  }
}

const geoHudEls = {
  h: document.getElementById('geo-h'),
  grad: document.getElementById('geo-grad'),
  fps: document.getElementById('geo-fps'),
  fpsMax: document.getElementById('geo-fps-max'),
  v: document.getElementById('geo-v'),
  theta: document.getElementById('geo-theta'),
  phi: document.getElementById('geo-phi'),
  scale: document.getElementById('geo-scale'),
  dist: document.getElementById('geo-dist'),
};

const atmoHudEls = {
  tint: document.getElementById('atmo-tint'),
  pal: document.getElementById('atmo-pal'),
  str: document.getElementById('atmo-str'),
  rail: document.getElementById('atmo-rail'),
  rep: document.getElementById('atmo-rep'),
  strata: document.getElementById('atmo-str2'),
  pulse: document.getElementById('atmo-pulse'),
};

let geoHudFrame = 0;
const fpsStats = {
  displaySmooth: 0,
  workSmooth: 0,
};

function nearestAnchorDist() {
  let best = Infinity;
  for (const key in anchors) {
    const point = anchors[key].point;
    const distance = Math.hypot(state.x - point.x, state.z - point.z);
    if (distance < best) best = distance;
  }
  return best;
}

function tintToCSS(tint) {
  const r = Math.round(tint[0] * 255);
  const g = Math.round(tint[1] * 255);
  const b = Math.round(tint[2] * 255);
  return `rgb(${r},${g},${b})`;
}

function setAtmoEl(el, text, color, intensity) {
  el.textContent = text;
  el.style.color = color;
  el.style.opacity = 0.4 + Math.min(intensity, 1.0) * 0.6;
}

function updateGeoHud() {
  geoHudFrame += 1;
  if (geoHudFrame % 3 !== 0) return;
  if (
    !geoHudEls.h ||
    !geoHudEls.grad ||
    !geoHudEls.fps ||
    !geoHudEls.fpsMax ||
    !geoHudEls.v ||
    !geoHudEls.theta ||
    !geoHudEls.phi ||
    !geoHudEls.scale ||
    !geoHudEls.dist
  ) {
    return;
  }
  const h = fieldHeightStatic(state.x, state.z);
  const gradient = staticHeightGradient(state.x, state.z);
  const gradMag = Math.hypot(gradient.x, gradient.z);
  const speed = Math.hypot(state.vx, state.vz);
  const theta = ((state.rotation * 180) / Math.PI) % 360;
  const phi = (state.pitch * 180) / Math.PI;
  const scale = worldProjection.cameraScale;
  const dist = nearestAnchorDist();
  geoHudEls.h.textContent = h.toFixed(3);
  geoHudEls.grad.textContent = gradMag.toFixed(3);
  geoHudEls.fps.textContent = fpsStats.displaySmooth.toFixed(1);
  geoHudEls.fpsMax.textContent = fpsStats.workSmooth.toFixed(1);
  geoHudEls.v.textContent = speed.toFixed(2);
  geoHudEls.theta.textContent = `${((theta + 360) % 360).toFixed(1)}°`;
  geoHudEls.phi.textContent = `${phi.toFixed(1)}°`;
  geoHudEls.scale.textContent = scale.toFixed(2);
  geoHudEls.dist.textContent = dist.toFixed(2);

  const atmosphereVisual = getAtmosphereVisual();
  if (atmosphereVisual) {
    const color = tintToCSS(atmosphereVisual.tint);
    const paletteLength = atmosphereVisual.palette ? atmosphereVisual.palette.length : 0;
    const paletteStrength = atmosphereVisual.paletteStrength || 0;
    setAtmoEl(atmoHudEls.tint, atmosphereVisual.tintStrength.toFixed(2), color, atmosphereVisual.tintStrength);
    setAtmoEl(atmoHudEls.pal, String(paletteLength), color, paletteLength / 6);
    setAtmoEl(atmoHudEls.str, paletteStrength.toFixed(2), color, paletteStrength);
    setAtmoEl(atmoHudEls.rail, (atmosphereVisual.rails || 0).toFixed(2), color, (atmosphereVisual.rails || 0) / 2);
    setAtmoEl(atmoHudEls.rep, (atmosphereVisual.replication || 0).toFixed(2), color, (atmosphereVisual.replication || 0) / 2);
    setAtmoEl(atmoHudEls.strata, (atmosphereVisual.strata || 0).toFixed(2), color, (atmosphereVisual.strata || 0) / 2);
    setAtmoEl(atmoHudEls.pulse, (atmosphereVisual.pulse || 0).toFixed(2), color, (atmosphereVisual.pulse || 0) / 2);
  }
}

function tick(now) {
  const frameStart = performance.now();
  const rawDt = (now - state.lastT) / 1000 || 0.016;
  const dt = Math.max(0, Math.min(0.05, rawDt));
  state.lastT = now;
  state.frameDt = dt;
  const displayFps = 1 / Math.max(rawDt, 1e-6);
  fpsStats.displaySmooth = fpsStats.displaySmooth > 0
    ? fpsStats.displaySmooth * 0.88 + displayFps * 0.12
    : displayFps;
  const nowSec = now * 0.001;
  terrainPerturbationTimeSec = nowSec;
  updateRouteVisual(now);
  updateAtmosphereVisual(now);

  if (state.hoverAnchor && state.dwellBias) {
    const dwellKey = state.hoverAnchor;
    const dwellRate = 0.03;
    const dwellMax = 0.3;
    if (state.dwellBias[dwellKey] != null) {
      state.dwellBias[dwellKey] = Math.min(dwellMax, state.dwellBias[dwellKey] + dt * dwellRate);
    }
  }

  const hasPortalTravel = Boolean(state.portalFlight);
  const isPortalPhase = state.phase === 'portal';
  const isDropPhase = state.phase === 'drop';

  if ((!isPortalPhase && !isDropPhase) || hasPortalTravel) {
    updatePeaks(dt);
    updateModeDynamics(dt);
    updateAnchorSpreads(dt);
  }

  advanceMarblePhysics(dt);
  if (state.phase === 'portal') {
    if (state.portalFlight) {
      updatePortalFlight(dt);
    } else {
      recenterPortalCameraToMarble();
    }
  } else if (state.phase === 'drop') {
    updateNavigationDrop(dt);
    applyNavigationDropCamera(dt);
  }

  if (!isPortalPhase && !isDropPhase) {
    applyRouteCamera(dt);
  }

  updateIdleCinematic(nowSec, dt);
  render(now);
  const workDt = Math.max((performance.now() - frameStart) / 1000, 1e-6);
  const workFps = 1 / workDt;
  fpsStats.workSmooth = fpsStats.workSmooth > 0
    ? fpsStats.workSmooth * 0.88 + workFps * 0.12
    : workFps;
  updateGeoHud();
  requestAnimationFrame(tick);
}

function handleWindowResize() {
  resize();
  htmlCanvasLabelLayer.requestSnapshot();
  if (sceneRenderer) {
    sceneRenderer.resize(canvas.width, canvas.height);
  }
}

async function startSimulatteWorld() {
  if (simulatteWorldStarted) {
    return;
  }
  if (simulatteWorldStartPromise) {
    return simulatteWorldStartPromise;
  }

  simulatteWorldStartPromise = (async () => {
    sceneRendererPreference = loadRendererPreference();
    await loadCanvasCapabilities();
    syncRendererModeButtons(sceneRendererPreference);

    alphaModeButtons.forEach((button) => {
      button.addEventListener('click', () => {
        setTileAlphaMode(button.dataset.alphaMode || '1.0');
      });
    });

    rendererModeButtons.forEach((button) => {
      button.addEventListener('click', () => {
        const nextPreference = button.dataset.rendererMode || 'auto';
        setSceneRendererPreference(nextPreference).catch((error) => {
          console.error('[d4da.com] renderer switch failed', error);
        });
      });
    });

    attachCanvasInteractionListeners(canvas);

    jitterBtn.addEventListener('click', jitter);
    resetBtn.addEventListener('click', reset);
    mainResetBtn.addEventListener('click', reset);

    window.addEventListener('resize', handleWindowResize);

    resize();
    htmlCanvasLabelLayer.init(canvasCapabilitySnapshot);
    initMeshFrameData();
    await initializeSceneRenderer();
    setTileAlphaMode(renderSettings.tileAlpha);

    const initialRouteId = routeRuntime.currentId || 'home';
    setRoute(initialRouteId, { instant: true });
    state.marbleRenderX = NaN;
    requestAnimationFrame(tick);
    simulatteWorldStarted = true;
  })();

  try {
    await simulatteWorldStartPromise;
  } catch (error) {
    simulatteWorldStartPromise = null;
    throw error;
  }
}

window.SimulatteWorldRuntime = {
  start: startSimulatteWorld,
  isStarted: () => simulatteWorldStarted,
  setRoute,
  getRouteId: () => routeRuntime.currentId,
  getRendererCapability: () => sceneRendererCapability,
  getRendererProfile: () =>
    sceneRenderer && typeof sceneRenderer.getProfile === 'function'
      ? sceneRenderer.getProfile()
      : {
          capability: sceneRendererCapability || 'unknown',
          compactTerrainVertices: false,
          packedTerrainScalars: false,
          gpuProjection: false,
          gpuDrivenDrawLists: false,
          indirectDraw: false,
        },
  getRendererPreference: () => sceneRendererPreference,
  getCanvasCapabilities: () => canvasCapabilitySnapshot,
  setRendererPreference: setSceneRendererPreference,
  setHoverAnchor: function(key) {
    state.hoverAnchor = key || null;
  },
  flyToAnchor,
  focusNode,
  focusProduct,
  navigateToRoute,
  navigateToNodeDestination,
  startNavigationDrop,
  setAtmosphere,
};
