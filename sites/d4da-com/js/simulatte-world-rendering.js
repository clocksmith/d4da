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
    const x = mesh.horizonHalfRange * Math.sinh((2 * ix / (meshRender.count - 1) - 1) * 2.1) / Math.sinh(2.1);
    for (let iz = 0; iz < meshRender.count; iz += 1) {
      const vertexIndex = ix * meshRender.count + iz;
      const worldIndex = vertexIndex * 2;
      const z = mesh.horizonHalfRange * Math.sinh((2 * iz / (meshRender.count - 1) - 1) * 2.1) / Math.sinh(2.1);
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
  const widthCss = Math.max(width(), 1), heightCss = Math.max(height(), 1);
  const routeVisual = getRouteVisual(), atmosphere = getAtmosphereVisual();
  const drop = state.navigationDrop;
  const hasSurfaceMotion = !reducedMotion.matches &&
    Object.values(atmosphere?.motion || {}).some(amplitude => amplitude > 0);
  const motionKey = hasSurfaceMotion
    ? [surfaceMotion.time, surfaceMotion.contactX, surfaceMotion.contactZ] : null;
  const heightKey = JSON.stringify([motionKey, surfaceRipples, routeVisual.mesh, atmosphere, state.modeWeights, state.anchorSpreads,
    state.peakLevels, state.selectedAnchor, state.arrivalRouteId, drop ? [drop.seed, drop.entered, navigationDropBuildT(drop)] : null]);
  const count = meshRender.count;
  if (meshRender.heightKey !== heightKey) {
    const includePeaks = hasActivePeaks();
    for (let i = 0; i < count * count; i += 1) {
      const h = energyField(meshRender.worldPositions[i * 2], meshRender.worldPositions[i * 2 + 1], {
        modeAware: true, includePeaks, baseHeight: meshRender.baseHeights[i], centralMultiplier: meshRender.centralMultipliers[i] });
      meshRender.heights[i] = h;
      const offset = i * meshVertexStride;
      meshRender.vertices[offset + 3] = h;
      meshRender.vertices[offset + 5] = meshRender.horizonFades[i];
      meshRender.vertices[offset + 6] = meshRender.worldPositions[i * 2];
      meshRender.vertices[offset + 7] = meshRender.worldPositions[i * 2 + 1];
    }
    for (let ix = 0; ix < count; ix += 1) {
      for (let iz = 0; iz < count; iz += 1) {
        const left = Math.max(0, ix - 1) * count + iz, right = Math.min(count - 1, ix + 1) * count + iz;
        const down = ix * count + Math.max(0, iz - 1), up = ix * count + Math.min(count - 1, iz + 1);
        const dx = (meshRender.heights[right] - meshRender.heights[left]) /
          (meshRender.worldPositions[right * 2] - meshRender.worldPositions[left * 2]);
        const dz = (meshRender.heights[up] - meshRender.heights[down]) /
          (meshRender.worldPositions[up * 2 + 1] - meshRender.worldPositions[down * 2 + 1]);
        const length = Math.hypot(dx, 1, dz), offset = (ix * count + iz) * meshVertexStride;
        meshRender.vertices[offset + 4] = Math.hypot(dx, dz);
        meshRender.vertices[offset + 8] = -dx / length;
        meshRender.vertices[offset + 9] = 1 / length;
        meshRender.vertices[offset + 10] = -dz / length;
      }
    }
    meshRender.heightKey = heightKey;
  }
  const p = projectionBasis(state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale);
  for (let i = 0; i < count * count; i += 1) {
    const terms = projectScreenTerms(meshRender.worldPositions[i * 2], meshRender.worldPositions[i * 2 + 1], meshRender.heights[i],
      state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale, p);
    const warped = warpWormholePoint(widthCss * 0.5 + worldProjection.xOffset + terms.x,
      heightCss * worldProjection.yOffset + terms.y);
    const sx = warped.x, sy = warped.y;
    const offset = i * meshVertexStride;
    meshRender.vertices[offset] = sx / widthCss * 2 - 1;
    meshRender.vertices[offset + 1] = 1 - sy / heightCss * 2;
    meshRender.vertices[offset + 2] = clampSceneDepth(terms.depth);
  }
  const theme = routeVisual.theme;
  const focus = state.selectedAnchor ? anchorPoints[state.selectedAnchor] : state.hoverAnchor ? anchorPoints[state.hoverAnchor] : null;
  meshRender.glowCenter[0] = focus?.x || 0; meshRender.glowCenter[1] = focus?.z || 0;
  return { clearColor: theme.baseDark.map(value => value * 0.3), mesh: {
    vertexData: meshRender.vertices, heightMin: -9, heightMax: 2,
    tint: atmosphere ? atmosphere.tint : theme.accent, lineTint: theme.line,
    tintStrength: atmosphere ? atmosphere.tintStrength : routeVisual.mesh.tintStrength,
    paletteStrength: atmosphere?.paletteStrength || 0, paletteCount: buildPalette(atmosphere), paletteColors: meshRender.paletteColors,
    roadBlend: atmosphere?.relief?.road || 0,
    glowCenter: meshRender.glowCenter, glowStrength: focus ? 0.5 : 0,
    tileAlpha: renderSettings.tileAlpha, lineAlpha: renderSettings.lineAlpha * renderSettings.tileAlpha,
    timeSec: nowMs * 0.001,
  } };
}

