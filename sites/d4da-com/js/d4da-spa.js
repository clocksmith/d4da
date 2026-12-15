(function initD4DASPA(global) {
  const config = global.D4DARouteConfig;
  if (!config) {
    throw new Error('D4DARouteConfig must load before D4DA SPA shell.');
  }

  const doc = document;
  const brandModule = import('./d4da-brand.js?v=dialogue-20261214');
  let aboutViewPromise = null;
  let navigationRequest = 0;
  const reducedRouteMotion = global.matchMedia('(prefers-reduced-motion: reduce)');
  const aboutScrim = doc.createElement('div');
  aboutScrim.id = 'about-scrim';
  aboutScrim.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(aboutScrim);
  const shell = {
    tree: doc.getElementById('hero-tree'),
    fallback: doc.getElementById('shell-fallback'),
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

  const projectHighlightAnimations = new Map();

  function renderProjectHighlights(dt) {
    for (const [leaf, animation] of projectHighlightAnimations) {
      animation.elapsed = Math.min(1.5, animation.elapsed + dt);
      const t = reducedRouteMotion.matches ? 1 : animation.elapsed / 1.5;
      animation.value = animation.from + (animation.target - animation.from) * t;
      leaf.style.setProperty('--project-activation', animation.value.toFixed(4));
    }
  }

  function syncProjectTheme() {
    const themeId = global.D4DAScenes?.scene.themeId || null;
    state.activeThemeId = themeId;
    const theme = config.projectThemes[themeId];
    doc.querySelectorAll('.mesh-project[data-node-id]').forEach(leaf => {
      const target = Number(Boolean(theme?.nodeIds.includes(leaf.dataset.nodeId)));
      const previous = projectHighlightAnimations.get(leaf);
      if (!previous || previous.target !== target) {
        projectHighlightAnimations.set(leaf, { from: previous?.value ?? target, value: previous?.value ?? target, target, elapsed: 0 });
      }
      if (reducedRouteMotion.matches) {
        const animation = projectHighlightAnimations.get(leaf);
        animation.value = target;
        leaf.style.setProperty('--project-activation', String(target));
      }
      leaf.classList.toggle('is-theme-match', Boolean(target));
    });
    if (shell.tree) shell.tree.dataset.theme = state.activeThemeId || 'neutral';
  }

  function renderTree(route) {
    clearChildren(shell.tree);
    shell.tree.dataset.renderedRoute = route.id;
    let projects = doc.getElementById('mesh-projects');
    if (!projects) {
      projects = doc.createElement('nav');
      projects.id = 'mesh-projects';
      projects.className = 'mesh-projects';
      projects.setAttribute('aria-label', 'Project destinations on the mesh');
      doc.body.appendChild(projects);
    }
    projects.replaceChildren();
    let index = 0;
    for (const routeId of config.treeRouteOrder) {
      for (const project of config.getRoute(routeId).nodes) {
        const link = doc.createElement('a');
        link.className = 'mesh-project';
        link.href = project.destinations[0].url;
        link.dataset.nodeId = project.id;
        link.dataset.routeId = routeId;
        link.dataset.tooltip = project.tooltip || project.deck;
        const label = doc.createElement('span');
        label.id = 'mesh-label-' + project.id;
        label.className = 'project-label';
        label.textContent = project.label;
        const description = doc.createElement('span');
        description.id = 'mesh-description-' + project.id;
        description.className = 'sr-only';
        description.textContent = link.dataset.tooltip;
        link.setAttribute('aria-labelledby', label.id);
        link.setAttribute('aria-describedby', description.id);
        // Six destinations sit on the vertices of a flat-topped hexagon,
        // clockwise from the upper left.
        const angle = (index * 60 - 120) * Math.PI / 180;
        link.style.setProperty('--hex-x', Math.cos(angle).toFixed(4));
        link.style.setProperty('--hex-y', Math.sin(angle).toFixed(4));
        link.append(label, description);
        projects.appendChild(link);
        index++;
      }
    }
    syncProjectTheme();
  }

  function applyTheme(route) {
    const mark = '0xD4DA';
    doc.title = route.id === 'home' ? (route.metaTitle || mark) : `${route.titleLong} | ${mark}`;
    doc.body.dataset.route = route.id;
    const aboutLink = doc.querySelector('.site-header a[href="/about/"]');
    if (route.id === 'about') aboutLink?.setAttribute('aria-current', 'page');
    else aboutLink?.removeAttribute('aria-current');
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
      import('./d4da-about-view.js?v=dialogue-20261214'),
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
    if (routeId === 'about') await ensureAboutView();
    if (request === navigationRequest) await applyRoute(routeId, options);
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
    if (route.id !== 'about' && shell.tree.dataset.renderedRoute !== route.id) renderTree(route);
    commitSelection(route.id, nextNodeId, {
      silent,
      kind: nextNodeId ? 'node' : 'route',
      skipAnimation: Boolean(options && options.suppressHeroTransition),
    });
    const aboutReady = syncAboutView(route, options);
    const description = doc.querySelector('meta[name="description"]');
    if (description) description.content = route.metaDescription || route.deck;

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

  function installSiteHeader() {
    const header = doc.createElement('header');
    header.className = 'site-header';
    const navigation = doc.createElement('nav');
    navigation.setAttribute('aria-label', 'Main navigation');
    const brand = doc.createElement('a');
    brand.className = 'site-brand';
    brand.href = '/';
    brand.setAttribute('aria-label', 'D4DA home');
    brand.textContent = '0xD4DA';
    const about = doc.createElement('a');
    about.className = 'site-header-link';
    about.href = '/about/';
    about.textContent = 'About';
    const contact = doc.querySelector('.contact-pill-mailto');
    contact.className = 'site-header-link';
    contact.title = 'x@d4da.com';
    contact.textContent = 'Contact';
    navigation.append(brand, about, contact);
    header.appendChild(navigation);
    doc.body.appendChild(header);
    doc.querySelector('.contact-row')?.remove();
    brandModule.then(({ mountBrand }) => mountBrand(brand));
  }

  let overProject = false;
  let sceneLine, sceneBack, sceneForward, sceneProgress, sceneCountdown;
  let sceneViewKey = '';
  let captionAnimation = null;
  const CAPTION_ANIMATION_MS = 400;
  let brandSceneRevision = -1;

  function syncScenePause() {
    const controller = global.D4DAScenes;
    if (!controller) return;
    controller.scene.paused = overProject || reducedRouteMotion.matches ||
      doc.hidden || state.currentRouteId === 'about' ||
      Boolean(doc.activeElement?.closest('.mesh-project[data-node-id]'));
    renderSceneProgress(controller);
  }

  function renderSceneProgress(controller) {
    const passing = Boolean(global.SimulatteWorldRuntime?.isWormholeActive());
    const seconds = Math.max(0, Math.ceil(controller.scene.duration - controller.scene.elapsed));
    const progress = Math.min(1, controller.scene.elapsed / controller.scene.duration);
    const label = reducedRouteMotion.matches ? 'Still' : controller.scene.paused ? 'Paused' :
      passing ? 'Changing view' : controller.scene.clockBlocked ? 'Paused' : controller.scene.endsPass ? 'Pass ends in ' + seconds + 's' : 'Next in ' + seconds + 's';
    sceneProgress.style.setProperty('--scene-progress', progress.toFixed(4));
    sceneProgress.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    if (sceneCountdown.textContent !== label) {
      sceneCountdown.textContent = label;
      sceneProgress.setAttribute('aria-valuetext', label);
    }
  }

  function renderCaption(caption, dt) {
    const first = !sceneLine.hasAttribute('data-caption');
    const changed = sceneLine.dataset.caption !== caption;
    if (changed) {
      captionAnimation = first || reducedRouteMotion.matches ? null :
        { from: sceneLine.textContent, to: caption, elapsed: 0 };
      sceneLine.dataset.caption = caption;
      sceneLine.setAttribute('aria-label', caption);
      if (!captionAnimation) sceneLine.textContent = caption;
    }
    if (reducedRouteMotion.matches) {
      captionAnimation = null;
      sceneLine.textContent = caption;
      return;
    }
    if (!captionAnimation) return;
    if (!changed) captionAnimation.elapsed = Math.min(CAPTION_ANIMATION_MS, captionAnimation.elapsed + dt * 1000);
    const { from, to, elapsed } = captionAnimation;
    const completed = Math.floor((from.length + to.length) * elapsed / CAPTION_ANIMATION_MS);
    sceneLine.textContent = completed < from.length ? from.slice(0, from.length - completed) : to.slice(0, completed - from.length);
    if (elapsed >= CAPTION_ANIMATION_MS) { sceneLine.textContent = to; captionAnimation = null; }
  }

  function renderScene(dt = 0) {
    const controller = global.D4DAScenes;
    if (!controller || !sceneLine) return;
    renderSceneProgress(controller);
    const identity = config.projectThemes[controller.scene.themeId]?.phrase || '';
    const explanation = controller.explanation(Boolean(global.SimulatteWorldRuntime?.isWormholeActive()));
    const caption = identity && controller.scene.themeId !== 'depth' ? identity + ' — ' + explanation : explanation;
    renderCaption(caption, dt);
    renderProjectHighlights(dt);
    const key = controller.revision + '|' + controller.phase + '|' + caption;
    if (key === sceneViewKey) return;
    sceneViewKey = key;
    if (brandSceneRevision !== controller.revision) {
      if (brandSceneRevision >= 0) brandModule.then(({animateBrandTransition}) => animateBrandTransition());
      brandSceneRevision = controller.revision;
    }
    sceneBack.disabled = !controller.canGoBack;
    const header = sceneLine.closest('.scene-header');
    header.dataset.theme = controller.scene.themeId || 'neutral';
    header.dataset.phase = controller.phase;
    syncProjectTheme();
  }

  function installSceneView() {
    const header = doc.createElement('header');
    header.className = 'scene-header';
    const title = doc.createElement('h1');
    const about = doc.createElement('a');
    about.href = '/about/';
    about.textContent = config.routes.home.missionTitle;
    brandModule.then(({mountHeadingBrand}) => mountHeadingBrand(about));
    title.appendChild(about);
    sceneLine = doc.createElement('p');
    sceneLine.id = 'scene-explanation';
    sceneLine.className = 'scene-line';
    sceneLine.setAttribute('aria-live', 'off');
    const controls = doc.createElement('div');
    controls.className = 'scene-controls';
    function stepButton(label, direction) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'scene-step';
      button.textContent = label;
      button.setAttribute('aria-label', direction < 0 ? 'Previous scene' : 'Next scene');
      button.addEventListener('click', () => {
        global.D4DAScenes?.step(direction, reducedRouteMotion.matches);
        syncScenePause();
        // The runtime applies and renders the selected scene before updating this line.
      });
      return button;
    }
    sceneBack = stepButton('Back', -1);
    sceneForward = stepButton('Forward', 1);
    const timer = doc.createElement('span');
    timer.className = 'scene-timer';
    timer.setAttribute('aria-live', 'off');
    sceneProgress = doc.createElement('span');
    sceneProgress.className = 'scene-progress';
    sceneProgress.setAttribute('role', 'progressbar');
    sceneProgress.setAttribute('aria-label', 'Automatic scene progress');
    sceneProgress.setAttribute('aria-valuemin', '0');
    sceneProgress.setAttribute('aria-valuemax', '100');
    const fill = doc.createElement('span');
    fill.className = 'scene-progress-fill';
    sceneProgress.appendChild(fill);
    sceneCountdown = doc.createElement('span');
    sceneCountdown.className = 'scene-countdown';
    sceneCountdown.setAttribute('aria-hidden', 'true');
    timer.append(sceneProgress, sceneCountdown);
    controls.append(sceneBack, timer, sceneForward);
    const mission = doc.createElement('p');
    mission.className = 'scene-mission';
    mission.textContent = config.routes.home.deck;
    const featured = doc.createElement('nav');
    featured.className = 'scene-featured';
    featured.setAttribute('aria-label', 'Start here');
    for (const item of config.routes.home.featured) {
      const link = doc.createElement('a');
      link.href = item.url;
      link.textContent = item.label;
      featured.appendChild(link);
    }
    header.append(title, mission, featured, sceneLine, controls);
    doc.body.appendChild(header);
    doc.addEventListener('pointerover', event => {
      if (event.pointerType !== 'touch' && event.target instanceof Element &&
          event.target.closest('.mesh-project[data-node-id]')) {
        overProject = true; syncScenePause();
      }
    });
    doc.addEventListener('pointerout', event => {
      if (!overProject || !(event.target instanceof Element) ||
          !event.target.closest('.mesh-project[data-node-id]')) return;
      overProject = event.relatedTarget instanceof Element &&
        Boolean(event.relatedTarget.closest('.mesh-project[data-node-id]'));
      syncScenePause();
    });
    doc.addEventListener('focusin', syncScenePause);
    doc.addEventListener('focusout', () => global.queueMicrotask(syncScenePause));
    doc.addEventListener('visibilitychange', syncScenePause);
    global.addEventListener('d4da:routechange', () => { overProject = false; syncScenePause(); });
    reducedRouteMotion.addEventListener('change', () => {
      if (reducedRouteMotion.matches && global.D4DAScenes) {
        global.D4DAScenes.begin(global.D4DAScenes.scene.themeId, true);
        renderScene();
      }
      syncScenePause();
    });
    import('./d4da-scenes.js').then(({ createSceneController }) => {
      const url = new URL(global.location.href);
      const seed = url.searchParams.get('seed') || String(global.crypto.getRandomValues(new Uint32Array(1))[0]);
      const initial = config.projectThemes[url.searchParams.get('scene')] ? url.searchParams.get('scene') : null;
      global.D4DAScenes = createSceneController(seed, Object.keys(config.projectThemes));
      global.D4DAScenes.begin(initial, reducedRouteMotion.matches);
      syncScenePause(); renderScene();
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
  installSiteHeader();
  installSceneView();
  installArrivalFlipObserver();
  applyRoute(state.currentRouteId, { replace: true, silent: true, instant: true });

  global.D4DARouteShell = {
    applyRoute,
    renderScene,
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
  void ensureAboutView().catch(error => console.error('[d4da.com] About preload failed', error));
})(window);
