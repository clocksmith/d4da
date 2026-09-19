let canvas = document.getElementById('field');
const overlayCanvas = document.getElementById('field-overlay');
const ctx = overlayCanvas.getContext('2d');

const statusEl = document.getElementById('status');
const detailEl = document.getElementById('detail');
const detailTitleEl = document.getElementById('detailTitle');
const detailCopyEl = document.getElementById('detailCopy');
const detailDestinationsEl = document.getElementById('detailDestinations');

const alphaModeButtons = Array.from(document.querySelectorAll('[data-alpha-mode]'));
const rendererModeButtons = Array.from(document.querySelectorAll('[data-renderer-mode]'));
const jitterBtn = document.getElementById('jitter');
const resetBtn = document.getElementById('detailReset');
const mainResetBtn = document.getElementById('reset-energy');
const motionModeButtons = Array.from(document.querySelectorAll('[data-motion-mode]'));
const pauseMotionBtn = document.getElementById('field-pause');
const openDestinationBtn = document.getElementById('field-open');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const routeConfig = window.D4DARouteConfig || {
  getRoute: () => ({
    id: 'home',
    path: '/',
    defaultNodeId: null,
    nodes: [],
    mesh: {
      focusAnchor: null,
      rotation: 0.6,
      pitch: 0.04,
      cameraScaleMul: 1.0,
      ySlopeScale: 64,
      yOffset: 0.56,
      xOffset: 0,
      tintStrength: 0,
      rails: 0,
      replication: 0,
      strata: 0,
      shafts: 0,
      pulse: 0,
      flowFreq: 0.62,
      ringFreq: 1.95,
      railFreq: 1.45,
      layerFreq: 1.18,
      nodeTension: 0.56,
      pulseSpeed: 0.42,
      anchorBias: { research: 0, systems: 0, infra: 0 },
    },
    theme: {
      background: '#07080d',
      accent: [0.78, 0.82, 0.94],
      accentSoft: [0.62, 0.69, 0.9],
      line: [0.86, 0.89, 0.98],
      baseDark: [0.08, 0.09, 0.12],
      baseLight: [0.78, 0.8, 0.86],
    },
  }),
  getNode: () => null,
  getNodesForRoute: () => [],
  getRouteForNode: () => null,
  routeOrder: ['home', 'research', 'systems', 'infra'],
  getRouteIdFromPath: () => 'home',
};

const isMobilePortraitViewport =
  window.matchMedia('(pointer: coarse)').matches && window.innerHeight > window.innerWidth;
const defaultPitch = (isMobilePortraitViewport ? 3 : 2) * (Math.PI / 180);
const defaultCameraScale = isMobilePortraitViewport ? 0.12 : 0.16;

const anchorRadius = 6.75;
const anchorBaseAngle = -Math.PI / 2;
const routeIds = (routeConfig.routeOrder || ['home', 'research', 'systems', 'infra']).filter(
  (routeId) => routeId !== 'home'
);
const anchorSpan = routeIds.length ? (Math.PI * 2) / routeIds.length : (Math.PI * 2) / 3;

function normalizePoint(point) {
  const length = Math.hypot(point.x, point.z) || 1;
  return { x: point.x / length, z: point.z / length };
}

const anchorPoints = Object.fromEntries(
  routeIds.map((routeId, index) => [
    routeId,
    {
      x: anchorRadius * Math.cos(anchorBaseAngle + index * anchorSpan),
      z: anchorRadius * Math.sin(anchorBaseAngle + index * anchorSpan),
    },
  ])
);

const worldNodeLayout = {
  inwardOffset: 1.2,
  rowGap: 0.92,
  lateralGap: 1.14,
  spread: 0.72,
  depth: 1.12,
};

function worldNodePoint(routeId, index, count) {
  const anchorPoint = anchorPoints[routeId];
  const radial = normalizePoint(anchorPoint);
  const tangent = { x: -radial.z, z: radial.x };
  const columns = count <= 3 ? count : Math.ceil(count / 2);
  const row = count <= 3 ? 0 : Math.floor(index / columns);
  const column = count <= 3 ? index : index % columns;
  const centerColumn = (columns - 1) * 0.5;
  const inward = worldNodeLayout.inwardOffset + row * worldNodeLayout.rowGap;
  const lateral = (column - centerColumn) * worldNodeLayout.lateralGap;
  return {
    x: anchorPoint.x - radial.x * inward + tangent.x * lateral,
    z: anchorPoint.z - radial.z * inward + tangent.z * lateral,
  };
}

function buildAnchors() {
  return Object.fromEntries(
    routeIds.map((routeId) => {
      const route = getRoute(routeId);
      const routeNodes = getNodesForRoute(routeId);
      return [
        routeId,
        {
          id: routeId,
          label: route.titleLong,
          copy: route.deck,
          destinations: routeNodes.map((routeNode) => ({
            title: 'Category',
            label: routeNode.label,
            url: route.path,
            note: routeNode.deck,
          })),
          point: anchorPoints[routeId],
          depth: 2.6,
          spread: 1.62,
        },
      ];
    })
  );
}

function buildWorldNodes() {
  const entries = [];
  for (const routeId of routeIds) {
    const routeNodes = getNodesForRoute(routeId);
    for (let index = 0; index < routeNodes.length; index += 1) {
      const routeNode = routeNodes[index];
      entries.push([
        routeNode.id,
        {
          ...routeNode,
          point: worldNodePoint(routeId, index, routeNodes.length),
          depth: worldNodeLayout.depth,
          spread: worldNodeLayout.spread,
        },
      ]);
    }
  }
  return Object.fromEntries(entries);
}

const anchors = buildAnchors();
const worldNodes = buildWorldNodes();

const modes = {
  work: { research: 1, infra: 1 },
  play: { systems: 1, infra: 1 },
  muse: { systems: 1, research: 1 },
};

const antiPatterns = {
  work: { label: 'VAPORWARE', point: { x: -1.03, z: 0.18 }, spread: 0.86, amp: 0.16 },
  play: { label: 'SHIMDRIFT', point: { x: 1.03, z: 0.18 }, spread: 0.86, amp: 0.16 },
  muse: { label: 'HALO DRIFT', point: { x: 0, z: -1.34 }, spread: 0.86, amp: 0.16 },
};

const antiPatternKeys = Object.keys(antiPatterns);
const holeCenters = Object.fromEntries(
  Object.keys(anchorPoints).map((name) => [name, { ...anchorPoints[name] }])
);

function setPrimaryCanvas(nextCanvas) {
  canvas = nextCanvas;
}

const terrainFeatures = [{ type: 'valley', point: { x: 0, z: 0 }, spread: 0.64, amp: 0.12 }];

const mesh = {
  spread: 0.62,
  settleDist: 0.12,
  settleSpeed: 0.05,
  baseModeBoost: 1,
  lines: 112,
  horizonHalfRange: 28,
  horizonFade: 4.5,
  clipMode: true,
  clipMargin: 260,
  terrainScale: 0.58,
  anchorScale: 1.5,
  modeSpreadStep: 0.9,
  modeDepthGain: 0.9,
  modeSpreadMaxLevel: 3,
  antiPatternScale: 0.65,
  renderModeAware: false,
};

const modeBaseline = 1;

const terrain = {
  reliefScale: 6,
  centralAreaDepthMultiplier: 1.25,
  centralBlendWidth: 4.5,
  outsideNoise: {
    amp: 0.16,
    scale: 0.4,
    detailScale: 1.2,
    edgeStart: 2.8,
    edgeFade: 4.5,
  },
};

const idleCinematicConfig = {
  enabled: true,
  idleDelaySec: 6.0,
  blendInSec: 1.0,
  blendOutSec: 0.8,
  rotAmpRad: 4.0 * (Math.PI / 180),
  pitchAmpRad: 0.5 * (Math.PI / 180),
  scaleAmp: 0.02,
  rotFreq: 0.04,
  pitchFreq: 0.055,
  rotPhase: 0.0,
  pitchPhase: 0.33,
  scaleFreqA: 0.04,
};

// Model units, seconds. A solid sphere has I/(m r^2) = 2/5.
// Contact is constrained to the height field; this is not a general rigid-body solver.
const dynamics = {
  gravity: 9.81,
  rollingInertia: 2 / 5,
  rollingDrag: 0.85,
  radius: 0.32,
  descentRate: 3.2,
  modeLerp: 6.4,
  jitterMag: 4.8,
  normalSampleEps: 0.025,
};

const anchorInteraction = {
  selectedDepthGain: 0.8,
};

const defaultStatusText = '';

const state = {
  x: 0,
  z: 0,
  motionMode: 'rolling',
  paused: false,
  resetDrop: null,
  wormhole: null,
  wormholeReadyAt: 0,
  kickRemaining: 0,
  cameraInitialized: false,
  orientation: [0, 0, 0, 1],
  vx: 0,
  vz: 0,
  rotation: 0.6,
  pitch: defaultPitch,
  orbitRotationOffset: 0,
  orbitPitchOffset: 0,
  isRotating: false,
  rotationPointerId: -1,
  rotationPointerX: 0,
  rotationPointerY: 0,
  mode: 'neutral',
  modeWeights: {},
  lastT: 0,
  phase: 'field',
  arrivalRouteId: null,
  navigationDrop: null,
  hoverAnchor: null,
  marbleTrail: [],
  pulseRingAnchor: null,
  pulseRingStartMs: 0,
  frameDt: 0.016,
  selectedAnchor: null,
  selectedNodeId: null,
  peakLevels: Object.fromEntries(antiPatternKeys.map((name) => [name, 0])),
  peakTargets: Object.fromEntries(antiPatternKeys.map((name) => [name, 0])),
  anchorSpreadTargets: Object.fromEntries(Object.keys(anchors).map((name) => [name, 1])),
  anchorSpreads: Object.fromEntries(Object.keys(anchors).map((name) => [name, 1])),
  modeVisualLevels: Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline])),
  modeLevels: Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline])),
};

const idleCinematic = {
  lastInputSec: performance.now() * 0.001,
  active: true,
  blend: 1,
  elapsed: performance.now() * 0.001,
  baseRotation: state.rotation,
  basePitch: state.pitch,
  baseCameraScale: defaultCameraScale,
};

const navigationDropConfig = {
  holeRevealDuration: 0.55,
  cameraDuration: 0.65,
  releaseDistanceMin: 5.15,
  releaseDistanceMax: 6.1,
  releaseLateralMax: 0.6,
  openingRadius: 0.54,
  basinDepth: 7.2,
  basinSpread: 4.3,
};

let dpr = window.devicePixelRatio || 1;
const worldProjection = {
  cameraScale: defaultCameraScale,
  xScale: 210,
  yScale: 210,
  ySlopeScale: 64,
  yOffset: 0.56,
  xOffset: 0,
};
const baseWorldProjection = { ...worldProjection };
const ambientCamera = { resumeAt: 0, blend: 0 };
const routeRuntime = {
  currentId:
    (window.D4DARouteShell && typeof window.D4DARouteShell.getWorldRouteId === 'function'
      ? window.D4DARouteShell.getWorldRouteId()
      : routeConfig.getRouteIdFromPath(window.location.pathname)) || 'home',
  fromId:
    (window.D4DARouteShell && typeof window.D4DARouteShell.getWorldRouteId === 'function'
      ? window.D4DARouteShell.getWorldRouteId()
      : routeConfig.getRouteIdFromPath(window.location.pathname)) || 'home',
  transitionStartMs: performance.now(),
  transitionMs: routeConfig.atmosphereTiming.transitionMs,
  visual: null,
};

const atmosphereRuntime = {
  fromIndex: 0,
  toIndex: 0,
  transitionStartMs: performance.now(),
  transitionMs: routeConfig.atmosphereTiming.transitionMs,
  visual: null,
};

