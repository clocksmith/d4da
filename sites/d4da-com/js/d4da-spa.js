(function initD4DASPA(global) {
  const config = global.D4DARouteConfig;
  if (!config) {
    throw new Error('D4DARouteConfig must load before D4DA SPA shell.');
  }

  const doc = document;
  const shell = {
    tree: doc.getElementById('hero-tree'),
    fallback: doc.getElementById('shell-fallback'),
    contactCopy: doc.getElementById('contact-copy'),
    detail: doc.getElementById('detail'),
    detailSource: doc.getElementById('detailSource'),
  };

  const state = {
    currentRouteId: config.getRouteIdFromPath(global.location.pathname),
    activeNodeId: null,
    heroTransitionTimer: null,
    lastHeroTransitionMs: 0,
  };

  const HERO_TRANSITION_MS = 520;
  const HERO_TRANSITION_DEBOUNCE_MS = 120;

  global.D4DARouteState = state;

  var typewriterEl = null;

  var aRotation = { angle: 0, spinning: false, el: null, raf: null };
  var A_SPIN_SPEED = 360; // degrees per second

  var fourSupState = { left: false }; // alternates exponent position each hover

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

  function tickARotation(now) {
    if (!aRotation.el) return;
    if (!aRotation._lastTime) aRotation._lastTime = now;
    var dt = (now - aRotation._lastTime) / 1000;
    aRotation._lastTime = now;

    if (aRotation.spinning) {
      aRotation.angle += A_SPIN_SPEED * dt;
    } else {
      // Rotate back toward 0 (nearest full turn or 0)
      var target = Math.round(aRotation.angle / 360) * 360;
      if (target === aRotation.angle) target = 0;
      // Find shortest path to a resting position (multiple of 360 or 0)
      var nearest = Math.round(aRotation.angle / 360) * 360;
      var diff = nearest - aRotation.angle;
      if (Math.abs(diff) < 0.5) {
        aRotation.angle = 0;
        aRotation.el.style.transform = 'rotateY(0deg)';
        aRotation.raf = null;
        aRotation._lastTime = 0;
        return;
      }
      aRotation.angle += diff * Math.min(1, dt * 4);
    }

    aRotation.el.style.transform = 'rotateY(' + aRotation.angle + 'deg)';
    aRotation.raf = global.requestAnimationFrame(tickARotation);
  }

  function startARotation() {
    aRotation.spinning = true;
    if (!aRotation.raf) {
      aRotation._lastTime = 0;
      aRotation.raf = global.requestAnimationFrame(tickARotation);
    }
  }

  function stopARotation() {
    aRotation.spinning = false;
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
      nodeEl.classList.toggle('is-active', nodeEl.dataset.routeId === routeId);
    });

    doc.querySelectorAll('.tree-leaf[data-node-id]').forEach(function(leafEl) {
      var isActive = Boolean(nodeId && leafEl.dataset.nodeId === nodeId);
      leafEl.classList.toggle('is-active', isActive);
      leafEl.setAttribute('aria-pressed', isActive ? 'true' : 'false');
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
    if (changed && !(options && options.silent)) {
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

  function renderTree(route) {
    clearChildren(shell.tree);

    var root = doc.createElement('a');
    root.href = '/';
    root.className = 'tree-root';

    var prefix = doc.createElement('span');
    prefix.className = 'tree-root-hex';
    prefix.textContent = '0x';
    root.appendChild(prefix);

    var spanD1 = doc.createElement('span');
    spanD1.className = 'tree-root-d tree-root-d1';
    spanD1.textContent = 'D';
    root.appendChild(spanD1);

    var fourWrap = doc.createElement('span');
    fourWrap.className = 'tree-root-four';
    var fourBase = doc.createElement('span');
    fourBase.className = 'tree-root-four-base';
    fourBase.textContent = '4';
    var fourSup = doc.createElement('span');
    fourSup.className = 'tree-root-four-sup';
    fourSup.textContent = '4';
    fourWrap.appendChild(fourBase);
    fourWrap.appendChild(fourSup);
    fourWrap.addEventListener('mouseenter', function() {
      fourSupState.left = !fourSupState.left;
      fourSup.classList.toggle('is-left', fourSupState.left);
    });
    root.appendChild(fourWrap);

    var spanD2 = doc.createElement('span');
    spanD2.className = 'tree-root-d tree-root-d2';
    spanD2.textContent = 'D';
    root.appendChild(spanD2);

    var spanA = doc.createElement('span');
    spanA.className = 'tree-root-a';
    spanA.textContent = 'A';
    aRotation.el = spanA;
    spanA.addEventListener('mouseenter', startARotation);
    spanA.addEventListener('mouseleave', stopARotation);
    root.appendChild(spanA);

    shell.tree.appendChild(root);

    if (typewriterEl) {
      shell.tree.appendChild(typewriterEl);
    }

    var branches = doc.createElement('div');
    branches.className = 'tree-branches';

    var branchRouteIds = config.routeOrder.filter(function(routeId) {
      return routeId !== 'home';
    });

    for (var i = 0; i < branchRouteIds.length; i++) {
      var routeId = branchRouteIds[i];
      var routeData = config.getRoute(routeId);
      var branch = doc.createElement('div');
      branch.className = 'tree-branch';

      var node = doc.createElement('a');
      node.className = 'tree-node';
      node.href = routeData.path;
      node.dataset.routeId = routeData.id;
      var nodeInitial = doc.createElement('b');
      nodeInitial.textContent = routeData.title[0];
      node.appendChild(nodeInitial);
      node.appendChild(doc.createTextNode(routeData.title.substring(1)));
      branch.appendChild(node);

      if (routeData.nodes && routeData.nodes.length) {
        var leaves = doc.createElement('div');
        leaves.className = 'tree-leaves';
        leaves.setAttribute('aria-label', routeData.title + ' destinations');

        routeData.nodes.forEach(function(routeNode) {
          var leaf = doc.createElement('button');
          leaf.type = 'button';
          leaf.className = 'tree-leaf';
          leaf.dataset.routeId = routeData.id;
          leaf.dataset.nodeId = routeNode.id;
          leaf.setAttribute('aria-pressed', 'false');
          leaf.textContent = routeNode.label;
          leaf.addEventListener('click', function(event) {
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
          leaves.appendChild(leaf);
        });

        branch.appendChild(leaves);
      }

      branches.appendChild(branch);
    }

    shell.tree.appendChild(branches);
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

  function applyRoute(routeId, options) {
    const replace = Boolean(options && options.replace);
    const silent = Boolean(options && options.silent);
    const skipRuntime = Boolean(options && options.skipRuntime);
    const route = config.getRoute(routeId);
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
    });

    if (!silent) {
      const currentNormalized = config.normalizePath(global.location.pathname);
      if (currentNormalized !== route.path) {
        const method = replace ? 'replaceState' : 'pushState';
        global.history[method]({ routeId: route.id }, '', route.path);
      }
    }

    if (
      !skipRuntime &&
      global.SimulatteWorldRuntime &&
      typeof global.SimulatteWorldRuntime.setRoute === 'function'
    ) {
      global.SimulatteWorldRuntime.setRoute(route.id, {
        instant: Boolean(options && options.instant),
        preserveNodeId: nextNodeId,
      });
    }
  }

  function installNavigation() {
    doc.addEventListener('click', (event) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      if (anchor.target === '_blank' || anchor.dataset.external === 'true') return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = sameOriginRouteHref(anchor.href);
      if (!target) return;

      event.preventDefault();
      const sourceRow = resolveSourceRow(anchor);
      const canRuntimeDropRoute =
        global.SimulatteWorldRuntime &&
        typeof global.SimulatteWorldRuntime.navigateToRoute === 'function' &&
        target.routeId !== state.currentRouteId;
      if (sourceRow && !canRuntimeDropRoute) {
        stashFlipSource(sourceRow);
        // Route clicks rebuild the tree, so detach the reciprocal row
        // class by passing the rect instead of the live element.
        const r = sourceRow.getBoundingClientRect();
        triggerHeroTransition('route', {
          sourceRect: { left: r.left, top: r.top, width: r.width, height: r.height },
        });
      }
      if (canRuntimeDropRoute) {
        global.SimulatteWorldRuntime.navigateToRoute(target.routeId);
        return;
      }
      applyRoute(target.routeId);
    });

    global.addEventListener('popstate', () => {
      const routeId = config.getRouteIdFromPath(global.location.pathname);
      applyRoute(routeId, { silent: true });
      if (
        global.SimulatteWorldRuntime &&
        typeof global.SimulatteWorldRuntime.setRoute === 'function'
      ) {
        global.SimulatteWorldRuntime.setRoute(routeId);
      }
    });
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
    var atmos = config.atmospheres;
    if (!atmos || atmos.length < 2) return;

    typewriterEl = doc.createElement('div');
    typewriterEl.className = 'tree-subtitle';

    var textSpan = doc.createElement('span');
    textSpan.className = 'tree-subtitle-text';
    typewriterEl.appendChild(textSpan);

    var cursor = doc.createElement('span');
    cursor.className = 'tree-cursor';
    cursor.textContent = '|';
    typewriterEl.appendChild(cursor);

    var charTimer = null;
    var plainText = '';
    var TRANSITION_MS = 1200;
    var CYCLE_MS = 4444;

    // Build shuffled order of indices 1..N-1 (skip 0 = rest)
    var shuffledOrder = [];
    for (var si = 1; si < atmos.length; si++) shuffledOrder.push(si);
    for (var si = shuffledOrder.length - 1; si > 0; si--) {
      var ri = Math.floor(Math.random() * (si + 1));
      var tmp = shuffledOrder[si];
      shuffledOrder[si] = shuffledOrder[ri];
      shuffledOrder[ri] = tmp;
    }
    var shufflePos = 0;

    // Find D_4_D_A initial positions: first char of each word
    function getAccentIndices(text) {
      var indices = {};
      var words = text.split(' ');
      var pos = 0;
      for (var w = 0; w < words.length; w++) {
        if (words[w].length > 0) {
          indices[pos] = true;
        }
        pos += words[w].length + 1;
      }
      return indices;
    }

    function renderStyledText(text, len) {
      var accents = getAccentIndices(text);
      var frag = doc.createDocumentFragment();
      for (var i = 0; i < len; i++) {
        if (accents[i]) {
          var b = doc.createElement('b');
          b.textContent = text[i];
          frag.appendChild(b);
        } else {
          frag.appendChild(doc.createTextNode(text[i]));
        }
      }
      textSpan.textContent = '';
      textSpan.appendChild(frag);
    }

    function typeText(text, msPerChar, onDone) {
      var ci = 0;
      plainText = text;
      if (!text.length) { if (onDone) onDone(); return; }
      charTimer = global.setInterval(function() {
        ci++;
        renderStyledText(text, ci);
        if (ci >= text.length) {
          global.clearInterval(charTimer);
          charTimer = null;
          if (onDone) onDone();
        }
      }, msPerChar);
    }

    function eraseText(msPerChar, onDone) {
      var len = plainText.length;
      if (!len) { if (onDone) onDone(); return; }
      charTimer = global.setInterval(function() {
        len--;
        if (len > 0) {
          renderStyledText(plainText, len);
        } else {
          textSpan.textContent = '';
          plainText = '';
        }
        if (len <= 0) {
          global.clearInterval(charTimer);
          charTimer = null;
          if (onDone) onDone();
        }
      }, msPerChar);
    }

    function nextIndex() {
      var idx = shuffledOrder[shufflePos];
      shufflePos = (shufflePos + 1) % shuffledOrder.length;
      // Re-shuffle when we've gone through all
      if (shufflePos === 0) {
        for (var si = shuffledOrder.length - 1; si > 0; si--) {
          var ri = Math.floor(Math.random() * (si + 1));
          var tmp = shuffledOrder[si];
          shuffledOrder[si] = shuffledOrder[ri];
          shuffledOrder[ri] = tmp;
        }
      }
      return idx;
    }

    function cycle() {
      var idx = nextIndex();
      var nextTagline = atmos[idx].tagline;
      var eraseLen = plainText.length;
      var typeLen = nextTagline.length;
      var totalChars = eraseLen + typeLen || 1;
      var eraseTime = Math.round(TRANSITION_MS * (eraseLen / totalChars));
      var typeTime = TRANSITION_MS - eraseTime;
      var eraseSpeed = eraseLen > 0 ? Math.max(8, Math.round(eraseTime / eraseLen)) : 0;
      var typeSpeed = typeLen > 0 ? Math.max(8, Math.round(typeTime / typeLen)) : 0;

      if (global.SimulatteWorldRuntime && global.SimulatteWorldRuntime.setAtmosphere) {
        global.SimulatteWorldRuntime.setAtmosphere(idx);
      }

      eraseText(eraseSpeed, function() {
        typeText(nextTagline, typeSpeed, function() {
          global.setTimeout(cycle, CYCLE_MS - TRANSITION_MS);
        });
      });
    }

    global.setTimeout(cycle, 2000);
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

  installNavigation();
  installEmailCopy();
  installTypewriter();
  installArrivalFlipObserver();
  applyRoute(state.currentRouteId, { replace: true, silent: true, instant: true });

  global.D4DARouteShell = {
    applyRoute,
    navigate: applyRoute,
    getCurrentRouteId: () => state.currentRouteId,
    getActiveNodeId: () => state.activeNodeId,
    setActiveSelection: (routeId, nodeId, options) => {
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
