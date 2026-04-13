import { ROUTES, getRouteConfig, SYSTEM_NODES } from './route-config.js';
import { SharedWorldRenderer } from './mesh-renderer.js';

const ROUTE_STORAGE_KEY = 'd4da-route:last';

const shell = {
  nav: document.getElementById('primary-nav'),
  status: document.getElementById('route-status-pill'),
  capability: document.getElementById('route-capability-pill'),
  eyebrow: document.getElementById('hero-eyebrow'),
  title: document.getElementById('hero-title'),
  deck: document.getElementById('hero-dek'),
  actions: document.getElementById('hero-actions'),
  panels: document.getElementById('hero-grid'),
  telemetryIntro: document.getElementById('telemetry-intro'),
  telemetry: document.getElementById('telemetry-grid'),
  notes: document.getElementById('notes-grid'),
  routeStatus: document.getElementById('route-status'),
  sceneIndex: document.getElementById('scene-index-list'),
  hoverLabel: document.getElementById('hover-readout-label'),
  hoverTitle: document.getElementById('hover-readout-title'),
  hoverCopy: document.getElementById('hover-readout-copy'),
  hoverLink: document.getElementById('hover-readout-link'),
  fallback: document.getElementById('shell-fallback'),
};

const routeId = document.body.dataset.route || 'home';
const route = getRouteConfig(routeId);
const previousRouteId = sessionStorage.getItem(ROUTE_STORAGE_KEY);

document.title = `${route.titleLong} | D4DA`;
document.documentElement.style.setProperty('--bg', route.scene.background);
document.documentElement.style.setProperty('--bg-panel', 'rgba(7, 9, 16, 0.46)');
document.documentElement.style.setProperty('--bg-panel-strong', 'rgba(8, 10, 18, 0.88)');
document.documentElement.style.setProperty('--accent', route.scene.panelAccent);
document.documentElement.style.setProperty('--accent-soft', `rgba(${Math.round(route.scene.accent[0] * 255)}, ${Math.round(route.scene.accent[1] * 255)}, ${Math.round(route.scene.accent[2] * 255)}, 0.12)`);

function rememberRoute(href) {
  if (!href) return;
  try {
    const target = new URL(href, window.location.href);
    if (target.origin === window.location.origin) {
      sessionStorage.setItem(ROUTE_STORAGE_KEY, routeId);
    }
  } catch {}
}

function linkForAction(item, className = '') {
  const anchor = document.createElement('a');
  anchor.href = item.href;
  anchor.textContent = item.label;
  anchor.className = className;
  if (item.primary) {
    anchor.classList.add('is-primary');
  }
  if (item.external) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  } else {
    anchor.addEventListener('click', () => rememberRoute(item.href));
  }
  return anchor;
}

function populateNav() {
  const items = [
    { id: 'home', label: 'World', href: '/' },
    { id: 'doe', label: 'Doe', href: '/doe/' },
    { id: 'doppler', label: 'Doppler', href: '/doppler/' },
    { id: 'reploid', label: 'Reploid', href: '/reploid/' },
    { id: 'data', label: 'Data', href: '/data/' },
    { id: '256one', label: '256.one', href: 'https://256.one', external: true },
  ];
  for (const item of items) {
    const anchor = document.createElement('a');
    anchor.href = item.href;
    anchor.textContent = item.label;
    if (item.id === routeId) {
      anchor.classList.add('is-active');
    }
    if (item.external) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    } else {
      anchor.addEventListener('click', () => rememberRoute(item.href));
    }
    shell.nav.appendChild(anchor);
  }
}

function populateRouteShell() {
  shell.status.textContent = route.status;
  shell.capability.textContent = route.colorwayLabel;
  shell.eyebrow.textContent = route.eyebrow;
  shell.title.textContent = route.title;
  shell.deck.textContent = route.deck;
  shell.telemetryIntro.textContent = route.telemetryIntro;

  for (const item of route.actions) {
    shell.actions.appendChild(linkForAction(item));
  }

  for (const item of route.panels) {
    const article = document.createElement('article');
    article.className = 'hero-card';
    article.innerHTML = `
      <span class="hero-card-label">${item.label}</span>
      <strong class="hero-card-value">${item.value}</strong>
      <span class="hero-card-caption">${item.caption}</span>
    `;
    shell.panels.appendChild(article);
  }

  for (const item of route.telemetry) {
    const article = document.createElement('article');
    article.className = 'telemetry-item';
    article.innerHTML = `
      <span class="telemetry-item-label">${item.label}</span>
      <strong class="telemetry-item-value">${item.value}</strong>
      <span class="telemetry-item-caption">${item.caption}</span>
    `;
    shell.telemetry.appendChild(article);
  }

  for (const item of route.notes) {
    const article = document.createElement('article');
    article.className = 'note-card';
    article.innerHTML = `
      <h3>${item.title}</h3>
      <p>${item.body}</p>
    `;
    shell.notes.appendChild(article);
  }

  for (const item of route.routeStatus) {
    const row = document.createElement('div');
    row.className = 'route-status-item';
    row.innerHTML = `<span>${item.label}</span><strong>${item.value}</strong>`;
    shell.routeStatus.appendChild(row);
  }

  for (const node of SYSTEM_NODES) {
    const routeNode = ROUTES[node.route];
    const article = document.createElement('article');
    article.className = `scene-index-item${node.route === routeId ? ' is-active' : ''}`;
    const link = document.createElement('a');
    link.className = 'scene-node-link';
    link.href = node.path;
    link.textContent = routeNode.title;
    link.addEventListener('click', () => rememberRoute(node.path));
    article.appendChild(link);
    const meta = document.createElement('p');
    meta.className = 'scene-node-meta';
    meta.textContent = node.summary;
    article.appendChild(meta);
    shell.sceneIndex.appendChild(article);
  }
}

function setHover(marker) {
  if (!marker) {
    shell.hoverLabel.textContent = 'Field Readout';
    shell.hoverTitle.textContent = route.titleLong;
    shell.hoverCopy.textContent = route.scene.hoverCopy;
    shell.hoverLink.href = route.actions[0]?.href || route.path;
    shell.hoverLink.textContent = route.actions[0]?.label || 'Hold route';
    if (route.actions[0]?.external) {
      shell.hoverLink.target = '_blank';
      shell.hoverLink.rel = 'noopener noreferrer';
    } else {
      shell.hoverLink.removeAttribute('target');
      shell.hoverLink.removeAttribute('rel');
    }
    return;
  }
  shell.hoverLabel.textContent = 'Field Readout';
  shell.hoverTitle.textContent = marker.label;
  shell.hoverCopy.textContent = marker.summary;
  shell.hoverLink.href = marker.path;
  shell.hoverLink.textContent = `Open ${marker.label}`;
  shell.hoverLink.removeAttribute('target');
  shell.hoverLink.removeAttribute('rel');
}

populateNav();
populateRouteShell();
setHover(null);

const renderer = new SharedWorldRenderer({
  canvas: document.getElementById('world-canvas'),
  overlayCanvas: document.getElementById('overlay-canvas'),
  route,
  previousRouteId,
  onMarkerHover: setHover,
  onMarkerClick: (marker) => {
    rememberRoute(marker.path);
    window.location.href = marker.path;
  },
});

if (previousRouteId && ROUTES[previousRouteId]) {
  renderer.setTransitionSource(ROUTES[previousRouteId]);
}

renderer.start();
shell.fallback.hidden = renderer.capability !== 'fallback';

for (const anchor of document.querySelectorAll('a[href]')) {
  anchor.addEventListener('click', () => rememberRoute(anchor.href));
}
