export type SeriesRoute = 'api' | 'p2p' | 'cache' | 'demo';

/**
 * Bundled examples are presentation artifacts, never archive/cache entries.
 */
export function shouldPersistFetchedSeries(route: SeriesRoute): boolean {
  return route !== 'demo';
}
