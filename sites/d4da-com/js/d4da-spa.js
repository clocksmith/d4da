(function initD4DASPA(global) {
  const config = global.D4DARouteConfig;
  if (!config) {
    throw new Error('D4DARouteConfig must load before D4DA SPA shell.');
  }

  const doc = document;
  const brandModule = import('./d4da-brand.js?v=prism-20260919b');
  let aboutViewPromise = null;
  let navigationRequest = 0;
  let activeViewTransition = null;
  const reducedRouteMotion = global.matchMedia('(prefers-reduced-motion: reduce)');
  const aboutScrim = doc.createElement('div');
  aboutScrim.id = 'about-scrim';
  aboutScrim.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(aboutScrim);
  const shell = {
    tree: doc.getElementById('hero-tree'),
    fallback: doc.getElementById('shell-fallback'),
    contactCopy: doc.getElementById('contact-copy'),
    detail: doc.getElementById('detail'),
    detailSource: doc.getElementById('detailSource'),
  };

  const state = {
    currentRouteId: config.getRouteIdFromPath(global.location.pathname),
    worldRouteId: config.getRouteIdFromPath(global.location.pathname) === 'about'
      ? 'home' : config.getRouteIdFromPath(global.location.pathname),
    activeNodeId: null,
    activeThemeId: null,
    landedBasinId: null,
    heroTransitionTimer: null,
    lastHeroTransitionMs: 0,
  };

  const HERO_TRANSITION_MS = 520;
  const HERO_TRANSITION_DEBOUNCE_MS = 120;

  global.D4DARouteState = state;

  var typewriterEl = null;

  function clampNumber(value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  }

  function mapHeroDipToCanvas(clientX, clientY) {
    const panelEl = doc.querySelector('.panel.hero');
    const worldEl = doc.getElementById('field');
    if (!panelEl || !worldEl) {
      doc.body.style.setProperty('--hero-dip-x', '0px');
      doc.body.style.setProperty('--hero-dip-y', '0px');
      doc.body.style.setProperty('--hero-dip-x-soft', '0px');
      doc.body.style.setProperty('--hero-dip-y-soft', '0px');
      doc.body.style.setProperty('--hero-dip-x-reverse', '0px');
      doc.body.style.setProperty('--hero-dip-y-reverse', '0px');
      return;
    }

    const panelRect = panelEl.getBoundingClientRect();
    const worldRect = worldEl.getBoundingClientRect();
    const targetX = clampNumber(clientX, worldRect.left, worldRect.right);
    const targetY = clampNumber(clientY, worldRect.top, worldRect.bottom);

    const panelCx = panelRect.left + panelRect.width * 0.5;
    const panelCy = panelRect.top + panelRect.height * 0.5;
    const dx = targetX - panelCx;
    const dy = targetY - panelCy;
    const hardMul = 0.045;
    const softMul = 0.024;

    doc.body.style.setProperty('--hero-dip-x', `${(dx * hardMul).toFixed(2)}px`);
    doc.body.style.setProperty('--hero-dip-y', `${(dy * hardMul).toFixed(2)}px`);
    doc.body.style.setProperty('--hero-dip-x-soft', `${(dx * softMul).toFixed(2)}px`);
    doc.body.style.setProperty('--hero-dip-y-soft', `${(dy * softMul).toFixed(2)}px`);
    doc.body.style.setProperty('--hero-dip-x-reverse', `${(-dx * softMul).toFixed(2)}px`);
    doc.body.style.setProperty('--hero-dip-y-reverse', `${(-dy * softMul).toFixed(2)}px`);
  }

  function clearHeroDip() {
    doc.body.style.setProperty('--hero-dip-x', '0px');
    doc.body.style.setProperty('--hero-dip-y', '0px');
    doc.body.style.setProperty('--hero-dip-x-soft', '0px');
    doc.body.style.setProperty('--hero-dip-y-soft', '0px');
    doc.body.style.setProperty('--hero-dip-x-reverse', '0px');
    doc.body.style.setProperty('--hero-dip-y-reverse', '0px');
  }

  // FLIP morph plumbing. resolveSourceRow returns the visual "row" the
  // user clicked: the .tree-leaves wrapper for pill clicks, or the
  // .tree-node anchor for top-level route clicks.
  function resolveSourceRow(el) {
    if (!el || !(el instanceof Element)) return null;
    return el.closest('.tree-leaves') || el.closest('.tree-node') || null;
  }

  function clearFlipVars() {
    doc.body.style.removeProperty('--detail-from-x');
    doc.body.style.removeProperty('--detail-from-y');
    doc.body.style.removeProperty('--detail-from-sx');
    doc.body.style.removeProperty('--detail-from-sy');
  }

  function applyFlipFromRect(srcRect) {
    if (!srcRect || !shell.detail) {
      clearFlipVars();
      return false;
    }
    const dst = shell.detail.getBoundingClientRect();
    if (dst.width < 1 || dst.height < 1) return false;
    const dx = srcRect.left - dst.left;
    const dy = srcRect.top - dst.top;
    const sx = Math.max(0.05, srcRect.width / dst.width);
    const sy = Math.max(0.05, srcRect.height / dst.height);
    doc.body.style.setProperty('--detail-from-x', dx.toFixed(2) + 'px');
    doc.body.style.setProperty('--detail-from-y', dy.toFixed(2) + 'px');
    doc.body.style.setProperty('--detail-from-sx', sx.toFixed(4));
    doc.body.style.setProperty('--detail-from-sy', sy.toFixed(4));
    return true;
  }

  function clearTransitionBeams() {
    doc.querySelectorAll('.hero-transition-beam').forEach(function(beam) {
      beam.remove();
    });
  }

  function emitTransitionBeam(srcRect) {
    if (!srcRect || !shell.detail) return;
    const dst = shell.detail.getBoundingClientRect();
    if (dst.width < 1 || dst.height < 1 || srcRect.width < 1 || srcRect.height < 1) return;

    const sourceIsLeft = srcRect.left + srcRect.width * 0.5 < dst.left + dst.width * 0.5;
    const startX = sourceIsLeft ? srcRect.left + srcRect.width : srcRect.left;
    const startY = srcRect.top + srcRect.height * 0.5;
    const endX = sourceIsLeft ? dst.left + 14 : dst.left + dst.width - 14;
    const endY = dst.top + Math.min(dst.height * 0.32, 88);
    const dx = endX - startX;
    const dy = endY - startY;
    const length = Math.max(24, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);

    clearTransitionBeams();
    const beam = doc.createElement('div');
    beam.className = 'hero-transition-beam';
    beam.setAttribute('aria-hidden', 'true');
    beam.style.left = startX.toFixed(2) + 'px';
    beam.style.top = startY.toFixed(2) + 'px';
    beam.style.width = length.toFixed(2) + 'px';
    beam.style.setProperty('--beam-angle', angle.toFixed(5) + 'rad');
    doc.body.appendChild(beam);
    global.setTimeout(function() {
      beam.remove();
    }, HERO_TRANSITION_MS + 140);
  }

  function markSourceRow(rowEl) {
    if (!rowEl) return;
    rowEl.classList.remove('is-source-row');
    void rowEl.offsetWidth;
    rowEl.classList.add('is-source-row');
    global.setTimeout(function() {
      rowEl.classList.remove('is-source-row');
    }, HERO_TRANSITION_MS + 40);
  }

  // Stash the most recent click source so the FLIP can replay if the
  // arrival-detail becomes visible later (world runtime async path).
  state.pendingFlipRect = null;
  state.pendingFlipExpiresAt = 0;
  function clearStashedFlip() {
    state.pendingFlipRect = null;
    state.pendingFlipExpiresAt = 0;
  }
  function stashFlipSource(rowEl) {
    if (!rowEl) {
      clearStashedFlip();
      return;
    }
    const r = rowEl.getBoundingClientRect();
    state.pendingFlipRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    state.pendingFlipExpiresAt = performance.now() + 1200;
  }
  function consumeStashedFlip() {
    if (!state.pendingFlipRect) return null;
    if (performance.now() > state.pendingFlipExpiresAt) {
      clearStashedFlip();
      return null;
    }
    const r = state.pendingFlipRect;
    clearStashedFlip();
    return r;
  }

  function rgbArrayToCss(rgb) {
    return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
  }

  function rgbaArrayToCss(rgb, alpha) {
    return `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;
  }

  function sameOriginRouteHref(href) {
    try {
      const target = new URL(href, global.location.href);
      if (target.origin !== global.location.origin) return null;
      if (!config.isInternalRoutePath(target.pathname)) return null;
      const routeId = config.getRouteIdFromPath(target.pathname);
      return { routeId, path: config.getRoute(routeId).path };
    } catch {
      return null;
    }
  }

  function clearChildren(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function triggerHeroTransition(kind, options) {
    var now = performance.now();
    if (now - state.lastHeroTransitionMs < HERO_TRANSITION_DEBOUNCE_MS) {
      return;
    }
    if (options && options.heroTarget) {
      mapHeroDipToCanvas(options.heroTarget.x, options.heroTarget.y);
    } else {
      clearHeroDip();
    }
    var sourceRow = options && options.sourceRow ? options.sourceRow : null;
    var srcRect = null;
    if (sourceRow) {
      var live = sourceRow.getBoundingClientRect();
      srcRect = { left: live.left, top: live.top, width: live.width, height: live.height };
      markSourceRow(sourceRow);
    } else if (options && options.sourceRect) {
      srcRect = options.sourceRect;
    }
    if (applyFlipFromRect(srcRect)) {
      emitTransitionBeam(srcRect);
    }
    if (srcRect) {
      // Always stash, even when the immediate FLIP applied. The world
      // runtime's portal travel hides the panel between click and
      // reveal, so the on-click keyframe runs on a soon-to-be-hidden
      // element. The visibility observer replays the morph the moment
      // the panel re-mounts, which is the actually-visible animation.
      // The stash auto-expires after 1.2s so a stale rect can't bleed
      // into a later unrelated reveal.
      state.pendingFlipRect = srcRect;
      state.pendingFlipExpiresAt = now + 1200;
    }
    state.lastHeroTransitionMs = now;
    doc.body.dataset.heroTransition = kind || 'route';
    doc.body.classList.remove('is-hero-transition');
    void doc.body.offsetWidth;
    doc.body.classList.add('is-hero-transition');
    if (state.heroTransitionTimer) {
      global.clearTimeout(state.heroTransitionTimer);
    }
    state.heroTransitionTimer = global.setTimeout(function() {
      doc.body.classList.remove('is-hero-transition');
      delete doc.body.dataset.heroTransition;
      clearHeroDip();
      clearFlipVars();
      state.heroTransitionTimer = null;
    }, HERO_TRANSITION_MS);
    dispatchShimmerPulse();
  }

  function dispatchShimmerPulse() {
    if (typeof global.D4DACardShimmer !== 'object' || !global.D4DACardShimmer) return;
    if (typeof global.D4DACardShimmer.pulse === 'function') {
      global.D4DACardShimmer.pulse();
    }
  }

  function syncSelectionUi() {
    var routeId = state.currentRouteId;
    var nodeId = state.activeNodeId;
    var route = config.getRoute(routeId);
    var activeNode = nodeId ? config.getNode(nodeId) : null;

    doc.querySelectorAll('.tree-node[data-route-id]').forEach(function(nodeEl) {
      const selected = nodeEl.dataset.routeId === routeId;
      nodeEl.classList.toggle('is-active', selected);
      nodeEl.setAttribute('aria-expanded', String(selected));
      if (selected) nodeEl.setAttribute('aria-current', 'page');
      else nodeEl.removeAttribute('aria-current');
    });

    doc.querySelectorAll('.tree-leaf[data-node-id]').forEach(function(leafEl) {
      var isActive = Boolean(nodeId && leafEl.dataset.nodeId === nodeId);
      leafEl.classList.toggle('is-active', isActive);
      if (isActive) leafEl.setAttribute('aria-current', 'true');
      else leafEl.removeAttribute('aria-current');
    });

    if (shell.detail) {
      shell.detail.dataset.activeRouteId = routeId || '';
      shell.detail.dataset.activeNodeId = nodeId || '';
      shell.detail.classList.toggle('is-route-detail', Boolean(routeId && routeId !== 'home'));
      shell.detail.classList.toggle('is-node-detail', Boolean(nodeId));
    }

    if (!shell.detailSource) {
      return;
    }
    if (!route || route.id === 'home') {
      shell.detailSource.hidden = true;
      shell.detailSource.textContent = '';
      return;
    }

    if (activeNode) {
      shell.detailSource.hidden = false;
      shell.detailSource.textContent = route.title + ' / ' + activeNode.label;
      return;
    }

    shell.detailSource.hidden = false;
    shell.detailSource.textContent = route.title + ' / overview';
  }

  function dispatchShellEvent(name, detail) {
    try {
      global.dispatchEvent(new CustomEvent(name, { detail: detail }));
    } catch (e) {
      // CustomEvent unsupported or dispatch failed; ignore
    }
  }

  function commitSelection(routeId, nodeId, options) {
    var nextRouteId = routeId || state.currentRouteId;
    var nextNodeId = nodeId || null;
    var prevRouteId = state.currentRouteId;
    var prevNodeId = state.activeNodeId;
    var routeChanged = prevRouteId !== nextRouteId;
    var nodeChanged = prevNodeId !== nextNodeId;
    var changed = routeChanged || nodeChanged;
    state.currentRouteId = nextRouteId;
    state.activeNodeId = nextNodeId;
    syncSelectionUi();
    if (changed && !(options && (options.silent || options.skipAnimation))) {
      triggerHeroTransition(
        (options && options.kind) || (nextNodeId ? 'node' : 'route'),
        options
      );
    }
    if (routeChanged) {
      dispatchShellEvent('d4da:routechange', {
        routeId: nextRouteId,
        previousRouteId: prevRouteId,
        path: global.location.pathname,
        silent: Boolean(options && options.silent),
      });
    }
    if (nodeChanged) {
      dispatchShellEvent('d4da:nodechange', {
        routeId: nextRouteId,
        nodeId: nextNodeId,
        previousNodeId: prevNodeId,
      });
    }
  }

  function syncProjectTheme() {
    const theme = config.projectThemes[state.activeThemeId];
    doc.querySelectorAll('.tree-leaf[data-node-id], .mesh-project[data-node-id]').forEach(leaf => {
      leaf.classList.toggle('is-theme-match', Boolean(theme?.nodeIds.includes(leaf.dataset.nodeId)));
    });
    if (shell.tree) shell.tree.dataset.theme = state.activeThemeId || 'neutral';
  }

  function renderTree(route) {
    const listWasOpen = doc.getElementById('project-list')?.open || route.id !== 'home';
    clearChildren(shell.tree);
    let meshLinks = doc.getElementById('mesh-projects');
    if (!meshLinks) {
      meshLinks = doc.createElement('nav');
      meshLinks.id = 'mesh-projects';
      meshLinks.className = 'mesh-projects';
      meshLinks.setAttribute('aria-label', 'Project destinations on the mesh');
      doc.body.appendChild(meshLinks);
    }
    meshLinks.replaceChildren();
    let meshIndex = 0;

    var root = doc.createElement('a');
    root.href = '/';
    root.className = 'tree-root';

    root.textContent = '0xD4DA';
    root.setAttribute('aria-label', 'D4DA home');
    brandModule.then(({ mountBrand }) => {
      if (root.isConnected) mountBrand(root);
    });

    shell.tree.appendChild(root);

    if (typewriterEl) {
      shell.tree.appendChild(typewriterEl);
    }

    var branches = doc.createElement('div');
    branches.className = 'tree-branches';

    var branchRouteIds = config.treeRouteOrder || ['systems', 'infra', 'research'];

    for (var i = 0; i < branchRouteIds.length; i++) {
      var routeId = branchRouteIds[i];
      var routeData = config.getRoute(routeId);
      var branch = doc.createElement('div');
      branch.className = 'tree-branch';
      branch.dataset.basinId = routeData.id;
      branch.classList.toggle('is-section-expanded', routeData.id === route.id);
      branch.classList.toggle('is-basin-landed', state.landedBasinId === routeData.id);

      var node = doc.createElement('a');
      node.className = 'tree-node';
      node.href = routeData.path;
      node.dataset.routeId = routeData.id;
      node.setAttribute('aria-controls', 'section-' + routeData.id);
      var nodeInitial = doc.createElement('b');
      nodeInitial.textContent = routeData.title[0];
      node.appendChild(nodeInitial);
      node.appendChild(doc.createTextNode(routeData.title.substring(1)));
      branch.appendChild(node);

      if (routeData.nodes && routeData.nodes.length) {
        var leaves = doc.createElement('div');
        leaves.className = 'tree-leaves';
        leaves.id = 'section-' + routeData.id;
        leaves.setAttribute('aria-label', routeData.title + ' destinations');

        routeData.nodes.forEach(function(routeNode) {
          var leaf = doc.createElement('a');
          leaf.href = routeNode.destinations[0].url;
          leaf.className = 'tree-leaf';
          leaf.dataset.routeId = routeData.id;
          leaf.dataset.nodeId = routeNode.id;
          leaf.style.viewTransitionName = 'd4da-project-' + routeNode.id;
          leaf.dataset.tooltip = routeNode.tooltip || routeNode.deck;
          const label = doc.createElement('span');
          label.className = 'project-label';
          label.id = 'project-label-' + routeNode.id;
          leaf.setAttribute('aria-labelledby', label.id);
          label.textContent = routeNode.label;
          leaf.appendChild(label);
          const descriptionId = 'project-description-' + routeNode.id;
          const accessibleDescription = doc.createElement('span');
          accessibleDescription.id = descriptionId;
          accessibleDescription.className = 'sr-only';
          accessibleDescription.textContent = routeNode.tooltip || routeNode.deck;
          leaf.appendChild(accessibleDescription);
          leaf.setAttribute('aria-describedby', descriptionId);
          const landmark = leaf.cloneNode(true);
          landmark.className = 'mesh-project';
          landmark.querySelector('.project-label').id = 'mesh-label-' + routeNode.id;
          landmark.querySelector('.sr-only').id = 'mesh-description-' + routeNode.id;
          landmark.setAttribute('aria-labelledby', 'mesh-label-' + routeNode.id);
          landmark.setAttribute('aria-describedby', 'mesh-description-' + routeNode.id);
          landmark.style.setProperty('--landmark-column', meshIndex % 4);
          landmark.style.setProperty('--landmark-row', Math.floor(meshIndex / 4));
          landmark.style.setProperty('--landmark-touch-column', meshIndex % 3);
          landmark.style.setProperty('--landmark-touch-row', Math.floor(meshIndex / 3));
          meshLinks.appendChild(landmark);
          meshIndex++;
          leaf.addEventListener('click', function(event) {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            var sourceRow = resolveSourceRow(event.currentTarget);
            stashFlipSource(sourceRow);
            var primaryDestination = routeNode.destinations && routeNode.destinations[0]
              ? routeNode.destinations[0]
              : null;
            if (
              global.SimulatteWorldRuntime &&
              typeof global.SimulatteWorldRuntime.navigateToNodeDestination === 'function' &&
              global.SimulatteWorldRuntime.navigateToNodeDestination(routeNode.id)
            ) {
              return;
            }
            triggerHeroTransition('node', { sourceRow: sourceRow });
            if (primaryDestination && primaryDestination.url) {
              global.location.assign(primaryDestination.url);
              return;
            }
            applyRoute(routeData.id, { activeNodeId: routeNode.id });
          });
          if (routeData.id === route.id) {
            const summary = doc.createElement('div');
            summary.className = 'project-summary';
            summary.appendChild(leaf);
            const description = doc.createElement('p');
            description.className = 'project-description';
            description.textContent = routeNode.tooltip || routeNode.deck;
            summary.appendChild(description);
            leaves.appendChild(summary);
          } else {
            leaves.appendChild(leaf);
          }
        });

        branch.appendChild(leaves);
      }

      branches.appendChild(branch);
    }

    const list = doc.createElement('details');
    list.id = 'project-list';
    list.className = 'project-list';
    list.open = listWasOpen;
    const summary = doc.createElement('summary');
    summary.textContent = 'Projects';
    list.append(summary, branches);
    shell.tree.appendChild(list);
    syncProjectTheme();
  }

  function applyTheme(route) {
    doc.title = `${route.titleLong} | D4DA`;
    doc.body.dataset.route = route.id;
    doc.documentElement.style.setProperty('--bg', route.theme.background);
    doc.documentElement.style.setProperty('--accent', route.theme.panelAccent);
    doc.documentElement.style.setProperty('--accent-soft', rgbaArrayToCss(route.theme.accent, 0.14));
    doc.documentElement.style.setProperty('--line', rgbaArrayToCss(route.theme.line, 0.18));
    doc.documentElement.style.setProperty('--line-strong', rgbaArrayToCss(route.theme.line, 0.34));
    doc.documentElement.style.setProperty('--bg-panel', rgbaArrayToCss(route.theme.baseDark, 0.56));
    doc.documentElement.style.setProperty('--bg-panel-strong', rgbaArrayToCss(route.theme.baseDark, 0.9));
    doc.documentElement.style.setProperty('--fg', rgbArrayToCss(route.theme.baseLight));
    doc.documentElement.style.setProperty('--fg-dim', rgbaArrayToCss(route.theme.baseLight, 0.76));
    doc.documentElement.style.setProperty('--fg-muted', rgbaArrayToCss(route.theme.baseLight, 0.52));
  }

  function ensureAboutView() {
    if (aboutViewPromise) return aboutViewPromise;
    const sheet = doc.createElement('link');
    sheet.id = 'about-styles';
    sheet.rel = 'stylesheet';
    sheet.href = '/styles/about.css?v=route-motion-20260919';
    const stylesReady = new Promise((resolve, reject) => {
      sheet.onload = resolve;
      sheet.onerror = () => reject(new Error('About stylesheet failed to load'));
    });
    doc.head.appendChild(sheet);
    aboutViewPromise = Promise.all([
      import('./d4da-about-view.js?v=route-motion-20260919'),
      stylesReady,
    ]).then(([module]) => module.mountAboutView()).catch(error => {
      sheet.remove();
      aboutViewPromise = null;
      throw error;
    });
    return aboutViewPromise;
  }

  function syncAboutView(route, options) {
    const active = route.id === 'about';
    global.scrollTo(0, 0);
    doc.body.classList.toggle('is-about', active);
    const worldShell = doc.querySelector('.shell');
    if (worldShell) {
      worldShell.hidden = active;
      worldShell.inert = active;
    }
    const existing = doc.getElementById('about-view');
    if (existing) existing.hidden = !active;
    if (!active) return Promise.resolve();
    return ensureAboutView().then(view => {
      const stillActive = state.currentRouteId === 'about';
      view.hidden = !stillActive;
      if (stillActive && !(options && options.silent)) {
        doc.getElementById('about-title').focus({ preventScroll: true });
      }
    }).catch(error => {
      console.error('[d4da.com] About failed to load', error);
      if (state.currentRouteId !== 'about') return;
      if (worldShell) { worldShell.hidden = false; worldShell.inert = false; }
      doc.body.classList.remove('is-about');
    });
  }

  async function navigateWithTransition(routeId, options = {}) {
    const request = ++navigationRequest;
    activeViewTransition?.skipTransition();
    try {
      await brandModule;
      const aboutTransition = routeId === 'about' || state.currentRouteId === 'about';
      if (aboutTransition) await ensureAboutView();
      if (request !== navigationRequest) return;
      doc.documentElement.dataset.routeTransition = aboutTransition ? 'about' : 'section';
      const commit = async () => {
        if (request !== navigationRequest) return;
        await applyRoute(routeId, { ...options, suppressHeroTransition: true });
      };
      if (reducedRouteMotion.matches) {
        await commit();
      } else if (typeof doc.startViewTransition === 'function') {
        const transition = doc.startViewTransition(commit);
        activeViewTransition = transition;
        try {
          await transition.updateCallbackDone;
          await transition.finished;
        } finally {
          if (activeViewTransition === transition) activeViewTransition = null;
        }
      } else if (!aboutTransition) {
        // Position/size interpolation only: section changes never fade.
        const panel = doc.querySelector('.panel.hero');
        const beforeHeight = panel?.getBoundingClientRect().height;
        const before = new Map();
        doc.querySelectorAll('.tree-leaf[data-node-id], .tree-node[data-route-id]').forEach(element => {
          before.set(element.dataset.nodeId || element.dataset.routeId, element.getBoundingClientRect());
        });
        await commit();
        if (request !== navigationRequest) return;
        const timing = { duration: 440, easing: 'cubic-bezier(0.22, 0.75, 0.18, 1)' };
        if (panel && beforeHeight) {
          panel.animate([
            { height: beforeHeight + 'px' },
            { height: panel.getBoundingClientRect().height + 'px' },
          ], timing);
        }
        doc.querySelectorAll('.tree-leaf[data-node-id], .tree-node[data-route-id]').forEach(element => {
          const previous = before.get(element.dataset.nodeId || element.dataset.routeId);
          const current = element.getBoundingClientRect();
          if (!previous || !current.width || !current.height) return;
          element.animate([
            { transformOrigin: 'top left', transform:
              'translate(' + (previous.x - current.x) + 'px,' + (previous.y - current.y) +
              'px) scale(' + previous.width / current.width + ',' + previous.height / current.height + ')' },
            { transformOrigin: 'top left', transform: 'none' },
          ], timing);
        });
      } else {
        // Older browsers keep a two-way fade without cloning the live canvas.
        const previous = doc.querySelector('#about-view:not([hidden])') ||
          doc.querySelector('.panel.hero');
        if (previous?.animate) {
          await previous.animate([{ opacity: 1 }, { opacity: 0.12 }],
            { duration: 160, easing: 'ease-out' }).finished.catch(() => {});
        }
        if (request !== navigationRequest) return;
        await commit();
        const current = doc.querySelector('#about-view:not([hidden])') ||
          doc.querySelector('.panel.hero');
        current?.animate?.([
          { opacity: 0.12, transform: 'translateY(6px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 540, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
    } catch (error) {
      console.error('[d4da.com] Route transition failed', error);
    } finally {
      if (request === navigationRequest) delete doc.documentElement.dataset.routeTransition;
    }
  }

  function applyRoute(routeId, options) {
    const replace = Boolean(options && options.replace);
    const silent = Boolean(options && options.silent);
    const skipRuntime = Boolean(options && options.skipRuntime);
    const route = config.getRoute(routeId);
    const leavingAbout = state.currentRouteId === 'about';
    const preserveWorld = route.id === 'about' ||
      (leavingAbout && route.id === state.worldRouteId);
    if (route.id !== 'about') state.worldRouteId = route.id;
    const requestedNodeId =
      options && Object.prototype.hasOwnProperty.call(options, 'activeNodeId')
        ? options.activeNodeId
        : null;
    const nextNodeId = requestedNodeId || null;
    applyTheme(route);
    renderTree(route);
    commitSelection(route.id, nextNodeId, {
      silent,
      kind: nextNodeId ? 'node' : 'route',
      skipAnimation: Boolean(options && options.suppressHeroTransition),
    });
    const aboutReady = syncAboutView(route, options);
    const description = doc.querySelector('meta[name="description"]');
    if (description) description.content = route.deck;

    if (!silent) {
      const currentNormalized = config.normalizePath(global.location.pathname);
      if (currentNormalized !== route.path) {
        const method = replace ? 'replaceState' : 'pushState';
        global.history[method]({ routeId: route.id }, '', route.path);
      }
    }

    if (
      !skipRuntime &&
      !preserveWorld &&
      global.SimulatteWorldRuntime &&
      typeof global.SimulatteWorldRuntime.setRoute === 'function'
    ) {
      global.SimulatteWorldRuntime.setRoute(route.id, {
        instant: Boolean(options && options.instant),
        preserveNodeId: nextNodeId,
      });
    }
    return aboutReady;
  }

  function installNavigation() {
    doc.addEventListener('click', event => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor || anchor.target === '_blank' || anchor.dataset.external === 'true') return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = sameOriginRouteHref(anchor.href);
      if (!target) return;
      event.preventDefault();
      const routeId = anchor.matches('.tree-node') && target.routeId === state.currentRouteId
        ? 'home' : target.routeId;
      void navigateWithTransition(routeId);
    });

    global.addEventListener('popstate', () => {
      void navigateWithTransition(config.getRouteIdFromPath(global.location.pathname), { silent: true });
    });
  }

  function installProjectTooltips() {
    const tooltip = doc.createElement('div');
    tooltip.id = 'project-tooltip';
    tooltip.className = 'project-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    doc.body.appendChild(tooltip);
    let trigger = null, showTimer = null, hideTimer = null;

    function hide() {
      global.clearTimeout(showTimer);
      global.clearTimeout(hideTimer);
      trigger = null;
      tooltip.removeAttribute('data-open');
    }

    function show(element, immediate = false) {
      hide();
      trigger = element;
      const reveal = () => {
        if (trigger !== element || !element.isConnected) return;
        tooltip.textContent = element.dataset.tooltip;
        const box = element.getBoundingClientRect();
        const tip = tooltip.getBoundingClientRect();
        const left = Math.max(12, Math.min(global.innerWidth - tip.width - 12,
          box.left + (box.width - tip.width) / 2));
        const above = box.top - tip.height - 10;
        const top = above >= 12 ? above :
          Math.max(12, Math.min(box.bottom + 10, global.innerHeight - tip.height - 12));
        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
        tooltip.setAttribute('data-open', '');
      };
      if (immediate) reveal();
      else showTimer = global.setTimeout(reveal, 150);
    }

    function scheduleHide() {
      global.clearTimeout(hideTimer);
      hideTimer = global.setTimeout(() => {
        if (trigger === doc.activeElement || trigger?.matches(':hover') ||
            tooltip.matches(':hover')) return;
        hide();
      }, 100);
    }

    doc.addEventListener('pointerover', event => {
      if (event.pointerType === 'touch') return;
      const element = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null;
      if (element && element !== trigger) show(element);
    });
    doc.addEventListener('pointerout', event => {
      if (trigger?.contains(event.target)) scheduleHide();
    });
    doc.addEventListener('focusin', event => {
      const element = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null;
      if (element) show(element, true);
    });
    doc.addEventListener('focusout', event => {
      if (trigger?.contains(event.target)) scheduleHide();
    });
    tooltip.addEventListener('pointerenter', () => global.clearTimeout(hideTimer));
    tooltip.addEventListener('pointerleave', scheduleHide);
    doc.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
    doc.addEventListener('click', hide);
    global.addEventListener('scroll', hide, { capture: true, passive: true });
    global.addEventListener('resize', hide);
    global.addEventListener('d4da:routechange', hide);
  }

  function installEmailCopy() {
    if (!shell.contactCopy) return;
    const email = 'x@d4da.com';

    shell.contactCopy.addEventListener('click', async function() {
      try {
        if (global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
          await global.navigator.clipboard.writeText(email);
        } else {
          throw new Error('Clipboard API unavailable');
        }
        shell.contactCopy.textContent = 'Copied';
      } catch {
        global.prompt('Copy email address:', email);
        shell.contactCopy.textContent = 'Copied';
      }
      global.setTimeout(function() {
        shell.contactCopy.textContent = 'Copy';
      }, 1400);
    });
  }

  function installTypewriter() {
    const sceneHeader = doc.createElement('header');
    sceneHeader.className = 'scene-header';
    const motto = doc.createElement('h1');
    const aboutLink = doc.createElement('a');
    aboutLink.href = '/about/';
    aboutLink.textContent = 'Design for extensibility. Qualify for depth.';
    motto.appendChild(aboutLink);
    const explanation = doc.createElement('p');
    explanation.id = 'scene-explanation';
    explanation.textContent = 'We build software on shared foundations, then judge each project by demonstrated behavior.';
    sceneHeader.append(motto, explanation);
    doc.body.appendChild(sceneHeader);
    const atmos = config.atmospheres;
    if (!atmos || atmos.length < 2) return;

    typewriterEl = doc.createElement('div');
    typewriterEl.className = 'tree-subtitle';
    const phrase = doc.createElement('span');
    phrase.className = 'tree-subtitle-phrase';
    const textSpan = doc.createElement('span');
    textSpan.className = 'tree-subtitle-text';
    phrase.appendChild(textSpan);
    const cursor = doc.createElement('span');
    cursor.className = 'tree-cursor';
    cursor.textContent = '|';
    cursor.setAttribute('aria-hidden', 'true');
    phrase.appendChild(cursor);
    typewriterEl.appendChild(phrase);

    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'theme-toggle';
    typewriterEl.appendChild(toggle);

    let textFrame = null, cycleTimer = null;
    let plainText = '', atmosphereIndex = 0;
    let userPaused = false, pointerPaused = false;
    let sceneController = null;
    const SETTLED_MS = config.atmosphereTiming.settledMs;

    function renderStyledText(text, len = text.length) {
      const fragment = doc.createDocumentFragment();
      for (let i = 0; i < Math.min(len, text.length); i++) {
        if (i === 0 || text[i - 1] === ' ') {
          const initial = doc.createElement('b');
          initial.textContent = text[i];
          fragment.appendChild(initial);
        } else fragment.appendChild(doc.createTextNode(text[i]));
      }
      textSpan.replaceChildren(fragment);
    }

    function finishText() {
      if (textFrame !== null) global.cancelAnimationFrame(textFrame);
      textFrame = null;
      renderStyledText(plainText);
    }

    function transitionText(nextText, durationMs) {
      finishText();
      const previousText = plainText;
      const totalChars = previousText.length + nextText.length || 1;
      const startedAt = performance.now();
      plainText = nextText;
      function drawText(now) {
        const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
        const completedChars = Math.floor(progress * totalChars);
        if (completedChars < previousText.length) {
          renderStyledText(previousText, previousText.length - completedChars);
        } else renderStyledText(nextText, completedChars - previousText.length);
        textFrame = progress < 1 ? global.requestAnimationFrame(drawText) : null;
      }
      textFrame = global.requestAnimationFrame(drawText);
    }

    function shouldPause() {
      return userPaused || pointerPaused || reducedRouteMotion.matches || doc.hidden ||
        state.currentRouteId === 'about' ||
        Boolean(doc.activeElement?.closest('.tree-leaf[data-node-id], .mesh-project[data-node-id]'));
    }

    function updateControl() {
      toggle.disabled = reducedRouteMotion.matches;
      toggle.textContent = reducedRouteMotion.matches ? 'Still' : userPaused ? 'Resume' : 'Pause';
      toggle.setAttribute('aria-label', reducedRouteMotion.matches ?
        'Theme rotation off for reduced motion' : userPaused ? 'Resume theme rotation' : 'Pause theme rotation');
      toggle.setAttribute('aria-pressed', String(userPaused || reducedRouteMotion.matches));
      typewriterEl.classList.toggle('is-paused', shouldPause());
    }

    function schedule(delay = SETTLED_MS) {
      global.clearTimeout(cycleTimer);
      cycleTimer = null;
      updateControl();
      if (sceneController) sceneController.scene.paused = shouldPause();
      if (!shouldPause()) cycleTimer = global.setTimeout(cycle, delay);
    }

    function cycle() {
      if (shouldPause()) return schedule();
      if (global.SimulatteWorldRuntime?.isWormholeActive?.()) return schedule();
      if (sceneController && (!sceneController.complete || !sceneController.scene.passDone)) return schedule(250);
      if (sceneController) {
        const themeId = sceneController.nextThemeId();
        const candidates = atmos.map((preset, index) => ({ preset, index })).filter(row => row.preset.themeId === themeId);
        atmosphereIndex = candidates[Math.floor(sceneController.sceneRandom() * candidates.length)].index;
      } else atmosphereIndex = (atmosphereIndex + 1) % atmos.length;
      const next = atmos[atmosphereIndex];
      sceneController?.begin(next.themeId, reducedRouteMotion.matches);
      const timing = config.atmosphereTiming;
      const durationMs = timing.transitionMinMs + Math.random() *
        (timing.transitionMaxMs - timing.transitionMinMs);
      global.SimulatteWorldRuntime?.setAtmosphere(atmosphereIndex, durationMs);
      state.activeThemeId = next.themeId;
      syncProjectTheme();
      transitionText(next.tagline, durationMs);
      schedule(sceneController ? sceneController.scene.duration * 1000 : durationMs + SETTLED_MS);
    }

    function interactionChanged() {
      if (shouldPause()) finishText();
      schedule();
    }

    toggle.addEventListener('click', () => {
      userPaused = !userPaused;
      interactionChanged();
    });
    doc.addEventListener('pointerover', event => {
      if (event.pointerType === 'touch') return;
      if (event.target instanceof Element && event.target.closest('.tree-leaf[data-node-id], .mesh-project[data-node-id]')) {
        pointerPaused = true;
        interactionChanged();
      }
    });
    doc.addEventListener('pointerout', event => {
      if (!pointerPaused || !(event.target instanceof Element) ||
          !event.target.closest('.tree-leaf[data-node-id], .mesh-project[data-node-id]')) return;
      pointerPaused = event.relatedTarget instanceof Element &&
        Boolean(event.relatedTarget.closest('.tree-leaf[data-node-id], .mesh-project[data-node-id]'));
      interactionChanged();
    });
    doc.addEventListener('focusin', interactionChanged);
    doc.addEventListener('focusout', () => global.queueMicrotask(interactionChanged));
    doc.addEventListener('visibilitychange', interactionChanged);
    global.addEventListener('d4da:routechange', () => {
      pointerPaused = false;
      interactionChanged();
    });
    reducedRouteMotion.addEventListener('change', motionChanged);

    function motionChanged() {
      if (reducedRouteMotion.matches) {
        // A complete, useful phrase and matching links; no automatic rotation.
        atmosphereIndex = atmos.findIndex(preset => preset.themeId === 'depth');
        sceneController?.begin('depth', true);
        state.activeThemeId = atmos[atmosphereIndex].themeId;
        plainText = atmos[atmosphereIndex].tagline;
        finishText();
        syncProjectTheme();
      }
      interactionChanged();
    }
    motionChanged();
    import('./d4da-scenes.js').then(({ createSceneController }) => {
      const seed = new URL(global.location.href).searchParams.get('seed') ||
        String(global.crypto.getRandomValues(new Uint32Array(1))[0]);
      sceneController = createSceneController(seed, Object.keys(config.projectThemes));
      global.D4DAScenes = sceneController;
      const requestedTheme = new URL(global.location.href).searchParams.get('scene');
      const initialTheme = config.projectThemes[requestedTheme] ? requestedTheme : 'depth';
      sceneController.begin(initialTheme, reducedRouteMotion.matches);
      atmosphereIndex = atmos.findIndex(preset => preset.themeId === initialTheme);
      state.activeThemeId = initialTheme;
      plainText = config.projectThemes[initialTheme].phrase;
      finishText();
      syncProjectTheme();
      schedule(sceneController.scene.duration * 1000);
    }).catch(error => console.error('[d4da.com] scene controller failed', error));
  }

  // Watch the arrival-detail card for visibility transitions; if a FLIP
  // source was stashed at click time but the panel was hidden, replay
  // the morph the moment the world runtime mounts the panel.
  function installArrivalFlipObserver() {
    if (!shell.detail || typeof MutationObserver !== 'function') return;
    const observer = new MutationObserver(function() {
      const mounted = !shell.detail.hidden;
      if (!mounted) return;
      const stashed = consumeStashedFlip();
      if (!stashed) return;
      if (!applyFlipFromRect(stashed)) return;
      emitTransitionBeam(stashed);
      doc.body.classList.remove('is-hero-transition');
      void doc.body.offsetWidth;
      doc.body.dataset.heroTransition = doc.body.dataset.heroTransition || 'node';
      doc.body.classList.add('is-hero-transition');
      if (state.heroTransitionTimer) global.clearTimeout(state.heroTransitionTimer);
      state.heroTransitionTimer = global.setTimeout(function() {
        doc.body.classList.remove('is-hero-transition');
        delete doc.body.dataset.heroTransition;
        clearFlipVars();
        state.heroTransitionTimer = null;
      }, HERO_TRANSITION_MS);
      dispatchShimmerPulse();
    });
    observer.observe(shell.detail, { attributes: true, attributeFilter: ['class', 'hidden'] });
  }

  global.addEventListener('d4da:basinlanding', event => {
    const routeId = event.detail?.routeId || null;
    state.landedBasinId = routeId;
    doc.querySelectorAll('.tree-branch[data-basin-id]').forEach(branch => {
      branch.classList.remove('is-basin-landed');
      if (branch.dataset.basinId === routeId) {
        // Restart a finite glint only on a new physical entry, never on each frame.
        void branch.offsetWidth;
        branch.classList.add('is-basin-landed');
      }
    });
  });

  installProjectTooltips();
  installNavigation();
  installEmailCopy();
  installTypewriter();
  installArrivalFlipObserver();
  applyRoute(state.currentRouteId, { replace: true, silent: true, instant: true });

  global.D4DARouteShell = {
    applyRoute,
    navigate: applyRoute,
    getCurrentRouteId: () => state.currentRouteId,
    getWorldRouteId: () => state.worldRouteId,
    getActiveNodeId: () => state.activeNodeId,
    setActiveSelection: (routeId, nodeId, options) => {
      // Runtime startup and background selection must not dismiss About.
      if (state.currentRouteId === 'about') return;
      if (routeId && routeId !== state.currentRouteId) {
        const route = config.getRoute(routeId);
        applyTheme(route);
        renderTree(route);
      }
      commitSelection(routeId || state.currentRouteId, nodeId || null, options || { silent: true });
    },
    setFallbackVisible: (visible) => {
      if (shell.fallback) {
        shell.fallback.hidden = !visible;
      }
    },
  };
})(window);
