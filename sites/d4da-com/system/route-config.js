export const ROUTE_ORDER = ['home', 'doe', 'doppler', 'reploid', 'data'];

export const SYSTEM_NODES = Object.freeze([
  Object.freeze({
    id: 'doe',
    route: 'doe',
    label: 'Doe',
    path: '/doe/',
    x: -3.95,
    z: -1.9,
    summary: 'Constraint runtime, permission rails, and execution governors.',
  }),
  Object.freeze({
    id: 'doppler',
    route: 'doppler',
    label: 'Doppler',
    path: '/doppler/',
    x: 3.65,
    z: -2.1,
    summary: 'Tensor weather, decode pressure, and verifiable inference flow.',
  }),
  Object.freeze({
    id: 'reploid',
    route: 'reploid',
    label: 'Reploid',
    path: '/reploid/',
    x: 3.15,
    z: 3.15,
    summary: 'Recursive product organisms, task forks, and inspectable loops.',
  }),
  Object.freeze({
    id: 'data',
    route: 'data',
    label: 'Data',
    path: '/data/',
    x: -3.7,
    z: 3.45,
    summary: 'Archaeological memory strata, retrieval beams, and provenance sediment.',
  }),
]);

function action(label, href, options = {}) {
  return Object.freeze({
    label,
    href,
    external: false,
    primary: false,
    ...options,
  });
}

function panel(label, value, caption) {
  return Object.freeze({ label, value, caption });
}

function note(title, body) {
  return Object.freeze({ title, body });
}

