// World state, physics, rendering and startup have one lexical owner.
(function initializeWorldRuntime() {
let canvas = document.getElementById('field');
const overlayCanvas = document.getElementById('field-overlay');
const ctx = overlayCanvas.getContext('2d');

const statusEl = document.getElementById('status');
const detailEl = document.getElementById('detail');
const detailTitleEl = document.getElementById('detailTitle');
const detailCopyEl = document.getElementById('detailCopy');
const detailDestinationsEl = document.getElementById('detailDestinations');

const resetBtn = document.getElementById('detailReset');
const motionModeButtons = Array.from(document.querySelectorAll('[data-motion-mode]'));
const pauseMotionBtn = document.getElementById('field-pause');
const openDestinationBtn = document.getElementById('field-open');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const routeConfig = window.D4DARouteConfig;
if (!routeConfig?.atmosphereTiming || !routeConfig.atmospheres || !routeConfig.getRoute) {
  throw new Error('D4DA route configuration must load before the world runtime.');
}

const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
const isMobilePortraitViewport = isTouchDevice && window.innerHeight > window.innerWidth;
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
  lines: isTouchDevice ? 56 : 80,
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

// Model units, seconds. A solid sphere has I/(m r^2) = 2/5.
// Contact is constrained to the height field; this is not a general rigid-body solver.
const dynamics = {
  gravity: 9.81,
  rollingInertia: 2 / 5,
  rollingDrag: 0.85,
  radius: 0.48,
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
  transitionLaunch: null,
  wormhole: null,
  wormholeReadyAt: 0,
  cameraRoll: 0,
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

const renderSettings = { tileAlpha: 1.0 };
// Named surfaces: Solid 100%, Translucent 35%, Ghost 8% (see updateMeshFrame).
const surfaceModes = Object.freeze({ solid: 1, translucent: 0.7, ghost: 0.3 });
const surfaceModeStorageKey = 'd4da.surfaceMode';
const surfaceFadeMs = 600;
const surfaceFade = { from: 1, to: 1, elapsedMs: surfaceFadeMs };
const surfaceModeButtons = Array.from(document.querySelectorAll('[data-surface-mode]'));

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
  state.transitionLaunch = null;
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
    tileColorBlend: lerp(from.tileColorBlend, to.tileColorBlend, eased),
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

function smoothTerrainBlend(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function launchMarbleForTransition(targetAtmosphere = null) {
  if (state.paused || state.wormhole || state.phase !== 'field' || reducedMotion.matches) return;
  state.transitionLaunch = { elapsed: 0, duration: 0.12, targetAtmosphere };
  state.marbleTrail = [];
}

function stepTransitionLaunch(dt) {
  const pending = state.transitionLaunch;
  if (!pending) return;
  if (reducedMotion.matches || state.phase !== 'field' || state.wormhole) {
    state.transitionLaunch = null;
    return;
  }
  if (state.paused) return;
  pending.elapsed += dt;
  if (pending.elapsed + 1e-9 < pending.duration) return;
  state.transitionLaunch = null;
  beginTransitionLaunch(pending.targetAtmosphere);
}

function transitionJitterOffset() {
  const pending = state.transitionLaunch;
  if (!pending || reducedMotion.matches) return { x: 0, z: 0 };
  const t = clamp01(pending.elapsed / pending.duration);
  const amplitude = 0.075 * Math.sin(Math.PI * t);
  return { x: amplitude * Math.sin(t * Math.PI * 12), z: amplitude * Math.sin(t * Math.PI * 16) };
}

function beginTransitionLaunch(targetAtmosphere) {
  const startHeight = state.resetDrop?.height ?? fieldHeightStatic(state.x, state.z);
  const landingHeight = fieldHeightStatic(0, 0, targetAtmosphere);
  // Fit a ballistic arc above both the outgoing and incoming terrain. Merely
  // aiming inward can hit a rising ridge and bounce straight back outward.
  // For level ground, g * flightTimeSquared / 8 is the apex height.
  // Calculate the previous trajectory first, including its ridge allowance.
  let flightTimeSquared = (40 / 3) / dynamics.gravity;
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    const x = state.x * (1 - t), z = state.z * (1 - t);
    const clearanceHeight = Math.max(fieldHeightStatic(x, z),
      fieldHeightStatic(x, z, targetAtmosphere)) + 0.5 / 3;
    const chordHeight = lerp(startHeight, landingHeight, t);
    flightTimeSquared = Math.max(flightTimeSquared,
      2 * (clearanceHeight - chordHeight) / (dynamics.gravity * t * (1 - t)));
  }
  const previousFlightTime = Math.sqrt(flightTimeSquared);
  const previousVelocity = (landingHeight - startHeight) / previousFlightTime +
    0.5 * dynamics.gravity * previousFlightTime;
  // Rise is v² / (2g): scaling velocity by sqrt(1/2) halves maximum launch
  // lift, including terrain-derived lift. Do not restore it with a ridge minimum.
  const velocity = Math.max(0, previousVelocity) * Math.SQRT1_2;
  const descentSquared = velocity * velocity - 2 * dynamics.gravity * (landingHeight - startHeight);
  // A destination above the lowered apex is caught by normal terrain contact.
  const flightTime = Math.max(1 / 120,
    (velocity + Math.sqrt(Math.max(0, descentSquared))) / dynamics.gravity);
  // Target the board center at landing, not a screen-space apex. A camera
  // half-turn must not send repeated launches toward the same outer edge.
  state.vx = -state.x / flightTime;
  state.vz = -state.z / flightTime;
  state.resetDrop = { height: startHeight, velocity, bounces: 0 };
  state.marbleTrail = [];
}

function setAtmosphere(index, durationMs = routeConfig.atmosphereTiming.transitionMs) {
  const target = getAtmospherePreset(index);
  if (!target) return;
  atmosphereRuntime.fromVisual = getAtmosphereVisual();
  if (index !== atmosphereRuntime.toIndex) launchMarbleForTransition(target);
  atmosphereRuntime.fromIndex = atmosphereRuntime.toIndex;
  atmosphereRuntime.toIndex = index;
  atmosphereRuntime.transitionMs = clamp(durationMs,
    routeConfig.atmosphereTiming.transitionMinMs, routeConfig.atmosphereTiming.transitionMaxMs);
  atmosphereRuntime.transitionStartMs = performance.now();
  updateAtmosphereVisual(atmosphereRuntime.transitionStartMs);
}

function routeFieldChannels(x, z, timeSec, atmo = getAtmosphereVisual()) {
  const routeVisual = getRouteVisual();
  const meshVisual = atmo || routeVisual.mesh;
  const flow = meshVisual.pulse ? (Math.sin((x * meshVisual.flowFreq + z * meshVisual.flowFreq * 0.74) - timeSec * meshVisual.pulseSpeed * 0.9) *
    Math.cos((z * meshVisual.flowFreq * 0.58) + timeSec * 0.14)) : 0;
  const cross = meshVisual.pulse ? (Math.sin((x + z * 0.42) * meshVisual.flowFreq * 0.7 + timeSec * 0.11) *
    Math.sin((z - x * 0.18) * meshVisual.flowFreq * 0.52 - timeSec * 0.09)) : 0;
  const rails = meshVisual.rails ? (Math.exp(-Math.pow(Math.sin(x * meshVisual.railFreq + timeSec * 0.22), 2) * 4.4) +
    0.68 * Math.exp(-Math.pow(Math.sin(z * meshVisual.railFreq * 0.78 - timeSec * 0.18), 2) * 5.2) -
    0.92) : 0;
  const mirrored = meshVisual.replication ? (Math.sin(Math.abs(x) * meshVisual.railFreq * 0.88 + timeSec * 0.08) *
    Math.cos(z * 0.92 - timeSec * 0.18)) : 0;
  const branchLineA = meshVisual.replication ? (Math.sin(x * 0.78 + timeSec * 0.17) * 1.7) : 0;
  const branchLineB = meshVisual.replication ? (-Math.sin(x * 0.86 - timeSec * 0.14) * 1.45) : 0;
  const branch = meshVisual.replication ? (Math.exp(-Math.abs(z - branchLineA) * 1.8) +
    Math.exp(-Math.abs(z - branchLineB) * 1.9) -
    0.85) : 0;
  const strata = meshVisual.strata ? (Math.sin(z * meshVisual.layerFreq + Math.sin(x * 0.52) * 0.45 + timeSec * 0.05) * 0.7 +
    Math.sin(z * meshVisual.layerFreq * 2.2 - timeSec * 0.08) * 0.3) : 0;
  const shafts = meshVisual.shafts ? (Math.exp(-Math.abs(x + 2.4) * 2.4) * Math.cos(z * 1.2 - timeSec * 0.15) +
    Math.exp(-Math.abs(x - 2.1) * 2.1) * Math.sin(z * 1.35 + timeSec * 0.18)) : 0;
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

function modeOffset(level) {
  return (level ?? modeBaseline) - modeBaseline;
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

function setTileAlphaMode(next) {
  const parsed = Number(next);
  renderSettings.tileAlpha = Number.isFinite(parsed) ? clamp(parsed, 0, 1) : 1;
  surfaceFade.from = surfaceFade.to = renderSettings.tileAlpha;
  surfaceFade.elapsedMs = surfaceFadeMs;
  syncSurfaceModeButtons();
}

function syncSurfaceModeButtons() {
  surfaceModeButtons.forEach(button => button.setAttribute('aria-pressed',
    String(surfaceModes[button.dataset.surfaceMode] === surfaceFade.to)));
}

function loadSurfaceMode() {
  try {
    const stored = window.localStorage.getItem(surfaceModeStorageKey);
    if (Object.hasOwn(surfaceModes, stored)) return stored;
  } catch {}
  return 'solid';
}

// Fade between the named surfaces; reduced motion switches immediately.
function setSurfaceMode(mode) {
  if (!Object.hasOwn(surfaceModes, mode)) return;
  try { window.localStorage.setItem(surfaceModeStorageKey, mode); } catch {}
  if (reducedMotion.matches) { setTileAlphaMode(surfaceModes[mode]); sceneInputDirty = true; return; }
  surfaceFade.from = renderSettings.tileAlpha;
  surfaceFade.to = surfaceModes[mode];
  surfaceFade.elapsedMs = 0;
  syncSurfaceModeButtons();
  sceneInputDirty = true;
}

function updateSurfaceFade(dt) {
  if (surfaceFade.elapsedMs >= surfaceFadeMs) return;
  surfaceFade.elapsedMs = Math.min(surfaceFadeMs, surfaceFade.elapsedMs + dt * 1000);
  renderSettings.tileAlpha = lerp(surfaceFade.from, surfaceFade.to, easeInOutCubic(surfaceFade.elapsedMs / surfaceFadeMs));
}

function reset() {
  endRotation({ pointerId: state.rotationPointerId });
  if (state.wormhole) finishWormhole();
  state.transitionLaunch = null;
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
  state.cameraRoll = 0;
  ambientCamera.resumeAt = 0;
  ambientCamera.blend = 0;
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

  Object.assign(worldProjection, baseWorldProjection);
  worldProjection.cameraScale = baseWorldProjection.cameraScale * homeRoute.mesh.cameraScaleMul;
  worldProjection.ySlopeScale = homeRoute.mesh.ySlopeScale;
  worldProjection.xOffset = homeRoute.mesh.xOffset;
  worldProjection.yOffset = homeRoute.mesh.yOffset;

  hideDetailEntry();

  setStatusText(defaultStatusText);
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
const surfaceMotion = { time: 0 };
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
}

const anchorPointList = Object.values(anchorPoints);

// Hole mouths stay stable; the surface beneath the marble moves normally.
// Anchors are fixed, so mesh vertices cache this envelope once.
function surfaceMotionEnvelope(x, z) {
  let envelope = 1;
  for (const anchor of anchorPointList) {
    envelope *= smoothTerrainBlend(clamp01(
      (Math.hypot(x - anchor.x, z - anchor.z) - 0.8) / 1.6));
  }
  return envelope;
}

function sampleSurfaceMotion(x, z, atmosphere, cachedEnvelope) {
  const motion = atmosphere?.motion;
  if (!motion || reducedMotion.matches ||
      !(motion.swell || motion.snake || motion.ripple || motion.quake)) return 0;
  const envelope = cachedEnvelope ?? surfaceMotionEnvelope(x, z);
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

// Staggered rectangular mesas: center, half-widths, and height multiplier.
// Keep the layout outside the sampler; rendering and marble contact share it.
const terraceMesas = [
  [-7, -4, 5.6, 3.8, 0.8],
  [3, 5, 4.8, 5.6, 1],
  [9, -7, 3.7, 4.8, 0.85],
  [-8, 9, 4.9, 3.6, 0.7],
];

// Hexagonal columns with pointed crowns. Cache orientations outside the hot
// sampler so the mesh and marble contact use the same rigid crystal field.
const crystalSpires = [
  [0, 0, 3.2, 7.4, 0.3], [-6, -4, 3.1, 5.5, -0.2], [6, -3, 2.5, 6.7, 0.7],
  [-8, 7, 3.2, 8, 0.2], [5, 9, 3.1, 6.9, -0.4], [-12, -10, 3.5, 7.4, 0.5],
  [11, -9, 3.8, 9, -0.1], [13, 6, 3.3, 8, 0.6], [-13, 14, 3.6, 8.6, -0.3],
  [0, -14, 2.9, 6.3, 0.4], [2, 17, 3.8, 8.8, 0.1], [16, 16, 4, 9.4, -0.5],
].map(([x, z, radius, height, angle]) => [x, z, radius, height, Math.cos(angle), Math.sin(angle)]);
const crystalHexSlope = Math.sqrt(3) / 2;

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
    let terraces = -1.6;
    for (const [cx, cz, halfX, halfZ, scale] of terraceMesas) {
      const edge = Math.max(Math.abs(x - cx) - halfX, Math.abs(z - cz) - halfZ);
      // Smooth risers connect three level shelves without discontinuous contact.
      const lower = smoothTerrainBlend(clamp01((0.55 - edge) / 1.1));
      const middle = smoothTerrainBlend(clamp01((-0.85 - edge) / 1.1));
      const upper = smoothTerrainBlend(clamp01((-2.25 - edge) / 1.1));
      terraces = Math.max(terraces, -1.6 + scale * (1.7 * lower + 1.3 * middle + 1.2 * upper));
    }
    height += relief.terraces * terraces;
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
    let crystal = 0;
    for (const [cx, cz, radius, peak, cosine, sine] of crystalSpires) {
      const dx = x - cx, dz = z - cz;
      const u = dx * cosine - dz * sine, v = dx * sine + dz * cosine;
      const hex = Math.max(Math.abs(v), Math.abs(u) * crystalHexSlope + Math.abs(v) * 0.5);
      const wall = clamp01((radius - hex) / 0.65);
      const crown = Math.max(0, 1 - hex / radius);
      crystal = Math.max(crystal, peak * wall * (0.45 + 0.55 * crown));
    }
    height += relief.crystals * (crystal - 1.8);
  }
  return height;
}


function staticEnergyField(
  x,
  z,
  { modeAware = false, includePeaks = false, baseHeight = NaN, centralMultiplier = NaN, atmosphere = null, sceneAware = true } = {}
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
  const channelAmps = atmosphere || getAtmosphereVisual() || routeMesh;
  const channels = routeFieldChannels(x, z, 0, channelAmps);
  h = h * (channelAmps.baseRelief ?? 1) + sampleAtmosphereRelief(x, z, channelAmps.relief);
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
  return h;
}

function energyField(x,z,options = {}) {
  const atmosphere=options.atmosphere || getAtmosphereVisual() || getRouteVisual().mesh;
  const h=(Number.isFinite(options.cachedStaticHeight) ? options.cachedStaticHeight : staticEnergyField(x,z,options)) + sampleSurfaceMotion(x,z,atmosphere,options.motionEnvelope);
  const ripple=sampleClickRipples(x,z);
  return options.sceneAware === false ? h+ripple : sceneTerrainHeight(x,z,h+ripple,ripple);
}



function fieldHeightStatic(x, z, atmosphere = null) {
  return energyField(x, z, { modeAware: true, includePeaks: hasActivePeaks(), atmosphere });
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
  const camera = state.wormhole?.camera;
  const elevation = camera?.elevation ?? clamp(Math.atan2(slopeScale, worldProjection.yScale) + pitch + 0.18, 0.28, 1.15);
  return { cos: Math.cos(rotation), sin: Math.sin(rotation), ce: Math.cos(elevation), se: Math.sin(elevation),
    unit: worldProjection.xScale * cameraScale, distance: camera?.distance ?? 48, near: 1, far: 160,
    target: camera?.target ?? { x: 0, z: 0, h: 0 }, roll: state.cameraRoll };
}

function projectScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale, basis) {
  const p = basis || projectionBasis(rotation, pitch, cameraScale, slopeScale);
  x -= p.target.x; z -= p.target.z; h -= p.target.h;
  const side = x * p.cos - z * p.sin;
  const groundDepth = x * p.sin + z * p.cos;
  const viewDepth = Math.max(p.near, p.distance + groundDepth * p.ce - h * p.se);
  const scale = 48 / viewDepth;
  const sx = side * p.unit * scale, sy = -(h * p.ce + groundDepth * p.se) * p.unit * scale;
  const cr = Math.cos(p.roll), sr = Math.sin(p.roll);
  return { x: sx * cr - sy * sr, y: sx * sr + sy * cr,
    scale, depth: p.far / (p.far - p.near) - p.far * p.near / ((p.far - p.near) * viewDepth) };
}

function projectMarbleScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale, radiusOverride) {
  const slope = energyGradient(x, z, dynamics.normalSampleEps);
  const normalLength = Math.hypot(slope.x, 1, slope.z);
  const lift = dynamics.radius / normalLength;
  const worldCenter = [x - slope.x * lift, h + lift, z - slope.z * lift];
  const center = projectScreenTerms(worldCenter[0], worldCenter[2], worldCenter[1],
    rotation, pitch, cameraScale, slopeScale);
  return { xTerm: center.x, yTerm: center.y, worldCenter,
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
  state.transitionLaunch = null;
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
  state.transitionLaunch = null;
  endRotation();
  const openings = Object.values(anchors);
  const exit = openings[(openings.findIndex(item => item.id === anchor.id) + 1) % openings.length];
  state.wormhole = {
    startedAt: performance.now(), durationMs: 1500, progress: 0,
    exit: { ...exit.point, id: exit.id }, roll: state.cameraRoll,
    elevation: Math.asin(projectionBasis(state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale).se),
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
  // Emerge through the next opening; preserve the new camera orientation.
  state.x = wormhole.exit.x; state.z = wormhole.exit.z;
  navigationCaptureBlocked.add(wormhole.exit.id);
  state.vx = 0; state.vz = 0;
  state.kickRemaining = 0;
  state.marbleTrail = [];
  state.resetDrop = reducedMotion.matches ? null : {
    height: fieldHeightStatic(state.x, state.z) + 0.45, velocity: 0, bounces: 0,
  };
}

function finishWormhole() {
  const wormhole = state.wormhole;
  if (!wormhole) return;
  releaseWormholeMarble(wormhole);
  state.rotation = wormhole.rotation;
  state.pitch = wormhole.pitch;
  state.cameraRoll = (wormhole.roll + Math.PI) % (Math.PI * 2);
  Object.assign(worldProjection, wormhole.projection);
  state.wormhole = null;
  state.phase = 'field';
  // The exit mouth is already blocked until the marble leaves it. Other
  // holes remain available immediately, including while the board is inverted.
  state.wormholeReadyAt = performance.now();
  launchMarbleForTransition();
}

function updateWormhole(nowMs) {
  const wormhole = state.wormhole;
  if (!wormhole) return;
  const t = clamp01((nowMs - wormhole.startedAt) / wormhole.durationMs);
  wormhole.progress = t;
  if (t >= 0.5) releaseWormholeMarble(wormhole);
  if (t >= 1 || reducedMotion.matches) { finishWormhole(); return; }
  // Approach first, then look down and descend. Reverse the camera travel
  // through the exit while keeping the half-turn earned at the throat.
  const envelope = Math.sin(Math.PI * t) ** 2;
  // Accelerate into the mouth, stretch the throat, then accelerate back out.
  // The clock remains monotone and keeps the release at the exact midpoint.
  const warpedTime = t + 0.12 * Math.sin(Math.PI * 2 * t) * envelope;
  const travel = warpedTime < 0.5 ? warpedTime * 2 : (1 - warpedTime) * 2;
  const approach = smoothTerrainBlend(clamp01(travel / 0.55));
  const lookDown = smoothTerrainBlend(clamp01((travel - 0.25) / 0.55));
  const plunge = smoothTerrainBlend(clamp01((travel - 0.55) / 0.45));
  const opening = t < 0.5 ? wormhole.anchor : wormhole.exit;
  wormhole.camera = {
    target: { x: opening.x * approach, z: opening.z * approach,
      h: fieldHeightStatic(opening.x, opening.z) * approach },
    elevation: lerp(wormhole.elevation, Math.PI / 2, lookDown),
    distance: lerp(lerp(48, 24, approach), 1.5, plunge),
  };
  state.cameraRoll = wormhole.roll + Math.PI * smoothTerrainBlend(clamp01((t - 0.38) / 0.24)) +
    0.75 * Math.sin(Math.PI * 2 * t) * envelope;
  worldProjection.xOffset = lerp(wormhole.projection.xOffset, 0, approach);
  worldProjection.yOffset = lerp(wormhole.projection.yOffset, 0.5, approach);
  const target = toScreen(opening.x, opening.z, fieldHeightStatic(opening.x, opening.z));
  wormhole.visual = {
    x: target.x, y: target.y,
    scale: 1 - plunge,
    turn: state.cameraRoll,
    envelope, warpedTime,
  };
}


function stepResetDrop(dt) {
  const drop = state.resetDrop;
  if (!drop) return;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  drop.height += drop.velocity * dt - 0.5 * dynamics.gravity * dt * dt;
  drop.velocity -= dynamics.gravity * dt;
  const surface = fieldHeightStatic(state.x, state.z);
  if (drop.height > surface && !reducedMotion.matches) return;
  drop.height = surface;
  const slope = energyGradient(state.x, state.z);
  const normalSpeed = drop.velocity - slope.x * state.vx - slope.z * state.vz;
  const normalSquared = 1 + slope.x * slope.x + slope.z * slope.z;
  // A rising surface can catch the launch from below. Keep the outward
  // velocity instead of cancelling flight while the marble is still rising.
  if (!reducedMotion.matches && normalSpeed >= 0) return;
  if (!reducedMotion.matches && drop.bounces === 0 && normalSpeed < -0.5) {
    const impulse = 1.24 * normalSpeed / normalSquared;
    state.vx += slope.x * impulse;
    state.vz += slope.z * impulse;
    drop.velocity -= impulse;
    drop.bounces += 1;
    addSurfaceRipple(state.x, state.z);
  } else {
    // Keep the tangential landing velocity when rolling resumes.
    state.vx += slope.x * normalSpeed / normalSquared;
    state.vz += slope.z * normalSpeed / normalSquared;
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
    if (opening && !window.D4DAScenes) {
      navigationCaptureBlocked.add(opening.id);
      window.dispatchEvent(new CustomEvent('d4da:basinlanding', {
        detail: { routeId: opening.id },
      }));
      startWormhole(opening);
    }
  }
}

// Click morphs reuse the terrain transition easing and the existing frame clock.
// Weighted snapshots retain the exact displayed surface when a click retargets it.
let sceneTerrainMorph = null;
function sceneTerrainHeight(x,z,base,ripple) {
  const controller=window.D4DAScenes;
  const target=controller?.terrainHeight(x,z,base,ripple) ?? base;
  if(!sceneTerrainMorph || sceneTerrainMorph.revision!==controller?.revision || reducedMotion.matches) return target;
  const from=sceneTerrainMorph.sources.reduce((height,source)=>height+source.weight*source.sample(x,z,base,ripple),0);
  return lerp(from,target,easeInOutCubic(clamp01(sceneTerrainMorph.elapsed/sceneTerrainMorph.duration)));
}

let sceneStartRevision = 0;
let sceneInteractionRevision = 0;
function updateProjectScene(dt) {
  const controller = window.D4DAScenes;
  if (!controller) return;
  if(sceneTerrainMorph) {
    if(reducedMotion.matches || sceneTerrainMorph.revision!==controller.revision) sceneTerrainMorph=null;
    else {
      sceneTerrainMorph.elapsed=Math.min(sceneTerrainMorph.duration,sceneTerrainMorph.elapsed+dt);
      if(sceneTerrainMorph.elapsed>=sceneTerrainMorph.duration) sceneTerrainMorph=null;
    }
  }
  if (sceneStartRevision !== controller.revision && state.wormhole) finishWormhole();
  controller.update(dt, Boolean(state.isRotating || state.wormhole || document.hidden));
  if (controller.complete && !controller.scene.passDone && !state.wormhole) {
    controller.scene.passDone = true;
    if (!reducedMotion.matches) {
      const nearest = Object.values(anchors).reduce((best, anchor) =>
        !best || Math.hypot(anchor.point.x - state.x, anchor.point.z - state.z) <
          Math.hypot(best.point.x - state.x, best.point.z - state.z) ? anchor : best, null);
      startWormhole({ ...nearest, point: { x: state.x, z: state.z } });
    }
  }
  if (controller.scene.automatic && controller.complete && controller.scene.passDone && !state.wormhole &&
      !controller.scene.paused && !state.isRotating && !reducedMotion.matches) {
    controller.step(1);
  }
  if(sceneInteractionRevision!==controller.scene.interactionSerial){
    sceneInteractionRevision=controller.scene.interactionSerial;
    if(controller.scene.interaction&&controller.scene.themeId==='decisions'){
      state.x=controller.scene.variant.start.x;state.z=controller.scene.variant.start.z;
      state.vx=state.vz=0;state.kickRemaining=0;state.resetDrop=null;state.transitionLaunch=null;
    }
  }
  if (sceneStartRevision === controller.revision) return;
  sceneStartRevision = controller.revision;
  const candidates = routeConfig.atmospheres.map((preset, index) => ({preset,index}))
    .filter(row => row.preset.themeId === controller.scene.themeId);
  const chosen = candidates.find(row => row.index === controller.scene.atmosphereIndex) ||
    candidates[Math.floor(controller.sceneRandom() * candidates.length)];
  if (chosen) controller.rememberAtmosphere(chosen.index);
  if (chosen && atmosphereRuntime.toIndex !== chosen.index) setAtmosphere(chosen.index);
  state.transitionLaunch = null;
  state.resetDrop = null;
  if (!["depth", "agents", "dependable", "decisions"].includes(controller.scene.themeId)) return;
  const point = reducedMotion.matches || controller.scene.themeId === "agents" ? controller.goal() : controller.scene.variant.start;
  state.x = point.x; state.z = point.z; state.vx = 0; state.vz = 0;
  state.resetDrop = null; state.transitionLaunch = null; state.marbleTrail = [];
  setMotionMode("descent");
}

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
  return canvasCapabilitySnapshot;
}

function attachCanvasInteractionListeners(targetCanvas) {
  targetCanvas.tabIndex=0;
  targetCanvas.setAttribute('aria-label','Interactive mesh. Arrow keys move the target; Enter applies the scene interaction.');
  targetCanvas.addEventListener('keydown',handleSceneKey);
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
    return;
  }
  if (sceneRendererPreference === preference && sceneRenderer) {
    return;
  }

  const previousPreference = sceneRendererPreference;
  sceneRendererRecoveryAttempts = 0;
  sceneRendererPreference = preference;
  persistRendererPreference(sceneRendererPreference);

  if (!simulatteWorldStarted) {
    return;
  }

  try {
    await rebuildSceneRenderer(sceneRendererPreference);
  } catch (error) {
    sceneRendererPreference = previousPreference;
    persistRendererPreference(sceneRendererPreference);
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
  meshRender.staticHeights = new Float64Array(meshRender.count * meshRender.count);
  meshRender.baseHeights = new Float32Array(meshRender.count * meshRender.count);
  meshRender.centralMultipliers = new Float32Array(meshRender.count * meshRender.count);
  meshRender.horizonFades = new Float32Array(meshRender.count * meshRender.count);
  meshRender.motionEnvelopes = new Float32Array(meshRender.count * meshRender.count);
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
      meshRender.motionEnvelopes[vertexIndex] = surfaceMotionEnvelope(x, z);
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
  const heightKey = JSON.stringify([window.D4DAScenes?.fieldKey, sceneTerrainMorph?.elapsed, motionKey, surfaceRipples, routeVisual.mesh, atmosphere, state.modeWeights, state.anchorSpreads,
    state.peakLevels, state.selectedAnchor, state.arrivalRouteId, drop ? [drop.seed, drop.entered, navigationDropBuildT(drop)] : null]);
  const count = meshRender.count;
  if (meshRender.heightKey !== heightKey) {
    const includePeaks = hasActivePeaks();
    // These terms do not depend on scene time, moving waves or click ripples.
    const staticKey=JSON.stringify([routeVisual.mesh,atmosphere,state.modeWeights,state.anchorSpreads,state.peakLevels,
      drop ? [drop.seed,drop.entered,navigationDropBuildT(drop)] : null,state.phase]);
    if(meshRender.staticKey!==staticKey) {
      for(let i=0;i<count*count;i++) meshRender.staticHeights[i]=staticEnergyField(meshRender.worldPositions[i*2],meshRender.worldPositions[i*2+1],{
        modeAware:true,includePeaks,baseHeight:meshRender.baseHeights[i],centralMultiplier:meshRender.centralMultipliers[i],atmosphere});
      meshRender.staticKey=staticKey;
    }
    for (let i = 0; i < count * count; i += 1) {
      const h = energyField(meshRender.worldPositions[i * 2], meshRender.worldPositions[i * 2 + 1], {
        modeAware: true, includePeaks, cachedStaticHeight: meshRender.staticHeights[i],
        motionEnvelope: meshRender.motionEnvelopes[i], atmosphere });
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
    meshRender.revision = (meshRender.revision || 0) + 1;
  }
  const p = projectionBasis(state.rotation, state.pitch, worldProjection.cameraScale, worldProjection.ySlopeScale);
  const theme = routeVisual.theme;
  const paletteStrength = atmosphere?.paletteStrength || 0;
  // Keep persisted control values while giving the named modes distinct surfaces:
  // Solid 100%, Translucent 35%, Ghost 8%. Interpolate custom API values too.
  const modeAlpha = renderSettings.tileAlpha;
  const surfaceAlpha = modeAlpha >= 0.7 ? lerp(0.35, 1, (modeAlpha - 0.7) / 0.3)
    : modeAlpha >= 0.3 ? lerp(0.08, 0.35, (modeAlpha - 0.3) / 0.4)
    : modeAlpha * 0.08 / 0.3;
  const transparency = clamp01((1 - modeAlpha) / 0.7);
  // GPU renderers project in the vertex shader. Project here only for the
  // Canvas2D fallback, or for glass, whose faces are sorted by depth.
  if (!sceneRenderer?.gpuProjection || clamp01(surfaceAlpha) < 1) {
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
    meshRender.revision = (meshRender.revision || 0) + 1;
  }
  const lineTint = theme.line.map(value => value * lerp(0.18, 0.025, transparency));
  const focus = state.selectedAnchor ? anchorPoints[state.selectedAnchor] : state.hoverAnchor ? anchorPoints[state.hoverAnchor] : null;
  meshRender.glowCenter[0] = focus?.x || 0; meshRender.glowCenter[1] = focus?.z || 0;
  return { clearColor: theme.baseDark.map(value => value * 0.3), mesh: {
    vertexData: meshRender.vertices, vertexRevision: meshRender.revision, heightMin: -9, heightMax: 2,
    projection: { cos: p.cos, sin: p.sin, ce: p.ce, se: p.se, unit: p.unit, distance: p.distance,
      near: p.near, far: p.far, target: p.target, roll: p.roll,
      width: widthCss, height: heightCss, xOffset: worldProjection.xOffset, yOffset: worldProjection.yOffset },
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
  const held = state.paused || Boolean(state.wormhole) || window.D4DAScenes?.scene.paused ||
    (window.D4DAScenes && !window.D4DAScenes.motionReady && state.kickRemaining === 0);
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

function meshPointAtClient(clientX, clientY) {
  if (!meshRender.worldPositions) return;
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
  return hit;
}

const sceneCursor={x:0,z:0,visible:false};
let sceneInputDirty=false;
function applySceneInteraction(point){
  const controller=window.D4DAScenes;
  const current=controller?.captureTerrain();
  const previous=sceneTerrainMorph;
  const blend=previous && previous.revision===controller?.revision ? easeInOutCubic(clamp01(previous.elapsed/previous.duration)) : 1;
  const sources=previous && blend<1 ? previous.sources.map(source=>({...source,weight:source.weight*(1-blend)})) : [];
  if(current && blend>0) sources.push({sample:current,weight:blend});
  const accepted=controller?.interact(point,{marble:{x:state.x,z:state.z},reduced:reducedMotion.matches,routeIndex:point.routeIndex});
  if(accepted) sceneTerrainMorph=reducedMotion.matches ? null : {sources,elapsed:0,duration:atmosphereRuntime.transitionMs/1000,revision:controller.revision};
  else addSurfaceRipple(point.x,point.z);
  sceneInputDirty=true;
  return accepted;
}
function routePointAtClient(clientX,clientY,pointerType){
  const controller=window.D4DAScenes;
  if(controller?.scene.themeId!=='dependable')return null;
  const rect=canvas.getBoundingClientRect();
  const x=(clientX-rect.left)*width()/rect.width,y=(clientY-rect.top)*height()/rect.height;
  let winner=null,distance=pointerType==='touch'?22:14;
  controller.routes().forEach((route,routeIndex)=>{
    let previous=null;
    for(let segment=1;segment<route.length;segment++)for(let i=0;i<=16;i++){
      const a=route[segment-1],b=route[segment],t=i/16;
      const point={x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t)};
      const screen=toScreen(point.x,point.z,fieldHeightStatic(point.x,point.z)+0.04);
      if(previous){
        const dx=screen.x-previous.screen.x,dy=screen.y-previous.screen.y;
        const along=clamp01(((x-previous.screen.x)*dx+(y-previous.screen.y)*dy)/(dx*dx+dy*dy||1));
        const d=Math.hypot(x-previous.screen.x-along*dx,y-previous.screen.y-along*dy);
        if(d<distance){distance=d;winner={x:lerp(previous.point.x,point.x,along),z:lerp(previous.point.z,point.z,along),routeIndex};}
      }
      previous={point,screen};
    }
  });
  return winner;
}
function rippleAtClient(clientX,clientY,pointerType){
  const hit=routePointAtClient(clientX,clientY,pointerType)||meshPointAtClient(clientX,clientY);
  if(hit)applySceneInteraction(hit);
}
function handleSceneKey(event){
  if(state.wormhole)return;
  const direction={ArrowLeft:[-0.5,0],ArrowRight:[0.5,0],ArrowUp:[0,-0.5],ArrowDown:[0,0.5]}[event.key];
  if(direction){
    event.preventDefault();
    if(!sceneCursor.visible){sceneCursor.x=state.x;sceneCursor.z=state.z;}
    sceneCursor.x=clamp(sceneCursor.x+direction[0],-4.5,4.5);sceneCursor.z=clamp(sceneCursor.z+direction[1],-4.5,4.5);
    sceneCursor.visible=true;sceneInputDirty=true;
  }else if(event.key==='Enter'||event.key===' '){
    event.preventDefault();applySceneInteraction(sceneCursor.visible?sceneCursor:{x:state.x+1,z:state.z});
  }else if(event.key==='Escape'){sceneCursor.visible=false;sceneInputDirty=true;canvas.blur();}
}

function handlePointerDown(event) {
  if (event.isPrimary === false || event.button !== 0 || state.wormhole) return;
  clearPointerInteraction();
  sceneCursor.visible=false;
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
      rippleAtClient(event.clientX, event.clientY, event.pointerType);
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
    const points = [[-2,-1],[0,-2],[2,-1],[-1,1],[1,1],[0,2.5]].map(([dx,dz]) => {
      const x=dx+controller.scene.revealCenter.x,z=dz+controller.scene.revealCenter.z;
      const h = energyField(x,z,{modeAware:true,includePeaks:hasActivePeaks(),sceneAware:false}) - 0.5;
      return { x,z,h, visible:fieldHeightStatic(x,z)<h-0.02, screen:toScreen(x,z,h) };
    });
    [[0,1],[1,2],[0,3],[1,4],[2,4],[3,4],[3,5],[4,5]].forEach(([a,b]) => {
      if (!points[a].visible || !points[b].visible) return;
      ctx.beginPath();ctx.moveTo(points[a].screen.x,points[a].screen.y);ctx.lineTo(points[b].screen.x,points[b].screen.y);ctx.stroke();
    });
    points.filter(p=>p.visible).forEach(p=>{ctx.beginPath();ctx.arc(p.screen.x,p.screen.y,5,0,Math.PI*2);ctx.fill();});
  }
  const routeResults=[];
  controller.routes().forEach(points => {
    const samples=[];
    for(let segment=1;segment<points.length;segment++) for(let i=0;i<=16;i++){
      const a=points[segment-1],b=points[segment],t=i/16;
      samples.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t});
    }
    const heights=samples.map(p=>fieldHeightStatic(p.x,p.z));
    const target=controller.goal(),last=points.at(-1);
    const accepted=Math.hypot(last.x-target.x,last.z-target.z)<0.3 && heights.every((h,i)=>!i||h<=heights[i-1]+0.002);
    routeResults.push(accepted);
    const checked=controller.scene.elapsed>=controller.scene.duration-1;
    ctx.globalAlpha=checked&&!accepted?0.5:1;
    ctx.lineWidth=checked&&accepted?3:1.5;
    stroke(samples,!checked||!accepted);
    if(checked){const p=project(points[1]);ctx.font='18px sans-serif';ctx.fillText(accepted?'✓':'×',p.x+7,p.y-7);}
  });
  controller.scene.routeResults=routeResults;
  const channel=controller.channel();
  if(channel.length){ctx.globalAlpha=0.7;ctx.lineWidth=2;stroke(channel,controller.scene.elapsed<controller.scene.duration-1);const goal=project(controller.goal());ctx.beginPath();ctx.arc(goal.x,goal.y,9,0,Math.PI*2);ctx.stroke();}
  const target=sceneCursor.visible?sceneCursor:controller.scene.interaction?.point;
  if(target){const p=project(target);ctx.globalAlpha=1;ctx.lineWidth=2;ctx.setLineDash([]);ctx.beginPath();ctx.arc(p.x,p.y,11,0,Math.PI*2);ctx.moveTo(p.x-16,p.y);ctx.lineTo(p.x+16,p.y);ctx.moveTo(p.x,p.y-16);ctx.lineTo(p.x,p.y+16);ctx.stroke();}
  ctx.restore();
}

const projectLandmarks = { key: '', revision: -1, entries: [] };
function drawProjectLandmarks(nowMs) {
  if (document.body.dataset.route === 'about') return;
  const key = width() + ':' + height();
  const controller = window.D4DAScenes;
  if (projectLandmarks.key !== key || !projectLandmarks.entries[0]?.element.isConnected) {
    projectLandmarks.key = key;
    projectLandmarks.revision = -1;
    const elements = Array.from(document.querySelectorAll('.mesh-project'));
    for (const element of elements) { element.style.removeProperty('left'); element.style.removeProperty('top'); }
    projectLandmarks.entries = elements.map(element => {
      const base = worldNodes[element.dataset.nodeId]?.point;
      const box = element.getBoundingClientRect();
      const center = { x: box.x + box.width/2, y: box.y + box.height/2 };
      const world = base ? { x: base.x * 0.6, z: base.z * 0.6 } : null;
      return { element, base, box, center, from: {...center}, home: {...center}, world, worldFrom: world && {...world}, worldTarget: world && {...world} };
    });
    // Each label may drift toward its terrain anchor within half the gap to its
    // nearest neighbor, whatever arrangement the stylesheet gives the labels.
    for (const entry of projectLandmarks.entries) {
      entry.room = Math.min(...projectLandmarks.entries.filter(other => other !== entry)
        .map(other => Math.hypot(other.home.x - entry.home.x, other.home.y - entry.home.y)), width() * 0.3);
    }
  }
  if (projectLandmarks.revision !== controller?.revision) {
    projectLandmarks.revision = controller?.revision;
    const phase = controller?.scene.variant?.phase || 0;
    projectLandmarks.entries.forEach((entry,index) => {
      entry.from = {...entry.center};
      entry.worldFrom = entry.world && {...entry.world};
      if (!entry.base) return;
      const turn = Math.sin(phase) * 0.15, scale = 0.6 + Math.sin(phase + index) * 0.05;
      entry.worldTarget = { x: (entry.base.x*Math.cos(turn)-entry.base.z*Math.sin(turn))*scale,
        z: (entry.base.x*Math.sin(turn)+entry.base.z*Math.cos(turn))*scale };
    });
  }
  // This is the same progress and cubic easing used by updateAtmosphereVisual.
  // Capturing current centers/world points above makes interrupted transitions continuous.
  const raw = clamp01((nowMs-atmosphereRuntime.transitionStartMs)/atmosphereRuntime.transitionMs);
  const blend = reducedMotion.matches ? 1 : easeInOutCubic(raw);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--fg');
  for (const entry of projectLandmarks.entries) {
    if (!entry.worldFrom || !entry.worldTarget) continue;
    entry.world = { x: lerp(entry.worldFrom.x,entry.worldTarget.x,blend), z: lerp(entry.worldFrom.z,entry.worldTarget.z,blend) };
    const anchor = toScreen(entry.world.x,entry.world.z,fieldHeightStatic(entry.world.x,entry.world.z));
    const travelX = Math.max(0,Math.min(48,(entry.room-entry.box.width-18)/2));
    const travelY = Math.max(0,Math.min(30,(entry.room*0.5-entry.box.height-18)/2));
    const targetX = clamp(entry.home.x+travelX*Math.tanh((anchor.x-entry.home.x)/(width()*0.35)),entry.box.width/2+10,width()-entry.box.width/2-10);
    const targetY = clamp(entry.home.y+travelY*Math.tanh((anchor.y-entry.home.y)/(height()*0.35)),(width()<=800?280:250)+entry.box.height/2,height()-entry.box.height/2-28);
    const held = entry.element === document.activeElement || entry.element.matches(':hover');
    if (!held) entry.center = {x:lerp(entry.from.x,targetX,blend),y:lerp(entry.from.y,targetY,blend)};
    entry.element.style.left = entry.center.x.toFixed(2)+'px';
    entry.element.style.top = (entry.center.y-entry.box.height/2).toFixed(2)+'px';
    if(anchor.x<0||anchor.x>width()||anchor.y<0||anchor.y>height())continue;
    const dx=anchor.x-entry.center.x,dy=anchor.y-entry.center.y;
    const edge=Math.min(entry.box.width/2/Math.max(Math.abs(dx),0.001),entry.box.height/2/Math.max(Math.abs(dy),0.001));
    const activation=Number(entry.element.style.getPropertyValue('--project-activation')) || 0;
    const active=activation>0.5;
    ctx.globalAlpha=0.3+0.6*activation;ctx.lineWidth=1+0.5*activation;ctx.setLineDash(active?[]:[2,5]);
    ctx.beginPath();ctx.moveTo(entry.center.x+dx*edge,entry.center.y+dy*edge);ctx.lineTo(anchor.x,anchor.y);ctx.stroke();ctx.setLineDash([]);
    ctx.beginPath();ctx.arc(anchor.x,anchor.y,active?4:3,0,Math.PI*2);if(active)ctx.fill();else ctx.stroke();
    if(active){ctx.beginPath();ctx.arc(anchor.x,anchor.y,8,0,Math.PI*2);ctx.stroke();}
  }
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
  drawProjectLandmarks(nowMs);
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
  const controller = window.D4DAScenes;
  const suspended = document.hidden || (controller?.scene.paused && !state.isRotating);
  const surfaceFading = surfaceFade.elapsedMs < surfaceFadeMs;
  if (suspended && !sceneInputDirty && !surfaceFading && (!controller || (sceneStartRevision === controller.revision && sceneInteractionRevision === controller.scene.interactionSerial))) {
    routeRuntime.transitionStartMs += rawDt * 1000;
    atmosphereRuntime.transitionStartMs += rawDt * 1000;
    if (state.wormhole) state.wormhole.startedAt += rawDt * 1000;
    requestAnimationFrame(tick);
    return;
  }
  const fps = 1 / Math.max(rawDt, 1e-6);
  fpsStats.displaySmooth = fpsStats.displaySmooth > 0 ? fpsStats.displaySmooth * 0.88 + fps * 0.12 : fps;
  updateRouteVisual(now); updateAtmosphereVisual(now); updateSurfaceFade(rawDt);
  updateProjectScene(dt);
  updateSurfaceMotion(dt);
  updateWormhole(now);
  if (state.phase === 'field' && !state.paused) { updatePeaks(dt); updateModeDynamics(dt); updateAnchorSpreads(dt); }
  advanceMarblePhysics(dt);
  updateAmbientCamera(now, dt);
  render(now);
  sceneInputDirty=false;
  window.D4DARouteShell?.renderScene(dt);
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

    resize();
    initMeshFrameData();
    await initializeSceneRenderer();
    setTileAlphaMode(surfaceModes[loadSurfaceMode()]);
    surfaceModeButtons.forEach(button => button.addEventListener('click', () => setSurfaceMode(button.dataset.surfaceMode)));

    const initialRouteId = routeRuntime.currentId || 'home';
    setRoute(initialRouteId, { instant: true });
    attachCanvasInteractionListeners(canvas);

    motionModeButtons.forEach(button => button.addEventListener('click', () => setMotionMode(button.dataset.motionMode)));
    pauseMotionBtn?.addEventListener('click', toggleMotionPause);
    openDestinationBtn?.addEventListener('click', () => { if (state.navigationDrop) commitNavigationDrop(state.navigationDrop); });
    setMotionMode(state.motionMode);
    resetBtn.addEventListener('click', reset);

    window.addEventListener('resize', handleWindowResize);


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
  // Explicit diagnostics replace accidental classic-script global ownership.
  setSurfaceMode,
  diagnostics: { state, ambientCamera, anchors, setTileAlphaMode, updateMeshFrame,
    pickWorldPoint: meshPointAtClient,
    projectWorldPoint: point => toScreen(point.x,point.z,fieldHeightStatic(point.x,point.z)+0.04),
    startWormhole, updateWormhole, getRoute },
};

})();
