let canvas = document.getElementById('field');
const overlayCanvas = document.getElementById('field-overlay');
let gl = null;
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
  modeAttract: 0.04,
  lines: 128,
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
  idleDelaySec: 0.0,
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

const terrainPerturbationConfig = {
  enabled: true,
  amp: 0.16,
  spaceFreqA: 0.08,
  spaceFreqB: 0.1,
  timeFreqA: 0.12,
  timeFreqB: 0.17,
  boundaryFadeStart: 2.8,
  boundaryFadeWidth: 4.5,
  protectRadius: 2.4,
};

const dynamics = {
  damping: 1.55,
  speedScale: 1.8,
  forceScale: 4.0,
  modeLerp: 6.4,
  jitterMag: 0.58,
  jitterFade: 0.02,
  jitterPush: 0.7,
  maxSpeed: 1.6,
  normalSampleEps: 0.02,
  normalSmoothing: 12,
  renderSmoothing: 18,
};

const energyDynamics = {
  gradientClip: 1.4,
  minTemperature: 0.004,
  idleTemperature: 0.012,
  routeKickTemperature: 0.072,
  focusKickTemperature: 0.13,
  coolingRate: 2.2,
  thermalKick: 0.45,
  tensionFloor: 0.38,
  tensionCeil: 1.35,
  settleGradient: 0.08,
};

const anchorInteraction = {
  selectedDepthGain: 0.8,
};

const defaultStatusText = '';

