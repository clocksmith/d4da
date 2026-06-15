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

  const ROUTES = Object.freeze({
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
        node('research-blog', '256.one / Blog', {
          deck: 'Canonical archive of essays and public research.',
          destinations: Object.freeze([
            destination('Archive', '256.one / Blog', 'https://256.one/blog/', {
              note: 'Canonical archive of essays and public research.',
            }),
          ]),
        }),
        node('research-gemma4', 'Ask Gemma 4', {
          deck: 'Deterministic WebGPU decode can still flip at floating-point boundaries.',
          destinations: Object.freeze([
            destination('Essay', "Ask Gemma 4 again and they'll tell you the same/opposite", 'https://256.one/ask-gemma-4-again.html', {
              note: 'Deterministic WebGPU decode flips at floating-point boundaries.',
            }),
          ]),
        }),
        node('research-gpu-bounds', 'GPU Bounds Elision', {
          deck: 'Lean proofs made operational inside a Zig WebGPU implementation.',
          destinations: Object.freeze([
            destination('Essay', 'Zero-cost GPU bounds elision with Lean 4 and Zig', 'https://256.one/zero-cost-gpu-bounds-elision.html', {
              note: 'Lean proofs operationalized in a Zig WebGPU implementation.',
            }),
          ]),
        }),
        node('research-csl', 'CSL', {
          deck: 'Comparative selected-logit splice receipts for browser and hardware model evidence.',
          destinations: Object.freeze([
            destination('Receipt', 'CSL', '/c/', {
              note: 'Selected-logit splice receipt with browser and hardware evidence.',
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
      eyebrow: 'Games, Agents, and Memory',
      deck:
        'User-facing systems for model behavior, agents, and durable data memory.',
      status: 'Systems',
      colorwayLabel: 'Monochrome field',
      defaultNodeId: 'systems-gamma',
      nodes: Object.freeze([
        node('systems-gamma', 'Gamma', {
          deck: 'Browser-based model-behavior game and comparison engine.',
          destinations: Object.freeze([
            destination('Game', 'Gamma', 'https://gamma-web-game.web.app/', {
              note: 'Browser model-behavior game and comparison surface.',
            }),
          ]),
        }),
        node('systems-valera', 'Valera', {
          deck: 'Local-first legal AI workflow product for matter review, classification, and human-approved artifacts.',
          destinations: Object.freeze([
            destination('Product', 'Valera', 'https://valera.systems', {
              note: 'D4DA legal workflow product for firms and legal teams.',
            }),
          ]),
        }),
        node('systems-harbor', 'Harbor', {
          deck: 'SUD disclosure-control workbench for local packet review, policy findings, and evidence receipts.',
          destinations: Object.freeze([
            destination('Demo', 'Harbor', '/harbor/', {
              note: 'SUD disclosure-control review flow built from the Columbo review engine.',
            }),
          ]),
        }),
        node('systems-dream', 'Dream', {
          deck: 'Local-first intent-to-experience runtime with receipt-bound execution.',
          destinations: Object.freeze([
            destination('Runtime', 'Dream', '/dream/', {
              note: 'Browser super-app runtime for verified intent-to-experience flows.',
            }),
          ]),
        }),
        node('systems-simulatte', 'Simulatte', {
          deck: 'Playable world-model surface for turning scenarios into runnable simulations.',
          destinations: Object.freeze([
            destination('World', 'simulatte.world', 'https://simulatte.world', {
              note: 'External Simulatte product surface. The legacy Grid copy remains hosted only for compatibility.',
            }),
          ]),
        }),
        node('systems-reploid', 'Reploid', {
          deck: 'Self-modifying agent with explicit browser state and tool use.',
          destinations: Object.freeze([
            destination('Agent', 'Reploid', 'https://replo.id', {
              note: 'Self-modifying browser agent with explicit state.',
            }),
          ]),
        }),
        node('systems-data', 'data.d4da.com', {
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
      eyebrow: 'Inference, Runtime, and Compute',
      deck:
        'Browser-native inference, runtime, and verified WebGPU compute substrate.',
      status: 'Infrastructure',
      colorwayLabel: 'Signal field',
      defaultNodeId: 'infra-doppler',
      nodes: Object.freeze([
        node('infra-doppler', 'Doppler', {
          deck: 'WebGPU inference engine for browser-native model execution.',
          destinations: Object.freeze([
            destination('Engine', 'Doppler', '/doppler/', {
              note: 'Browser-native WebGPU inference engine.',
            }),
          ]),
        }),
        node('infra-doe', 'Doe', {
          deck: 'Lite-weight Zig WebGPU runtime replacing Dawn.',
          destinations: Object.freeze([
            destination('Runtime', 'Doe', '/doe/', {
              note: 'Lite-weight Zig WebGPU runtime replacing Dawn.',
            }),
          ]),
        }),
        node('infra-m3t4', 'm3t4.ai', {
          deck: 'Instance of verified WebGPU compute through arena receipts.',
          destinations: Object.freeze([
            destination('Instance', 'm3t4.ai', 'https://m3t4.ai', {
              note: 'Receipt-backed WebGPU compute through arena workloads.',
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
    for (const routeId of ROUTE_ORDER) {
      if (normalized === ROUTES[routeId].path) {
        return routeId;
      }
    }
    return 'home';
  }

  function isInternalRoutePath(pathname) {
    const normalized = normalizePath(pathname);
    if (normalized === '/agents/') return true;
    return ROUTE_ORDER.some((routeId) => ROUTES[routeId].path === normalized);
  }

  const ATMOSPHERES = Object.freeze([
    Object.freeze({
      tagline: '',
      tint: rgb(0.78, 0.82, 0.94),
      tintStrength: 0.12,
      palette: [],
      paletteStrength: 0.0,
      rails: 0.0, replication: 0.0, strata: 0.0, shafts: 0.0, pulse: 0.18,
      flowFreq: 0.62, ringFreq: 1.95, railFreq: 1.45, layerFreq: 1.18, pulseSpeed: 0.42,
    }),
    Object.freeze({
      tagline: 'Design 4 Decentralized Agents',
      tint: rgb(0.14, 0.88, 0.44),
      tintStrength: 0.32,
      palette: [rgb(0.08, 0.94, 0.36), rgb(0.22, 0.68, 0.92), rgb(0.42, 0.18, 0.84), rgb(0.06, 0.82, 0.62)],
      paletteStrength: 0.22,
      rails: 0.05, replication: 1.4, strata: 0.1, shafts: 0.0, pulse: 0.3,
      flowFreq: 0.78, ringFreq: 2.4, railFreq: 1.62, layerFreq: 1.44, pulseSpeed: 0.56,
    }),
    Object.freeze({
      tagline: 'Deploy 4 Deterministic Architectures',
      tint: rgb(0.92, 0.12, 0.14),
      tintStrength: 0.36,
      palette: [rgb(0.96, 0.08, 0.08), rgb(0.94, 0.38, 0.04), rgb(0.72, 0.04, 0.28)],
      paletteStrength: 0.18,
      rails: 1.8, replication: 0.0, strata: 0.0, shafts: 0.25, pulse: 0.2,
      flowFreq: 0.54, ringFreq: 1.8, railFreq: 1.96, layerFreq: 0.92, pulseSpeed: 0.62,
    }),
    Object.freeze({
      tagline: 'Distill 4 Distributed Autonomy',
      tint: rgb(0.48, 0.1, 0.9),
      tintStrength: 0.34,
      palette: [rgb(0.64, 0.04, 0.96), rgb(0.22, 0.08, 0.92), rgb(0.86, 0.22, 0.6), rgb(0.38, 0.14, 0.98), rgb(0.7, 0.32, 0.84)],
      paletteStrength: 0.24,
      rails: 0.1, replication: 0.12, strata: 0.0, shafts: 1.8, pulse: 0.15,
      flowFreq: 0.86, ringFreq: 2.65, railFreq: 2.28, layerFreq: 1.56, pulseSpeed: 0.48,
    }),
    Object.freeze({
      tagline: 'Derive 4 Differentiable Abstractions',
      tint: rgb(0.08, 0.78, 0.82),
      tintStrength: 0.30,
      palette: [rgb(0.04, 0.88, 0.84), rgb(0.16, 0.48, 0.92), rgb(0.1, 0.9, 0.58)],
      paletteStrength: 0.20,
      rails: 0.0, replication: 0.08, strata: 1.6, shafts: 0.0, pulse: 0.22,
      flowFreq: 0.74, ringFreq: 2.18, railFreq: 1.68, layerFreq: 1.52, pulseSpeed: 0.46,
    }),
    Object.freeze({
      tagline: 'Data 4 Durable Attestation',
      tint: rgb(0.92, 0.66, 0.08),
      tintStrength: 0.32,
      palette: [rgb(0.96, 0.72, 0.04), rgb(0.88, 0.46, 0.08), rgb(0.72, 0.36, 0.12)],
      paletteStrength: 0.16,
      rails: 0.0, replication: 0.9, strata: 1.2, shafts: 0.0, pulse: 0.18,
      flowFreq: 0.66, ringFreq: 2.08, railFreq: 1.52, layerFreq: 1.36, pulseSpeed: 0.34,
    }),
    Object.freeze({
      tagline: 'Decode 4 Deep Alignment',
      tint: rgb(0.86, 0.14, 0.52),
      tintStrength: 0.34,
      palette: [rgb(0.94, 0.08, 0.42), rgb(0.1, 0.82, 0.92), rgb(0.96, 0.58, 0.06), rgb(0.36, 0.14, 0.96), rgb(0.06, 0.92, 0.48), rgb(0.98, 0.26, 0.72)],
      paletteStrength: 0.28,
      rails: 0.8, replication: 0.8, strata: 0.6, shafts: 0.6, pulse: 0.9,
      flowFreq: 0.72, ringFreq: 2.12, railFreq: 1.78, layerFreq: 1.28, pulseSpeed: 0.58,
    }),
    Object.freeze({
      tagline: 'Direct 4 Dynamic Agency',
      tint: rgb(0.52, 0.92, 0.12),
      tintStrength: 0.28,
      palette: [rgb(0.46, 0.96, 0.08), rgb(0.22, 0.82, 0.32), rgb(0.64, 0.88, 0.16), rgb(0.34, 0.94, 0.52)],
      paletteStrength: 0.20,
      rails: 0.0, replication: 1.2, strata: 0.0, shafts: 0.0, pulse: 1.4,
      flowFreq: 0.56, ringFreq: 1.86, railFreq: 1.42, layerFreq: 1.08, pulseSpeed: 0.68,
    }),
    Object.freeze({
      tagline: 'Discover 4 Decoupled Authority',
      tint: rgb(0.6, 0.28, 0.82),
      tintStrength: 0.30,
      palette: [rgb(0.68, 0.22, 0.88), rgb(0.46, 0.36, 0.94), rgb(0.82, 0.42, 0.7), rgb(0.52, 0.18, 0.96)],
      paletteStrength: 0.20,
      rails: 0.0, replication: 0.0, strata: 1.2, shafts: 1.2, pulse: 0.12,
      flowFreq: 0.76, ringFreq: 2.38, railFreq: 1.72, layerFreq: 1.48, pulseSpeed: 0.46,
    }),
    Object.freeze({
      tagline: 'Define 4 Dependable Assurance',
      tint: rgb(0.94, 0.86, 0.64),
      tintStrength: 0.26,
      palette: [rgb(0.96, 0.88, 0.68), rgb(0.88, 0.74, 0.54)],
      paletteStrength: 0.12,
      rails: 0.0, replication: 0.0, strata: 1.6, shafts: 0.0, pulse: 0.1,
      flowFreq: 0.52, ringFreq: 1.98, railFreq: 1.56, layerFreq: 1.32, pulseSpeed: 0.32,
    }),
    Object.freeze({
      tagline: 'Descent 4 Dimensional Arrivals',
      tint: rgb(0.04, 0.26, 0.92),
      tintStrength: 0.36,
      palette: [rgb(0.02, 0.38, 0.96), rgb(0.06, 0.12, 0.82), rgb(0.22, 0.46, 0.94), rgb(0.04, 0.2, 0.7), rgb(0.14, 0.56, 0.98)],
      paletteStrength: 0.22,
      rails: 1.4, replication: 0.0, strata: 0.0, shafts: 0.0, pulse: 1.6,
      flowFreq: 0.58, ringFreq: 2.32, railFreq: 2.44, layerFreq: 1.02, pulseSpeed: 0.42,
    }),
    Object.freeze({
      tagline: 'D4DA 4 D4DA Always',
      tint: rgb(0.92, 0.94, 0.98),
      tintStrength: 0.22,
      palette: [rgb(0.96, 0.96, 0.98), rgb(0.66, 0.72, 0.96), rgb(0.88, 0.84, 0.96)],
      paletteStrength: 0.24,
      rails: 0.4, replication: 0.4, strata: 0.4, shafts: 0.4, pulse: 0.4,
      flowFreq: 0.82, ringFreq: 2.52, railFreq: 1.88, layerFreq: 1.42, pulseSpeed: 0.44,
    }),
    Object.freeze({
      tagline: 'Dream 4 Dream Again',
      tint: rgb(0.74, 0.22, 0.54),
      tintStrength: 0.32,
      palette: [rgb(0.82, 0.28, 0.64), rgb(0.52, 0.12, 0.84), rgb(0.94, 0.42, 0.5), rgb(0.68, 0.18, 0.72)],
      paletteStrength: 0.24,
      rails: 0.0, replication: 1.8, strata: 0.08, shafts: 0.0, pulse: 0.3,
      flowFreq: 0.48, ringFreq: 1.72, railFreq: 1.34, layerFreq: 1.62, pulseSpeed: 0.58,
    }),
  ]);

  global.D4DARouteConfig = {
    routeOrder: ROUTE_ORDER,
    routes: ROUTES,
    worldNodeOrder: WORLD_NODE_ORDER,
    worldNodes: WORLD_NODES,
    atmospheres: ATMOSPHERES,
    getRoute,
    getNode,
    getNodesForRoute,
    getRouteForNode,
    getRouteIdFromPath,
    normalizePath,
    isInternalRoutePath,
  };
})(window);
