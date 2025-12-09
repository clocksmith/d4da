/**
 * Data Module (Phase 6: P2P-First Architecture)
 *
 * Bootstrap data, fetchers, and utilities for seeding the D4DA catalog.
 * Includes unified P2P-first fetch interface that prioritizes cache and peer-to-peer
 * before falling back to API sources.
 *
 * @see TODO.md Section 1.4 "Bootstrap Data"
 */

// Bootstrap feeds
export {
  BOOTSTRAP_ADDRESS,
  PLACEHOLDER_CID,
  ORIGIN_ONLY_CID,
  isOriginOnly,
  getBootstrapFeeds,
  getBootstrapFeedByName,
  getBootstrapFeedsByCategory,
  createBitcoinFeed,
  createGoldFeed,
  createGSCPIFeed,
  createFedFundsRateFeed,
  createCPIFeed,
  createUnemploymentRateFeed,
  createEthereumFeed,
  createSolanaFeed,
  createNYCWeatherFeed,
  createLAWeatherFeed,
  createChicagoWeatherFeed,
} from './bootstrap';

// Individual API fetchers (legacy direct access)
export { FREDFetcher, type FREDSeries, type FREDObservation } from './fetchers/fred';
export { CoinbaseFetcher, type CoinbaseCandle } from './fetchers/coinbase';

// Unified P2P-first fetch interface (Phase 6)
export {
  // Main fetch functions
  fetchData,
  fetchJSON,
  parseJSON,

  // Fetch statistics
  getFetchStats,
  resetFetchStats,

  // Types
  type FetchOptions,
  type FetchResult,
  type FetchSource,
  type FeedFetchMetadata,
  type FetchStats,
} from './fetchers';

// License-aware enforcement helpers
export type { LicenseInfo, LicenseType } from '../catalog/types';
