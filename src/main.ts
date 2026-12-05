/**
 * D4DA Pure Vanilla Entry Point
 *
 * Mounts Data Explorer directly at `/` (and preserves `?call=<id>` / `#release`
 * and `#rooms` routes on demand).
 */
import { mountExplorer } from './app/main/mount-explorer';

type AppRoute = 'rooms' | 'explorer' | 'release';

const rootEl = document.getElementById('app')!;
let unmountCurrent: (() => void) | null = null;
let navToken = 0;
let activeRoute: AppRoute | null = null;
let activeSearch = '';

function resolveRoute(hash: string, search: string): AppRoute {
  if (/^#rooms(?:\/|$)/.test(hash)) return 'rooms';
  if (/^#release(?:\/|$)/.test(hash) || new URLSearchParams(search).has('call')) return 'release';
  return 'explorer';
}

function renderLoading(message: string): void {
  const wrap = document.createElement('div');
  wrap.className = 'd4-page';
  wrap.setAttribute('role', 'status');
  const inner = document.createElement('div');
  inner.className = 'd4-container d4-text-muted d4-mono';
  inner.textContent = message;
  wrap.appendChild(inner);
  rootEl.replaceChildren(wrap);
}

async function mountRoute(): Promise<void> {
  const currentSearch = window.location.search;
  const route = resolveRoute(window.location.hash, currentSearch);
  if (
    route === activeRoute &&
    (route !== 'release' || currentSearch === activeSearch)
  ) {
    return;
  }

  const token = ++navToken;
  activeRoute = route;
  activeSearch = currentSearch;

  if (unmountCurrent) {
    unmountCurrent();
    unmountCurrent = null;
  }

  if (route === 'explorer') {
    unmountCurrent = mountExplorer(rootEl);
    return;
  }

  renderLoading(route === 'rooms' ? 'Opening Forecast rooms...' : 'Opening EIA Release...');

  if (route === 'rooms') {
    const { mountRooms } = await import('./app/rooms/mount-rooms');
    if (token !== navToken) return;
    rootEl.replaceChildren();
    unmountCurrent = mountRooms(rootEl);
    return;
  }

  const { mountReleaseApp } = await import('./app/release/ReleaseApp');
  if (token !== navToken) return;
  rootEl.replaceChildren();
  unmountCurrent = mountReleaseApp(rootEl);
}

window.addEventListener('hashchange', () => {
  void mountRoute();
});

window.addEventListener('popstate', () => {
  void mountRoute();
});

void mountRoute();