// Keep integration and trail sampling independent of the display refresh rate.
const marblePhysicsStep = 1 / 120;
const marblePhysicsFrame = {
  accumulator: 0,
  previousX: 0,
  previousZ: 0,
  currentX: NaN,
  currentZ: NaN,
};

function advanceMarblePhysics(dt) {
  const frame = marblePhysicsFrame;
  const held = state.paused || Boolean(state.wormhole);
  if (frame.currentX !== state.x || frame.currentZ !== state.z || held) {
    frame.accumulator = 0;
    frame.previousX = frame.currentX = state.x;
    frame.previousZ = frame.currentZ = state.z;
  }
  if (held) return;
  frame.accumulator += Math.min(dt, 0.05);
  while (frame.accumulator >= marblePhysicsStep) {
    frame.previousX = state.x; frame.previousZ = state.z;
    if (state.resetDrop) stepResetDrop(marblePhysicsStep);
    else if (state.phase === 'drop') updateNavigationDrop(marblePhysicsStep);
    else stepPhysics(marblePhysicsStep);
    frame.accumulator -= marblePhysicsStep;
    if (state.wormhole) { frame.accumulator = 0; break; }
  }
  frame.currentX = state.x; frame.currentZ = state.z;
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
  const drop = state.resetDrop
    ? { x: state.x, z: state.z, h: state.resetDrop.height }
    : state.phase === 'drop' ? getNavigationDropSample(state.navigationDrop) : null;
  if (state.phase === 'drop' && !drop) return null;
  const point = drop || getInterpolatedMarblePoint();
  const h = drop ? drop.h : fieldHeightStatic(point.x, point.z);
  const slope = energyGradient(point.x, point.z, dynamics.normalSampleEps);
  const terms = projectMarbleScreenTerms(point.x, point.z, h, state.rotation, state.pitch,
    worldProjection.cameraScale, worldProjection.ySlopeScale, null);
  const contact = toScreen(point.x, point.z, fieldHeightStatic(point.x, point.z));
  const contactDepth = projectScreenTerms(point.x, point.z, fieldHeightStatic(point.x, point.z),
    state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale).depth;
  const warped = warpWormholePoint(width() * 0.5 + worldProjection.xOffset + terms.xTerm,
    height() * worldProjection.yOffset + terms.yTerm);
  const progress = state.wormhole?.progress || 0;
  const opacity = !state.wormhole ? 1 : progress < 0.5
    ? 1 - smoothTerrainBlend(clamp01(progress / 0.4))
    : smoothTerrainBlend(clamp01((progress - 0.68) / 0.32));
  return { screenX: warped.x, screenY: warped.y,
    radius: terms.radius / dpr * warped.scale, radiusDevice: terms.radius * warped.scale,
    depth: terms.depth, slope, opacity,
    shadowX: contact.x, shadowY: contact.y, shadowDepth: contactDepth - 0.000004,
    shadowRadius: terms.radius / dpr * 1.15, shadowRadiusDevice: terms.radius * 1.15,
    shadowOpacity: state.wormhole ? 0 : state.resetDrop
      ? Math.exp(-Math.max(0, state.resetDrop.height - fieldHeightStatic(state.x, state.z)) * 0.6)
      : state.navigationDrop?.capturedAt != null ? 0 : 1,
    falling: Boolean(state.resetDrop) || state.navigationDrop?.capturedAt != null };
}

