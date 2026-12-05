export type SeriesRoute = 'api' | 'p2p' | 'cache' | 'demo' | 'file';

/**
 * Bundled examples are presentation artifacts, never archive/cache entries.
 */
export function shouldPersistFetchedSeries(route: SeriesRoute): boolean {
  return route !== 'demo' && route !== 'file';
}
