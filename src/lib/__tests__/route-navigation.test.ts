import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigateRoute } from '../route-navigation';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('navigateRoute', () => {
  let currentUrl: URL;
  let dispatched: string[];

  const applyUrl = (nextUrl: string) => {
    currentUrl = new URL(nextUrl, 'https://data.d4da.com/');
  };

  beforeEach(() => {
    applyUrl('https://data.d4da.com/?series=wti,fed&view=chart');
    dispatched = [];
    const sessionStorage = createMemoryStorage();

    class MockPopStateEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    }

    vi.stubGlobal('sessionStorage', sessionStorage);
    vi.stubGlobal('PopStateEvent', MockPopStateEvent);
    vi.stubGlobal('window', {
      get location() {
        return {
          pathname: currentUrl.pathname,
          search: currentUrl.search,
          hash: currentUrl.hash,
        };
      },
      history: {
        pushState(_state: unknown, _title: string, target: string) {
          applyUrl(target);
        },
      },
      dispatchEvent(event: { type: string }) {
        dispatched.push(event.type);
        return true;
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves Explorer comparison query across Explore -> #rooms -> #release -> Explore', () => {
    navigateRoute('#rooms');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/#rooms');

    navigateRoute('#release');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/#release');

    navigateRoute('#explorer');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/?series=wti,fed&view=chart');
    expect(dispatched).toEqual(['popstate', 'popstate', 'popstate']);
  });

  it('does not let Release ?series=eia-natgas overwrite saved Explorer comparison when navigating #release -> #rooms -> Explore', () => {
    navigateRoute('#release');
    applyUrl('/?series=eia-natgas&range=12w#release');

    navigateRoute('#rooms');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/#rooms');

    navigateRoute('');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/?series=wti,fed&view=chart');
  });

  it('preserves current Explorer query when clicking Explore while already on Explore', () => {
    navigateRoute('#explorer');
    expect(`${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`).toBe('/?series=wti,fed&view=chart');
  });
});
