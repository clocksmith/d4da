(function initD4DARouteConfig(global) {
  function rgb(r, g, b) {
    return Object.freeze([r, g, b]);
  }

  function isExternalUrl(url) {
    return /^(?:[a-z]+:)?\/\//i.test(url) || url.startsWith('mailto:');
  }

  function destination(title, label, url, options) {
    return Object.freeze({
      title,
      label,
      url,
      note: '',
      external: isExternalUrl(url),
      ...(options || {}),
    });
  }

  function node(id, label, options) {
    return Object.freeze({
      id,
      label,
      deck: '',
      destinations: Object.freeze([]),
      ...(options || {}),
      destinations: Object.freeze((options && options.destinations) || []),
    });
  }

  function actionFromNode(route, routeNode) {
    const primaryDestination = routeNode.destinations[0] || null;
    return Object.freeze({
      id: routeNode.id,
      label: routeNode.label,
      href: primaryDestination ? primaryDestination.url : route.path,
      external: primaryDestination ? primaryDestination.external : false,
      primary: true,
      deck: routeNode.deck,
    });
  }

  function finalizeRoute(route) {
    const nodes = Object.freeze(
      (route.nodes || []).map((routeNode) =>
        Object.freeze({
          ...routeNode,
          routeId: route.id,
          destinations: Object.freeze(routeNode.destinations || []),
        })
      )
    );
    return Object.freeze({
      ...route,
      nodes,
      defaultNodeId: route.defaultNodeId || (nodes[0] ? nodes[0].id : null),
      actions: Object.freeze(nodes.map((routeNode) => actionFromNode(route, routeNode))),
    });
  }

  const ROUTE_ORDER = Object.freeze(['home', 'research', 'systems', 'infra']);

  const WORLD_ROUTES = Object.freeze({
    home: finalizeRoute({
      id: 'home',
      path: '/',
      title: 'D4DA',
      titleLong: 'D4DA',
      eyebrow: 'Research, Systems, and Infrastructure',
      deck:
        'We build browser-native AI systems across research, deployed systems, and runtime infrastructure.',
      status: 'World',
      colorwayLabel: 'Unified field',
      nodes: Object.freeze([]),
      theme: Object.freeze({
        background: '#07080d',
        panelAccent: '#d6deff',
        accent: rgb(0.78, 0.82, 0.94),
        accentSoft: rgb(0.62, 0.69, 0.9),
        line: rgb(0.86, 0.89, 0.98),
        baseDark: rgb(0.08, 0.09, 0.12),
        baseLight: rgb(0.78, 0.8, 0.86),
      }),
      mesh: Object.freeze({
        focusAnchor: null,
        rotation: 0.6,
        pitch: 0.04,
        cameraScaleMul: 1.0,
        ySlopeScale: 64,
        yOffset: 0.56,
        xOffset: 0,
        tintStrength: 0.15,
        rails: 0.0,
        replication: 0.0,
        strata: 0.0,
        shafts: 0.0,
        pulse: 0.3,
        flowFreq: 0.62,
        ringFreq: 1.95,
        railFreq: 1.45,
        layerFreq: 1.18,
        nodeTension: 0.56,
        pulseSpeed: 0.42,
        anchorBias: Object.freeze({ research: 0.0, systems: 0.0, infra: 0.0 }),
      }),
    }),
    research: finalizeRoute({
      id: 'research',
      path: '/research/',
      title: 'Research',
      titleLong: 'Research',
      eyebrow: 'Essays and Proofs',
      deck:
        'Writing, proofs, and comparative notes behind the systems.',
      status: 'Research',
      colorwayLabel: 'Editorial slate',
      defaultNodeId: 'research-blog',
      nodes: Object.freeze([
        node('research-blog', 'Writing', {
          tooltip: 'Essays on AI, graphics, software, and independent research.',
          deck: 'Canonical archive of essays and public research.',
          destinations: Object.freeze([
            destination('Archive', 'Blog', 'https://256.one/blog/', {
              note: 'Canonical archive of essays and public research.',
            }),
          ]),
        }),
        node('research-gpu-bounds', 'GPU proofs', {
          tooltip: 'Removing GPU bounds checks using verified mathematical proofs.',
          deck: 'Lean proofs made operational inside a Zig WebGPU implementation.',
          destinations: Object.freeze([
            destination('Essay', 'Zero-cost GPU bounds elision with Lean 4 and Zig', 'https://256.one/zero-cost-gpu-bounds-elision.html', {
              note: 'Lean proofs operationalized in a Zig WebGPU implementation.',
            }),
          ]),
        }),
        node('research-csl', 'Model study', {
          tooltip: 'Comparing selected model logits across different execution environments.',
          deck: 'Comparative selected-logit splice receipts for browser and hardware model evidence.',
          destinations: Object.freeze([
            destination('Receipt', 'CSL', '/c/', {
              note: 'Selected-logit splice receipt with browser and hardware evidence.',
            }),
          ]),
        }),
        node('research-m3t4', 'm3t4.ai', {
          tooltip: 'Play Meta Muzil, Meta Fighter, and Mandate 2038.',
          deck: 'Three games about attention, agents, and decisions.',
          destinations: Object.freeze([
            destination('Instance', 'm3t4.ai', 'https://m3t4.ai', {
              note: 'Meta Muzil, Meta Fighter, and Mandate 2038.',
            }),
          ]),
        }),
      ]),
      theme: Object.freeze({
        background: '#0a0d14',
        panelAccent: '#dbe7ff',
        accent: rgb(0.64, 0.72, 0.9),
        accentSoft: rgb(0.28, 0.36, 0.56),
        line: rgb(0.74, 0.8, 0.92),
        baseDark: rgb(0.09, 0.12, 0.18),
        baseLight: rgb(0.82, 0.86, 0.94),
      }),
      mesh: Object.freeze({
        focusAnchor: 'research',
        rotation: 0.46,
        pitch: 0.05,
        cameraScaleMul: 1.02,
        ySlopeScale: 62,
        yOffset: 0.55,
        xOffset: -14,
        tintStrength: 0.40,
        rails: 0.1,
        replication: 0.1,
        strata: 1.4,
        shafts: 0.08,
        pulse: 0.5,
        flowFreq: 0.88,
        ringFreq: 2.28,
        railFreq: 1.34,
        layerFreq: 1.34,
        nodeTension: 0.58,
        pulseSpeed: 0.5,
        anchorBias: Object.freeze({ research: 0.38, systems: -0.1, infra: -0.08 }),
      }),
    }),
    systems: finalizeRoute({
      id: 'systems',
      path: '/systems/',
      title: 'Systems',
      titleLong: 'Systems',
      eyebrow: 'Games, Products, and Memory',
      deck:
        'User-facing products for model behavior, legal workflows, simulations, and durable data memory.',
      status: 'Systems',
      colorwayLabel: 'Monochrome field',
      defaultNodeId: 'systems-gamma',
      nodes: Object.freeze([
        node('systems-gamma', 'Gamma', {
          tooltip: 'A browser game for comparing language model behavior.',
          deck: 'Browser-based model-behavior game and comparison engine.',
          destinations: Object.freeze([
            destination('Game', 'Gamma', 'https://gamma-web-game.web.app/', {
              note: 'Browser model-behavior game and comparison surface.',
            }),
          ]),
        }),
        node('systems-valera', 'Valera', {
          tooltip: 'Private legal document review with evidence and redactions.',
          deck: 'Local-first legal AI workflow product for matter review, classification, and human-approved artifacts.',
          destinations: Object.freeze([
            destination('Product', 'Valera', 'https://valera.systems', {
              note: 'D4DA legal workflow product for firms and legal teams.',
            }),
          ]),
        }),
        node('systems-simulatte', 'Simulatte', {
          tooltip: 'Turn written scenarios into editable, playable browser simulations.',
          deck: 'Playable world-model surface for turning scenarios into runnable simulations.',
          destinations: Object.freeze([
            destination('World', 'simulatte.world', 'https://simulatte.world', {
              note: 'External Simulatte product surface. The legacy Grid copy remains hosted only for compatibility.',
            }),
          ]),
        }),
        node('systems-data', 'Data', {
          tooltip: 'Shared forecasting rooms for comparing data across time.',
          deck: 'Financial data comparison surface and memory layer.',
          destinations: Object.freeze([
            destination('Application', 'data.d4da.com', 'https://data.d4da.com', {
              note: 'Financial comparison surface with durable memory.',
            }),
          ]),
        }),
      ]),
      theme: Object.freeze({
        background: '#040404',
        panelAccent: '#ffffff',
        accent: rgb(0.98, 0.98, 0.98),
        accentSoft: rgb(0.12, 0.12, 0.12),
        line: rgb(1.0, 1.0, 1.0),
        baseDark: rgb(0.03, 0.03, 0.03),
        baseLight: rgb(0.9, 0.9, 0.9),
      }),
      mesh: Object.freeze({
        focusAnchor: 'systems',
        rotation: 0.96,
        pitch: 0.075,
        cameraScaleMul: 0.96,
        ySlopeScale: 76,
        yOffset: 0.585,
        xOffset: 18,
        tintStrength: 0.0,
        rails: 0.2,
        replication: 2.0,
        strata: 0.06,
        shafts: 0.1,
        pulse: 0.2,
        flowFreq: 0.44,
        ringFreq: 1.62,
        railFreq: 1.22,
        layerFreq: 0.84,
        nodeTension: 0.96,
        pulseSpeed: 0.24,
        anchorBias: Object.freeze({ research: -0.08, systems: 0.42, infra: -0.04 }),
      }),
    }),
    infra: finalizeRoute({
      id: 'infra',
      path: '/infra/',
      title: 'Infrastructure',
      titleLong: 'Infrastructure',
      eyebrow: 'Inference, Agents, and Compute',
      deck:
        'Browser-native inference, agent runtimes, and verified WebGPU compute substrate.',
      status: 'Infrastructure',
      colorwayLabel: 'Signal field',
      defaultNodeId: 'infra-doppler',
      nodes: Object.freeze([
        node('infra-doppler', 'Doppler', {
          tooltip: 'Run language models locally through JavaScript and WebGPU.',
          deck: 'WebGPU inference engine for browser-native model execution.',
          destinations: Object.freeze([
            destination('Engine', 'Doppler', 'https://d4da.com/doppler/', {
              note: 'Browser-native WebGPU inference engine.',
            }),
          ]),
        }),
        node('infra-doe', 'Fawn', {
          tooltip: 'Durable browser workspaces, with Doe for GPU execution.',
          deck: 'Fawn contains the browser workspace service and Doe’s independently usable WebGPU runtime and WGSL compiler.',
          destinations: Object.freeze([
            destination('Project', 'Fawn', 'https://github.com/clocksmith/fawn', {
              note: 'Canonical Fawn repository, including Doe.',
            }),
            destination('Runtime', 'Doe within Fawn', 'https://github.com/clocksmith/fawn#doe-webgpu-runtime-and-wgsl-compiler', {
              note: 'Native WebGPU runtime and WGSL compiler, developed in C with a retained Zig implementation.',
            }),
            destination('Demo', 'GPU artwork', 'https://canvascontext.com/', {
              note: 'Interactive artwork rendered by the active browser backend; separate from workspace and runtime qualification.',
            }),
          ]),
        }),
        node('infra-samer', 'SAME-R', {
          tooltip: 'Gamma’s method for evaluating recursive improvement.',
          deck: 'Matched evaluation and replication for proposed model improvements.',
          destinations: Object.freeze([
            destination('Paper', 'SAME-R', 'https://github.com/clocksmith/gamma/blob/main/projects/samer/README.md', {
              note: 'Read Gamma’s recursive evaluation method on GitHub.',
            }),
          ]),
        }),
        node('infra-reploid', 'Reploid', {
          tooltip: 'Coordinates participating computers to contribute model capacity for shared inference.',
          deck: 'Contribute model capacity from participating computers for shared inference; chat is a demonstration of that capacity.',
          destinations: Object.freeze([
            destination('Agent Runtime', 'Reploid', 'https://replo.id', {
              note: 'Participating computers contribute model capacity for shared inference.',
            }),
          ]),
        }),
      ]),
      theme: Object.freeze({
        background: '#06070b',
        panelAccent: '#e6efff',
        accent: rgb(0.72, 0.78, 0.96),
        accentSoft: rgb(0.18, 0.24, 0.38),
        line: rgb(0.9, 0.93, 1.0),
        baseDark: rgb(0.05, 0.07, 0.1),
        baseLight: rgb(0.74, 0.78, 0.88),
      }),
      mesh: Object.freeze({
        focusAnchor: 'infra',
        rotation: 0.42,
        pitch: 0.06,
        cameraScaleMul: 0.98,
        ySlopeScale: 72,
        yOffset: 0.575,
        xOffset: -10,
        tintStrength: 0.35,
        rails: 1.8,
        replication: 0.15,
        strata: 0.1,
        shafts: 0.6,
        pulse: 0.5,
        flowFreq: 0.76,
        ringFreq: 2.22,
        railFreq: 2.18,
        layerFreq: 0.94,
        nodeTension: 0.82,
        pulseSpeed: 0.46,
        anchorBias: Object.freeze({ research: -0.04, systems: -0.08, infra: 0.38 }),
      }),
    }),
  });

  // About is a foreground page, not a fourth basin in the world.
  const ROUTES = Object.freeze({
    ...WORLD_ROUTES,
    about: finalizeRoute({
      ...WORLD_ROUTES.home,
      id: 'about',
      path: '/about/',
      title: 'About',
      titleLong: 'About',
      deck: 'Design 4 Depth and Adaptability. Engineering experience at Google and Codecademy, startups, film, and marketing.',
    }),
  });

  const WORLD_NODE_ENTRIES = ROUTE_ORDER.flatMap((routeId) =>
    (ROUTES[routeId].nodes || []).map((routeNode) => [routeNode.id, routeNode])
  );
  const WORLD_NODE_ORDER = Object.freeze(WORLD_NODE_ENTRIES.map(([nodeId]) => nodeId));
  const WORLD_NODES = Object.freeze(Object.fromEntries(WORLD_NODE_ENTRIES));

  function getRoute(routeId) {
    return ROUTES[routeId] || ROUTES.home;
  }

  function getNode(nodeId) {
    return WORLD_NODES[nodeId] || null;
  }

  function getNodesForRoute(routeId) {
    return getRoute(routeId).nodes || [];
  }

  function getRouteForNode(nodeId) {
    const routeNode = getNode(nodeId);
    return routeNode ? getRoute(routeNode.routeId) : null;
  }

  function normalizePath(pathname) {
    if (!pathname || pathname === '/') return '/';
    const trimmed = pathname.endsWith('/') ? pathname : `${pathname}/`;
    return trimmed.replace(/\/{2,}/g, '/');
  }

  function getRouteIdFromPath(pathname) {
    const normalized = normalizePath(pathname);
    if (normalized === '/agents/') {
      return 'systems';
    }
    for (const routeId of Object.keys(ROUTES)) {
      if (normalized === ROUTES[routeId].path) {
        return routeId;
      }
    }
    return 'home';
  }

  function isInternalRoutePath(pathname) {
    const normalized = normalizePath(pathname);
    if (normalized === '/agents/') return true;
    return Object.values(ROUTES).some((route) => route.path === normalized);
  }

  // Projects can belong to several themes. These are navigation associations,
  // not capability qualification or replacements for the project descriptions.
  const PROJECT_THEMES = Object.freeze(Object.fromEntries([
    ['depth', 'Design 4 Depth and Adaptability',
      ['infra-doe', 'infra-doppler', 'infra-reploid', 'systems-simulatte']],
    ['agents', 'Develop 4 Decentralized Agents',
      ['infra-reploid', 'infra-doppler']],
    ['analysis', 'Data 4 Deeper Analysis',
      ['systems-data', 'systems-gamma', 'research-csl', 'infra-samer']],
    ['dependable', 'Design 4 Dependable AI',
      ['systems-valera', 'infra-samer', 'research-gpu-bounds', 'research-csl']],
    ['decisions', 'Design 4 Decisions and Action',
      ['systems-simulatte', 'systems-data', 'systems-valera', 'research-m3t4']],
  ].map(([id, phrase, nodeIds]) => [id, Object.freeze({
    id, phrase, nodeIds: Object.freeze(nodeIds),
  })])));

  const ATMOSPHERE_PALETTE_SIZE = 6;
  const RAINBOW_TILE_PALETTE = Object.freeze([
    rgb(1, 0.08, 0.22), rgb(1, 0.52, 0.08), rgb(1, 0.92, 0.16), rgb(0.45, 0.9, 0.14),
    rgb(0.06, 0.86, 0.83), rgb(0.08, 0.4, 1), rgb(0.42, 0.16, 0.94), rgb(0.91, 0.12, 0.76),
  ]);
  const RELIEF_ZERO = Object.freeze({
    ravines: 0, terraces: 0, road: 0, craters: 0, dunes: 0, saddles: 0, crystals: 0,
  });
  // Wave amplitudes in world units. Neutral remains still.
  const MOTION_ZERO = Object.freeze({ swell: 0, snake: 0, ripple: 0, quake: 0 });
  const NEUTRAL_ATMOSPHERE = Object.freeze({
      tagline: '',
      themeId: null,
      tint: rgb(0.78, 0.82, 0.94),
      tintStrength: 0.12,
      palette: Object.freeze([rgb(0.78, 0.82, 0.94), rgb(0.78, 0.82, 0.94), rgb(0.78, 0.82, 0.94), rgb(0.78, 0.82, 0.94), rgb(0.78, 0.82, 0.94), rgb(0.78, 0.82, 0.94)]),
      paletteStrength: 0.0,
      tileColorBlend: 0,
      rails: 0.0, replication: 0.0, strata: 0.0, shafts: 0.0, pulse: 0.18,
      flowFreq: 0.62, ringFreq: 1.95, railFreq: 1.45, layerFreq: 1.18, pulseSpeed: 0.42,
      name: 'Neutral',
      baseRelief: 1,
      relief: RELIEF_ZERO,
      motion: MOTION_ZERO,
  });

  function atmospherePreset(name, themeId, tint, palette, relief, motion, tileColorBlend = 0) {
    return Object.freeze({
      ...NEUTRAL_ATMOSPHERE,
      name, themeId, tagline: PROJECT_THEMES[themeId].phrase, tint,
      tintStrength: 0.18,
      palette: Object.freeze(palette),
      paletteStrength: 1,
      tileColorBlend,
      pulse: 0,
      baseRelief: 0.08,
      relief: Object.freeze({ ...RELIEF_ZERO, ...relief }),
      motion: Object.freeze({ ...MOTION_ZERO, ...motion }),
    });
  }

  const ATMOSPHERES = Object.freeze([
    NEUTRAL_ATMOSPHERE,
    atmospherePreset('Ravines', 'agents', rgb(0.08, 1, 0.64), [
      rgb(0.02, 0.12, 0.22), rgb(0.02, 0.58, 0.45), rgb(0.08, 1, 0.62),
      rgb(0.84, 1, 0.12), rgb(0.76, 1, 0.88), rgb(0.02, 0.36, 0.5),
    ], { ravines: 1 }, { snake: 1, quake: 0.1 }),
    atmospherePreset('Crystals', 'depth', rgb(0.79, 0.72, 0.98), [
      rgb(0.09, 0.05, 0.18), rgb(0.25, 0.17, 0.40), rgb(0.52, 0.36, 0.80),
      rgb(0.62, 0.82, 0.96), rgb(0.85, 0.78, 0.98), rgb(0.95, 0.98, 1),
    ], { crystals: 1 }, {}),
    atmospherePreset('Cool Road', 'decisions', rgb(0.12, 0.6, 1), [
      rgb(0.08, 0.16, 0.58), rgb(0.08, 0.4, 1), rgb(0.06, 0.82, 0.96),
      rgb(0.05, 0.62, 0.53), rgb(0.25, 0.16, 0.72), rgb(0.48, 0.3, 0.9),
    ], { road: 1 }, { swell: 0.7 }),
    atmospherePreset('Craters', 'analysis', rgb(1, 0.2, 0.38), [
      rgb(0.06, 0.06, 0.12), rgb(0.36, 0.04, 0.2), rgb(1, 0.07, 0.3),
      rgb(1, 0.4, 0.1), rgb(1, 0.86, 0.68), rgb(0.4, 0.08, 0.52),
    ], { craters: 1 }, { ripple: 0.7 }),
    atmospherePreset('Dunes', 'dependable', rgb(1, 0.85, 0.3), [
      rgb(0.04, 0.11, 0.4), rgb(0.06, 0.35, 0.8), rgb(0.3, 0.79, 1),
      rgb(1, 0.96, 0.69), rgb(1, 0.67, 0.12), rgb(0.75, 0.28, 0.03),
    ], { dunes: 1 }, { swell: 0.6, snake: 0.18 }),
    atmospherePreset('Saddles', 'analysis', rgb(0.15, 0.72, 1), [
      rgb(0.04, 0.13, 0.5), rgb(0.08, 0.37, 1), rgb(0.14, 0.9, 1),
      rgb(0.96, 1, 0.94), rgb(1, 0.43, 0.38), rgb(0.95, 0.08, 0.25),
    ], { saddles: 1 }, { swell: 0.3, quake: 0.32 }),
    atmospherePreset('Terraces', 'depth', rgb(0.88, 0.72, 0.49), [
      rgb(0.10, 0.13, 0.16), rgb(0.25, 0.32, 0.35), rgb(0.18, 0.50, 0.47),
      rgb(0.73, 0.39, 0.22), rgb(0.88, 0.72, 0.49), rgb(0.98, 0.94, 0.84),
    ], { terraces: 1 }, {}),
    atmospherePreset('Rainbow', 'decisions', rgb(0.78, 0.82, 0.94), [
      rgb(0.08, 0.16, 0.58), rgb(0.08, 0.4, 1), rgb(0.06, 0.82, 0.96),
      rgb(0.05, 0.62, 0.53), rgb(0.25, 0.16, 0.72), rgb(0.48, 0.3, 0.9),
    ], {}, {}, 1),
  ]);

  for (const preset of ATMOSPHERES) {
    if (preset.palette.length !== ATMOSPHERE_PALETTE_SIZE ||
        preset.palette.some(color => !Array.isArray(color) || color.length !== 3 ||
          color.some(channel => !Number.isFinite(channel) || channel < 0 || channel > 1))) {
      throw new Error('Each atmosphere requires six complete RGB colors with channels between 0 and 1.');
    }
  }

  global.D4DARouteConfig = {
    routeOrder: ROUTE_ORDER,
    treeRouteOrder: Object.freeze(['systems', 'infra', 'research']),
    routes: ROUTES,
    worldNodeOrder: WORLD_NODE_ORDER,
    worldNodes: WORLD_NODES,
    atmospheres: ATMOSPHERES,
    projectThemes: PROJECT_THEMES,
    rainbowTilePalette: RAINBOW_TILE_PALETTE,
    atmosphereTiming: Object.freeze({ settledMs: 3600, transitionMs: 1000,
      transitionMinMs: 1000, transitionMaxMs: 2500 }),
    getRoute,
    getNode,
    getNodesForRoute,
    getRouteForNode,
    getRouteIdFromPath,
    normalizePath,
    isInternalRoutePath,
  };
})(window);
