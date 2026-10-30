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
    // Equal world-space steps keep the ground cells square at every viewport
    // aspect ratio. Perspective and terrain relief still deform their projection.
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
    const color = index < palette.length ? palette[index] :
      routeConfig.rainbowTilePalette?.[index - rendererContract.tilePaletteOffset];
    if (color) {
      meshRender.paletteColors[offset] = color[0];
      meshRender.paletteColors[offset + 1] = color[1];
      meshRender.paletteColors[offset + 2] = color[2];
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
    ? surfaceMotion.time : null;
  const heightKey = JSON.stringify([window.D4DAScenes?.fieldKey, motionKey, surfaceRipples, routeVisual.mesh, atmosphere, state.modeWeights, state.anchorSpreads,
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
    const sx = widthCss * 0.5 + worldProjection.xOffset + terms.x;
    const sy = heightCss * worldProjection.yOffset + terms.y;
    const offset = i * meshVertexStride;
    meshRender.vertices[offset] = sx / widthCss * 2 - 1;
    meshRender.vertices[offset + 1] = 1 - sy / heightCss * 2;
    meshRender.vertices[offset + 2] = clampSceneDepth(terms.depth);
  }
  const theme = routeVisual.theme;
  const paletteStrength = atmosphere?.paletteStrength || 0;
  // Keep persisted control values while giving the named modes distinct surfaces:
  // Solid 100%, Translucent 35%, Ghost 8%. Interpolate custom API values too.
  const modeAlpha = renderSettings.tileAlpha;
  const surfaceAlpha = modeAlpha >= 0.7 ? lerp(0.35, 1, (modeAlpha - 0.7) / 0.3)
    : modeAlpha >= 0.3 ? lerp(0.08, 0.35, (modeAlpha - 0.3) / 0.4)
    : modeAlpha * 0.08 / 0.3;
  const transparency = clamp01((1 - modeAlpha) / 0.7);
  const lineTint = theme.line.map(value => value * lerp(0.18, 0.025, transparency));
  const focus = state.selectedAnchor ? anchorPoints[state.selectedAnchor] : state.hoverAnchor ? anchorPoints[state.hoverAnchor] : null;
  meshRender.glowCenter[0] = focus?.x || 0; meshRender.glowCenter[1] = focus?.z || 0;
  return { clearColor: theme.baseDark.map(value => value * 0.3), mesh: {
    vertexData: meshRender.vertices, heightMin: -9, heightMax: 2,
    tint: atmosphere ? atmosphere.tint : theme.accent, lineTint,
    tintStrength: atmosphere ? atmosphere.tintStrength : routeVisual.mesh.tintStrength,
    paletteStrength, paletteCount: buildPalette(atmosphere), paletteColors: meshRender.paletteColors,
    roadBlend: atmosphere?.relief?.road || 0,
    tileColorBlend: atmosphere?.tileColorBlend || 0,
    crystalBlend: atmosphere?.relief?.crystals || 0,
    viewDirection: [-p.sin * p.ce, p.se, -p.cos * p.ce],
    gridOrigin: meshRender.min, gridStep: meshRender.step,
    glowCenter: meshRender.glowCenter, glowStrength: focus ? 0.5 : 0,
    tileAlpha: clamp01(surfaceAlpha),
    lineAlpha: lerp(0.5, 1, transparency),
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
  if (reducedMotion.matches) state.transitionLaunch = null;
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
    if (state.transitionLaunch) stepTransitionLaunch(marblePhysicsStep);
    else if (state.resetDrop) stepResetDrop(marblePhysicsStep);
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
  const physicalPoint = drop || getInterpolatedMarblePoint();
  const jitterOffset = transitionJitterOffset();
  const point = { x: physicalPoint.x + jitterOffset.x, z: physicalPoint.z + jitterOffset.z };
  const h = drop ? drop.h : fieldHeightStatic(point.x, point.z);
  const slope = energyGradient(point.x, point.z, dynamics.normalSampleEps);
  const terms = projectMarbleScreenTerms(point.x, point.z, h, state.rotation, state.pitch,
    worldProjection.cameraScale, worldProjection.ySlopeScale, null);
  const contact = toScreen(point.x, point.z, fieldHeightStatic(point.x, point.z));
  const screenX = width() * 0.5 + worldProjection.xOffset + terms.xTerm;
  const screenY = height() * worldProjection.yOffset + terms.yTerm;
  const progress = state.wormhole?.progress || 0;
  const opacity = !state.wormhole ? 1 : progress < 0.5
    ? 1 - smoothTerrainBlend(clamp01(progress / 0.4))
    : smoothTerrainBlend(clamp01((progress - 0.68) / 0.32));
  return { screenX, screenY,
    radius: terms.radius / dpr, radiusDevice: terms.radius,
    depth: terms.depth, slope, opacity, worldCenter: terms.worldCenter,
    shadowX: contact.x, shadowY: contact.y,
    shadowRadius: dynamics.radius * worldProjection.xScale * worldProjection.cameraScale * contact.scale * 1.15,
    shadowOpacity: state.wormhole || state.navigationDrop?.capturedAt != null ? 0 : 1,
    falling: Boolean(state.resetDrop) || state.navigationDrop?.capturedAt != null };
}

function buildMarbleFrameState(visual) {
  if (!visual) return null;
  const p = projectionBasis(state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale);
  const cr = Math.cos(p.roll), sr = Math.sin(p.roll);
  const right = [p.cos, 0, -p.sin], up = [p.sin * p.se, p.ce, p.cos * p.se];
  return { centerX: visual.screenX * dpr, centerY: visual.screenY * dpr, radius: visual.radiusDevice,
    depth: clampSceneDepth(visual.depth), worldCenter: visual.worldCenter,
    worldRadius: dynamics.radius, shadowOpacity: visual.shadowOpacity,
    slopeX: visual.slope.x, slopeZ: visual.slope.z, opacity: visual.opacity, orientation: state.orientation,
    cameraRight: right.map((value, i) => value * cr + up[i] * sr),
    cameraUp: up.map((value, i) => value * cr - right[i] * sr),
    cameraOut: [-p.sin * p.ce, p.se, -p.cos * p.ce] };
}

function drawMarbleShadowOverlay(marbleVisual) {
  ctx.save();
  ctx.translate(marbleVisual.shadowX, marbleVisual.shadowY);
  const basis = projectionBasis(state.rotation, state.pitch,
    worldProjection.cameraScale, worldProjection.ySlopeScale);
  ctx.rotate(basis.roll);
  ctx.scale(1, basis.se);
  ctx.globalAlpha = marbleVisual.shadowOpacity;
  const shadowGradient = ctx.createRadialGradient(
    0,
    0,
    marbleVisual.shadowRadius * 0.12,
    0,
    0,
    marbleVisual.shadowRadius
  );
  shadowGradient.addColorStop(0, 'rgba(90, 94, 100, 0.24)');
  shadowGradient.addColorStop(0.4, 'rgba(90, 94, 100, 0.16)');
  shadowGradient.addColorStop(1, 'rgba(90, 94, 100, 0)');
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





const wormholeLightColors = ['#57eaff', '#8875ff', '#ee65ff', '#ff71bc',
  '#ffae68', '#c4ff72', '#63ffe1', '#b3f6ff'];

function drawWormholeLight() {
  const wormhole = state.wormhole, visual = wormhole?.visual;
  if (!visual || reducedMotion.matches) return;
  const t = wormhole.progress, strength = visual.envelope;
  const radius = Math.min(width(), height()) * 0.68;
  const spiral = visual.turn + visual.warpedTime * Math.PI * 2.4;
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(spiral);
  ctx.globalCompositeOperation = 'lighter';
  // Fixed draw counts: no captured frames, extra buffers, or growing trails.
  ctx.lineWidth = 2;
  for (let i = 0; i < 18; i += 1) {
    const depth = (i / 18 + visual.warpedTime * 2) % 1;
    const ring = 8 + radius * depth * depth;
    const aspect = 0.62 + 0.18 * Math.sin(i * 0.55 + t * Math.PI * 2);
    ctx.globalAlpha = strength * Math.sin(Math.PI * depth) ** 2 * (0.64 - depth * 0.2);
    ctx.strokeStyle = wormholeLightColors[i % wormholeLightColors.length];
    ctx.beginPath();
    ctx.ellipse(Math.sin(i * 0.7 + t * 4) * ring * 0.08,
      Math.cos(i * 0.6 - t * 3) * ring * 0.06,
      ring, ring * aspect, i * 0.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let echo = 0; echo < 2; echo += 1) {
    for (let i = 0; i < 32; i += 1) {
      const angle = i / 32 * Math.PI * 2 - echo * 0.1;
      const outer = radius * (0.9 + (i % 5) * 0.07);
      const bend = 1.1 + 0.35 * Math.sin(t * Math.PI * 2);
      ctx.globalAlpha = strength * (echo ? 0.24 : 0.55);
      ctx.strokeStyle = wormholeLightColors[(i + echo * 3) % wormholeLightColors.length];
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.bezierCurveTo(Math.cos(angle + bend * 0.4) * radius * 0.65,
        Math.sin(angle + bend * 0.4) * radius * 0.65,
        Math.cos(angle + bend) * radius * 0.18, Math.sin(angle + bend) * radius * 0.18,
        Math.cos(angle + bend * 1.5) * 5, Math.sin(angle + bend * 1.5) * 5);
      ctx.stroke();
    }
  }
  const flare = Math.exp(-Math.pow((t - 0.5) / 0.2, 2));
  const glowRadius = Math.min(width(), height()) * 0.38;
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, glowRadius);
  glow.addColorStop(0, 'rgba(235,250,255,0.42)');
  glow.addColorStop(0.12, 'rgba(110,225,255,0.22)');
  glow.addColorStop(0.4, 'rgba(155,100,255,0.12)');
  glow.addColorStop(0.7, 'rgba(255,100,210,0.04)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = flare;
  ctx.fillStyle = glow;
  ctx.fillRect(-glowRadius, -glowRadius, glowRadius * 2, glowRadius * 2);
  ctx.restore();
}

function buildWorkerMarbles() {
  if (state.wormhole) return [];
  return (window.D4DAScenes?.workers() || []).map(point => {
    const h = fieldHeightStatic(point.x, point.z);
    const terms = projectMarbleScreenTerms(point.x, point.z, h, state.rotation, state.pitch,
      worldProjection.cameraScale, worldProjection.ySlopeScale, null);
    const visual = { screenX: width() * 0.5 + worldProjection.xOffset + terms.xTerm,
      screenY: height() * worldProjection.yOffset + terms.yTerm,
      radiusDevice: terms.radius * 0.72, radius: terms.radius / dpr * 0.72,
      depth: terms.depth, worldCenter: terms.worldCenter,
      slope: energyGradient(point.x, point.z), opacity: 1, shadowOpacity: 0 };
    return buildMarbleFrameState(visual);
  });
}

function drawProjectScene() {
  const controller = window.D4DAScenes;
  if (!controller || state.wormhole) return;
  const project = point => toScreen(point.x, point.z, fieldHeightStatic(point.x, point.z) + 0.04);
  const stroke = (points, dashed = false) => {
    ctx.setLineDash(dashed ? [5, 6] : []);
    ctx.beginPath();
    points.forEach((point, index) => { const p = project(point); if (index) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.save();
  ctx.strokeStyle = 'rgba(230,240,255,0.8)'; ctx.fillStyle = 'rgba(240,248,255,0.95)'; ctx.lineWidth = 1.5;
  const workers = controller.workers();
  if (workers.length) workers.forEach(worker => stroke([worker, controller.goal()], true));
  if (controller.scene.themeId === 'analysis') {
    const points = [[-2,-1],[0,-2],[2,-1],[-1,1],[1,1],[0,2.5]].map(([x,z]) => {
      const h = energyField(x,z,{modeAware:true,includePeaks:hasActivePeaks(),sceneAware:false}) - 0.5;
      return { x,z,h, visible:fieldHeightStatic(x,z)<h-0.02, screen:toScreen(x,z,h) };
    });
    [[0,1],[1,2],[0,3],[1,4],[2,4],[3,4],[3,5],[4,5]].forEach(([a,b]) => {
      if (!points[a].visible || !points[b].visible) return;
      ctx.beginPath();ctx.moveTo(points[a].screen.x,points[a].screen.y);ctx.lineTo(points[b].screen.x,points[b].screen.y);ctx.stroke();
    });
    points.filter(p=>p.visible).forEach(p=>{ctx.beginPath();ctx.arc(p.screen.x,p.screen.y,5,0,Math.PI*2);ctx.fill();});
  }
  controller.routes().forEach(points => {
    const samples=[];
    for(let segment=1;segment<points.length;segment++) for(let i=0;i<=16;i++){
      const a=points[segment-1],b=points[segment],t=i/16;
      samples.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
    }
    const heights=samples.map(p=>fieldHeightStatic(p.x,p.z));
    const target=controller.goal(),last=points.at(-1);
    const accepted=Math.hypot(last.x-target.x,last.z-target.z)<0.3 && heights.every((h,i)=>!i||h<=heights[i-1]+0.002);
    const checked=controller.scene.elapsed>=8;
    ctx.globalAlpha=checked&&!accepted?0.5:1;
    ctx.lineWidth=checked&&accepted?3:1.5;
    stroke(samples,!checked||!accepted);
    if(checked){const p=project(points[1]);ctx.font='18px sans-serif';ctx.fillText(accepted?'✓':'×',p.x+7,p.y-7);}
  });
  const channel=controller.channel();
  if(channel.length){ctx.globalAlpha=0.7;ctx.lineWidth=2;stroke(channel,controller.scene.elapsed<8);const goal=project(controller.goal());ctx.beginPath();ctx.arc(goal.x,goal.y,9,0,Math.PI*2);ctx.stroke();}
  ctx.restore();
}

function render(nowMs) {
  if (!sceneRenderer) return;
  const marbleVisual = getMarbleOverlayState();
  const frame = updateMeshFrame(nowMs);
  frame.marble = buildMarbleFrameState(marbleVisual);
  frame.workerMarbles = buildWorkerMarbles();
  sceneRenderer.draw(frame);

  ctx.clearRect(0, 0, width(), height());
  if (!state.wormhole) drawMarbleTrail();
  drawProjectScene();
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

const renderStatsEls = {
  backend: document.getElementById('render-stats-backend'),
  fps: document.getElementById('render-stats-fps'),
  work: document.getElementById('render-stats-work'),
};
const renderStats = { backend: null, intervalMs: 0, workMs: 0, nextUpdateMs: 0 };

function updateRenderStats(nowMs, intervalMs, workMs) {
  const backend = sceneRendererCapability || 'unknown';
  if (renderStats.backend !== backend) {
    renderStats.backend = backend;
    renderStats.intervalMs = 0;
    renderStats.workMs = 0;
    renderStats.nextUpdateMs = 0;
  }
  // Measure each frame; refresh text four times a second to keep it readable.
  const blend = renderStats.intervalMs > 0 ? 0.12 : 1;
  renderStats.intervalMs = lerp(renderStats.intervalMs, intervalMs, blend);
  renderStats.workMs = lerp(renderStats.workMs, workMs, blend);
  if (nowMs < renderStats.nextUpdateMs) return;
  renderStats.nextUpdateMs = nowMs + 250;
  if (renderStatsEls.backend) renderStatsEls.backend.textContent =
    backend === 'webgpu' ? 'WebGPU' : backend === 'webgl' ? 'WebGL2' : backend === 'fallback' ? 'Canvas2D' : 'Switching';
  if (renderStatsEls.fps) renderStatsEls.fps.textContent = (1000 / Math.max(renderStats.intervalMs, 0.001)).toFixed(0);
  if (renderStatsEls.work) renderStatsEls.work.textContent = renderStats.workMs.toFixed(2);
}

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
  updateProjectScene(dt);
  updateSurfaceMotion(dt);
  updateWormhole(now);
  if (state.phase === 'field' && !state.paused) { updatePeaks(dt); updateModeDynamics(dt); updateAnchorSpreads(dt); }
  advanceMarblePhysics(dt);
  updateAmbientCamera(now, dt);
  render(now);
  const workMs = performance.now() - frameStart;
  const workFps = 1000 / Math.max(workMs, 0.001);
  fpsStats.workSmooth = fpsStats.workSmooth > 0 ? fpsStats.workSmooth * 0.88 + workFps * 0.12 : workFps;
  updateRenderStats(now, rawDt * 1000, workMs);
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
