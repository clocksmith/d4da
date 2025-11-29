/**
 * Data Module
 *
 * Bootstrap data, fetchers, and utilities for seeding the D4DA catalog.
 *
 * @see TODO.md Section 1.4 "Bootstrap Data"
 */

export {
  BOOTSTRAP_ADDRESS,
  PLACEHOLDER_CID,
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

export { FREDFetcher, type FREDSeries, type FREDObservation } from './fetchers/fred';
export { CoinbaseFetcher, type CoinbaseCandle } from './fetchers/coinbase';