function buildMarbleFrameState(visual) {
  if (!visual) return null;
  const p = projectionBasis(state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale);
  return { centerX: visual.screenX * dpr, centerY: visual.screenY * dpr, radius: visual.radiusDevice,
    depth: clampSceneDepth(visual.depth), shadowCenterX: visual.shadowX * dpr, shadowCenterY: visual.shadowY * dpr,
    shadowRadiusX: visual.shadowRadiusDevice, shadowRadiusY: visual.shadowRadiusDevice * p.se,
    shadowDepth: clampSceneDepth(visual.shadowDepth), shadowOpacity: visual.shadowOpacity,
    slopeX: visual.slope.x, slopeZ: visual.slope.z, opacity: visual.opacity, orientation: state.orientation,
    cameraRight: [p.cos, 0, -p.sin], cameraUp: [p.sin * p.se, p.ce, p.cos * p.se],
    cameraOut: [-p.sin * p.ce, p.se, -p.cos * p.ce] };
}

function drawMarbleShadowOverlay(marbleVisual) {
  ctx.save();
  ctx.translate(marbleVisual.shadowX, marbleVisual.shadowY);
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
  marble: false,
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
  pointerInteraction.marble = false;
  pointerInteraction.startX = 0;
  pointerInteraction.startY = 0;
  pointerInteraction.tapCandidate = false;
}

function marbleHitFromClient(clientX, clientY, pointerType) {
  const marble = getMarbleOverlayState();
  if (!marble || state.phase !== 'field') return false;
  const rect = canvas.getBoundingClientRect();
  const radius = Math.max(marble.radius + 4, pointerType === 'touch' ? 22 : 12);
  return Math.hypot(clientX - rect.left - marble.screenX,
    clientY - rect.top - marble.screenY) <= radius;
}

function rippleAtClient(clientX, clientY) {
  if (!meshRender.worldPositions || reducedMotion.matches) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const sx = (clientX - rect.left) * width() / rect.width;
  const sy = (clientY - rect.top) * height() / rect.height;
  const basis = projectionBasis(state.rotation, state.pitch,
    worldProjection.cameraScale, worldProjection.ySlopeScale);
  const projected = new Array(meshRender.heights.length);
  for (let i = 0; i < projected.length; i += 1) {
    const point = projectScreenTerms(meshRender.worldPositions[i * 2],
      meshRender.worldPositions[i * 2 + 1], meshRender.heights[i],
      state.rotation, state.pitch, worldProjection.cameraScale,
      worldProjection.ySlopeScale, basis);
    projected[i] = {
      x: width() * 0.5 + worldProjection.xOffset + point.x,
      y: height() * worldProjection.yOffset + point.y,
      scale: point.scale, depth: point.depth,
    };
  }

  // Hit the triangle's entire visible area, not a radius around its vertices.
  let nearestDepth = Infinity, hit = null;
  const indices = meshRender.triangleIndices;
  for (let i = 0; i < indices.length; i += 3) {
    const ai = indices[i], bi = indices[i + 1], ci = indices[i + 2];
    const a = projected[ai], b = projected[bi], c = projected[ci];
    const determinant = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(determinant) < 1e-8) continue;
    const u = ((b.y - c.y) * (sx - c.x) + (c.x - b.x) * (sy - c.y)) / determinant;
    const v = ((c.y - a.y) * (sx - c.x) + (a.x - c.x) * (sy - c.y)) / determinant;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const depth = u * a.depth + v * b.depth + w * c.depth;
    if (depth >= nearestDepth) continue;
    // Perspective-correct interpolation locates the click on the rendered face.
    const ua = u * a.scale, vb = v * b.scale, wc = w * c.scale;
    const sum = ua + vb + wc;
    if (!(sum > 0)) continue;
    nearestDepth = depth;
    hit = {
      x: (ua * meshRender.worldPositions[ai * 2] +
        vb * meshRender.worldPositions[bi * 2] + wc * meshRender.worldPositions[ci * 2]) / sum,
      z: (ua * meshRender.worldPositions[ai * 2 + 1] +
        vb * meshRender.worldPositions[bi * 2 + 1] + wc * meshRender.worldPositions[ci * 2 + 1]) / sum,
    };
  }
  if (hit) addSurfaceRipple(hit.x, hit.z);
}

