const EXPLORER_SEARCH_KEY = 'd4da_explorer_search';

export type AppRouteHash = '' | '#explorer' | '#rooms' | '#release';

function isExplorerHash(hash: string): boolean {
  const normalized = hash.toLowerCase();
  return normalized === '' || normalized === '#' || normalized === '#explorer';
}

/**
 * Push a clean route URL across Explorer, Forecast rooms, and EIA Release while
 * preserving the user's active Explorer comparison query across tab switches.
 */
export function navigateRoute(hash: AppRouteHash): void {
  const currentlyOnExplorer = isExplorerHash(window.location.hash);
  const goingToExplorer = isExplorerHash(hash);
  let search = '';
  try {
    if (currentlyOnExplorer && !goingToExplorer) {
      if (window.location.search.includes('series=')) {
        sessionStorage.setItem(EXPLORER_SEARCH_KEY, window.location.search);
      } else {
        sessionStorage.removeItem(EXPLORER_SEARCH_KEY);
      }
    }
    if (goingToExplorer) {
      if (currentlyOnExplorer) {
        search = window.location.search;
      } else {
        const saved = sessionStorage.getItem(EXPLORER_SEARCH_KEY);
        if (saved && saved.startsWith('?') && saved.includes('series=')) {
          search = saved;
        }
      }
    }
  } catch {
    // Ignore storage restriction errors.
  }
  const target = goingToExplorer ? `${window.location.pathname}${search}` : `${window.location.pathname}${hash}`;
  window.history.pushState(null, '', target);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