const initialAlphaModeBtn =
  alphaModeButtons.find((btn) => btn.getAttribute('aria-pressed') === 'true') || alphaModeButtons[0];
const initialTileAlpha = initialAlphaModeBtn
  ? Number(initialAlphaModeBtn.dataset.alphaMode || '1.0')
  : 1.0;

const renderSettings = {
  tileAlpha: clamp(Number.isFinite(initialTileAlpha) ? initialTileAlpha : 1.0, 0, 1),
  lineAlpha: 0.19,
};

const meshRender = {
  count: 0,
  min: 0,
  step: 0,
  heightMin: 0,
  heightMax: 1,
  vertices: null,
  heights: null,
};

function width() {
  return canvas.width / dpr;
}

function height() {
  return canvas.height / dpr;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function lerp(from, to, t) {
  return from + (to - from) * t;
}



function hashString32(text) {
  let hash = 2166136261;
  const source = String(text || '');
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return function next() {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function normalizeAngle(angle) {
  const full = Math.PI * 2;
  const shifted = angle % full;
  return shifted < 0 ? shifted + full : shifted;
}

function lerpAngle(from, to, t) {
  const delta = normalizeAngle(to - from);
  const shortest = delta > Math.PI ? delta - Math.PI * 2 : delta;
  return from + shortest * t;
}

function hashNoise(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const sx = x - x0;
  const sz = y - y0;
  const sx2 = sx * sx * (3 - 2 * sx);
  const sz2 = sz * sz * (3 - 2 * sz);

  const nx0 = hashNoise(x0, y0) + (hashNoise(x1, y0) - hashNoise(x0, y0)) * sx2;
  const nx1 = hashNoise(x0, y1) + (hashNoise(x1, y1) - hashNoise(x0, y1)) * sx2;
  return nx0 + (nx1 - nx0) * sz2;
}

function mixArray(from, to, t) {
  return from.map((value, index) => lerp(value, to[index], t));
}

function blendAnchorBias(fromBias, toBias, t) {
  const next = {};
  for (const routeId of routeIds) {
    next[routeId] = lerp(fromBias[routeId] || 0, toBias[routeId] || 0, t);
  }
  return next;
}



function getRoute(routeId) {
  return routeConfig.getRoute(routeId || 'home');
}

function getNode(nodeId) {
  return worldNodes[nodeId] || routeConfig.getNode(nodeId) || null;
}

function getNodesForRoute(routeId) {
  return routeConfig.getNodesForRoute ? routeConfig.getNodesForRoute(routeId || 'home') : [];
}

function getRouteForNode(nodeId) {
  return routeConfig.getRouteForNode ? routeConfig.getRouteForNode(nodeId) : null;
}

function getDefaultNodeIdForRoute(routeId) {
  const route = getRoute(routeId);
  if (route && route.defaultNodeId && getNode(route.defaultNodeId)) {
    return route.defaultNodeId;
  }
  const routeNodes = getNodesForRoute(routeId);
  return routeNodes[0] ? routeNodes[0].id : null;
}

function getCurrentRoute() {
  return getRoute(routeRuntime.currentId);
}

function getRouteDetailEntry(routeId) {
  const route = getRoute(routeId);
  const destinations = (route.nodes || []).map((routeNode) => {
    const primaryDestination = (routeNode.destinations || [])[0] || {};
    return {
      ...primaryDestination,
      label: routeNode.label,
      url: primaryDestination.url || route.path,
      nodeId: routeNode.id,
      routeId: route.id,
      note: routeNode.deck || primaryDestination.note || '',
    };
  });
  return {
    routeId: route.id,
    label: route.titleLong,
    copy: route.deck,
    destinations,
  };
}

function getNodeDetailEntry(nodeId) {
  const node = getNode(nodeId);
  if (!node) return null;
  return {
    nodeId: node.id,
    routeId: node.routeId,
    label: node.label,
    copy: node.deck || '',
    destinations: node.destinations || [],
  };
}

function getPrimaryDestinationForNode(nodeId) {
  const node = getNode(nodeId);
  return node && node.destinations && node.destinations.length ? node.destinations[0] : null;
}

function resolveNavigationRouteIdForHref(href) {
  if (!href) return null;
  try {
    const target = new URL(href, window.location.href);
    if (target.origin !== window.location.origin) return null;
    if (!routeConfig.isInternalRoutePath || !routeConfig.isInternalRoutePath(target.pathname)) {
      return null;
    }
    return routeConfig.getRouteIdFromPath(target.pathname);
  } catch {
    return null;
  }
}

function isExternalNavigationHref(href) {
  if (!href) return false;
  try {
    const target = new URL(href, window.location.href);
    return target.origin !== window.location.origin;
  } catch {
    return /^(?:[a-z]+:)?\/\//i.test(href);
  }
}

function shouldBypassDropNavigation(event, href) {
  if (!event) return false;
  if (event.defaultPrevented) return true;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return true;
  return typeof href === 'string' && href.startsWith('mailto:');
}

function getNavigationTargetPoint(routeId, nodeId, fallbackPoint) {
  const anchor = routeId ? anchorPoints[routeId] : null;
  if (anchor) {
    return navigationDropAnchorPoint(routeId);
  }
  const node = nodeId ? getNode(nodeId) : null;
  if (node && node.point) {
    return { x: node.point.x, z: node.point.z };
  }
  if (fallbackPoint && Number.isFinite(fallbackPoint.x) && Number.isFinite(fallbackPoint.z)) {
    return { x: fallbackPoint.x, z: fallbackPoint.z };
  }
  return { x: state.x, z: state.z };
}









function getRouteTransitionVisual(nowMs) {
  const fromRoute = getRoute(routeRuntime.fromId);
  const toRoute = getCurrentRoute();
  if (routeRuntime.fromId === routeRuntime.currentId) {
    return {
      route: toRoute,
      fromRoute,
      toRoute,
      progress: 1,
      eased: 1,
      theme: toRoute.theme,
      mesh: {
        ...toRoute.mesh,
        anchorBias: { ...toRoute.mesh.anchorBias },
      },
    };
  }

  const raw = clamp01((nowMs - routeRuntime.transitionStartMs) / routeRuntime.transitionMs);
  const eased = easeInOutCubic(raw);
  if (raw >= 1) {
    routeRuntime.fromId = routeRuntime.currentId;
    return {
      route: toRoute,
      fromRoute: toRoute,
      toRoute,
      progress: 1,
      eased: 1,
      theme: toRoute.theme,
      mesh: {
        ...toRoute.mesh,
        anchorBias: { ...toRoute.mesh.anchorBias },
      },
    };
  }

  const fromMesh = fromRoute.mesh;
  const toMesh = toRoute.mesh;
  return {
    route: toRoute,
    fromRoute,
    toRoute,
    progress: raw,
    eased,
    theme: {
      background: raw < 0.5 ? fromRoute.theme.background : toRoute.theme.background,
      panelAccent: raw < 0.5 ? fromRoute.theme.panelAccent : toRoute.theme.panelAccent,
      accent: mixArray(fromRoute.theme.accent, toRoute.theme.accent, eased),
      accentSoft: mixArray(fromRoute.theme.accentSoft, toRoute.theme.accentSoft, eased),
      line: mixArray(fromRoute.theme.line, toRoute.theme.line, eased),
      baseDark: mixArray(fromRoute.theme.baseDark, toRoute.theme.baseDark, eased),
      baseLight: mixArray(fromRoute.theme.baseLight, toRoute.theme.baseLight, eased),
    },
    mesh: {
      focusAnchor: eased < 0.5 ? fromMesh.focusAnchor : toMesh.focusAnchor,
      rotation: lerpAngle(fromMesh.rotation, toMesh.rotation, eased),
      pitch: lerp(fromMesh.pitch, toMesh.pitch, eased),
      cameraScaleMul: lerp(fromMesh.cameraScaleMul, toMesh.cameraScaleMul, eased),
      ySlopeScale: lerp(fromMesh.ySlopeScale, toMesh.ySlopeScale, eased),
      yOffset: lerp(fromMesh.yOffset, toMesh.yOffset, eased),
      xOffset: lerp(fromMesh.xOffset, toMesh.xOffset, eased),
      tintStrength: lerp(fromMesh.tintStrength, toMesh.tintStrength, eased),
      rails: lerp(fromMesh.rails, toMesh.rails, eased),
      replication: lerp(fromMesh.replication, toMesh.replication, eased),
      strata: lerp(fromMesh.strata, toMesh.strata, eased),
      shafts: lerp(fromMesh.shafts, toMesh.shafts, eased),
      pulse: lerp(fromMesh.pulse, toMesh.pulse, eased),
      flowFreq: lerp(fromMesh.flowFreq, toMesh.flowFreq, eased),
      ringFreq: lerp(fromMesh.ringFreq, toMesh.ringFreq, eased),
      railFreq: lerp(fromMesh.railFreq, toMesh.railFreq, eased),
      layerFreq: lerp(fromMesh.layerFreq, toMesh.layerFreq, eased),
      nodeTension: lerp(fromMesh.nodeTension, toMesh.nodeTension, eased),
      pulseSpeed: lerp(fromMesh.pulseSpeed, toMesh.pulseSpeed, eased),
      anchorBias: blendAnchorBias(fromMesh.anchorBias, toMesh.anchorBias, eased),
    },
  };
}

function updateRouteVisual(nowMs) {
  routeRuntime.visual = getRouteTransitionVisual(nowMs);
  return routeRuntime.visual;
}

function getRouteVisual() {
  return routeRuntime.visual || updateRouteVisual(performance.now());
}

function setRoute(routeId, options = {}) {
  if (state.wormhole) finishWormhole();
  const nextRoute = getRoute(routeId);
  const currentVisual = getRouteVisual();
  const currentResolvedRoute = currentVisual ? currentVisual.toRoute || currentVisual.route : getCurrentRoute();
  const preserveNodeId =
    options.preserveNodeId && getRouteForNode(options.preserveNodeId)?.id === nextRoute.id
      ? options.preserveNodeId
      : null;

  routeRuntime.fromId = currentResolvedRoute.id;
  routeRuntime.currentId = nextRoute.id;
  routeRuntime.transitionStartMs = performance.now();
  if (options.instant) {
    routeRuntime.fromId = nextRoute.id;
  }
  state.phase = 'field';
  state.arrivalRouteId = null;
  clearNavigationDropState();
  state.selectedAnchor = nextRoute.mesh.focusAnchor || null;
  state.selectedNodeId = preserveNodeId || null;
  if (nextRoute.id === 'home') {
    hideDetailEntry();
  } else {
    showDetailEntry(getRouteDetailEntry(nextRoute.id));
  }
  updateRouteVisual(routeRuntime.transitionStartMs);
  if (window.D4DARouteShell && typeof window.D4DARouteShell.setActiveSelection === 'function') {
    window.D4DARouteShell.setActiveSelection(nextRoute.id, preserveNodeId, { silent: true });
  }

  // Preserve position and momentum across route changes.

  // Establish the initial view once; only dragging or Reset moves it afterward.
  if (!state.cameraInitialized) {
    state.cameraInitialized = true;
    const targetMesh = nextRoute.mesh;
    const snap = options.instant ? 1.0 : 0.5;
    state.pitch = lerp(state.pitch, targetMesh.pitch, snap);
    state.rotation = lerpAngle(state.rotation, targetMesh.rotation, snap);
    worldProjection.cameraScale = lerp(
      worldProjection.cameraScale,
      baseWorldProjection.cameraScale * targetMesh.cameraScaleMul,
      snap
    );
    worldProjection.ySlopeScale = lerp(worldProjection.ySlopeScale, targetMesh.ySlopeScale, snap);
    worldProjection.xOffset = lerp(worldProjection.xOffset, targetMesh.xOffset, snap);
    worldProjection.yOffset = lerp(worldProjection.yOffset, targetMesh.yOffset, snap);

    // Sync idle cinematic base values so it doesn't fight the new camera
    idleCinematic.baseRotation = state.rotation;
    idleCinematic.basePitch = state.pitch;
    idleCinematic.baseCameraScale = worldProjection.cameraScale;
  }
}

function getAtmospherePreset(index) {
  const atmos = routeConfig.atmospheres;
  if (!atmos || !atmos.length) return null;
  return atmos[Math.max(0, Math.min(index, atmos.length - 1))];
}

function updateAtmosphereVisual(nowMs) {
  const atmos = routeConfig.atmospheres;
  if (!atmos || !atmos.length) { atmosphereRuntime.visual = null; return null; }
  const from = atmosphereRuntime.fromVisual || getAtmospherePreset(atmosphereRuntime.fromIndex);
  const to = getAtmospherePreset(atmosphereRuntime.toIndex);
  if (!from || !to) { atmosphereRuntime.visual = null; return null; }
  if (atmosphereRuntime.fromIndex === atmosphereRuntime.toIndex) {
    atmosphereRuntime.visual = to;
    return to;
  }
  const raw = clamp01((nowMs - atmosphereRuntime.transitionStartMs) / atmosphereRuntime.transitionMs);
  const eased = easeInOutCubic(raw);
  updateTerrainTransition(eased);
  if (raw >= 1) {
    atmosphereRuntime.fromIndex = atmosphereRuntime.toIndex;
    atmosphereRuntime.visual = to;
    return to;
  }
  // Presets have six validated colors; interpolate corresponding slots directly.
  const blendedPalette = from.palette.map((color, index) =>
    mixArray(color, to.palette[index], eased));
  atmosphereRuntime.visual = {
    tagline: to.tagline,
    tint: mixArray(from.tint, to.tint, eased),
    tintStrength: lerp(from.tintStrength, to.tintStrength, eased),
    palette: blendedPalette,
    paletteStrength: lerp(from.paletteStrength || 0, to.paletteStrength || 0, eased),
    baseRelief: lerp(from.baseRelief, to.baseRelief, eased),
    relief: Object.fromEntries(Object.keys(from.relief).map(key =>
      [key, lerp(from.relief[key], to.relief[key], eased)])),
    motion: Object.fromEntries(Object.keys(from.motion).map(key =>
      [key, lerp(from.motion[key], to.motion[key], eased)])),
    rails: lerp(from.rails, to.rails, eased),
    replication: lerp(from.replication, to.replication, eased),
    strata: lerp(from.strata, to.strata, eased),
    shafts: lerp(from.shafts, to.shafts, eased),
    pulse: lerp(from.pulse, to.pulse, eased),
    flowFreq: lerp(from.flowFreq, to.flowFreq, eased),
    ringFreq: lerp(from.ringFreq, to.ringFreq, eased),
    railFreq: lerp(from.railFreq, to.railFreq, eased),
    layerFreq: lerp(from.layerFreq, to.layerFreq, eased),
    pulseSpeed: lerp(from.pulseSpeed, to.pulseSpeed, eased),
  };
  return atmosphereRuntime.visual;
}

function getAtmosphereVisual() {
  return atmosphereRuntime.visual || updateAtmosphereVisual(performance.now());
}

// Fixed world-space samples preserve the actual surface near the marble.
// Retain each local result after a morph; releasing it would cause a jump.
const terrainShapeKeys = [
  'baseRelief', 'rails', 'replication', 'strata', 'shafts', 'pulse',
  'flowFreq', 'ringFreq', 'railFreq', 'layerFreq', 'pulseSpeed',
];
const terrainReliefKeys = [
  'ravines', 'terraces', 'road', 'craters', 'dunes', 'saddles', 'crystals',
];
const terrainTransition = {
  step: 1,
  count: Math.ceil(mesh.horizonHalfRange * 2) + 1,
  values: null,
  target: null,
  progress: null,
  contactRadius: 2.5,
  blendRadius: 5,
};

function packTerrainAtmosphere(atmosphere) {
  return [
    ...terrainShapeKeys.map(key => atmosphere[key]),
    ...terrainReliefKeys.map(key => atmosphere.relief[key]),
  ];
}

function beginTerrainTransition(from, to) {
  const grid = terrainTransition;
  const source = packTerrainAtmosphere(from);
  const nodes = grid.count * grid.count;
  if (!grid.values) {
    grid.values = new Float64Array(nodes * source.length);
    for (let node = 0; node < nodes; node += 1) {
      grid.values.set(source, node * source.length);
    }
    grid.progress = new Float64Array(nodes);
  }
  grid.target = packTerrainAtmosphere(to);
  grid.progress.fill(0);
}

function smoothTerrainBlend(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function updateTerrainTransition(eased) {
  const grid = terrainTransition;
  if (!grid.values || !grid.target) return;
  const stride = grid.target.length;
  for (let row = 0; row < grid.count; row += 1) {
    const z = row * grid.step - mesh.horizonHalfRange;
    for (let column = 0; column < grid.count; column += 1) {
      const x = column * grid.step - mesh.horizonHalfRange;
      const distance = Math.hypot(x - state.x, z - state.z);
      const spatialBlend = smoothTerrainBlend(clamp01(
        (distance - grid.contactRadius) / (grid.blendRadius - grid.contactRadius)));
      const node = row * grid.count + column;
      const previous = grid.progress[node];
      const next = Math.max(previous, eased * spatialBlend);
      if (next <= previous) continue;
      const fraction = (next - previous) / (1 - previous);
      for (let key = 0; key < stride; key += 1) {
        const offset = node * stride + key;
        grid.values[offset] = lerp(grid.values[offset], grid.target[key], fraction);
      }
      grid.progress[node] = next;
    }
  }
}

function terrainAtmosphereAt(x, z) {
  const atmosphere = getAtmosphereVisual();
  const grid = terrainTransition;
  if (!grid.values || !atmosphere) return atmosphere;
  const gx = clamp((x + mesh.horizonHalfRange) / grid.step, 0, grid.count - 1);
  const gz = clamp((z + mesh.horizonHalfRange) / grid.step, 0, grid.count - 1);
  const column = Math.min(Math.floor(gx), grid.count - 2);
  const row = Math.min(Math.floor(gz), grid.count - 2);
  // Continuous height, slope, and curvature across lattice cell boundaries.
  const tx = smoothTerrainBlend(gx - column), tz = smoothTerrainBlend(gz - row);
  const stride = terrainShapeKeys.length + terrainReliefKeys.length;
  const a = (row * grid.count + column) * stride;
  const b = a + stride, c = a + grid.count * stride, d = c + stride;
  const sample = key => lerp(
    lerp(grid.values[a + key], grid.values[b + key], tx),
    lerp(grid.values[c + key], grid.values[d + key], tx), tz);
  const result = { ...atmosphere, relief: {} };
  for (let key = 0; key < terrainShapeKeys.length; key += 1) {
    result[terrainShapeKeys[key]] = sample(key);
  }
  for (let key = 0; key < terrainReliefKeys.length; key += 1) {
    result.relief[terrainReliefKeys[key]] = sample(terrainShapeKeys.length + key);
  }
  return result;
}

function setAtmosphere(index) {
  const target = getAtmospherePreset(index);
  if (!target) return;
  atmosphereRuntime.fromVisual = getAtmosphereVisual();
  beginTerrainTransition(atmosphereRuntime.fromVisual, target);
  atmosphereRuntime.fromIndex = atmosphereRuntime.toIndex;
  atmosphereRuntime.toIndex = index;
  atmosphereRuntime.transitionStartMs = performance.now();
  updateAtmosphereVisual(atmosphereRuntime.transitionStartMs);
}

function routeFieldChannels(x, z, timeSec, atmo = getAtmosphereVisual()) {
  const routeVisual = getRouteVisual();
  const meshVisual = atmo || routeVisual.mesh;
  const flow =
    Math.sin((x * meshVisual.flowFreq + z * meshVisual.flowFreq * 0.74) - timeSec * meshVisual.pulseSpeed * 0.9) *
    Math.cos((z * meshVisual.flowFreq * 0.58) + timeSec * 0.14);
  const cross =
    Math.sin((x + z * 0.42) * meshVisual.flowFreq * 0.7 + timeSec * 0.11) *
    Math.sin((z - x * 0.18) * meshVisual.flowFreq * 0.52 - timeSec * 0.09);
  const rails =
    Math.exp(-Math.pow(Math.sin(x * meshVisual.railFreq + timeSec * 0.22), 2) * 4.4) +
    0.68 * Math.exp(-Math.pow(Math.sin(z * meshVisual.railFreq * 0.78 - timeSec * 0.18), 2) * 5.2) -
    0.92;
  const mirrored =
    Math.sin(Math.abs(x) * meshVisual.railFreq * 0.88 + timeSec * 0.08) *
    Math.cos(z * 0.92 - timeSec * 0.18);
  const branchLineA = Math.sin(x * 0.78 + timeSec * 0.17) * 1.7;
  const branchLineB = -Math.sin(x * 0.86 - timeSec * 0.14) * 1.45;
  const branch =
    Math.exp(-Math.abs(z - branchLineA) * 1.8) +
    Math.exp(-Math.abs(z - branchLineB) * 1.9) -
    0.85;
  const strata =
    Math.sin(z * meshVisual.layerFreq + Math.sin(x * 0.52) * 0.45 + timeSec * 0.05) * 0.7 +
    Math.sin(z * meshVisual.layerFreq * 2.2 - timeSec * 0.08) * 0.3;
  const shafts =
    Math.exp(-Math.abs(x + 2.4) * 2.4) * Math.cos(z * 1.2 - timeSec * 0.15) +
    Math.exp(-Math.abs(x - 2.1) * 2.1) * Math.sin(z * 1.35 + timeSec * 0.18);
  return {
    world: flow * 0.82 + cross * 0.48,
    rails: rails * 0.9,
    replication: mirrored * 0.7 + branch * 0.48,
    strata: strata * 0.72,
    shafts: shafts * 0.48,
  };
}

function setStatusText(text) {
  if (statusEl) {
    statusEl.textContent = text || '';
  }
}





function resize() {
  // Bound both canvas buffers on touch devices while preserving CSS coordinates.
  const pixelRatioLimit = 2;
  dpr = Math.min(window.devicePixelRatio || 1, pixelRatioLimit);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  overlayCanvas.width = canvas.width;
  overlayCanvas.height = canvas.height;
  overlayCanvas.style.width = `${innerWidth}px`;
  overlayCanvas.style.height = `${innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 1;
}

function markUserInteraction(nowMs = performance.now()) {
  idleCinematic.lastInputSec = nowMs * 0.001;
  if (!idleCinematic.active && idleCinematic.blend <= 0.0001) return;
  idleCinematic.active = false;
  idleCinematic.blend = 0;
  idleCinematic.elapsed = 0;
  idleCinematic.baseRotation = state.rotation;
  idleCinematic.basePitch = state.pitch;
  idleCinematic.baseCameraScale = worldProjection.cameraScale;
}

function updateAmbientCamera(nowMs, dt) {
  if (reducedMotion.matches || state.paused || state.isRotating ||
      state.wormhole || state.resetDrop || state.phase !== 'field' ||
      nowMs < ambientCamera.resumeAt) {
    ambientCamera.blend = 0;
    return;
  }
  // One revolution in twelve minutes, easing in from the user's current view.
  ambientCamera.blend = Math.min(1, ambientCamera.blend + dt / 6);
  const blend = smoothTerrainBlend(ambientCamera.blend);
  state.rotation = normalizeAngle(state.rotation + Math.PI * 2 / 720 * dt * blend);

  const viewportWidth = Math.max(1, width()), viewportHeight = Math.max(1, height());
  const marble = projectMarbleScreenTerms(state.x, state.z,
    fieldHeightStatic(state.x, state.z), state.rotation, state.pitch,
    worldProjection.cameraScale, worldProjection.ySlopeScale, null);
  const dx = worldProjection.xOffset + marble.xTerm;
  const dy = viewportHeight * (worldProjection.yOffset - 0.5) + marble.yTerm;
  // A dead zone avoids chasing every roll or ripple. Pan speed is explicitly bounded.
  const errorX = dx - clamp(dx, -viewportWidth * 0.08, viewportWidth * 0.08);
  const errorY = dy - clamp(dy, -viewportHeight * 0.07, viewportHeight * 0.07);
  const error = Math.hypot(errorX, errorY);
  if (error < 0.001) return;
  const travel = Math.min(24 * dt * blend, error * (1 - Math.exp(-dt * 0.3 * blend)));
  worldProjection.xOffset -= errorX / error * travel;
  worldProjection.yOffset -= errorY / error * travel / viewportHeight;
}

function updateIdleCinematic(nowSec, dt) {
  if (!idleCinematicConfig.enabled || reducedMotion.matches || state.paused) return;

  const canRun = state.phase === 'field' && !state.isRotating;
  if (!canRun) {
    markUserInteraction(nowSec * 1000);
    return;
  }

  const idleFor = nowSec - idleCinematic.lastInputSec;
  const shouldRun = idleFor >= idleCinematicConfig.idleDelaySec;

  if (shouldRun && !idleCinematic.active) {
    idleCinematic.active = true;
    idleCinematic.elapsed = nowSec;
    idleCinematic.baseRotation = state.rotation;
    idleCinematic.basePitch = state.pitch;
    idleCinematic.baseCameraScale = worldProjection.cameraScale;
  }
  if (!shouldRun && idleCinematic.active) {
    idleCinematic.active = false;
  }

  if (shouldRun) {
    idleCinematic.blend = Math.min(1, idleCinematic.blend + dt / idleCinematicConfig.blendInSec);
    idleCinematic.elapsed += dt;
  } else {
    idleCinematic.blend = Math.max(0, idleCinematic.blend - dt / idleCinematicConfig.blendOutSec);
  }

  if (idleCinematic.blend <= 0.0001) return;

  const tau = Math.PI * 2;
  const t = idleCinematic.elapsed;
  const rotWave = Math.sin(tau * (idleCinematicConfig.rotFreq * t + idleCinematicConfig.rotPhase));
  const pitchWave = Math.sin(tau * (idleCinematicConfig.pitchFreq * t + idleCinematicConfig.pitchPhase));
  const scaleWave = Math.sin(tau * (idleCinematicConfig.scaleFreqA * t + 0.41));

  const activity = idleCinematic.blend * idleCinematic.blend * (3 - 2 * idleCinematic.blend);
  const rotOffset = idleCinematicConfig.rotAmpRad * activity * rotWave;
  const pitchOffset = idleCinematicConfig.pitchAmpRad * activity * pitchWave;
  const scaleOffset = idleCinematicConfig.scaleAmp * activity * scaleWave;

  const targetRotation = normalizeAngle(idleCinematic.baseRotation + rotOffset);
  const targetPitch = clamp(idleCinematic.basePitch + pitchOffset, -Math.PI / 4, Math.PI / 4);
  const targetScale = Math.max(0.06, idleCinematic.baseCameraScale * (1 + scaleOffset));
  const follow = clamp01(dt * 2.2);

  state.rotation = normalizeAngle(lerpAngle(state.rotation, targetRotation, follow));
  state.pitch = lerp(state.pitch, targetPitch, follow);
  worldProjection.cameraScale = lerp(worldProjection.cameraScale, targetScale, follow);
}

function applyRouteCamera(dt) {
  const routeVisual = getRouteVisual();
  const meshVisual = routeVisual.mesh;
  // Cap dt to avoid jumps on dropped frames; use gentler follow rate
  const cappedDt = Math.min(dt, 0.033);
  const follow = clamp01(cappedDt * 1.2);
  const targetRotation = normalizeAngle(meshVisual.rotation + state.orbitRotationOffset);
  const targetPitch = clamp(meshVisual.pitch + state.orbitPitchOffset, -Math.PI / 4, Math.PI / 4);

  if (state.phase === 'field' && !state.isRotating) {
    state.rotation = normalizeAngle(lerpAngle(state.rotation, targetRotation, follow * 0.5));
    state.pitch = lerp(state.pitch, targetPitch, follow * 0.45);
  }

  worldProjection.cameraScale = lerp(
    worldProjection.cameraScale,
    baseWorldProjection.cameraScale * meshVisual.cameraScaleMul,
    follow
  );
  worldProjection.ySlopeScale = lerp(worldProjection.ySlopeScale, meshVisual.ySlopeScale, follow);
  worldProjection.xOffset = lerp(worldProjection.xOffset, meshVisual.xOffset, follow);
  worldProjection.yOffset = lerp(worldProjection.yOffset, meshVisual.yOffset, follow);
}

function applyNavigationDropCamera(dt) {
  const drop = state.navigationDrop;
  if (!drop) return;
  const cameraRaw = navigationDropCameraRaw(drop);
  if (cameraRaw <= 0) return;
  const routeVisual = getRouteVisual();
  const meshVisual = routeVisual.mesh;
  const cameraT = easeInOutCubic(cameraRaw);
  const finalRotation = normalizeAngle(Math.atan2(drop.targetX, drop.targetZ));
  const targetRotation = lerpAngle(meshVisual.rotation, finalRotation, cameraT);
  const targetPitch = lerp(meshVisual.pitch, 0.09, cameraT);
  const targetScale = lerp(
    baseWorldProjection.cameraScale * meshVisual.cameraScaleMul,
    Math.max(0.17, baseWorldProjection.cameraScale * meshVisual.cameraScaleMul * 1.04),
    cameraT
  );
  const targetSlopeScale = lerp(meshVisual.ySlopeScale, 66, cameraT);
  const targetH = fieldHeightStatic(drop.targetX, drop.targetZ);
  const centeredOffsets = centeredOffsetsForMarble(
    drop.targetX,
    drop.targetZ,
    targetH,
    targetRotation,
    targetPitch,
    targetScale,
    targetSlopeScale,
    null
  );
  const targetOffsets = {
    xOffset: lerp(meshVisual.xOffset, centeredOffsets.xOffset, 0.68),
    yOffset: clamp(lerp(meshVisual.yOffset, centeredOffsets.yOffset, 0.55), 0.48, 0.64),
  };
  const follow = cameraRaw >= 1 ? 1 : clamp01(dt * 4.8);

  state.rotation = normalizeAngle(lerpAngle(state.rotation, targetRotation, follow));
  state.pitch = lerp(state.pitch, targetPitch, follow);
  worldProjection.cameraScale = lerp(worldProjection.cameraScale, targetScale, follow);
  worldProjection.ySlopeScale = lerp(worldProjection.ySlopeScale, targetSlopeScale, follow);
  worldProjection.xOffset = lerp(worldProjection.xOffset, targetOffsets.xOffset, follow);
  worldProjection.yOffset = lerp(worldProjection.yOffset, targetOffsets.yOffset, follow);
}

function modeOffset(level) {
  return (level ?? modeBaseline) - modeBaseline;
}

function anchorStatusText(key) {
  const anchor = anchors[key];
  if (!anchor) return defaultStatusText;
  const labels = getNodesForRoute(key).map((routeNode) => routeNode.label).join(', ');
  return `${anchor.label}: ${labels}.`;
}

function setSelectedRoute(routeId) {
  state.selectedAnchor = routeId;
}

function setSelectedNode(nodeId) {
  const node = getNode(nodeId);
  state.selectedNodeId = node ? node.id : null;
  if (node) {
    state.selectedAnchor = node.routeId;
  }
}

function refreshPeakTargets() {
  for (const key of antiPatternKeys) {
    const level = modeOffset(state.modeLevels[key] ?? modeBaseline);
    state.peakTargets[key] = level < 0 ? clamp01(Math.abs(level) / mesh.modeSpreadMaxLevel) : 0;
  }
}

function updateAnchorSpreadTargets() {
  Object.keys(state.anchorSpreadTargets).forEach((key) => {
    state.anchorSpreadTargets[key] = 1;
  });

  const levels = state.modeVisualLevels || {};
  for (const [mode, targets] of Object.entries(modes)) {
    if (!targets) continue;
    const level = modeOffset(levels[mode]);
    if (!level) continue;
    const boost = Math.abs(level) * mesh.modeSpreadStep;
    for (const anchorKey of Object.keys(targets)) {
      state.anchorSpreadTargets[anchorKey] += boost;
    }
  }
}

function updateAnchorSpreads(dt) {
  Object.keys(state.anchorSpreads).forEach((key) => {
    const current = state.anchorSpreads[key] || 1;
    const target = state.anchorSpreadTargets[key] || 1;
    const next = current + (target - current) * Math.min(1, dt * 2.4);
    state.anchorSpreads[key] = next;
  });
}

function modeComboWeights(sequence) {
  const combined = {};
  for (const [mode, level] of Object.entries(sequence)) {
    const effective = modeOffset(level);
    if (!effective) continue;
    const targets = modes[mode] || {};
    for (const [anchorKey, weight] of Object.entries(targets)) {
      if (!combined[anchorKey]) combined[anchorKey] = 0;
      combined[anchorKey] += weight * effective;
    }
  }
  return combined;
}

function updateModeDynamics(dt) {
  const rate = Math.max(0, dynamics.modeLerp);
  if (!rate) {
    state.modeWeights = modeComboWeights(state.modeLevels);
    updateAnchorSpreadTargets();
    return;
  }

  const blend = Math.min(1, dt * rate);
  Object.keys(state.modeVisualLevels).forEach((mode) => {
    const target = state.modeLevels[mode] ?? modeBaseline;
    const current = state.modeVisualLevels[mode] ?? modeBaseline;
    state.modeVisualLevels[mode] = current + (target - current) * blend;
    if (
      Math.abs(modeOffset(state.modeVisualLevels[mode])) < 1e-4 &&
      Math.abs(modeOffset(target)) < 1e-4
    ) {
      state.modeVisualLevels[mode] = modeBaseline;
    }
  });

  state.modeWeights = modeComboWeights(state.modeVisualLevels);
  updateAnchorSpreadTargets();
}



function hasActivePeaks() {
  return Object.values(state.peakLevels).some((value) => value > 0.01);
}



function neutralModeLevels() {
  return Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline]));
}

function destinationModeLevels(routeId) {
  const next = neutralModeLevels();
  if (!routeId || routeId === 'home') return next;
  for (const [mode, targets] of Object.entries(modes)) {
    if (targets && Number(targets[routeId] || 0) > 0) {
      next[mode] = modeBaseline + 1;
    }
  }
  return next;
}

function applyDestinationMode(routeId) {
  state.modeLevels = destinationModeLevels(routeId);
  state.modeVisualLevels = { ...state.modeLevels };
  state.modeWeights = modeComboWeights(state.modeLevels);
  refreshPeakTargets();
  updateAnchorSpreadTargets();

  const activeCount = Object.values(state.modeLevels).filter((value) => modeOffset(value)).length;
  state.mode = activeCount ? 'destination' : 'neutral';
}



// A basin landing must leave its opening before its row can shimmer again.
const navigationCaptureBlocked = new Set();

function clearNavigationDropState() {
  state.navigationDrop = null;
  if (openDestinationBtn) openDestinationBtn.hidden = true;
  if (state.phase === 'drop') state.phase = 'field';
}

function updateAlphaModeButtons() {
  for (const button of alphaModeButtons) {
    const value = Number(button.dataset.alphaMode || '1.0');
    const isActive = Math.abs(value - renderSettings.tileAlpha) < 1e-6;
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }
}

function setTileAlphaMode(next) {
  markUserInteraction();
  const parsed = Number(next);
  renderSettings.tileAlpha = Number.isFinite(parsed) ? clamp(parsed, 0, 1) : 1;
  updateAlphaModeButtons();
}

function reset() {
  if (state.wormhole) finishWormhole();
  state.wormholeReadyAt = performance.now() + 1200;
  state.kickRemaining = 0;
  // Navigate SPA to home
  if (window.D4DARouteShell && typeof window.D4DARouteShell.navigate === 'function') {
    window.D4DARouteShell.navigate('home', { skipRuntime: true });
  }

  // Reset route runtime to home
  const homeRoute = getRoute('home');
  routeRuntime.fromId = 'home';
  routeRuntime.currentId = 'home';
  routeRuntime.transitionStartMs = performance.now();
  updateRouteVisual(routeRuntime.transitionStartMs);
  const routeVisual = getRouteVisual();

  state.x = 0;
  state.z = 0;
  state.vx = 0;
  state.vz = 0;
  state.orientation = [0, 0, 0, 1];
  state.rotation = homeRoute.mesh.rotation;
  state.pitch = homeRoute.mesh.pitch;
  state.orbitRotationOffset = 0;
  state.orbitPitchOffset = 0;
  state.mode = 'neutral';
  state.modeWeights = {};
  state.arrivalRouteId = null;
  state.phase = 'field';
  clearNavigationDropState();
  state.hoverAnchor = null;
  state.selectedAnchor = null;
  state.selectedNodeId = null;
  state.marbleTrail = [];
  state.pulseRingAnchor = null;
  state.pulseRingStartMs = 0;
  state.lastT = performance.now();
  state.paused = false;
  if (pauseMotionBtn) {
    pauseMotionBtn.textContent = 'Pause';
    pauseMotionBtn.setAttribute('aria-pressed', 'false');
  }
  navigationCaptureBlocked.clear();
  surfaceRipples.length = 0;
  state.resetDrop = reducedMotion.matches ? null : {
    height: fieldHeightStatic(state.x, state.z) + 3,
    velocity: 0,
    bounces: 0,
  };
  window.dispatchEvent(new CustomEvent('d4da:basinlanding', { detail: { routeId: null } }));
  state.peakLevels = Object.fromEntries(antiPatternKeys.map((name) => [name, 0]));
  state.peakTargets = Object.fromEntries(antiPatternKeys.map((name) => [name, 0]));
  state.anchorSpreadTargets = Object.fromEntries(Object.keys(anchors).map((name) => [name, 1]));
  state.anchorSpreads = Object.fromEntries(Object.keys(anchors).map((name) => [name, 1]));
  state.modeVisualLevels = Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline]));
  state.modeLevels = Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline]));

  worldProjection.cameraScale = baseWorldProjection.cameraScale * homeRoute.mesh.cameraScaleMul;
  worldProjection.ySlopeScale = homeRoute.mesh.ySlopeScale;
  worldProjection.xOffset = homeRoute.mesh.xOffset;
  worldProjection.yOffset = homeRoute.mesh.yOffset;

  hideDetailEntry();

  setStatusText(defaultStatusText);
  markUserInteraction(state.lastT);
}

function installDestinationDropNavigation(linkEl, destination, entry) {
  if (!linkEl || !destination || !destination.url) return;
  linkEl.addEventListener('click', (event) => {
    if (shouldBypassDropNavigation(event, destination.url)) return;
    event.preventDefault();
    startNavigationDrop({
      routeId: destination.routeId || entry.routeId || null,
      nodeId: destination.nodeId || entry.nodeId || null,
      href: destination.url,
      label: destination.label || entry.label || 'destination',
    });
  });
}

function renderDetailDestinations(entry) {
  if (!detailDestinationsEl) return;
  detailDestinationsEl.textContent = '';

  if (entry.sections && entry.sections.length) {
    for (const section of entry.sections) {
      const sectionEl = document.createElement('section');
      sectionEl.className = 'detail-section';

      const headingEl = document.createElement('h3');
      headingEl.className = 'detail-section-heading';
      headingEl.textContent = section.label;
      sectionEl.appendChild(headingEl);

      if (section.copy) {
        const copyEl = document.createElement('p');
        copyEl.className = 'detail-section-copy';
        copyEl.textContent = section.copy;
        sectionEl.appendChild(copyEl);
      }

      const sectionDestinationsEl = document.createElement('div');
      sectionDestinationsEl.className = 'detail-section-destinations';

      for (const destination of section.destinations || []) {
        const linkEl = document.createElement('a');
        linkEl.className = 'detail-destination';
        linkEl.href = destination.url;
        linkEl.title = destination.url;

        const isExternal =
          destination.url.startsWith('http://') ||
          destination.url.startsWith('https://') ||
          destination.url.startsWith('mailto:');
        if (isExternal) {
          linkEl.target = '_blank';
          linkEl.rel = 'noopener noreferrer';
        }
        installDestinationDropNavigation(linkEl, destination, entry);

        const labelEl = document.createElement('span');
        labelEl.className = 'detail-destination-label';
        labelEl.textContent = destination.label;
        linkEl.appendChild(labelEl);

        if (destination.note) {
          const noteEl = document.createElement('span');
          noteEl.className = 'detail-destination-note';
          noteEl.textContent = destination.note;
          linkEl.appendChild(noteEl);
        }

        sectionDestinationsEl.appendChild(linkEl);
      }

      sectionEl.appendChild(sectionDestinationsEl);
      detailDestinationsEl.appendChild(sectionEl);
    }
    return;
  }

  const destinations = entry.destinations || [];
  for (const destination of destinations) {
    const linkEl = document.createElement('a');
    linkEl.className = 'detail-destination';
    linkEl.href = destination.url;
    linkEl.title = destination.url;
    linkEl.dataset.nodeId = destination.nodeId || '';
    linkEl.classList.toggle(
      'is-active',
      Boolean(destination.nodeId && state.selectedNodeId === destination.nodeId)
    );

    const isExternal =
      destination.url.startsWith('http://') ||
      destination.url.startsWith('https://') ||
      destination.url.startsWith('mailto:');
    if (isExternal) {
      linkEl.target = '_blank';
      linkEl.rel = 'noopener noreferrer';
    }
    installDestinationDropNavigation(linkEl, destination, entry);

    if (destination.nodeId) {
      const syncSelection = (event) => {
        selectDetailNode(destination.nodeId, {
          pulse: event.type === 'pointerdown',
          dampen: event.type === 'pointerdown',
        });
      };
      linkEl.addEventListener('mouseenter', syncSelection);
      linkEl.addEventListener('focus', syncSelection);
      linkEl.addEventListener('pointerdown', syncSelection);
    }

    const labelEl = document.createElement('span');
    labelEl.className = 'detail-destination-label';
    labelEl.textContent = destination.label;
    linkEl.appendChild(labelEl);

    if (destination.note) {
      const noteEl = document.createElement('span');
      noteEl.className = 'detail-destination-note';
      noteEl.textContent = destination.note;
      linkEl.appendChild(noteEl);
    }

    detailDestinationsEl.appendChild(linkEl);
  }
}

function syncDetailNodeState() {
  if (!detailDestinationsEl) return;
  const activeNodeId = state.selectedNodeId || '';
  detailEl.dataset.activeNodeId = activeNodeId;
  detailDestinationsEl.querySelectorAll('[data-node-id]').forEach((element) => {
    const isActive = Boolean(activeNodeId && element.dataset.nodeId === activeNodeId);
    element.classList.toggle('is-active', isActive);
    if (element.matches('button')) {
      element.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  });
}

function selectDetailNode(nodeId, options = {}) {
  const node = getNode(nodeId);
  if (!node) return;

  setSelectedNode(node.id);
  state.arrivalRouteId = null;
  if (options.dampen) {
    state.vx *= 0.35;
    state.vz *= 0.35;
  }
  if (options.pulse) {
    state.pulseRingAnchor = node.id;
    state.pulseRingStartMs = performance.now();
  }
  syncDetailNodeState();

  if (
    window.D4DARouteShell &&
    typeof window.D4DARouteShell.setActiveSelection === 'function'
  ) {
    window.D4DARouteShell.setActiveSelection(node.routeId, node.id, { silent: true });
  }
}

function hideDetailEntry() {
  detailEl.hidden = true;
  detailEl.classList.remove('visible');
  detailTitleEl.textContent = '';
  detailCopyEl.textContent = '';
  if (detailDestinationsEl) {
    detailDestinationsEl.textContent = '';
  }
}

function showDetailEntry() {
  // Destinations are available in the primary navigation; no second panel.
  hideDetailEntry();
}

function updatePeaks(dt) {
  for (const name of Object.keys(state.peakTargets)) {
    const target = state.peakTargets[name];
    const current = state.peakLevels[name] || 0;
    const next = current + (target - current) * dt * 3.5;
    state.peakLevels[name] = Math.min(1, next);
  }
}


function jitter() {
  if (state.phase !== 'field' || state.resetDrop || state.wormhole) return;
  markUserInteraction();
  const angle = Math.random() * Math.PI * 2;
  state.vx += Math.cos(angle) * dynamics.jitterMag;
  state.vz += Math.sin(angle) * dynamics.jitterMag;
  const speed = Math.hypot(state.vx, state.vz);
  if (speed > 9) { state.vx *= 9 / speed; state.vz *= 9 / speed; }
  // A click is a visible physical kick, even when downhill-only mode is selected.
  state.kickRemaining = 1.2;
  setStatusText('Marble nudged.');
}

function setMotionMode(mode) {
  if (mode !== 'rolling' && mode !== 'descent') return;
  state.motionMode = mode;
  state.vx = 0; state.vz = 0;
  state.marbleTrail = [];
  motionModeButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.motionMode === mode)));
  const description = document.getElementById('field-motion-description');
  if (description) description.textContent = mode === 'rolling'
    ? 'Gravity, inertia and friction. The marble can coast uphill before turning back.'
    : 'Downhill-only steps, without momentum. A local minimum can stop the descent.';
}

function toggleMotionPause() {
  state.paused = !state.paused;
  if (pauseMotionBtn) { pauseMotionBtn.textContent = state.paused ? 'Resume' : 'Pause'; pauseMotionBtn.setAttribute('aria-pressed', String(state.paused)); }
  markUserInteraction();
}

function triSign(px, pz, ax, az, bx, bz) {
  return (px - bx) * (az - bz) - (pz - bz) * (ax - bx);
}

function isInsideMainTriangle(x, z) {
  const a = anchorPoints.research;
  const b = anchorPoints.systems;
  const c = anchorPoints.infra;
  const s1 = triSign(x, z, a.x, a.z, b.x, b.z);
  const s2 = triSign(x, z, b.x, b.z, c.x, c.z);
  const s3 = triSign(x, z, c.x, c.z, a.x, a.z);
  const hasNeg = s1 < 0 || s2 < 0 || s3 < 0;
  const hasPos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(hasNeg && hasPos);
}

function distanceToSegment(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const denom = vx * vx + vz * vz || 1;
  let t = (wx * vx + wz * vz) / denom;
  t = clamp01(t);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function distanceToTriangleEdge(x, z) {
  const a = anchorPoints.research;
  const b = anchorPoints.systems;
  const c = anchorPoints.infra;
  return Math.min(
    distanceToSegment(x, z, a.x, a.z, b.x, b.z),
    distanceToSegment(x, z, b.x, b.z, c.x, c.z),
    distanceToSegment(x, z, c.x, c.z, a.x, a.z)
  );
}

function gaussian(cx, cz, x, z, spread = mesh.spread) {
  const dx = x - cx;
  const dz = z - cz;
  const spread2 = spread * spread;
  return Math.exp(-(dx * dx + dz * dz) / Math.max(2 * spread2, 1e-6));
}

function normalizeVector(x, z) {
  const length = Math.hypot(x, z) || 1;
  return { x: x / length, z: z / length };
}

function navigationDropAnchorPoint(routeId) {
  const anchor = anchorPoints[routeId];
  return anchor ? { ...anchor } : { x: 0, z: 0 };
}

function buildNavigationDropTerrain(routeId, nodeId, href, target) {
  const seed = hashString32(`${routeId || ''}:${nodeId || ''}:${href || ''}`);
  const random = seededRandom(seed);
  const radial = Math.hypot(target.x, target.z) > 1e-4 ? normalizeVector(target.x, target.z) : { x: 0, z: -1 };
  const distance = lerp(navigationDropConfig.releaseDistanceMin, navigationDropConfig.releaseDistanceMax, random());
  const side = (random() * 2 - 1) * navigationDropConfig.releaseLateralMax;
  return { seed, release: { x: target.x - radial.x * distance - radial.z * side,
    z: target.z - radial.z * distance + radial.x * side } };
}



function navigationDropBuildT(drop) {
  return drop ? easeInOutCubic(clamp01(drop.elapsed / navigationDropConfig.holeRevealDuration)) : 0;
}

function navigationDropReleaseDelay() {
  return navigationDropConfig.holeRevealDuration;
}









function navigationDropCameraRaw(drop) {
  return drop && drop.capturedAt !== null
    ? clamp01((drop.elapsed - drop.capturedAt) / navigationDropConfig.cameraDuration) : 0;
}



function navigationDropTerrainDelta(x, z, drop) {
  // A single continuous basin, not a string of hidden guide points or local traps.
  const distance = Math.hypot(x - drop.targetX, z - drop.targetZ);
  const basin = -navigationDropConfig.basinDepth * gaussian(drop.targetX, drop.targetZ, x, z, navigationDropConfig.basinSpread);
  // Preserve the other basins outside the selected catchment.
  const blend = easeInOutCubic(clamp01((distance - 8) / 3));
  return lerp(basin, fieldBaseHeightStatic(x, z) - Object.values(anchors).reduce((sum, anchor) =>
    sum + anchor.depth * mesh.anchorScale * gaussian(anchor.point.x, anchor.point.z, x, z, anchor.spread), 0), blend);
}



function outsideTriangleNoise(x, z) {
  if (isInsideMainTriangle(x, z)) return 0;
  const edgeDist = distanceToTriangleEdge(x, z);
  const blend = clamp01((edgeDist - terrain.outsideNoise.edgeStart) / terrain.outsideNoise.edgeFade);
  if (!blend) return 0;

  const base = (noise2D(x * terrain.outsideNoise.scale, z * terrain.outsideNoise.scale) - 0.5) * 2;
  const detail =
    (noise2D(
      x * terrain.outsideNoise.scale * terrain.outsideNoise.detailScale,
      z * terrain.outsideNoise.scale * terrain.outsideNoise.detailScale
    ) -
      0.5) *
    2;
  const profile = base * 0.9 + detail * 0.1;
  return profile * terrain.outsideNoise.amp * blend;
}

function terrainBias(x, z) {
  let total = 0;
  for (const feature of terrainFeatures) {
    const sample = gaussian(feature.point.x, feature.point.z, x, z, feature.spread);
    total += feature.type === 'peak' ? sample * feature.amp : -sample * feature.amp;
  }
  total += outsideTriangleNoise(x, z);
  return total * terrain.reliefScale;
}

function terrainCentralMultiplierAt(x, z) {
  const edgeDist = distanceToTriangleEdge(x, z);
  const centralBlend = clamp01(1 - edgeDist / terrain.centralBlendWidth);
  return 1 + (terrain.centralAreaDepthMultiplier - 1) * centralBlend;
}

function fieldBaseHeightStatic(x, z, centralMultiplier) {
  const multiplier = Number.isFinite(centralMultiplier)
    ? centralMultiplier
    : terrainCentralMultiplierAt(x, z);
  return terrainBias(x, z) * mesh.terrainScale * multiplier;
}

// One bounded animation clock for both the contact field and rendered mesh.
const surfaceMotion = { time: 0, contactX: 0, contactZ: 0 };
const surfaceRipples = [];

function addSurfaceRipple(x, z) {
  if (reducedMotion.matches) return;
  if (surfaceRipples.length >= 4) surfaceRipples.shift();
  surfaceRipples.push({ x, z, age: 0 });
}

function sampleClickRipples(x, z) {
  if (reducedMotion.matches || !surfaceRipples.length) return 0;
  let height = 0;
  for (const ripple of surfaceRipples) {
    const radius = Math.hypot(x - ripple.x, z - ripple.z);
    const front = radius - ripple.age * 3;
    const fade = smoothTerrainBlend(clamp01(ripple.age / 0.18)) *
      (1 - smoothTerrainBlend(clamp01(ripple.age / 2.8)));
    height += 0.08 * fade * Math.cos(front * 3.5) *
      Math.exp(-front * front / 2.5) / Math.sqrt(1 + radius);
  }
  return height;
}

function updateSurfaceMotion(dt) {
  for (let i = surfaceRipples.length - 1; i >= 0; i -= 1) {
    if (!state.paused) surfaceRipples[i].age += dt;
    if (surfaceRipples[i].age >= 2.8 || reducedMotion.matches) surfaceRipples.splice(i, 1);
  }
  if (!state.paused && !reducedMotion.matches) {
    surfaceMotion.time += dt * (document.body.dataset.route === 'about' ? 0.2 : 1);
  }
  surfaceMotion.contactX = state.x;
  surfaceMotion.contactZ = state.z;
}

function sampleSurfaceMotion(x, z, atmosphere) {
  const motion = atmosphere?.motion;
  if (!motion || reducedMotion.matches ||
      !(motion.swell || motion.snake || motion.ripple || motion.quake)) return 0;
  // Keep the contact neighborhood and hole mouths calm, with a smooth taper.
  let envelope = smoothTerrainBlend(clamp01(
    (Math.hypot(x - surfaceMotion.contactX, z - surfaceMotion.contactZ) - 1.5) / 2.5));
  for (const anchor of Object.values(anchorPoints)) {
    envelope *= smoothTerrainBlend(clamp01(
      (Math.hypot(x - anchor.x, z - anchor.z) - 0.8) / 1.6));
  }
  if (envelope === 0) return 0;
  const t = surfaceMotion.time;
  let displacement = 0;
  if (motion.swell) {
    let swell = 0.7 * Math.sin(x * 0.55 - t * 1.25 + 0.45 * Math.sin(z * 0.2)) +
      0.3 * Math.sin(z * 0.38 - t * 0.8);
    const road = atmosphere.relief?.road || 0;
    if (road) {
      const center = 3.6 * Math.sin(x * 0.22) + 0.7 * Math.sin(x * 0.55);
      const ribbon = Math.exp(-Math.pow((z - center) / 3, 4));
      swell *= lerp(1, ribbon, road);
    }
    displacement += motion.swell * swell;
  }
  if (motion.snake) {
    const left = z - 2.1 * Math.sin(x * 0.4 - t * 0.85);
    const right = z + 1.6 * Math.sin(x * 0.35 - t * 0.7) + 3;
    displacement += motion.snake * (Math.exp(-left * left * 0.7) -
      0.55 * Math.exp(-right * right * 0.4));
  }
  if (motion.ripple) {
    const radius = Math.sqrt((x - 4) ** 2 + (z + 2) ** 2 + 0.5);
    displacement += motion.ripple * Math.cos(radius * 1.3 - t * 2.1) /
      Math.sqrt(1 + radius * 0.06);
  }
  if (motion.quake) {
    displacement += motion.quake * Math.sin(x * 0.74 + z * 0.18 - t * 1.7) *
      Math.sin(x * 0.25 - z * 0.61 + t * 1.2);
  }
  return displacement * envelope;
}

function sampleAtmosphereRelief(x, z, relief) {
  if (!relief) return 0;
  let height = 0;
  // Smooth height fields share the renderer and rolling-contact calculation.
  if (relief.road) {
    const center = 3.6 * Math.sin(x * 0.22) + 0.7 * Math.sin(x * 0.55);
    const offset = z - center;
    const ribbon = Math.exp(-Math.pow(offset / 2.3, 4));
    const bank = 0.45 * Math.sin(x * 0.22) * offset;
    height += relief.road * (-2.4 + ribbon *
      (4.8 + 1.1 * Math.sin(x * 0.3) + bank + 0.12 * offset * offset));
  }
  if (relief.ravines) {
    const trunk = 1.8 * Math.sin(x * 0.32);
    const fork = 2.4 * (1 + Math.tanh(x * 0.28));
    const left = z - trunk - fork, right = z - trunk + fork;
    const channels = Math.exp(-left * left * 0.32) + Math.exp(-right * right * 0.32);
    height += relief.ravines * (1.8 - 5.4 * (1 - Math.exp(-channels)));
  }
  if (relief.terraces) {
    const meander = z - 2.8 * Math.sin(x * 0.24);
    const level = 2.2 * Math.sin(meander * 0.35) + 0.65 * Math.cos(x * 0.3);
    height += relief.terraces * 1.15 * (Math.tanh((level + 1.35) * 3.2) +
      Math.tanh(level * 3.2) + Math.tanh((level - 1.35) * 3.2));
  }
  if (relief.craters) {
    // Broad floors and raised annular rims, rather than concentric sine waves.
    const centers = [[-6, -3, 3.8], [4, 5, 4.8], [8, -7, 3.2], [-8, 9, 4]];
    let craters = 0;
    for (const [cx, cz, radius] of centers) {
      const r = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2 + 0.04);
      craters += 2.5 * Math.exp(-Math.pow((r - radius) / 0.85, 2)) -
        3.8 * Math.exp(-Math.pow(r / (radius * 0.83), 4));
    }
    height += relief.craters * craters;
  }
  if (relief.dunes) {
    const phase = z * 0.5 + Math.sin(x * 0.2) * 1.3;
    height += relief.dunes * (2.8 * Math.sin(phase) +
      0.85 * Math.sin(2 * phase + 0.7) + 0.22 * Math.sin(3 * phase + 1.4));
  }
  if (relief.saddles) {
    height += relief.saddles * 3.5 * Math.sin(x * 0.43) * Math.sin(z * 0.43);
  }
  if (relief.crystals) {
    const u = Math.sin((x + z) * 0.38), v = Math.sin((x - z) * 0.38);
    const facets = Math.sqrt(u * u + 0.015) + Math.sqrt(v * v + 0.015);
    height += relief.crystals * (4.1 * (facets - 1.2) +
      0.55 * Math.cos(x * 0.19 + z * 0.27));
  }
  return height;
}


function energyField(
  x,
  z,
  { modeAware = false, includePeaks = false, baseHeight = NaN, centralMultiplier = NaN } = {}
) {
  const routeVisual = getRouteVisual();
  const routeMesh = routeVisual.mesh;
  const resolvedCentralMultiplier = Number.isFinite(centralMultiplier)
    ? centralMultiplier
    : terrainCentralMultiplierAt(x, z);
  let h = Number.isFinite(baseHeight)
    ? baseHeight
    : fieldBaseHeightStatic(x, z, resolvedCentralMultiplier);
  // The current atmosphere drives the same height function for rendering and physics.
  const channelAmps = terrainAtmosphereAt(x, z) || routeMesh;
  const channels = routeFieldChannels(x, z, 0, channelAmps);
  h = h * (channelAmps.baseRelief ?? 1) + sampleAtmosphereRelief(x, z, channelAmps.relief);
  h += sampleSurfaceMotion(x, z, channelAmps);
  h +=
    channelAmps.rails * channels.rails +
    channelAmps.replication * channels.replication +
    channelAmps.strata * channels.strata +
    channelAmps.shafts * channels.shafts +
    channelAmps.pulse * channels.world;

  for (const [key, value] of Object.entries(anchors)) {
    const modeBoost = modeAware ? (state.modeWeights[key] || 0) * mesh.baseModeBoost : 0;
    let depthScale = 1 + modeBoost * mesh.modeDepthGain;
    if (modeBoost < -2) {
      const peakLerp = Math.min(1, (-modeBoost - 2) / 2);
      depthScale = -1.15 * peakLerp;
    } else {
      depthScale = Math.max(0, depthScale);
    }
    // Page selection does not change basin geometry. Explicit navigation
    // uses the separate drop terrain below.
    const totalDepth =
      value.depth * depthScale * mesh.anchorScale * resolvedCentralMultiplier;
    const spread = value.spread * (state.anchorSpreads[key] || 1);
    h -= totalDepth * gaussian(value.point.x, value.point.z, x, z, spread);
  }

  if (includePeaks) {
    for (const [key, config] of Object.entries(antiPatterns)) {
      const level = state.peakLevels[key] || 0;
      if (!level) continue;
      h +=
        mesh.antiPatternScale *
        config.amp *
        level *
        gaussian(config.point.x, config.point.z, x, z, config.spread);
    }
  }
  const drop = state.navigationDrop;
  if (state.phase === 'drop' && drop && !drop.entered) {
    h = lerp(h, navigationDropTerrainDelta(x, z, drop), navigationDropBuildT(drop));
  }
  return h + sampleClickRipples(x, z);
}



function fieldHeightStatic(x, z) {
  return energyField(x, z, { modeAware: true, includePeaks: hasActivePeaks() });
}

function energyGradient(x, z, overrideEps) {
  const eps = overrideEps || 0.002;
  const right = fieldHeightStatic(x + eps, z);
  const left = fieldHeightStatic(x - eps, z);
  const up = fieldHeightStatic(x, z + eps);
  const down = fieldHeightStatic(x, z - eps);
  return {
    x: (right - left) / (2 * eps),
    z: (up - down) / (2 * eps),
  };
}



function horizonFade(x, z) {
  const dist = Math.hypot(x, z);
  const inner = Math.max(0, mesh.horizonHalfRange - mesh.horizonFade);
  if (dist <= inner) return 1;
  if (dist >= mesh.horizonHalfRange) return 0;
  return 1 - (dist - inner) / mesh.horizonFade;
}



function projectionBasis(rotation, pitch, cameraScale, slopeScale) {
  const elevation = clamp(Math.atan2(slopeScale, worldProjection.yScale) + pitch + 0.18, 0.28, 1.15);
  return { cos: Math.cos(rotation), sin: Math.sin(rotation), ce: Math.cos(elevation), se: Math.sin(elevation),
    unit: worldProjection.xScale * cameraScale, distance: 48, near: 1, far: 160 };
}

function projectScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale, basis) {
  const p = basis || projectionBasis(rotation, pitch, cameraScale, slopeScale);
  const side = x * p.cos - z * p.sin;
  const groundDepth = x * p.sin + z * p.cos;
  const viewDepth = Math.max(p.near, p.distance + groundDepth * p.ce - h * p.se);
  const scale = p.distance / viewDepth;
  return { x: side * p.unit * scale, y: -(h * p.ce + groundDepth * p.se) * p.unit * scale,
    scale, depth: p.far / (p.far - p.near) - p.far * p.near / ((p.far - p.near) * viewDepth) };
}

function projectMarbleScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale, radiusOverride) {
  const slope = energyGradient(x, z, dynamics.normalSampleEps);
  const normalLength = Math.hypot(slope.x, 1, slope.z);
  const lift = dynamics.radius / normalLength;
  const center = projectScreenTerms(x - slope.x * lift, z - slope.z * lift, h + lift,
    rotation, pitch, cameraScale, slopeScale);
  return { xTerm: center.x, yTerm: center.y,
    radius: Number.isFinite(radiusOverride) ? radiusOverride : dynamics.radius * worldProjection.xScale * cameraScale * center.scale * dpr,
    depth: center.depth };
}

function centeredOffsetsForMarble(
  x,
  z,
  h,
  rotation,
  pitch,
  cameraScale,
  slopeScale,
  radiusOverride
) {
  const marbleTerms = projectMarbleScreenTerms(
    x,
    z,
    h,
    rotation,
    pitch,
    cameraScale,
    slopeScale,
    radiusOverride
  );
  return {
    xOffset: -marbleTerms.xTerm,
    yOffset: 0.5 - marbleTerms.yTerm / height(),
  };
}

function toScreen(x, z, h) {
  const terms = projectScreenTerms(
    x,
    z,
    h,
    state.rotation,
    state.pitch,
    worldProjection.cameraScale,
    worldProjection.ySlopeScale
  );
  const sx = width() * 0.5 + worldProjection.xOffset + terms.x;
  const sy = height() * worldProjection.yOffset + terms.y;
  return { x: sx, y: sy, scale: terms.scale };
}

function startRotation(event) {
  if (state.phase !== 'field' || state.isRotating || state.wormhole) return;
  if (event.cancelable) event.preventDefault();
  markUserInteraction();

  state.isRotating = true;
  state.rotationPointerId = event.pointerId;
  state.rotationPointerX = event.clientX;
  state.rotationPointerY = event.clientY;
  canvas.style.cursor = 'grabbing';

  if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
}

function updateRotation(event) {
  if (!state.isRotating || event.pointerId !== state.rotationPointerId) return;
  if (event.cancelable) event.preventDefault();

  const dx = event.clientX - state.rotationPointerX;
  const dy = event.clientY - state.rotationPointerY;
  state.rotationPointerX = event.clientX;
  state.rotationPointerY = event.clientY;
  ambientCamera.resumeAt = performance.now() + 10000;
  ambientCamera.blend = 0;

  state.orbitRotationOffset = normalizeAngle(state.orbitRotationOffset + -dx * 0.004);
  state.orbitPitchOffset = clamp(state.orbitPitchOffset + dy * 0.004, -0.22, 0.22);
  state.rotation = normalizeAngle(state.rotation + -dx * 0.004);
  state.pitch = clamp(state.pitch + dy * 0.004, -Math.PI / 4, Math.PI / 4);
}

function endRotation(event) {
  if (!state.isRotating || (event && event.pointerId !== state.rotationPointerId)) return;
  if (event && event.cancelable) event.preventDefault();

  state.isRotating = false;
  state.rotationPointerId = -1;
  canvas.style.cursor = 'grab';

  if (event && canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }
}



function getNavigationDropSample(drop) {
  if (!drop || (!drop.entered && drop.elapsed < navigationDropReleaseDelay())) return null;
  const fallTime = drop.capturedAt === null ? 0 : drop.elapsed - drop.capturedAt;
  return { x: state.x, z: state.z,
    h: (drop.capturedAt === null ? fieldHeightStatic(state.x, state.z) : drop.captureHeight) - 0.5 * dynamics.gravity * fallTime * fallTime };
}

function commitNavigationDrop(drop) {
  if (!drop || drop !== state.navigationDrop || drop.completed) return;
  drop.completed = true;
  if (drop.routeId) navigationCaptureBlocked.add(drop.routeId);
  clearNavigationDropState();

  const href = drop.href || '';
  if (href) {
    const routeId = resolveNavigationRouteIdForHref(href);
    if (routeId) {
      if (window.D4DARouteShell && typeof window.D4DARouteShell.navigate === 'function') {
        window.D4DARouteShell.navigate(routeId, {
          skipRuntime: true,
          activeNodeId: drop.nodeId || null,
        });
      }
      setRoute(routeId, {
        instant: true,
        preserveNodeId: drop.nodeId || null,
      });
      return;
    }
    window.location.assign(href);
    return;
  }

  if (!drop.routeId) return;
  if (window.D4DARouteShell && typeof window.D4DARouteShell.navigate === 'function') {
    window.D4DARouteShell.navigate(drop.routeId, {
      skipRuntime: true,
      activeNodeId: drop.nodeId || null,
    });
  }
  setRoute(drop.routeId, {
    instant: true,
    preserveNodeId: drop.nodeId || null,
  });
}

function updateNavigationDrop(dt) {
  const drop = state.navigationDrop;
  if (!drop) return;
  drop.elapsed += dt;
  if (!drop.entered && drop.elapsed < navigationDropReleaseDelay()) return;
  const clearance = navigationDropConfig.openingRadius - dynamics.radius;
  if (drop.capturedAt === null) {
    stepPhysics(dt);
    if (Math.hypot(state.x - drop.targetX, state.z - drop.targetZ) <= clearance) {
      drop.capturedAt = drop.elapsed;
      drop.captureHeight = fieldHeightStatic(state.x, state.z);
    }
  } else {
    // Free fall through a cylindrical throat, with inelastic side-wall contact.
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    const dx = state.x - drop.targetX, dz = state.z - drop.targetZ;
    const distance = Math.hypot(dx, dz);
    if (distance > clearance) {
      const nx = dx / distance, nz = dz / distance;
      state.x = drop.targetX + nx * clearance;
      state.z = drop.targetZ + nz * clearance;
      const outward = state.vx * nx + state.vz * nz;
      if (outward > 0) { state.vx -= 1.15 * outward * nx; state.vz -= 1.15 * outward * nz; }
    }
  }
  if (navigationDropCameraRaw(drop) >= 1 && !drop.completed) {
    commitNavigationDrop(drop);
  }
}

function startNavigationDrop(options = {}) {
  const routeId = options.routeId || (options.nodeId && getRouteForNode(options.nodeId)?.id) || null;
  const nodeId = options.nodeId && getNode(options.nodeId) ? options.nodeId : null;
  const target = getNavigationTargetPoint(routeId, nodeId, options.point);
  const plan = buildNavigationDropTerrain(routeId, nodeId, options.href || '', target);
  const label = options.label || (nodeId ? getNode(nodeId)?.label : getRoute(routeId).titleLong) || 'destination';
  const entered = Boolean(options.captured);
  const captureHeight = entered ? fieldHeightStatic(state.x, state.z) : null;
  if (!entered) {
    applyDestinationMode(routeId);
    if (routeId && routeRuntime.currentId !== routeId) {
      routeRuntime.fromId = routeRuntime.currentId;
      routeRuntime.currentId = routeId;
      routeRuntime.transitionStartMs = performance.now();
      updateRouteVisual(routeRuntime.transitionStartMs);
    }
    state.x = plan.release.x; state.z = plan.release.z;
    state.vx = 0; state.vz = 0;
    state.selectedAnchor = routeId;
    state.selectedNodeId = nodeId;
    state.arrivalRouteId = routeId;
  }
  state.phase = 'drop';
  state.navigationDrop = { routeId, nodeId, href: options.href || '', label, seed: plan.seed,
    releaseX: state.x, releaseZ: state.z, targetX: target.x, targetZ: target.z,
    elapsed: 0, entered, capturedAt: entered ? 0 : null, captureHeight, completed: false };
  state.marbleTrail = [];
  hideDetailEntry();
  if (openDestinationBtn) { openDestinationBtn.hidden = false; openDestinationBtn.textContent = 'Open ' + label + ' now'; }
  setStatusText('Following the surface to ' + label + '.');
  if (reducedMotion.matches || state.paused) commitNavigationDrop(state.navigationDrop);
  return true;
}

function navigateToNodeDestination(nodeId) {
  const node = getNode(nodeId);
  if (!node) return false;
  const destination = getPrimaryDestinationForNode(node.id);
  if (!destination?.url) {
    focusNode(node.id);
    return true;
  }
  const routeId = resolveNavigationRouteIdForHref(destination.url);
  if (routeId) window.D4DARouteShell?.navigate(routeId, { activeNodeId: node.id });
  else window.location.assign(destination.url);
  return true;
}

function navigateToRoute(routeId) {
  const route = getRoute(routeId);
  if (!route) return false;
  window.D4DARouteShell?.navigate(route.id);
  return true;
}











function engageArrival(key, point) {
  const route = getRoute(key);
  if (!route || route.id === 'home') return;
  startNavigationDrop({
    routeId: route.id,
    point,
    label: route.titleLong,
  });
}

function flyToAnchor(key) {
  focusNode(key);
}

function focusNode(nodeId, options = {}) {
  const node = getNode(nodeId);
  if (!node) return;
  const computedHeroTarget = options.heroTarget || null;
  const heroTarget =
    computedHeroTarget && Number.isFinite(computedHeroTarget.x) && Number.isFinite(computedHeroTarget.y)
      ? computedHeroTarget
      : (() => {
          if (!node.point || !overlayCanvas) return null;
          const terrainH = fieldHeightStatic(node.point.x, node.point.z);
          const projected = toScreen(node.point.x, node.point.z, terrainH);
          if (!projected || !Number.isFinite(projected.x) || !Number.isFinite(projected.y)) {
            return null;
          }
          const overlayRect = overlayCanvas.getBoundingClientRect();
          return {
            x: clamp(overlayRect.left + projected.x, 0, window.innerWidth),
            y: clamp(overlayRect.top + projected.y, 0, window.innerHeight),
          };
        })();
  markUserInteraction();

  if (
    !options.skipShellSync &&
    window.D4DARouteShell &&
    typeof window.D4DARouteShell.navigate === 'function' &&
    node.routeId !== routeRuntime.currentId
  ) {
    window.D4DARouteShell.navigate(node.routeId, { skipRuntime: true });
  }

  if (routeRuntime.currentId !== node.routeId) {
    setRoute(node.routeId, {
      instant: Boolean(options.instant),
      preserveNodeId: node.id,
    });
  } else {
    setSelectedNode(node.id);
    state.arrivalRouteId = null;
    state.vx *= 0.35;
    state.vz *= 0.35;
    showDetailEntry(getRouteDetailEntry(node.routeId));
  }

  if (
    window.D4DARouteShell &&
    !options.skipShellSync &&
    typeof window.D4DARouteShell.setActiveSelection === 'function'
  ) {
    window.D4DARouteShell.setActiveSelection(node.routeId, node.id, {
      kind: 'node',
      heroTarget,
    });
  }

  state.pulseRingAnchor = node.id;
  state.pulseRingStartMs = performance.now();
  setStatusText(`Selected ${node.label}.`);
}

function focusProduct(anchorKey, actionIndex) {
  const routeNodes = getNodesForRoute(anchorKey);
  if (!routeNodes[actionIndex]) return;
  focusNode(routeNodes[actionIndex].id);
}



function surfaceAcceleration(x, z, vx, vz) {
  const slope = energyGradient(x, z, dynamics.normalSampleEps);
  const speed = Math.hypot(vx, vz);
  let curvature = 0;
  if (speed > 1e-7) {
    const eps = dynamics.normalSampleEps;
    const dx = eps * vx / speed, dz = eps * vz / speed;
    curvature = (fieldHeightStatic(x + dx, z + dz) - 2 * fieldHeightStatic(x, z) +
      fieldHeightStatic(x - dx, z - dz)) * speed * speed / (eps * eps);
  }
  // Graph metric: horizontal acceleration is not simply -g * slope.
  const factor = -(dynamics.gravity / (1 + dynamics.rollingInertia) + curvature) /
    (1 + slope.x * slope.x + slope.z * slope.z);
  return { x: factor * slope.x, z: factor * slope.z };
}

function rollOrientation(dx, dz, x, z) {
  if (state.motionMode !== 'rolling') return;
  const slope = energyGradient(x, z, dynamics.normalSampleEps);
  const length = Math.hypot(slope.x, 1, slope.z);
  const nx = -slope.x / length, ny = 1 / length, nz = -slope.z / length;
  const dy = slope.x * dx + slope.z * dz;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-10) return;
  const angle = distance / dynamics.radius;
  const scale = Math.sin(angle * 0.5) / distance;
  const ax = (ny * dz - nz * dy) * scale, ay = (nz * dx - nx * dz) * scale, az = (nx * dy - ny * dx) * scale;
  const aw = Math.cos(angle * 0.5), [qx, qy, qz, qw] = state.orientation;
  const q = [aw * qx + ax * qw + ay * qz - az * qy, aw * qy - ax * qz + ay * qw + az * qx,
    aw * qz + ax * qy - ay * qx + az * qw, aw * qw - ax * qx - ay * qy - az * qz];
  const norm = Math.hypot(...q);
  state.orientation = q.map(value => value / norm);
}

// A finite visual excursion, independent of routes and browser history.
function startWormhole(anchor) {
  if (state.wormhole) return;
  endRotation();
  state.wormhole = {
    startedAt: performance.now(), durationMs: 3600, progress: 0,
    anchor: { ...anchor.point }, released: false,
    rotation: state.rotation, pitch: state.pitch,
    projection: { ...worldProjection }, visual: null,
  };
  state.phase = 'wormhole';
  state.vx = 0; state.vz = 0;
  state.marbleTrail = [];
  if (reducedMotion.matches) finishWormhole();
}

function releaseWormholeMarble(wormhole) {
  if (wormhole.released) return;
  wormhole.released = true;
  // Always return to the central plateau, without a kick toward another basin.
  state.x = 0; state.z = 0;
  state.vx = 0; state.vz = 0;
  state.kickRemaining = 0;
  state.marbleTrail = [];
  state.resetDrop = reducedMotion.matches ? null : {
    height: fieldHeightStatic(0, 0) + 0.45, velocity: 0, bounces: 0,
  };
}

function finishWormhole() {
  const wormhole = state.wormhole;
  if (!wormhole) return;
  releaseWormholeMarble(wormhole);
  state.rotation = wormhole.rotation;
  state.pitch = wormhole.pitch;
  Object.assign(worldProjection, wormhole.projection);
  state.wormhole = null;
  state.phase = 'field';
  state.wormholeReadyAt = performance.now() + 12000;
  markUserInteraction();
}

function updateWormhole(nowMs) {
  const wormhole = state.wormhole;
  if (!wormhole) return;
  const t = clamp01((nowMs - wormhole.startedAt) / wormhole.durationMs);
  wormhole.progress = t;
  if (t >= 0.5) releaseWormholeMarble(wormhole);
  if (t >= 1 || reducedMotion.matches) { finishWormhole(); return; }
  const envelope = Math.sin(Math.PI * t) ** 2;
  const dive = smoothTerrainBlend(clamp01(t / 0.38)) *
    (1 - smoothTerrainBlend(clamp01((t - 0.55) / 0.45)));
  state.rotation = wormhole.rotation + envelope * 0.18;
  state.pitch = wormhole.pitch + envelope * 0.08;
  worldProjection.cameraScale = wormhole.projection.cameraScale * (1 + dive * 0.7);
  const target = projectScreenTerms(wormhole.anchor.x, wormhole.anchor.z,
    fieldHeightStatic(wormhole.anchor.x, wormhole.anchor.z),
    state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale);
  worldProjection.xOffset = lerp(wormhole.projection.xOffset, -target.x, dive);
  worldProjection.yOffset = lerp(wormhole.projection.yOffset,
    0.5 - target.y / Math.max(1, height()), dive);
  wormhole.visual = {
    x: width() * 0.5 + worldProjection.xOffset + target.x,
    y: height() * worldProjection.yOffset + target.y,
    scale: Math.max(0.0005, Math.pow(Math.abs(Math.cos(Math.PI * t)), 1.6)),
    turn: Math.PI * 2 * smoothTerrainBlend(t),
    envelope,
  };
}

function warpWormholePoint(x, y) {
  const visual = state.wormhole?.visual;
  if (!visual) return { x, y, scale: 1 };
  const dx = x - visual.x, dy = y - visual.y;
  const radius = Math.hypot(dx, dy);
  const twist = visual.turn + visual.envelope * 0.35 *
    Math.exp(-radius / Math.max(1, Math.min(width(), height()) * 0.65));
  const cos = Math.cos(twist), sin = Math.sin(twist);
  return {
    x: visual.x + (dx * cos - dy * sin) * visual.scale,
    y: visual.y + (dx * sin + dy * cos) * visual.scale,
    scale: visual.scale,
  };
}

function stepResetDrop(dt) {
  const drop = state.resetDrop;
  if (!drop) return;
  const surface = fieldHeightStatic(state.x, state.z);
  drop.velocity -= dynamics.gravity * dt;
  drop.height += drop.velocity * dt;
  if (drop.height > surface && !reducedMotion.matches) return;
  drop.height = surface;
  if (!reducedMotion.matches && drop.bounces === 0 && drop.velocity < -0.5) {
    drop.velocity = -drop.velocity * 0.24;
    drop.bounces += 1;
    addSurfaceRipple(state.x, state.z);
  } else {
    state.resetDrop = null;
  }
}

function stepPhysics(dt) {
  const x = state.x, z = state.z;
  state.kickRemaining = Math.max(0, state.kickRemaining - dt);
  if (state.motionMode === 'descent' && state.kickRemaining === 0) {
    const slope = energyGradient(x, z, dynamics.normalSampleEps);
    const norm2 = slope.x * slope.x + slope.z * slope.z;
    const height = fieldHeightStatic(x, z);
    let step = dt * dynamics.descentRate / (1 + norm2);
    state.vx = 0; state.vz = 0;
    // Armijo backtracking prevents an optimizer step from jumping uphill.
    for (let attempt = 0; attempt < 14 && norm2 > 1e-12; attempt += 1) {
      const nx = x - step * slope.x, nz = z - step * slope.z;
      if (fieldHeightStatic(nx, nz) <= height - 0.0001 * step * norm2) {
        state.x = nx; state.z = nz;
        state.vx = (nx - x) / dt; state.vz = (nz - z) / dt;
        break;
      }
      step *= 0.5;
    }
  } else {
    const damping = Math.exp(-dynamics.rollingDrag * dt * 0.5);
    let vx = state.vx * damping, vz = state.vz * damping;
    const start = surfaceAcceleration(x, z, vx, vz);
    vx += start.x * dt * 0.5; vz += start.z * dt * 0.5;
    state.x += vx * dt; state.z += vz * dt;
    const end = surfaceAcceleration(state.x, state.z, vx, vz);
    state.vx = (vx + end.x * dt * 0.5) * damping;
    state.vz = (vz + end.z * dt * 0.5) * damping;
  }
  const dx = state.x - x, dz = state.z - z;
  rollOrientation(dx, dz, (x + state.x) * 0.5, (z + state.z) * 0.5);
  const last = state.marbleTrail.at(-1);
  if (!last || Math.hypot(state.x - last.x, state.z - last.z) > 0.025) {
    state.marbleTrail.push({ x: state.x, z: state.z, h: fieldHeightStatic(state.x, state.z) });
    if (state.marbleTrail.length > 120) state.marbleTrail.shift();
  }
  if (state.phase === 'field') {
    // Rearm only after leaving the basin, so resting inside it cannot pulse forever.
    for (const id of navigationCaptureBlocked) {
      const anchor = anchors[id];
      if (!anchor || Math.hypot(state.x - anchor.point.x, state.z - anchor.point.z) >
          navigationDropConfig.openingRadius + dynamics.radius) {
        navigationCaptureBlocked.delete(id);
      }
    }
    const opening = performance.now() >= state.wormholeReadyAt &&
      Object.values(anchors).find(anchor =>
        !navigationCaptureBlocked.has(anchor.id) &&
        Math.hypot(state.x - anchor.point.x, state.z - anchor.point.z) <=
          Math.max(navigationDropConfig.openingRadius, anchor.spread * 0.7));
    if (opening) {
      navigationCaptureBlocked.add(opening.id);
      window.dispatchEvent(new CustomEvent('d4da:basinlanding', {
        detail: { routeId: opening.id },
      }));
      startWormhole(opening);
    }
  }
}