function handlePointerDown(event) {
  if (event.isPrimary === false || event.button !== 0 || state.wormhole) return;
  clearPointerInteraction();
  pointerInteraction.pointerId = event.pointerId;
  pointerInteraction.marble = marbleHitFromClient(event.clientX, event.clientY, event.pointerType);
  pointerInteraction.anchorKey = pointerInteraction.marble ? null :
    getAnchorHitFromClient(event.clientX, event.clientY);
  pointerInteraction.startX = event.clientX;
  pointerInteraction.startY = event.clientY;
  pointerInteraction.tapCandidate = true;
  startRotation(event);
  // Ripples remain available while a navigation drop temporarily locks orbiting.
  if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
}

function handlePointerMove(event) {
  if (pointerInteraction.pointerId !== event.pointerId) return;
  const distance = Math.hypot(event.clientX - pointerInteraction.startX,
    event.clientY - pointerInteraction.startY);
  if (distance > pointerTapMoveTolerance) pointerInteraction.tapCandidate = false;
  if (!pointerInteraction.tapCandidate) updateRotation(event);
}

function handlePointerUp(event) {
  if (pointerInteraction.pointerId !== event.pointerId) return;
  if (event.cancelable) event.preventDefault();
  const distance = Math.hypot(event.clientX - pointerInteraction.startX,
    event.clientY - pointerInteraction.startY);
  if (pointerInteraction.tapCandidate && distance <= pointerTapMoveTolerance) {
    if (pointerInteraction.marble) {
      addSurfaceRipple(state.x, state.z);
      jitter();
    } else {
      rippleAtClient(event.clientX, event.clientY);
    }
  }
  endRotation(event);
  clearPointerInteraction();
}

function handlePointerCancel(event) {
  if (pointerInteraction.pointerId !== event.pointerId) return;
  endRotation(event);
  clearPointerInteraction();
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





function drawWormholeLight() {
  const wormhole = state.wormhole, visual = wormhole?.visual;
  if (!visual || reducedMotion.matches) return;
  const t = wormhole.progress, strength = visual.envelope;
  const radius = 12 + Math.min(width(), height()) * 0.35 * visual.scale;
  const colors = ['#8eefff', '#bed6ff', '#ffc7e7', '#ffe6b4', '#b9ffe8', '#f1fbff'];
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.turn);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 6; i += 1) {
    const ring = radius * (1 + i * 0.11);
    ctx.globalAlpha = strength * (0.12 - i * 0.012);
    ctx.strokeStyle = colors[i];
    ctx.beginPath();
    ctx.ellipse(0, 0, ring, ring * (0.48 + i * 0.035), i * 0.24, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 30; i += 1) {
    const angle = i / 30 * Math.PI * 2;
    const outer = radius * (1.5 + (i % 5) * 0.14);
    ctx.globalAlpha = strength * 0.16;
    ctx.strokeStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
    ctx.quadraticCurveTo(Math.cos(angle + 0.8) * radius,
      Math.sin(angle + 0.8) * radius, Math.cos(angle + 1.4) * 5, Math.sin(angle + 1.4) * 5);
    ctx.stroke();
  }
  const flare = Math.exp(-Math.pow((t - 0.5) / 0.14, 2));
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 90);
  glow.addColorStop(0, 'rgba(235,250,255,0.35)');
  glow.addColorStop(0.18, 'rgba(150,225,255,0.15)');
  glow.addColorStop(0.55, 'rgba(255,190,225,0.05)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = flare;
  ctx.fillStyle = glow;
  ctx.fillRect(-90, -90, 180, 180);
  ctx.restore();
}