export const ROUTES = Object.freeze({
  home: Object.freeze({
    id: 'home',
    path: '/',
    title: 'D4DA',
    titleLong: 'D4DA World',
    eyebrow: 'Living Computational Landscape',
    deck:
      'One visual operating system for local AI systems. Inference, constraints, recursion, and memory occupy the same machine. Route changes are camera states, not page changes.',
    status: 'World state: unified field',
    capabilityLabel: 'Renderer',
    colorwayLabel: 'Neutral field',
    actions: Object.freeze([
      action('Enter Doe', '/doe/', { primary: true }),
      action('Open Doppler', '/doppler/'),
      action('Launch Reploid', '/reploid/'),
      action('Survey Data', '/data/'),
      action('Read 256.one', 'https://256.one', { external: true }),
    ]),
    panels: Object.freeze([
      panel('World Bias', 'Unified', 'All four subsystems remain visible inside the same machine.'),
      panel('Primary Axis', 'Local', 'Everything bends toward local execution and inspectable state.'),
      panel('Surface Mode', 'Mesh OS', 'The site behaves more like an instrument than a brochure.'),
    ]),
    telemetryIntro:
      'The D4DA route is the whole machine. Each route state reweights the same field rather than swapping to a separate aesthetic universe.',
    telemetry: Object.freeze([
      panel('Inference', 'Visible', 'Doppler appears as spectral pressure lines and decode weather.'),
      panel('Constraints', 'Legible', 'Doe appears as rails, gates, and scheduler cages.'),
      panel('Recursion', 'Auditable', 'Reploid appears as branching product organisms.'),
      panel('Memory', 'Durable', 'Data appears as strata, shafts, and retrieval sediment.'),
    ]),
    notes: Object.freeze([
      note('Motion Grammar', 'Compress, accrete, fork, and stabilize. The machine is never idle, only damped.'),
      note('Color Policy', 'Color is a sparse diagnostic signal. Geometry, density, and camera language carry identity.'),
      note('Interaction Model', 'Hover the field to read live subsystems. Drag to rotate the same machine, not the page.'),
    ]),
    routeStatus: Object.freeze([
      Object.freeze({ label: 'Route Bias', value: 'World' }),
      Object.freeze({ label: 'Field Tension', value: 'Distributed' }),
      Object.freeze({ label: 'Narrative Mode', value: 'Survey' }),
    ]),
    scene: Object.freeze({
      background: '#07080d',
      fog: '#0f1220',
      panelAccent: '#d6deff',
      accent: [0.78, 0.82, 0.94],
      accentSoft: [0.62, 0.69, 0.9],
      line: [0.86, 0.89, 0.98],
      baseDark: [0.08, 0.09, 0.12],
      baseLight: [0.78, 0.8, 0.86],
      camera: Object.freeze({ yaw: 0.52, pitch: 0.8, distance: 15.8, scale: 1.26, horizon: 0.56 }),
      weights: Object.freeze({ world: 1.0, rails: 0.35, replication: 0.38, strata: 0.52, shafts: 0.34, pulse: 0.72 }),
      params: Object.freeze({ flowFreq: 0.72, ringFreq: 2.35, railFreq: 1.7, layerFreq: 1.28, nodeTension: 0.66, pulseSpeed: 0.46 }),
      highlights: Object.freeze(['doe', 'doppler', 'reploid', 'data']),
      hoverCopy: 'Hover subsystems to inspect how the field redistributes force.',
    }),
  }),
  doe: Object.freeze({
    id: 'doe',
    path: '/doe/',
    title: 'Doe',
    titleLong: 'Doe Runtime',
    eyebrow: 'Constraint Runtime',
    deck:
      'Doe is the gating and control plane. Here the shared field resolves into rails, branch governors, queue geometries, and permission cages that keep local agents legible.',
    status: 'Route state: execution rails',
    capabilityLabel: 'Constraint field',
    colorwayLabel: 'Green signal',
    actions: Object.freeze([
      action('Return to World', '/', { primary: true }),
      action('See Doppler', '/doppler/'),
      action('Inspect Reploid', '/reploid/'),
    ]),
    panels: Object.freeze([
      panel('Execution Bias', 'Fail Closed', 'The runtime should gate behavior before theatrical output appears.'),
      panel('Constraint Model', 'Rails', 'Movement happens through lanes, not vibes.'),
      panel('Stability Goal', 'Deterministic', 'Gates open only when the machine can justify them.'),
    ]),
    telemetryIntro:
      'Doe reorients the machine around control. The field tightens into orthogonal rails and the mesh starts looking like a scheduler under tension.',
    telemetry: Object.freeze([
      panel('Gate State', 'Armed', 'Constraint geometry thickens near the branch points.'),
      panel('Scheduler', 'Visible', 'Queue rails remain readable across camera motion.'),
      panel('Permission Rails', 'Bounded', 'Every fork in the field resolves back to an explicit lane.'),
    ]),
    notes: Object.freeze([
      note('Visual Thesis', 'Doe should feel like a green instrument panel where the machine is learning to say no clearly.'),
      note('Mesh Behavior', 'Orthogonal ribs, opening and closing channels, and branch pruning dominate the motion.'),
      note('Product Role', 'This is the runtime layer where orchestration stops being abstract and becomes geometry.'),
    ]),
    routeStatus: Object.freeze([
      Object.freeze({ label: 'Route Bias', value: 'Runtime' }),
      Object.freeze({ label: 'Field Tension', value: 'Gated' }),
      Object.freeze({ label: 'Narrative Mode', value: 'Govern' }),
    ]),
    scene: Object.freeze({
      background: '#050907',
      fog: '#09110b',
      panelAccent: '#d5fadc',
      accent: [0.44, 0.9, 0.56],
      accentSoft: [0.19, 0.42, 0.24],
      line: [0.87, 0.97, 0.88],
      baseDark: [0.04, 0.08, 0.05],
      baseLight: [0.68, 0.78, 0.69],
      camera: Object.freeze({ yaw: 0.32, pitch: 0.92, distance: 14.6, scale: 1.22, horizon: 0.58 }),
      weights: Object.freeze({ world: 0.18, rails: 1.0, replication: 0.18, strata: 0.1, shafts: 0.42, pulse: 0.56 }),
      params: Object.freeze({ flowFreq: 0.48, ringFreq: 1.7, railFreq: 2.45, layerFreq: 0.82, nodeTension: 0.84, pulseSpeed: 0.38 }),
      highlights: Object.freeze(['doe']),
      hoverCopy: 'Hover rails and watch how the machine converges back toward explicit permission lanes.',
    }),
  }),
  doppler: Object.freeze({
    id: 'doppler',
    path: '/doppler/',
    title: 'Doppler',
    titleLong: 'Doppler Inference',
    eyebrow: 'Spectral Inference',
    deck: 'Doppler remains the live app surface. The world route treats it as tensor weather and decode pressure inside the same machine.',
    status: 'Route state: tensor weather',
    capabilityLabel: 'App surface',
    colorwayLabel: 'Spectral signal',
    actions: Object.freeze([
      action('Open Doppler', '/doppler/', { primary: true }),
      action('Return to World', '/'),
    ]),
    panels: Object.freeze([]),
    telemetryIntro: '',
    telemetry: Object.freeze([]),
    notes: Object.freeze([]),
    routeStatus: Object.freeze([]),
    scene: Object.freeze({
      background: '#08070d',
      fog: '#121024',
      panelAccent: '#efe7ff',
      accent: [0.76, 0.4, 0.96],
      accentSoft: [0.24, 0.32, 0.78],
      line: [0.92, 0.92, 1.0],
      baseDark: [0.09, 0.07, 0.12],
      baseLight: [0.74, 0.7, 0.88],
      camera: Object.freeze({ yaw: 0.76, pitch: 0.88, distance: 14.9, scale: 1.24, horizon: 0.54 }),
      weights: Object.freeze({ world: 0.44, rails: 0.28, replication: 0.3, strata: 0.18, shafts: 0.4, pulse: 1.0 }),
      params: Object.freeze({ flowFreq: 0.96, ringFreq: 2.8, railFreq: 1.9, layerFreq: 1.2, nodeTension: 0.78, pulseSpeed: 0.72 }),
      highlights: Object.freeze(['doppler']),
      hoverCopy: 'Hover the field to see how inference weather collides with verification pulses.',
    }),
  }),
  reploid: Object.freeze({
    id: 'reploid',
    path: '/reploid/',
    title: 'Reploid',
    titleLong: 'Reploid Organism',
    eyebrow: 'Recursive Product Organism',
    deck:
      'Reploid is the recursive product layer. In this route the shared machine collapses toward stark monochrome growth, mirrored branching, and converging task traces.',
    status: 'Route state: recursive machine',
    capabilityLabel: 'Monochrome field',
    colorwayLabel: 'Black / white',
    actions: Object.freeze([
      action('Open replo.id', 'https://replo.id', { primary: true, external: true }),
      action('Return to World', '/'),
      action('See Doe', '/doe/'),
    ]),
    panels: Object.freeze([
      panel('Recursion Bias', 'Visible', 'Forks and reconciliations stay inspectable.'),
      panel('Rendering Policy', 'Monochrome', 'No decorative accents; only structure, contrast, and force.'),
      panel('Product Mode', 'Instrumented', 'The organism grows, but the ledger remains legible.'),
    ]),
    telemetryIntro:
      'Reploid is intentionally stark. The field loses most of its color and reveals recursive branching as a product surface rather than a metaphor.',
    telemetry: Object.freeze([
      panel('Fork Count', 'Layered', 'Recursive branches emerge in mirrored packets.'),
      panel('Trace State', 'Retained', 'Growth carries its own audit trail in the field.'),
      panel('Convergence', 'Pending', 'Branches bend back toward the same machine instead of drifting apart.'),
    ]),
    notes: Object.freeze([
      note('Visual Thesis', 'The black-and-white route should feel authored, surgical, and difficult to confuse with generic “AI visuals.”'),
      note('Mesh Behavior', 'Mirrored branching, self-similar folds, and reversible pressure signatures dominate the scene.'),
      note('Product Role', 'This is where task loops stop being abstract workflows and start reading like living product tissue.'),
    ]),
    routeStatus: Object.freeze([
      Object.freeze({ label: 'Route Bias', value: 'Recursion' }),
      Object.freeze({ label: 'Field Tension', value: 'Mirrored' }),
      Object.freeze({ label: 'Narrative Mode', value: 'Replicate' }),
    ]),
    scene: Object.freeze({
      background: '#060606',
      fog: '#0f0f10',
      panelAccent: '#ffffff',
      accent: [0.97, 0.97, 0.97],
      accentSoft: [0.24, 0.24, 0.24],
      line: [0.98, 0.98, 0.98],
      baseDark: [0.05, 0.05, 0.05],
      baseLight: [0.8, 0.8, 0.8],
      camera: Object.freeze({ yaw: 0.94, pitch: 0.96, distance: 15.0, scale: 1.18, horizon: 0.57 }),
      weights: Object.freeze({ world: 0.14, rails: 0.18, replication: 1.0, strata: 0.08, shafts: 0.26, pulse: 0.48 }),
      params: Object.freeze({ flowFreq: 0.52, ringFreq: 1.9, railFreq: 1.5, layerFreq: 0.9, nodeTension: 0.9, pulseSpeed: 0.32 }),
      highlights: Object.freeze(['reploid']),
      hoverCopy: 'Hover mirrored branches to inspect how recursive growth still returns a readable trace.',
    }),
  }),
  data: Object.freeze({
    id: 'data',
    path: '/data/',
    title: 'Data',
    titleLong: 'Data Memory',
    eyebrow: 'Archaeological Memory',
    deck:
      'Data is the memory layer. The shared machine slows into sediment, retrieval shafts, archive seams, and provenance fossils. The public route stays here; the live app remains on data.d4da.com.',
    status: 'Route state: memory strata',
    capabilityLabel: 'Archive field',
    colorwayLabel: 'Cyan / lime',
    actions: Object.freeze([
      action('Open data.d4da.com', 'https://data.d4da.com', { primary: true, external: true }),
      action('Return to World', '/'),
      action('See Reploid', '/reploid/'),
    ]),
    panels: Object.freeze([
      panel('Memory Bias', 'Durable', 'The surface favors retention and provenance over volatility.'),
      panel('Retrieval Model', 'Excavate', 'Queries behave more like shafts than search boxes.'),
      panel('Signal Policy', 'Sparse', 'Color stays diagnostic: cyan and lime, used only when needed.'),
    ]),
    telemetryIntro:
      'Data preserves the existing product color logic while translating it into the world system. The result should feel excavated, not merely “dashboard themed.”',
    telemetry: Object.freeze([
      panel('Archive Layers', 'Deep', 'Horizontal strata reveal historical accumulation.'),
      panel('Retrieval Shafts', 'Live', 'Vertical pulses cut through the field when evidence is pulled forward.'),
      panel('Provenance', 'Visible', 'Every surfaced slice keeps its own sediment trail.'),
    ]),
    notes: Object.freeze([
      note('Visual Thesis', 'Memory should read like geology: compacted layers, excavation cuts, and glowing retrieval seams.'),
      note('Mesh Behavior', 'Horizontal bands dominate the scene; shafts and pulses appear only when evidence is surfaced.'),
      note('Product Role', 'This route is the public threshold. The operational surface remains on the live app until subpath migration is complete.'),
    ]),
    routeStatus: Object.freeze([
      Object.freeze({ label: 'Route Bias', value: 'Memory' }),
      Object.freeze({ label: 'Field Tension', value: 'Sediment' }),
      Object.freeze({ label: 'Narrative Mode', value: 'Retrieve' }),
    ]),
    scene: Object.freeze({
      background: '#04090a',
      fog: '#081114',
      panelAccent: '#d5ffe9',
      accent: [0.0, 0.96, 0.86],
      accentSoft: [0.86, 0.97, 0.08],
      line: [0.89, 1.0, 0.96],
      baseDark: [0.03, 0.08, 0.09],
      baseLight: [0.62, 0.78, 0.74],
      camera: Object.freeze({ yaw: 0.18, pitch: 0.9, distance: 15.4, scale: 1.18, horizon: 0.6 }),
      weights: Object.freeze({ world: 0.12, rails: 0.08, replication: 0.12, strata: 1.0, shafts: 0.88, pulse: 0.44 }),
      params: Object.freeze({ flowFreq: 0.34, ringFreq: 1.4, railFreq: 1.0, layerFreq: 1.94, nodeTension: 0.72, pulseSpeed: 0.26 }),
      highlights: Object.freeze(['data']),
      hoverCopy: 'Hover archive seams and retrieval shafts to watch memory surface through the same machine.',
    }),
  }),
});

export function getRouteConfig(routeId) {
  return ROUTES[routeId] || ROUTES.home;
}