const state = {
  x: 0,
  z: 0,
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
  jitterTimer: 0,
  jitterDir: { x: 0, z: 0 },
  lastT: 0,
  phase: 'field',
  arrivalRouteId: null,
  portalTarget: null,
  portalSettlePoint: null,
  portalTargetMetrics: null,
  portalFlight: null,
  portalRevealTimeout: null,
  navigationDrop: null,
  marbleRenderX: NaN,
  marbleRenderY: NaN,
  marbleRenderDepth: NaN,
  marbleSlopeX: 0,
  marbleSlopeZ: 0,
  hoverAnchor: null,
  dwellBias: { research: 0, systems: 0, infra: 0 },
  marbleTrail: [],
  pulseRingAnchor: null,
  pulseRingStartMs: 0,
  frameDt: 0.016,
  selectedAnchor: null,
  selectedNodeId: null,
  reasoningTemperature: 0,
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

const portalFlightConfig = {
  duration: 1.2,
  finalPitch: 0.12,
  finalCameraScale: 0.2,
  finalSlopeScale: 58,
  revealDelayMs: 200,
};

const navigationDropConfig = {
  terrainPrecomputeDuration: 0,
  holeRevealDuration: 1.0,
  preDropHoldDuration: 0,
  rollDuration: 2.0,
  cameraDuration: 1.0,
  releaseDistanceMin: 5.15,
  releaseDistanceMax: 6.1,
  releaseLateralMax: 1.6,
  initialLift: 0.72,
  selectedHoleAmp: 0.95,
  idleHoleAmp: 0.3,
  holeSpread: 1.34,
  releaseHillAmp: 0.92,
  releaseHillSpread: 1.18,
  catchRadius: 0.28,
  catchDelay: 1.72,
  sinkDuration: 0.34,
  screenSinkPx: 18,
};

let terrainPerturbationTimeSec = performance.now() * 0.001;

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
const routeRuntime = {
  currentId:
    (window.D4DARouteShell && typeof window.D4DARouteShell.getCurrentRouteId === 'function'
      ? window.D4DARouteShell.getCurrentRouteId()
      : routeConfig.getRouteIdFromPath(window.location.pathname)) || 'home',
  fromId:
    (window.D4DARouteShell && typeof window.D4DARouteShell.getCurrentRouteId === 'function'
      ? window.D4DARouteShell.getCurrentRouteId()
      : routeConfig.getRouteIdFromPath(window.location.pathname)) || 'home',
  transitionStartMs: performance.now(),
  transitionMs: 320,
  visual: null,
};

const atmosphereRuntime = {
  fromIndex: 0,
  toIndex: 0,
  transitionStartMs: performance.now(),
  transitionMs: 320,
  visual: null,
};

const initialAlphaModeBtn =
  alphaModeButtons.find((btn) => btn.getAttribute('aria-pressed') === 'true') || alphaModeButtons[0];
const initialTileAlpha = initialAlphaModeBtn
  ? Number(initialAlphaModeBtn.dataset.alphaMode || '1.0')
  : 1.0;

const renderSettings = {
  tileAlpha: clamp(Number.isFinite(initialTileAlpha) ? initialTileAlpha : 1.0, 0, 1),
  lineAlpha: 0.6,
};

const meshShader = { program: null, loc: {} };
const marbleShader = { program: null, loc: {} };
const marbleShadowShader = { program: null, loc: {}, buffer: null, data: null };
const meshRender = {
  count: 0,
  min: 0,
  step: 0,
  heightMin: 0,
  heightMax: 1,
  vertices: null,
  heights: null,
  vertexBuffer: null,
  triIndexBuffer: null,
  lineIndexBuffer: null,
  triIndexCount: 0,
  lineIndexCount: 0,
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

function randomNormal() {
  let u = 0;
  let v = 0;
  while (u <= Number.EPSILON) u = Math.random();
  while (v <= Number.EPSILON) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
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

function clipForce(force, maxNorm) {
  const norm = Math.hypot(force.fx, force.fz);
  if (norm < 1e-6 || norm <= maxNorm) {
    return { fx: force.fx, fz: force.fz, norm };
  }
  const scale = maxNorm / norm;
  return {
    fx: force.fx * scale,
    fz: force.fz * scale,
    norm: maxNorm,
  };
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

function getRouteNodeTension() {
  const routeVisual = getRouteVisual();
  const raw = routeVisual?.mesh?.nodeTension;
  return clamp(
    Number.isFinite(raw) ? raw : 0.56,
    energyDynamics.tensionFloor,
    energyDynamics.tensionCeil
  );
}

function baseReasoningTemperature() {
  return clamp(
    energyDynamics.idleTemperature / getRouteNodeTension(),
    energyDynamics.minTemperature,
    energyDynamics.focusKickTemperature
  );
}

function updateReasoningTemperature(dt) {
  const target = state.phase === 'portal' || state.phase === 'drop' ? 0 : baseReasoningTemperature();
  const blend = Math.min(1, dt * energyDynamics.coolingRate);
  state.reasoningTemperature += (target - state.reasoningTemperature) * blend;
  return state.reasoningTemperature;
}

function primeReasoningSearch(kind = 'route') {
  const sourceKick =
    kind === 'focus' ? energyDynamics.focusKickTemperature : energyDynamics.routeKickTemperature;
  const kick = clamp(
    sourceKick / Math.sqrt(getRouteNodeTension()),
    energyDynamics.minTemperature,
    energyDynamics.focusKickTemperature
  );
  state.reasoningTemperature = Math.max(state.reasoningTemperature, kick);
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
  const nextRoute = getRoute(routeId);
  const currentVisual = getRouteVisual();
  const currentResolvedRoute = currentVisual ? currentVisual.toRoute || currentVisual.route : getCurrentRoute();
  const wasPortal = state.phase === 'portal';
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
  cancelPortalReveal();
  state.phase = 'field';
  state.arrivalRouteId = null;
  state.portalTarget = null;
  state.portalSettlePoint = null;
  state.portalTargetMetrics = null;
  state.portalFlight = null;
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
  primeReasoningSearch(preserveNodeId ? 'focus' : 'route');

  // Reset marble to center so it can roll fresh toward the new well
  state.x = 0;
  state.z = 0;
  state.vx = 0;
  state.vz = 0;
  state.marbleTrail = [];
  state.marbleRenderX = NaN;

  // Snap or lerp camera to target route
  if (options.instant || wasPortal) {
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
  const from = getAtmospherePreset(atmosphereRuntime.fromIndex);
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
  // Blend palette arrays: interpolate per-entry, pad shorter with black
  var fromPal = from.palette || [];
  var toPal = to.palette || [];
  var blendLen = Math.max(fromPal.length, toPal.length);
  var blendedPalette = [];
  for (var pi = 0; pi < blendLen; pi++) {
    var fc = pi < fromPal.length ? fromPal[pi] : [0, 0, 0];
    var tc = pi < toPal.length ? toPal[pi] : [0, 0, 0];
    blendedPalette.push(mixArray(fc, tc, eased));
  }
  atmosphereRuntime.visual = {
    tagline: to.tagline,
    tint: mixArray(from.tint, to.tint, eased),
    tintStrength: lerp(from.tintStrength, to.tintStrength, eased),
    palette: blendedPalette,
    paletteStrength: lerp(from.paletteStrength || 0, to.paletteStrength || 0, eased),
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

function setAtmosphere(index) {
  atmosphereRuntime.fromIndex = atmosphereRuntime.toIndex;
  atmosphereRuntime.toIndex = index;
  atmosphereRuntime.transitionStartMs = performance.now();
  updateAtmosphereVisual(atmosphereRuntime.transitionStartMs);
}

function routeFieldChannels(x, z, timeSec) {
  const routeVisual = getRouteVisual();
  const atmo = getAtmosphereVisual();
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

function createShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'shader compile failed');
  }
  return shader;
}

function createProgram(vs, fs) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, createShader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
  }
  return program;
}

function resize() {
  // Bound both canvas buffers on touch devices while preserving CSS coordinates.
  const pixelRatioLimit = window.matchMedia('(pointer: coarse)').matches ? 2 : Infinity;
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

function updateIdleCinematic(nowSec, dt) {
  if (!idleCinematicConfig.enabled) return;

  const canRun = state.phase === 'field' && !state.portalFlight && !state.isRotating;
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

function getDestinationModeKeys() {
  return Object.keys(state.modeWeights).filter((key) => (state.modeWeights[key] || 0) > 1e-6);
}

function hasActivePeaks() {
  return Object.values(state.peakLevels).some((value) => value > 0.01);
}

function getModeControlForce() {
  if (state.mode === 'neutral') return { fx: 0, fz: 0 };
  const active = getDestinationModeKeys();
  if (!active.length) return { fx: 0, fz: 0 };

  let fx = 0;
  let fz = 0;
  for (const key of active) {
    const anchor = anchors[key];
    if (!anchor) continue;
    const level = state.modeWeights[key] || 0;
    if (!level) continue;
    const sign = level < 0 ? -1 : 1;
    const dx = anchor.point.x - state.x;
    const dz = anchor.point.z - state.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) continue;
    const weight = (Math.abs(level) / (0.35 + dist)) * sign;
    fx += (dx / dist) * weight;
    fz += (dz / dist) * weight;
  }

  const mag = Math.hypot(fx, fz);
  if (mag < 1e-6) return { fx: 0, fz: 0 };
  return { fx: (fx / mag) * mesh.modeAttract, fz: (fz / mag) * mesh.modeAttract };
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

function cancelPortalReveal() {
  if (state.portalRevealTimeout) {
    clearTimeout(state.portalRevealTimeout);
    state.portalRevealTimeout = null;
  }
}

function clearNavigationDropState() {
  state.navigationDrop = null;
  if (state.phase === 'drop') {
    state.phase = 'field';
  }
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
  state.rotation = homeRoute.mesh.rotation;
  state.pitch = homeRoute.mesh.pitch;
  state.orbitRotationOffset = 0;
  state.orbitPitchOffset = 0;
  state.mode = 'neutral';
  state.modeWeights = {};
  state.jitterTimer = 0;
  state.arrivalRouteId = null;
  state.phase = 'field';
  state.portalTarget = null;
  state.portalSettlePoint = null;
  state.portalTargetMetrics = null;
  state.portalFlight = null;
  clearNavigationDropState();
  state.marbleRenderX = NaN;
  state.marbleRenderY = NaN;
  state.marbleRenderDepth = NaN;
  state.marbleSlopeX = 0;
  state.marbleSlopeZ = 0;
  state.hoverAnchor = null;
  state.selectedAnchor = null;
  state.selectedNodeId = null;
  state.reasoningTemperature = 0;
  state.marbleTrail = [];
  state.pulseRingAnchor = null;
  state.pulseRingStartMs = 0;
  state.lastT = performance.now();
  state.peakLevels = Object.fromEntries(antiPatternKeys.map((name) => [name, 0]));
  state.peakTargets = Object.fromEntries(antiPatternKeys.map((name) => [name, 0]));
  state.anchorSpreadTargets = Object.fromEntries(Object.keys(anchors).map((name) => [name, 1]));
  state.anchorSpreads = Object.fromEntries(Object.keys(anchors).map((name) => [name, 1]));
  state.modeVisualLevels = Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline]));
  state.modeLevels = Object.fromEntries(Object.keys(modes).map((name) => [name, modeBaseline]));

  cancelPortalReveal();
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

function showDetailEntry(entry) {
  if (!entry) return;
  detailTitleEl.textContent = entry.label;
  detailCopyEl.textContent = entry.deck || entry.copy || '';
  renderDetailDestinations(entry);
  detailEl.hidden = false;
  requestAnimationFrame(function() {
    detailEl.classList.add('visible');
  });
  syncArrivalDetailPosition();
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
  markUserInteraction();
  const angle = Math.random() * Math.PI * 2;
  const mag = dynamics.jitterMag * (0.7 + Math.random() * 0.3);
  state.vx += Math.cos(angle) * mag;
  state.vz += Math.sin(angle) * mag;
  state.jitterTimer = 1;
  state.jitterDir = { x: Math.cos(angle), z: Math.sin(angle) };
  primeReasoningSearch('focus');
  setStatusText(
    state.mode === 'neutral'
      ? 'Jitter fired. The marble receives a random perturbation.'
      : `Jitter fired during ${state.mode.toUpperCase()}.`
  );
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
  const anchor = routeId ? anchorPoints[routeId] : null;
  if (!anchor) return { x: 0, z: 0 };
  return {
    x: anchor.x * 0.72,
    z: anchor.z * 0.72,
  };
}

function buildNavigationDropTerrain(routeId, nodeId, href, target) {
  const seed = hashString32(`${routeId || ''}:${nodeId || ''}:${href || ''}`);
  const random = seededRandom(seed);
  const holes = routeIds.map((id) => {
    const point = navigationDropAnchorPoint(id);
    const selected = id === routeId;
    return {
      id,
      x: point.x,
      z: point.z,
      selected,
      spread: navigationDropConfig.holeSpread * (selected ? 1.08 : 0.9),
      amp: selected ? navigationDropConfig.selectedHoleAmp : navigationDropConfig.idleHoleAmp,
    };
  });
  const radial = Math.hypot(target.x, target.z) > 1e-4
    ? normalizeVector(target.x, target.z)
    : { x: 0, z: -1 };
  const tangent = { x: -radial.z, z: radial.x };
  const releaseDistance = lerp(
    navigationDropConfig.releaseDistanceMin,
    navigationDropConfig.releaseDistanceMax,
    random()
  );
  const releaseLateral = (random() * 2 - 1) * navigationDropConfig.releaseLateralMax;
  const release = {
    x: target.x - radial.x * releaseDistance + tangent.x * releaseLateral,
    z: target.z - radial.z * releaseDistance + tangent.z * releaseLateral,
  };
  const releaseRadial = Math.hypot(release.x, release.z);
  const maxReleaseRadial = mesh.horizonHalfRange * 0.36;
  if (releaseRadial > maxReleaseRadial) {
    const pull = maxReleaseRadial / releaseRadial;
    release.x *= pull;
    release.z *= pull;
  }

  const pathWells = [];
  const pathCurve = (random() * 2 - 1) * 1.12;
  for (let index = 1; index <= 5; index += 1) {
    const t = index / 6;
    const side = Math.sin(t * Math.PI) * pathCurve * (0.78 + random() * 0.42);
    pathWells.push({
      x: lerp(release.x, target.x, t) + tangent.x * side,
      z: lerp(release.z, target.z, t) + tangent.z * side,
      spread: 0.82 + random() * 0.46,
      amp: 0.32 + random() * 0.28,
    });
  }

  const mountains = [];
  for (let index = 0; index < 8; index += 1) {
    const t = 0.12 + random() * 0.76;
    const sideSign = random() < 0.5 ? -1 : 1;
    const side = sideSign * (0.86 + random() * 1.46);
    const alongJitter = (random() * 2 - 1) * 0.26;
    mountains.push({
      x: lerp(release.x, target.x, clamp01(t + alongJitter)) + tangent.x * side,
      z: lerp(release.z, target.z, clamp01(t + alongJitter)) + tangent.z * side,
      spread: 0.54 + random() * 0.62,
      amp: 0.24 + random() * 0.58,
    });
  }

  return { seed, release, holes, pathWells, mountains };
}

function navigationDropRevealElapsed(drop) {
  if (!drop) return 0;
  return Math.max(0, drop.elapsed - navigationDropConfig.terrainPrecomputeDuration);
}

function navigationDropBuildT(drop) {
  if (!drop) return 0;
  return easeInOutCubic(
    clamp01(navigationDropRevealElapsed(drop) / Math.max(navigationDropConfig.holeRevealDuration, 0.001))
  );
}

function navigationDropReleaseDelay() {
  return (
    navigationDropConfig.terrainPrecomputeDuration +
    navigationDropConfig.holeRevealDuration +
    navigationDropConfig.preDropHoldDuration
  );
}

function navigationDropMotionElapsed(drop) {
  return Math.max(0, drop.elapsed - navigationDropReleaseDelay());
}

function navigationDropMotionRaw(drop) {
  return clamp01(navigationDropMotionElapsed(drop) / Math.max(navigationDropConfig.rollDuration, 0.001));
}

function navigationDropCameraDelay() {
  return navigationDropReleaseDelay() + navigationDropConfig.rollDuration;
}

function navigationDropCameraElapsed(drop) {
  if (!drop) return 0;
  return Math.max(0, drop.elapsed - navigationDropCameraDelay());
}

function navigationDropCameraRaw(drop) {
  return clamp01(navigationDropCameraElapsed(drop) / Math.max(navigationDropConfig.cameraDuration, 0.001));
}

function navigationDropGuidePoint(drop, raw) {
  if (!drop) return null;
  const points = [
    { x: drop.releaseX, z: drop.releaseZ },
    ...(drop.pathWells || []).map((well) => ({ x: well.x, z: well.z })),
    { x: drop.targetX, z: drop.targetZ },
  ];
  if (points.length < 2) return { x: drop.targetX, z: drop.targetZ };
  const scaled = clamp01(raw) * (points.length - 1);
  const index = Math.min(points.length - 2, Math.floor(scaled));
  const local = easeInOutCubic(scaled - index);
  const from = points[index];
  const to = points[index + 1];
  return {
    x: lerp(from.x, to.x, local),
    z: lerp(from.z, to.z, local),
  };
}

function navigationDropTerrainDelta(x, z, drop) {
  if (!drop) return 0;
  const morph = navigationDropBuildT(drop);
  if (morph <= 0.0001) return 0;

  let total = 0;
  for (const hole of drop.holes || []) {
    total -= hole.amp * gaussian(hole.x, hole.z, x, z, hole.spread);
  }

  total +=
    navigationDropConfig.releaseHillAmp *
    gaussian(drop.releaseX, drop.releaseZ, x, z, navigationDropConfig.releaseHillSpread);

  for (const well of drop.pathWells || []) {
    total -= well.amp * gaussian(well.x, well.z, x, z, well.spread);
  }

  for (const mountain of drop.mountains || []) {
    total += mountain.amp * gaussian(mountain.x, mountain.z, x, z, mountain.spread);
  }

  return total * morph;
}

function terrainPerturbationDelta(x, z) {
  if (!terrainPerturbationConfig.enabled) return 0;
  const radial = Math.hypot(x, z);
  const edge01 = clamp01(
    (radial - terrainPerturbationConfig.boundaryFadeStart) /
      terrainPerturbationConfig.boundaryFadeWidth
  );
  const edgeMask = edge01 * edge01 * (3 - 2 * edge01);
  const centerGuard = clamp01(1 - radial / terrainPerturbationConfig.protectRadius);
  let anchorGuard = 0;
  for (const point of Object.values(anchorPoints)) {
    const dist = Math.hypot(x - point.x, z - point.z);
    anchorGuard = Math.max(anchorGuard, clamp01(1 - dist / terrainPerturbationConfig.protectRadius));
  }
  const mask = edgeMask * (1 - Math.max(centerGuard, anchorGuard));
  if (mask <= 0.0001) return 0;

  const t = terrainPerturbationTimeSec;
  const tau = Math.PI * 2;
  const waveA = Math.sin(
    tau *
      (x * terrainPerturbationConfig.spaceFreqA +
        z * terrainPerturbationConfig.spaceFreqB +
        t * terrainPerturbationConfig.timeFreqA)
  );
  const waveB = Math.cos(
    tau *
      (x * terrainPerturbationConfig.spaceFreqB -
        z * terrainPerturbationConfig.spaceFreqA -
        t * terrainPerturbationConfig.timeFreqB)
  );
  return terrainPerturbationConfig.amp * mask * (0.72 * waveA + 0.28 * waveB);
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
  h += terrainPerturbationDelta(x, z);
  if (state.phase === 'drop' && state.navigationDrop) {
    h += navigationDropTerrainDelta(x, z, state.navigationDrop);
  }

  const channels = routeFieldChannels(x, z, terrainPerturbationTimeSec);
  const channelAmps = getAtmosphereVisual() || routeMesh;
  h +=
    channelAmps.rails * channels.rails +
    channelAmps.replication * channels.replication +
    channelAmps.strata * channels.strata +
    channelAmps.shafts * channels.shafts +
    channelAmps.pulse * channels.world;

  for (const [key, value] of Object.entries(anchors)) {
    const selectedForEnergy = state.phase !== 'drop' &&
      (state.selectedAnchor === key || state.arrivalRouteId === key);
    const modeBoost = modeAware ? (state.modeWeights[key] || 0) * mesh.baseModeBoost : 0;
    let depthScale = 1 + modeBoost * mesh.modeDepthGain;
    if (modeBoost < -2) {
      const peakLerp = Math.min(1, (-modeBoost - 2) / 2);
      depthScale = -1.15 * peakLerp;
    } else {
      depthScale = Math.max(0, depthScale);
    }
    const interactionBoost =
      (selectedForEnergy ? anchorInteraction.selectedDepthGain : 0) +
      (routeMesh.anchorBias[key] || 0) +
      (routeMesh.focusAnchor === key ? 0.08 : 0) +
      (state.dwellBias[key] || 0);
    const totalDepth =
      value.depth * depthScale * (1 + interactionBoost) * mesh.anchorScale * resolvedCentralMultiplier;
    const selectedSpreadMul = selectedForEnergy ? 2.0 : 1.0;
    const spread = value.spread * (state.anchorSpreads[key] || 1) * selectedSpreadMul;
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
  return h;
}

function fieldLandscapeCore(x, z, options) {
  return energyField(x, z, options);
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

function staticHeightGradient(x, z, overrideEps) {
  return energyGradient(x, z, overrideEps);
}

function horizonFade(x, z) {
  const dist = Math.hypot(x, z);
  const inner = Math.max(0, mesh.horizonHalfRange - mesh.horizonFade);
  if (dist <= inner) return 1;
  if (dist >= mesh.horizonHalfRange) return 0;
  return 1 - (dist - inner) / mesh.horizonFade;
}

function fieldGradient(x, z) {
  const slope = energyGradient(x, z);
  let fx = -slope.x;
  let fz = -slope.z;

  const modeForce = getModeControlForce();
  fx += modeForce.fx;
  fz += modeForce.fz;

  if (state.jitterTimer > 0) {
    const fade = state.jitterTimer;
    fx += state.jitterDir.x * fade * dynamics.jitterPush;
    fz += state.jitterDir.z * fade * dynamics.jitterPush;
    state.jitterTimer = Math.max(0, state.jitterTimer - dynamics.jitterFade);
  }
  return { fx, fz };
}

function projectScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale) {
  const cx = x * Math.cos(rotation) - z * Math.sin(rotation);
  const cy = x * Math.sin(rotation) + z * Math.cos(rotation);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cyTilted = cy * cp - h * sp;
  const hTilted = h * cp + cy * sp;

  const perspective = 1 / Math.max(1 + 0.06 * cyTilted + 0.05, 0.28);
  const xTerm = cx * worldProjection.xScale * cameraScale * perspective;
  const yTerm =
    -hTilted * worldProjection.yScale * cameraScale +
    (-cyTilted * slopeScale * cameraScale) * perspective;
  const depth = 0.5 + cyTilted * 0.012;
  return { x: xTerm, y: yTerm, scale: perspective, depth };
}

function projectMarbleScreenTerms(
  x,
  z,
  h,
  rotation,
  pitch,
  cameraScale,
  slopeScale,
  radiusOverride
) {
  const contactTerms = projectScreenTerms(x, z, h, rotation, pitch, cameraScale, slopeScale);
  const cameraScaleRatio = Math.max(0.12, cameraScale / baseWorldProjection.cameraScale);

  let radius = 6.7 * contactTerms.scale * cameraScaleRatio * 3;
  if (Number.isFinite(radiusOverride)) {
    radius = radiusOverride;
  }

  const liftProbe = 0.25;
  const liftedTerms = projectScreenTerms(
    x,
    z,
    h + liftProbe,
    rotation,
    pitch,
    cameraScale,
    slopeScale
  );
  const liftDx = liftedTerms.x - contactTerms.x;
  const liftDy = liftedTerms.y - contactTerms.y;
  const liftLen = Math.hypot(liftDx, liftDy);
  const radiusCss = radius / Math.max(dpr, 1e-6);
  const liftScale = liftLen > 1e-6 ? radiusCss / liftLen : 0;

  return {
    xTerm: contactTerms.x + liftDx * liftScale,
    yTerm: contactTerms.y + liftDy * liftScale,
    radius,
    depth: clamp(liftedTerms.depth - 0.0011, 0.0, 0.995),
  };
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
  if (state.phase === 'portal' || state.phase === 'drop' || state.isRotating) return;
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

function easeInCubic(t) {
  return t * t * t;
}

function getNavigationDropSample(drop) {
  if (!drop) return null;
  if (drop.elapsed < navigationDropReleaseDelay()) return null;
  const raw = navigationDropMotionRaw(drop);
  const cameraRaw = navigationDropCameraRaw(drop);
  const liftT = easeOutCubic(clamp01(raw / 0.16));
  const sinkT = easeInCubic(cameraRaw);
  return {
    raw,
    cameraRaw,
    sinkT,
    x: state.x,
    z: state.z,
    h:
      fieldHeightStatic(state.x, state.z) +
      (1 - liftT) * navigationDropConfig.initialLift -
      sinkT * 0.82,
    screenSink: sinkT * navigationDropConfig.screenSinkPx,
    radiusScale: Math.max(0.12, 1 - sinkT * 0.82),
    opacity: Math.max(0, 1 - sinkT * 0.9),
  };
}

function commitNavigationDrop(drop) {
  clearNavigationDropState();
  state.reasoningTemperature = energyDynamics.minTemperature;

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
  if (drop.elapsed < navigationDropReleaseDelay()) return;

  const raw = navigationDropMotionRaw(drop);
  const cameraRaw = navigationDropCameraRaw(drop);
  const toTargetX = drop.targetX - state.x;
  const toTargetZ = drop.targetZ - state.z;
  const dist = Math.hypot(toTargetX, toTargetZ);

  if (navigationDropMotionElapsed(drop) >= navigationDropConfig.rollDuration) {
    const pin = clamp01(dt * 12);
    state.x += toTargetX * pin;
    state.z += toTargetZ * pin;
    state.vx *= Math.max(0, 1 - dt * 16);
    state.vz *= Math.max(0, 1 - dt * 16);
  } else {
    const previousX = state.x;
    const previousZ = state.z;
    const pathT = Math.pow(raw, 1.45);
    const guide = navigationDropGuidePoint(drop, pathT);
    const slope = energyGradient(guide.x, guide.z, dynamics.normalSampleEps);
    const downhill = normalizeVector(-slope.x, -slope.z);
    const slip = Math.sin(Math.PI * raw) * 0.18;
    const nextX = guide.x + downhill.x * slip;
    const nextZ = guide.z + downhill.z * slip;
    const follow = clamp01(dt * 22);

    state.x = lerp(state.x, nextX, follow);
    state.z = lerp(state.z, nextZ, follow);
    state.vx = (state.x - previousX) / Math.max(dt, 1e-6);
    state.vz = (state.z - previousZ) / Math.max(dt, 1e-6);

    state.marbleTrail.push({ x: state.x, z: state.z, h: fieldHeightStatic(state.x, state.z) });
    if (state.marbleTrail.length > 96) state.marbleTrail.shift();

    const nextDist = Math.hypot(drop.targetX - state.x, drop.targetZ - state.z);
    if (
      navigationDropMotionElapsed(drop) >= navigationDropConfig.catchDelay &&
      nextDist <= navigationDropConfig.catchRadius
    ) {
      state.x += (drop.targetX - state.x) * 0.08;
      state.z += (drop.targetZ - state.z) * 0.08;
      state.vx = 0;
      state.vz = 0;
    }
  }

  if (cameraRaw >= 1 && !drop.completed) {
    drop.completed = true;
    commitNavigationDrop(drop);
  }
}

function startNavigationDrop(options = {}) {
  const routeId =
    options.routeId ||
    (options.nodeId && getRouteForNode(options.nodeId)
      ? getRouteForNode(options.nodeId).id
      : null);
  const nodeId = options.nodeId && getNode(options.nodeId) ? options.nodeId : null;
  const target = getNavigationTargetPoint(routeId, nodeId, options.point);
  const terrainPlan = buildNavigationDropTerrain(routeId, nodeId, options.href || '', target);
  const label =
    options.label ||
    (nodeId ? getNode(nodeId)?.label : null) ||
    (routeId ? getRoute(routeId).titleLong : null) ||
    'destination';

  applyDestinationMode(routeId);

  const routeForDrop = routeId ? getRoute(routeId) : null;
  if (routeForDrop && routeRuntime.currentId !== routeForDrop.id) {
    const currentVisual = getRouteVisual();
    const currentResolvedRoute = currentVisual ? currentVisual.toRoute || currentVisual.route : getCurrentRoute();
    routeRuntime.fromId = currentResolvedRoute.id;
    routeRuntime.currentId = routeForDrop.id;
    routeRuntime.transitionStartMs = performance.now();
    updateRouteVisual(routeRuntime.transitionStartMs);
  }

  state.phase = 'drop';
  state.navigationDrop = {
    routeId,
    nodeId,
    href: options.href || '',
    external: options.href ? isExternalNavigationHref(options.href) : false,
    label,
    seed: terrainPlan.seed,
    releaseX: terrainPlan.release.x,
    releaseZ: terrainPlan.release.z,
    targetX: target.x,
    targetZ: target.z,
    targetH: 0,
    holes: terrainPlan.holes,
    pathWells: terrainPlan.pathWells,
    mountains: terrainPlan.mountains,
    elapsed: 0,
    duration:
      navigationDropCameraDelay() +
      navigationDropConfig.cameraDuration,
    completed: false,
  };
  state.navigationDrop.targetH = fieldHeightStatic(target.x, target.z);
  state.x = terrainPlan.release.x;
  state.z = terrainPlan.release.z;
  state.selectedAnchor = routeId || null;
  state.selectedNodeId = nodeId || null;
  state.arrivalRouteId = routeId || null;
  state.portalTarget = null;
  state.portalSettlePoint = null;
  state.portalTargetMetrics = null;
  state.portalFlight = null;
  state.vx = 0;
  state.vz = 0;
  state.marbleTrail = [];
  state.marbleRenderX = NaN;
  state.reasoningTemperature = energyDynamics.minTemperature;
  cancelPortalReveal();
  hideDetailEntry();

  setStatusText(`Opening ${label}.`);
  return true;
}

function navigateToNodeDestination(nodeId) {
  const node = getNode(nodeId);
  if (!node) return false;
  const destination = getPrimaryDestinationForNode(node.id);
  if (!destination || !destination.url) {
    focusNode(node.id);
    return true;
  }
  return startNavigationDrop({
    routeId: node.routeId,
    nodeId: node.id,
    href: destination.url,
    label: node.label,
  });
}

function navigateToRoute(routeId) {
  const route = getRoute(routeId);
  if (!route || route.id === 'home') {
    reset();
    return true;
  }
  return startNavigationDrop({
    routeId: route.id,
    label: route.titleLong,
  });
}

function getPortalFocusPoint(fallbackPoint) {
  const arrivalRoute = getRoute(state.arrivalRouteId);
  const candidate =
    state.portalSettlePoint ||
    state.portalTarget ||
    fallbackPoint ||
    anchorPoints[arrivalRoute?.id] ||
    { x: state.x, z: state.z };

  const x = Number.isFinite(candidate.x) ? candidate.x : state.x;
  const z = Number.isFinite(candidate.z) ? candidate.z : state.z;
  const h =
    state.portalTargetMetrics && Number.isFinite(state.portalTargetMetrics.h)
      ? state.portalTargetMetrics.h
      : fieldHeightStatic(x, z);

  return { x, z, h };
}

function beginPortalTravel(key, targetPoint) {
  const route = getRoute(key);
  const marker =
    targetPoint && Number.isFinite(targetPoint.x) && Number.isFinite(targetPoint.z)
      ? targetPoint
      : anchorPoints[route?.id] || { x: state.x, z: state.z };

  state.vx = 0;
  state.vz = 0;

  const targetScale = portalFlightConfig.finalCameraScale;
  const targetSlopeScale = portalFlightConfig.finalSlopeScale;
  const targetPitch = portalFlightConfig.finalPitch;
  const targetRotation = normalizeAngle(Math.atan2(marker.x, marker.z));
  const focus = getPortalFocusPoint(marker);
  const finalOffsets = centeredOffsetsForMarble(
    focus.x,
    focus.z,
    focus.h,
    targetRotation,
    targetPitch,
    targetScale,
    targetSlopeScale,
    null
  );

  state.portalFlight = {
    targetX: marker.x,
    targetZ: marker.z,
    targetHeight: focus.h,
    fromRotation: state.rotation,
    fromPitch: state.pitch,
    fromCameraScale: worldProjection.cameraScale,
    fromSlopeScale: worldProjection.ySlopeScale,
    fromXOffset: worldProjection.xOffset,
    fromYOffset: worldProjection.yOffset,
    finalRotation: targetRotation,
    finalXOffset: finalOffsets.xOffset,
    finalYOffset: finalOffsets.yOffset,
    elapsed: 0,
  };
}

function recenterPortalCameraToMarble() {
  if (state.phase !== 'portal') {
    return;
  }
  const focus = getPortalFocusPoint();
  const offsets = centeredOffsetsForMarble(
    focus.x,
    focus.z,
    focus.h,
    state.rotation,
    state.pitch,
    worldProjection.cameraScale,
    worldProjection.ySlopeScale,
    null
  );
  worldProjection.xOffset = offsets.xOffset;
  worldProjection.yOffset = offsets.yOffset;
}

function updatePortalFlight(dt) {
  const flight = state.portalFlight;
  if (!flight) return;

  flight.elapsed += dt;
  const t = clamp01(flight.elapsed / portalFlightConfig.duration);
  const travelEase = easeOutCubic(t);

  state.rotation = lerpAngle(flight.fromRotation, flight.finalRotation, travelEase);
  state.pitch = lerp(flight.fromPitch, portalFlightConfig.finalPitch, travelEase);
  worldProjection.cameraScale = lerp(
    flight.fromCameraScale,
    portalFlightConfig.finalCameraScale,
    travelEase
  );
  worldProjection.ySlopeScale = lerp(
    flight.fromSlopeScale,
    portalFlightConfig.finalSlopeScale,
    travelEase
  );
  worldProjection.xOffset = lerp(flight.fromXOffset, flight.finalXOffset, travelEase);
  worldProjection.yOffset = lerp(flight.fromYOffset, flight.finalYOffset, travelEase);

  if (t >= 1) {
    state.portalFlight = null;
    worldProjection.cameraScale = portalFlightConfig.finalCameraScale;
    worldProjection.ySlopeScale = portalFlightConfig.finalSlopeScale;
    state.rotation = flight.finalRotation;
    state.pitch = portalFlightConfig.finalPitch;
    recenterPortalCameraToMarble();

    cancelPortalReveal();
    state.portalRevealTimeout = setTimeout(() => {
      if (state.phase !== 'portal' || !state.arrivalRouteId) return;
      showDetailEntry(getRouteDetailEntry(state.arrivalRouteId));
    }, portalFlightConfig.revealDelayMs);
  }
}

function syncArrivalDetailPosition() {
  // Panel is now CSS-positioned (fixed bottom-right), no JS tracking needed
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

  if (routeRuntime.currentId !== node.routeId || state.phase === 'portal') {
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
  primeReasoningSearch('focus');
  setStatusText(`Reasoning over ${node.label}. Energy basin retargeted.`);
}

function focusProduct(anchorKey, actionIndex) {
  const routeNodes = getNodesForRoute(anchorKey);
  if (!routeNodes[actionIndex]) return;
  focusNode(routeNodes[actionIndex].id);
}

function getProximityDampBoost(x, z) {
  let proximityDampBoost = 0;
  for (const anchor of Object.values(anchors)) {
    const anchorDist = Math.hypot(x - anchor.point.x, z - anchor.point.z);
    if (anchorDist < anchor.spread * 2) {
      proximityDampBoost = Math.max(
        proximityDampBoost,
        (1 - anchorDist / (anchor.spread * 2)) * 3.0
      );
    }
  }
  for (const node of Object.values(worldNodes)) {
    const nodeDist = Math.hypot(x - node.point.x, z - node.point.z);
    if (nodeDist < node.spread * 2) {
      proximityDampBoost = Math.max(
        proximityDampBoost,
        (1 - nodeDist / (node.spread * 2)) * 2.2
      );
    }
  }
  return proximityDampBoost;
}

function stepPhysics(dt) {
  const rawForce = fieldGradient(state.x, state.z);
  const force = clipForce(rawForce, energyDynamics.gradientClip);
  const proximityDampBoost = getProximityDampBoost(state.x, state.z);
  const effectiveDamping = dynamics.damping + proximityDampBoost;
  const momentum = clamp(1 - dt * effectiveDamping, 0, 0.98);
  const temperature = updateReasoningTemperature(dt);
  const localCooling = 1 / (1 + proximityDampBoost * 0.75);
  const thermalScale =
    temperature *
    localCooling *
    Math.sqrt(Math.max(dt, 1e-6)) *
    dynamics.forceScale *
    energyDynamics.thermalKick;

  // Underdamped Langevin-style descent: follow -∇E with momentum and annealed noise.
  state.vx = state.vx * momentum + force.fx * dt * dynamics.forceScale + randomNormal() * thermalScale;
  state.vz = state.vz * momentum + force.fz * dt * dynamics.forceScale + randomNormal() * thermalScale;

  const speed = Math.hypot(state.vx, state.vz);
  if (speed > dynamics.maxSpeed) {
    const scale = dynamics.maxSpeed / speed;
    state.vx *= scale;
    state.vz *= scale;
  }

  state.x += state.vx * dt * dynamics.speedScale;
  state.z += state.vz * dt * dynamics.speedScale;

  state.marbleTrail.push({ x: state.x, z: state.z, h: fieldHeightStatic(state.x, state.z) });
  if (state.marbleTrail.length > 120) state.marbleTrail.shift();
}