function render(nowMs) {
  if (!sceneRenderer) return;
  const marbleVisual = getMarbleOverlayState();
  const frame = updateMeshFrame(nowMs);
  frame.marble = buildMarbleFrameState(marbleVisual);
  sceneRenderer.draw(frame);

  ctx.clearRect(0, 0, width(), height());
  if (!state.wormhole) drawMarbleTrail();
  drawWormholeLight();
  if (sceneRendererCapability === 'fallback' && marbleVisual) {
    drawMarbleShadowOverlay(marbleVisual);
    drawMarbleOverlay(marbleVisual);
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
  if (geoHudFrame % 6 !== 0) return;
  const readout = document.getElementById('field-readout');
  if (readout) {
    const slope = energyGradient(state.x, state.z);
    const speed = Math.hypot(state.vx, state.vz, slope.x * state.vx + slope.z * state.vz);
    readout.textContent = 'Height ' + fieldHeightStatic(state.x, state.z).toFixed(2) + ' / Speed ' + speed.toFixed(2) + ' units/s';
  }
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
  const gradient = energyGradient(state.x, state.z);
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
  state.lastT = now; state.frameDt = dt;
  const fps = 1 / Math.max(rawDt, 1e-6);
  fpsStats.displaySmooth = fpsStats.displaySmooth > 0 ? fpsStats.displaySmooth * 0.88 + fps * 0.12 : fps;
  updateRouteVisual(now); updateAtmosphereVisual(now);
  updateSurfaceMotion(dt);
  updateWormhole(now);
  if (state.phase === 'field' && !state.paused) { updatePeaks(dt); updateModeDynamics(dt); updateAnchorSpreads(dt); }
  advanceMarblePhysics(dt);
  updateAmbientCamera(now, dt);
  render(now);
  const workFps = 1000 / Math.max(performance.now() - frameStart, 0.001);
  fpsStats.workSmooth = fpsStats.workSmooth > 0 ? fpsStats.workSmooth * 0.88 + workFps * 0.12 : workFps;
  updateGeoHud();
  requestAnimationFrame(tick);
}

function handleWindowResize() {
  resize();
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

    motionModeButtons.forEach(button => button.addEventListener('click', () => setMotionMode(button.dataset.motionMode)));
    pauseMotionBtn?.addEventListener('click', toggleMotionPause);
    openDestinationBtn?.addEventListener('click', () => { if (state.navigationDrop) commitNavigationDrop(state.navigationDrop); });
    setMotionMode(state.motionMode);
    jitterBtn.addEventListener('click', jitter);
    resetBtn.addEventListener('click', reset);
    mainResetBtn.addEventListener('click', reset);

    window.addEventListener('resize', handleWindowResize);

    resize();
    initMeshFrameData();
    await initializeSceneRenderer();
    setTileAlphaMode(renderSettings.tileAlpha);

    const initialRouteId = routeRuntime.currentId || 'home';
    setRoute(initialRouteId, { instant: true });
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
  isWormholeActive: () => Boolean(state.wormhole),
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
  setMotionMode,
};
