/**
 * D4DA Pure Vanilla Entry Point
 *
 * Mounts the zero-Preact Release Workbench immediately at `/` while keeping
 * `#explorer` and `#rooms` dynamically loaded on demand.
 */
import { mountReleaseApp } from './app/release/ReleaseApp';

const rootEl = document.getElementById('app')!;
let unmountCurrent: (() => void) | null = null;
let navToken = 0;

function resolveRoute(hash: string): 'rooms' | 'explorer' | 'release' {
  if (/^#rooms(?:\/|$)/.test(hash)) return 'rooms';
  if (/^#explorer(?:\/|$)/.test(hash)) return 'explorer';
  return 'release';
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
  const token = ++navToken;
  const route = resolveRoute(window.location.hash);

  if (unmountCurrent) {
    unmountCurrent();
    unmountCurrent = null;
  }

  if (route === 'release') {
    unmountCurrent = mountReleaseApp(rootEl);
    return;
  }

  renderLoading(route === 'rooms' ? 'Opening rooms...' : 'Opening Data Explorer...');

  if (route === 'rooms') {
    const { mountRooms } = await import('./app/rooms/mount-rooms');
    if (token !== navToken) return;
    unmountCurrent = mountRooms(rootEl);
    return;
  }

  const { mountExplorer } = await import('./app/main/mount-explorer');
  if (token !== navToken) return;
  unmountCurrent = mountExplorer(rootEl);
}

window.addEventListener('hashchange', () => {
  void mountRoute();
});

void mountRoute();
