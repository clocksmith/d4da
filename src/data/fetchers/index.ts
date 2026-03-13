/**
 * Data Fetchers (Phase 6: P2P-First Architecture)
 *
 * API clients for fetching public data from various sources.
 * All fetchers use Result<T, ApiError> for explicit error handling.
 *
 * This module provides both:
 * 1. Individual API fetchers (Coinbase, FRED, CoinGecko, etc.)
 * 2. Unified P2P-first fetch interface that prioritizes local cache and peer-to-peer
 *    before falling back to API sources
 */

import { sha256 } from '../../catalog/attestation';
import type { FeedId, Hash, Timestamp, TransferReceipt, Address, PeerId } from '../../catalog/types';
import { timestamp } from '../../catalog/types';
import type { Result, ApiError } from '../../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../../lib/result';
import { contentStore } from '../../lib/content-store';
import {
  getNetworkDHT,
  getNetworkPeerId,
  getNetworkSignaling,
  getNetworkManagerInstance,
  createDataTransfer,
  createPeerDiscovery,
  type DataTransfer,
  type PeerDiscovery,
  type NetworkManager,
} from '../../network';

// Module-level P2P transfer instance (lazy initialized, fallback when no NetworkManager)
let p2pTransfer: DataTransfer | null = null;
let p2pDiscovery: PeerDiscovery | null = null;

// =============================================================================
// Individual API Fetchers (Direct Export)
// =============================================================================

// FRED - Economic data
export { FREDFetcher, FRED_SERIES, createDemoFREDData } from './fred';
export type { FREDSeries, FREDObservation, TimeSeriesPoint as FREDTimeSeriesPoint, FetchResult as FREDFetchResult } from './fred';

// Coinbase - Crypto prices
export { CoinbaseFetcher, COINBASE_PRODUCTS, createDemoCryptoData } from './coinbase';
export type { CoinbaseCandle, TimeSeriesPoint as CoinbaseTimeSeriesPoint, FetchResult as CoinbaseFetchResult } from './coinbase';

// CoinGecko - Crypto prices (10K+ coins)
export { CoinGeckoFetcher, COINGECKO_COINS, createDemoCoinGeckoData } from './coingecko';
export type { TimeSeriesPoint as CoinGeckoTimeSeriesPoint, FetchResult as CoinGeckoFetchResult } from './coingecko';

// Open-Meteo - Global weather data
export { OpenMeteoFetcher, OPENMETEO_LOCATIONS, createDemoWeatherData } from './openmeteo';
export type { Location, WeatherPoint, TimeSeriesPoint as OpenMeteoTimeSeriesPoint, FetchResult as OpenMeteoFetchResult } from './openmeteo';

// Wikipedia - Page view statistics
export { WikipediaFetcher, WIKIPEDIA_ARTICLES, createDemoWikipediaData } from './wikipedia';
export type { TimeSeriesPoint as WikipediaTimeSeriesPoint, FetchResult as WikipediaFetchResult } from './wikipedia';

// GitHub - Repository activity
export { GitHubFetcher, GITHUB_REPOS, createDemoGitHubData } from './github';
export type { CommitActivityPoint, TimeSeriesPoint as GitHubTimeSeriesPoint, FetchResult as GitHubFetchResult } from './github';

// Manifold Markets - Prediction markets (free, no auth required)
export { ManifoldFetcher, MANIFOLD_TOPICS, MANIFOLD_MARKETS, createDemoManifoldData } from './manifold';
export type { ManifoldMarket, ManifoldBet, TimeSeriesPoint as ManifoldTimeSeriesPoint, FetchResult as ManifoldFetchResult } from './manifold';

// Polymarket - Prediction markets (free tier, 1000 req/hr)
export { PolymarketFetcher, POLYMARKET_CATEGORIES, POLYMARKET_MARKETS, createDemoPolymarketData } from './polymarket';
export type { PolymarketMarket, PolymarketToken, TimeSeriesPoint as PolymarketTimeSeriesPoint, FetchResult as PolymarketFetchResult } from './polymarket';

// Internal Stats - Network stats as data source
export { InternalStatsFetcher, STATS_METRICS, getInternalStatsFetcher } from './internal-stats';
export type { StatsTimeSeriesPoint, StatsFetchResult, StatsMetric } from './internal-stats';

// CDC - Public health data
export { CDCFetcher, CDC_DATASETS, CDC_REGIONS, createDemoCDCData } from './cdc';
export type { TimeSeriesPoint as CDCTimeSeriesPoint, FetchResult as CDCFetchResult } from './cdc';

// USGS - Earthquake data
export { USGSFetcher, USGS_QUERIES, USGS_REGIONS, createDemoUSGSData } from './usgs';
export type { TimeSeriesPoint as USGSTimeSeriesPoint, FetchResult as USGSFetchResult } from './usgs';

// EPA - Air quality data
export { EPAFetcher, EPA_LOCATIONS, AQI_CATEGORIES, createDemoEPAData } from './epa';
export type { TimeSeriesPoint as EPATimeSeriesPoint, FetchResult as EPAFetchResult } from './epa';

// BLS - Employment data
export { BLSFetcher, BLS_SERIES, BLS_SERIES_TITLES, createDemoBLSData } from './bls';
export type { TimeSeriesPoint as BLSTimeSeriesPoint, FetchResult as BLSFetchResult } from './bls';

// NOAA - Climate data
export { NOAAFetcher, NOAA_STATIONS, NOAA_DATATYPES, createDemoNOAAData } from './noaa';
export type { TimeSeriesPoint as NOAATimeSeriesPoint, FetchResult as NOAAFetchResult } from './noaa';

// World Bank - Global economic indicators
export { WorldBankFetcher, WORLDBANK_INDICATORS, WORLDBANK_COUNTRIES, createDemoWorldBankData } from './worldbank';
export type { TimeSeriesPoint as WorldBankTimeSeriesPoint, FetchResult as WorldBankFetchResult } from './worldbank';

// Frankfurter - ECB exchange rates (free, no key)
export { FrankfurterFetcher, FRANKFURTER_CURRENCIES, createDemoFrankfurterData } from './frankfurter';
export type { TimeSeriesPoint as FrankfurterTimeSeriesPoint, FetchResult as FrankfurterFetchResult } from './frankfurter';

// Fear & Greed Index - Crypto sentiment (free, no key)
export { FearGreedFetcher, FEAR_GREED_LABELS, createDemoFearGreedData } from './feargreed';
export type { TimeSeriesPoint as FearGreedTimeSeriesPoint, FetchResult as FearGreedFetchResult } from './feargreed';

// DeFi Llama - DeFi TVL data (free, no key)
export { DefiLlamaFetcher, DEFILLAMA_CHAINS, DEFILLAMA_PROTOCOLS, createDemoDefiLlamaData } from './defillama';
export type { TimeSeriesPoint as DefiLlamaTimeSeriesPoint, FetchResult as DefiLlamaFetchResult } from './defillama';

// NPM Registry - Package download stats (free, no key)
export { NPMFetcher, NPM_PACKAGES, createDemoNPMData } from './npm';
export type { TimeSeriesPoint as NPMTimeSeriesPoint, FetchResult as NPMFetchResult } from './npm';

// Blockchain.info - Bitcoin blockchain metrics (free, no key)
export { BlockchainFetcher, BLOCKCHAIN_METRICS, createDemoBlockchainData } from './blockchain';
export type { TimeSeriesPoint as BlockchainTimeSeriesPoint, FetchResult as BlockchainFetchResult } from './blockchain';

// PyPI Stats - Python package downloads (free, no key)
export { PyPIFetcher, PYPI_PACKAGES, createDemoPyPIData } from './pypi';
export type { TimeSeriesPoint as PyPITimeSeriesPoint, FetchResult as PyPIFetchResult } from './pypi';

// arXiv - Academic paper counts by category (free, no key)
export { ArXivFetcher, ARXIV_CATEGORIES, createDemoArXivData } from './arxiv';
export type { TimeSeriesPoint as ArXivTimeSeriesPoint, FetchResult as ArXivFetchResult } from './arxiv';

// NOAA GML - Mauna Loa atmospheric CO2 (free, no key)
export { CO2Fetcher, createDemoCO2Data } from './co2';
export type { TimeSeriesPoint as CO2TimeSeriesPoint, FetchResult as CO2FetchResult } from './co2';

// ECB Statistical Data Warehouse - Interest rates (free, no key)
export { ECBFetcher, ECB_SERIES, createDemoECBData } from './ecb';
export type { TimeSeriesPoint as ECBTimeSeriesPoint, FetchResult as ECBFetchResult } from './ecb';

// NOAA SWPC - Solar activity / sunspot numbers (free, no key)
export { SolarFetcher, createDemoSolarData } from './solar';
export type { TimeSeriesPoint as SolarTimeSeriesPoint, FetchResult as SolarFetchResult } from './solar';

// HackerNews Algolia - Story mention counts (free, no key)
export { HackerNewsFetcher, HN_KEYWORDS, createDemoHackerNewsData } from './hackernews';
export type { TimeSeriesPoint as HackerNewsTimeSeriesPoint, FetchResult as HackerNewsFetchResult } from './hackernews';

// IMF DataMapper - Macroeconomic indicators (free, no key)
export { IMFFetcher, IMF_INDICATORS, IMF_COUNTRIES, createDemoIMFData } from './imf';
export type { TimeSeriesPoint as IMFTimeSeriesPoint, FetchResult as IMFFetchResult } from './imf';

// Crates.io - Rust package downloads (free, no key)
export { CratesFetcher, RUST_CRATES, createDemoCratesData } from './crates';
export type { TimeSeriesPoint as CratesTimeSeriesPoint, FetchResult as CratesFetchResult } from './crates';

// Yahoo Finance
export { YahooFinanceFetcher, createDemoYahooData } from './yahoo';
export type { FetchResult as YahooFetchResult } from './yahoo';

// EIA Energy
export { EIAFetcher, EIA_FUEL_TYPES, createDemoEIAData } from './eia';
export type { FetchResult as EIAFetchResult } from './eia';

// Methane (NOAA GML)
export { MethaneFetcher, createDemoCH4Data } from './methane';
export type { FetchResult as MethaneFetchResult } from './methane';

// NYC MTA Ridership
export { MTAFetcher, createDemoMTAData } from './mta';
export type { FetchResult as MTAFetchResult, MTASeries } from './mta';

// Kp Geomagnetic Index
export { KpIndexFetcher, createDemoKpData } from './kpindex';
export type { FetchResult as KpFetchResult } from './kpindex';

// FAO Agricultural Commodities
export { FAOFetcher, FAO_COMMODITIES, createDemoFAOData } from './fao';
export type { FetchResult as FAOFetchResult } from './fao';

// Re-export Result types and retry utilities for consumers
export type { Result, ApiError, Ok, Err, RetryOptions } from '../../lib/result';
export { ok, err, isOk, isErr, unwrap, unwrapOr, apiError, ApiErrorCode, retry, retryAsync } from '../../lib/result';

// =============================================================================
// P2P-First Fetch Interface (Phase 6)
// =============================================================================

/**
 * Source of fetched data.
 */
export type FetchSource = 'cache' | 'p2p' | 'api';

/**
 * Options for fetching data.
 */
export interface FetchOptions {
  /** Feed identifier to fetch. */
  feedId: FeedId;
  /** Preferred source (will still follow P2P-first hierarchy). */
  preferredSource?: FetchSource;
  /** Maximum number of peers to query (default: 5). */
  maxPeers?: number;
  /** Timeout in milliseconds (default: 30000). */
  timeout?: number;
  /** Whether to skip cache check (default: false). */
  skipCache?: boolean;
  /** Whether to skip P2P check (default: false). */
  skipP2P?: boolean;
}

/**
 * Result of a data fetch operation.
 */
export interface FetchResult {
  /** Fetched data as raw bytes. */
  data: Uint8Array;
  /** Source where data was fetched from. */
  source: FetchSource;
  /** SHA-256 hash of the data (content address). */
  contentHash: Hash;
  /** Transfer receipt (only present for P2P fetches). */
  receipt?: TransferReceipt;
  /** When the fetch completed. */
  fetchedAt: Timestamp;
  /** Original feed ID. */
  feedId: FeedId;
  /** Size of data in bytes. */
  sizeBytes: number;
}

/**
 * Feed metadata required for fetching.
 * Minimal subset needed to determine how to fetch.
 */
export interface FeedFetchMetadata {
  /** Feed identifier. */
  id: FeedId;
  /** Content hash for P2P lookup. */
  contentHash?: Hash;
  /** License metadata for redistribution checks. */
  license: {
    type: 'public_domain' | 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'unknown';
    redistributionAllowed: boolean;
    url?: string;
  };
  /** Feed source type. */
  source: {
    provider?: string;
    url?: string;
    metadata?: Record<string, unknown>;
  };
  /** Feed category (helps determine fetcher). */
  category: string;
}

// =============================================================================
// Cache Layer (Integrated via ContentStore)
// =============================================================================

/**
 * Check local cache for data by content hash.
 * Uses ContentStore for unified hash-based storage.
 */
async function checkCache(contentHash: Hash): Promise<Uint8Array | null> {
  try {
    return await contentStore.get(contentHash);
  } catch (error) {
    console.warn('[fetchers] cache lookup failed', error);
    return null;
  }
}

/**
 * Store data in local cache.
 * Uses ContentStore which handles both IndexedDB and DHT announcement.
 */
async function cacheData(contentHash: Hash, data: Uint8Array, feedId: FeedId, licenseAllowed: boolean): Promise<void> {
  try {
    await contentStore.storeByHash(contentHash, data, feedId, { licenseAllowed });
  } catch (error) {
    console.warn('[fetchers] cache store failed', error);
  }
}

// =============================================================================
// P2P Layer (Wired to DHT and DataTransfer)
// =============================================================================

/**
 * Peer information from DHT query.
 */
interface PeerInfo {
  /** Peer wallet address. */
  address: Address;
  /** Peer ID in the DHT. */
  peerId: string;
  /** Last seen timestamp. */
  lastSeen: Timestamp;
  /** Reported latency (milliseconds). */
  latency?: number;
}

function isWalletAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

/**
 * Query DHT for peers who have this data.
 * Wired to KademliaDHT.findProviders() for real peer discovery.
 */
async function queryDHT(contentHash: Hash, maxPeers: number): Promise<PeerInfo[]> {
  const dht = getNetworkDHT();
  if (!dht) {
    console.warn('[fetchers] DHT not initialized, cannot query peers');
    return [];
  }

  const result = await dht.findProviders(contentHash);
  if (!result.ok) {
    console.warn('[fetchers] DHT query failed:', result.error);
    return [];
  }

  const peerIds = result.value.slice(0, maxPeers);
  const peers: PeerInfo[] = [];

  for (const peerId of peerIds) {
    const provider = dht.getProvider(contentHash, peerId);
    if (provider) {
      const walletAddress = isWalletAddress(provider.peerAddress)
        ? (provider.peerAddress as Address)
        : ('' as Address);
      peers.push({
        address: walletAddress,
        peerId: peerId,
        lastSeen: provider.timestamp,
        latency: undefined, // Unknown until we connect
      });
    }
  }

  return peers;
}

/**
 * Get the active NetworkManager or null if not initialized.
 * NetworkManager is preferred over raw P2P transfer for full functionality.
 */
function getManager(): NetworkManager | null {
  const manager = getNetworkManagerInstance();
  return manager?.isReady() ? manager : null;
}

/**
 * Initialize P2P transfer infrastructure.
 * Prefers NetworkManager when available, falls back to raw P2P.
 */
function initP2PTransfer(): boolean {
  // Prefer NetworkManager for full functionality
  if (getManager()) {
    return true;
  }

  // Fallback to raw DHT/transfer for minimal P2P
  const dht = getNetworkDHT();
  const signaling = getNetworkSignaling();

  if (!dht) {
    return false;
  }

  // Create peer discovery if not already created
  if (!p2pDiscovery) {
    p2pDiscovery = createPeerDiscovery(dht);
  }

  // Create data transfer if not already created
  if (!p2pTransfer) {
    p2pTransfer = createDataTransfer(p2pDiscovery);

    // Attach signaling if available
    if (signaling?.isReady()) {
      p2pTransfer.attachSignaling(signaling);
    }
  } else if (signaling?.isReady() && !p2pTransfer['signaling']) {
    // Attach signaling to existing transfer instance
    p2pTransfer.attachSignaling(signaling);
  }

  return true;
}

/**
 * Fetch data from a P2P peer via WebRTC DataChannel.
 *
 * Prefers NetworkManager for full functionality (receipt signing, etc).
 * Falls back to raw P2P transfer if NetworkManager not available.
 *
 * Requires:
 * 1. Signaling server running (for WebRTC handshake)
 * 2. Peer to be online and accepting connections
 */
async function fetchFromPeer(
  peer: PeerInfo,
  contentHash: Hash,
  feedId: FeedId
): Promise<Result<{ data: Uint8Array; receipt: TransferReceipt }, ApiError>> {
  // Try to initialize P2P infrastructure
  if (!initP2PTransfer()) {
    return err(apiError(
      ApiErrorCode.NETWORK_ERROR,
      'P2P network not initialized. Call bootstrapNetwork() first.',
      { retryable: false, details: { peerId: peer.peerId } }
    ));
  }

  // Use NetworkManager if available (preferred path)
  const manager = getManager();
  if (manager) {
    const result = await manager.fetchContent(contentHash, feedId);
    if (!result.ok) {
      return err(apiError(
        ApiErrorCode.NETWORK_ERROR,
        result.error.message,
        { retryable: true, details: { peerId: peer.peerId } }
      ));
    }

    return ok({
      data: result.value.data,
      receipt: result.value.receipt,
    });
  }

  // Fallback: raw P2P transfer (requires signaling)
  const signaling = getNetworkSignaling();
  if (!signaling?.isReady()) {
    return err(apiError(
      ApiErrorCode.NETWORK_ERROR,
      'P2P fetch requires signaling server. Set __D4DA_SIGNALING_URL__ or run npm run dev:p2p.',
      { retryable: false, details: { peerId: peer.peerId } }
    ));
  }

  // Get local peer ID and address
  const localPeerId = getNetworkPeerId();
  if (!localPeerId) {
    return err(apiError(
      ApiErrorCode.NETWORK_ERROR,
      'Local peer ID not available',
      { retryable: false }
    ));
  }

  // Request data via DataTransfer
  const result = await p2pTransfer!.requestData(contentHash, {
    feedId,
    fromAddress: `0x${localPeerId.slice(0, 40)}` as Address, // Use peer ID as temp address
    timeout: 30000,
    preferredPeer: peer.peerId,
  });

  if (!result.ok) {
    return err(apiError(
      ApiErrorCode.NETWORK_ERROR,
      result.error.message,
      { retryable: true, details: { peerId: peer.peerId } }
    ));
  }

  return ok({
    data: result.value.data,
    receipt: result.value.receipt,
  });
}

// =============================================================================
// API Fetcher Selection
// =============================================================================

/**
 * Determine which API fetcher to use based on feed metadata.
 */
function selectFetcher(metadata: FeedFetchMetadata): {
  fetcher: 'coinbase' | 'fred' | 'coingecko' | 'github' | 'openmeteo' | 'wikipedia' | 'manifold' | 'polymarket' | 'cdc' | 'usgs' | 'epa' | 'bls' | 'noaa' | 'worldbank' | 'frankfurter' | 'feargreed' | 'defillama' | 'npm' | 'unknown';
  params: Record<string, unknown>;
} {
  const provider = metadata.source.provider?.toLowerCase();
  const url = metadata.source.url?.toLowerCase();
  const category = metadata.category?.toLowerCase();

  // Check provider first
  if (provider?.includes('coinbase')) {
    return {
      fetcher: 'coinbase',
      params: {
        productId: metadata.source.metadata?.productId ?? 'BTC-USD',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (provider?.includes('fred')) {
    return {
      fetcher: 'fred',
      params: {
        seriesId: metadata.source.metadata?.seriesId ?? 'DFF',
        apiKey: metadata.source.metadata?.apiKey ?? '',
      },
    };
  }

  if (provider?.includes('coingecko')) {
    return {
      fetcher: 'coingecko',
      params: {
        coinId: metadata.source.metadata?.coinId ?? 'bitcoin',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (provider?.includes('github')) {
    return {
      fetcher: 'github',
      params: {
        repoPath: metadata.source.metadata?.repoPath ?? 'bitcoin/bitcoin',
        token: metadata.source.metadata?.token,
      },
    };
  }

  if (provider?.includes('openmeteo') || provider?.includes('open-meteo')) {
    return {
      fetcher: 'openmeteo',
      params: {
        location: metadata.source.metadata?.location ?? { lat: 40.7128, lon: -74.0060, name: 'New York' },
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (provider?.includes('wikipedia')) {
    return {
      fetcher: 'wikipedia',
      params: {
        article: metadata.source.metadata?.article ?? 'Bitcoin',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (provider?.includes('manifold')) {
    return {
      fetcher: 'manifold',
      params: {
        marketId: metadata.source.metadata?.marketId,
        topicSlug: metadata.source.metadata?.topicSlug,
      },
    };
  }

  if (provider?.includes('polymarket')) {
    return {
      fetcher: 'polymarket',
      params: {
        marketSlug: metadata.source.metadata?.marketSlug,
        outcome: metadata.source.metadata?.outcome ?? 'Yes',
        category: metadata.source.metadata?.category,
      },
    };
  }

  // Check URL patterns
  if (url?.includes('coinbase.com') || url?.includes('pro.coinbase')) {
    return {
      fetcher: 'coinbase',
      params: {
        productId: metadata.source.metadata?.productId ?? 'BTC-USD',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (url?.includes('fred.stlouisfed.org')) {
    return {
      fetcher: 'fred',
      params: {
        seriesId: metadata.source.metadata?.seriesId ?? 'DFF',
        apiKey: metadata.source.metadata?.apiKey ?? '',
      },
    };
  }

  if (url?.includes('coingecko.com')) {
    return {
      fetcher: 'coingecko',
      params: {
        coinId: metadata.source.metadata?.coinId ?? 'bitcoin',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (url?.includes('github.com') || url?.includes('api.github.com')) {
    return {
      fetcher: 'github',
      params: {
        repoPath: metadata.source.metadata?.repoPath ?? 'bitcoin/bitcoin',
        token: metadata.source.metadata?.token,
      },
    };
  }

  if (url?.includes('open-meteo.com')) {
    return {
      fetcher: 'openmeteo',
      params: {
        location: metadata.source.metadata?.location ?? { lat: 40.7128, lon: -74.0060, name: 'New York' },
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (url?.includes('wikipedia.org')) {
    return {
      fetcher: 'wikipedia',
      params: {
        article: metadata.source.metadata?.article ?? 'Bitcoin',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (url?.includes('manifold.markets') || url?.includes('api.manifold')) {
    return {
      fetcher: 'manifold',
      params: {
        marketId: metadata.source.metadata?.marketId,
        topicSlug: metadata.source.metadata?.topicSlug,
      },
    };
  }

  if (url?.includes('polymarket.com') || url?.includes('clob.polymarket') || url?.includes('gamma-api.polymarket')) {
    return {
      fetcher: 'polymarket',
      params: {
        marketSlug: metadata.source.metadata?.marketSlug,
        outcome: metadata.source.metadata?.outcome ?? 'Yes',
        category: metadata.source.metadata?.category,
      },
    };
  }

  // CDC health data
  if (provider?.includes('cdc') || url?.includes('cdc.gov') || url?.includes('data.cdc.gov')) {
    return {
      fetcher: 'cdc',
      params: {
        datasetType: metadata.source.metadata?.datasetType ?? 'ili',
        region: metadata.source.metadata?.region,
        state: metadata.source.metadata?.state,
        count: metadata.source.metadata?.count ?? 104,
      },
    };
  }

  // USGS earthquake data
  if (provider?.includes('usgs') || url?.includes('usgs.gov') || url?.includes('earthquake.usgs.gov')) {
    return {
      fetcher: 'usgs',
      params: {
        queryType: metadata.source.metadata?.queryType ?? 'global',
        minMagnitude: metadata.source.metadata?.minMagnitude ?? 4.5,
        days: metadata.source.metadata?.days ?? 30,
        latitude: metadata.source.metadata?.latitude,
        longitude: metadata.source.metadata?.longitude,
      },
    };
  }

  // EPA air quality data
  if (provider?.includes('epa') || provider?.includes('airnow') || url?.includes('airnowapi.org') || url?.includes('epa.gov')) {
    return {
      fetcher: 'epa',
      params: {
        queryType: metadata.source.metadata?.queryType ?? 'current',
        zipCode: metadata.source.metadata?.zipCode ?? '10001',
        latitude: metadata.source.metadata?.latitude,
        longitude: metadata.source.metadata?.longitude,
      },
    };
  }

  // BLS employment data
  if (provider?.includes('bls') || url?.includes('bls.gov') || url?.includes('api.bls.gov')) {
    return {
      fetcher: 'bls',
      params: {
        seriesId: metadata.source.metadata?.seriesId ?? 'LNS14000000',
        startYear: metadata.source.metadata?.startYear,
        endYear: metadata.source.metadata?.endYear,
      },
    };
  }

  // NOAA climate data (distinct from Open-Meteo)
  if (provider?.includes('noaa') || provider?.includes('ncdc') || url?.includes('ncdc.noaa.gov')) {
    return {
      fetcher: 'noaa',
      params: {
        queryType: metadata.source.metadata?.queryType ?? 'temperature',
        stationId: metadata.source.metadata?.stationId ?? 'GHCND:USW00094728',
        startDate: metadata.source.metadata?.startDate,
        endDate: metadata.source.metadata?.endDate,
      },
    };
  }

  // World Bank data
  if (provider?.includes('world bank') || provider?.includes('worldbank') || url?.includes('worldbank.org') || url?.includes('api.worldbank.org')) {
    return {
      fetcher: 'worldbank',
      params: {
        indicatorType: metadata.source.metadata?.indicatorType ?? 'gdp',
        countryCode: metadata.source.metadata?.countryCode ?? 'WLD',
        startYear: metadata.source.metadata?.startYear,
        endYear: metadata.source.metadata?.endYear,
      },
    };
  }

  // Frankfurter exchange rates
  if (provider?.includes('frankfurter') || provider?.includes('ecb') || url?.includes('frankfurter.app')) {
    return {
      fetcher: 'frankfurter',
      params: {
        currency: metadata.source.metadata?.currency ?? 'EUR',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  // Fear & Greed Index
  if (provider?.includes('fear') || provider?.includes('alternative.me') || url?.includes('alternative.me')) {
    return {
      fetcher: 'feargreed',
      params: {
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  // DeFi Llama
  if (provider?.includes('defillama') || provider?.includes('defi llama') || url?.includes('llama.fi')) {
    return {
      fetcher: 'defillama',
      params: {
        target: metadata.source.metadata?.target ?? metadata.source.metadata?.chain,
      },
    };
  }

  // NPM Registry
  if (provider?.includes('npm') || url?.includes('npmjs.org') || url?.includes('registry.npmjs')) {
    return {
      fetcher: 'npm',
      params: {
        packageName: metadata.source.metadata?.packageName ?? 'react',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  // Fallback to category-based detection
  if (category === 'crypto') {
    return {
      fetcher: 'coinbase',
      params: {
        productId: metadata.source.metadata?.productId ?? 'BTC-USD',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (category === 'macro' || category === 'equities') {
    return {
      fetcher: 'fred',
      params: {
        seriesId: metadata.source.metadata?.seriesId ?? 'DFF',
        apiKey: metadata.source.metadata?.apiKey ?? '',
      },
    };
  }

  if (category === 'weather') {
    return {
      fetcher: 'openmeteo',
      params: {
        location: metadata.source.metadata?.location ?? { lat: 40.7128, lon: -74.0060, name: 'New York' },
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (category === 'social') {
    return {
      fetcher: 'wikipedia',
      params: {
        article: metadata.source.metadata?.article ?? 'Bitcoin',
        days: metadata.source.metadata?.days ?? 365,
      },
    };
  }

  if (category === 'health') {
    return {
      fetcher: 'cdc',
      params: {
        datasetType: metadata.source.metadata?.datasetType ?? 'ili',
        count: metadata.source.metadata?.count ?? 104,
      },
    };
  }

  return {
    fetcher: 'unknown',
    params: {},
  };
}

/**
 * Import fetchers dynamically to avoid circular dependencies.
 */
import { CoinbaseFetcher } from './coinbase';
import { FREDFetcher } from './fred';
import { CoinGeckoFetcher } from './coingecko';
import { GitHubFetcher } from './github';
import { OpenMeteoFetcher } from './openmeteo';
import { WikipediaFetcher } from './wikipedia';
import { ManifoldFetcher } from './manifold';
import { PolymarketFetcher } from './polymarket';
import { CDCFetcher } from './cdc';
import { USGSFetcher } from './usgs';
import { EPAFetcher } from './epa';
import { BLSFetcher } from './bls';
import { NOAAFetcher } from './noaa';
import { WorldBankFetcher } from './worldbank';
import { FrankfurterFetcher } from './frankfurter';
import { FearGreedFetcher } from './feargreed';
import { DefiLlamaFetcher } from './defillama';
import { NPMFetcher } from './npm';

/**
 * Fetch data from API based on feed metadata.
 */
async function fetchFromAPI(metadata: FeedFetchMetadata): Promise<Result<Uint8Array, ApiError>> {
  const { fetcher, params } = selectFetcher(metadata);

  try {
    switch (fetcher) {
      case 'coinbase': {
        const coinbaseFetcher = new CoinbaseFetcher();
        const result = await coinbaseFetcher.fetchSeries(
          params.productId as string,
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'fred': {
        const apiKey = params.apiKey as string;
        if (!apiKey) {
          return err(apiError(
            ApiErrorCode.UNAUTHORIZED,
            'FRED API key required',
            { retryable: false }
          ));
        }

        const fredFetcher = new FREDFetcher(apiKey);
        const result = await fredFetcher.fetchSeries(params.seriesId as string);

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'coingecko': {
        const coingeckoFetcher = new CoinGeckoFetcher();
        const result = await coingeckoFetcher.fetchSeries(
          params.coinId as string,
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'github': {
        const githubFetcher = new GitHubFetcher(params.token as string | undefined);
        const result = await githubFetcher.fetchSeries(params.repoPath as string);

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'openmeteo': {
        const openmeteoFetcher = new OpenMeteoFetcher();
        const result = await openmeteoFetcher.fetchSeries(
          params.location as { lat: number; lon: number; name: string },
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'wikipedia': {
        const wikipediaFetcher = new WikipediaFetcher();
        const result = await wikipediaFetcher.fetchSeries(
          params.article as string,
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        // Convert result to JSON bytes
        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'manifold': {
        const manifoldFetcher = new ManifoldFetcher();

        // If we have a specific market ID, fetch that market's series
        if (params.marketId) {
          const result = await manifoldFetcher.fetchSeries(params.marketId as string);

          if (!result.ok) {
            return result;
          }

          const jsonData = JSON.stringify(result.value);
          const encoder = new TextEncoder();
          return ok(encoder.encode(jsonData));
        }

        // Otherwise, fetch markets by topic
        const result = await manifoldFetcher.fetchMarketsByTopic(
          (params.topicSlug as string) ?? 'us-politics',
          { limit: 100 }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'polymarket': {
        const polymarketFetcher = new PolymarketFetcher();

        // If we have a specific market slug, fetch that market's series
        if (params.marketSlug) {
          const result = await polymarketFetcher.fetchSeries(
            params.marketSlug as string,
            (params.outcome as string) ?? 'Yes'
          );

          if (!result.ok) {
            return result;
          }

          const jsonData = JSON.stringify(result.value);
          const encoder = new TextEncoder();
          return ok(encoder.encode(jsonData));
        }

        // Otherwise, fetch markets by category
        const result = await polymarketFetcher.fetchMarketsByCategory(
          (params.category as string) ?? 'Politics',
          { limit: 100, activeOnly: true }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'cdc': {
        const cdcFetcher = new CDCFetcher();
        const result = await cdcFetcher.fetchSeries(
          params.datasetType as 'ili' | 'covid' | 'mortality',
          {
            region: params.region as string,
            state: params.state as string,
            count: params.count as number,
          }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'usgs': {
        const usgsFetcher = new USGSFetcher();
        const result = await usgsFetcher.fetchSeries(
          params.queryType as 'global' | 'daily_count' | 'regional',
          {
            minMagnitude: params.minMagnitude as number,
            days: params.days as number,
            latitude: params.latitude as number,
            longitude: params.longitude as number,
          }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'epa': {
        const epaFetcher = new EPAFetcher();
        const result = await epaFetcher.fetchSeries(
          params.queryType as 'current' | 'historical' | 'forecast',
          {
            zipCode: params.zipCode as string,
            latitude: params.latitude as number,
            longitude: params.longitude as number,
          }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'bls': {
        const blsFetcher = new BLSFetcher();
        const result = await blsFetcher.fetchSeries(
          params.seriesId as string,
          params.startYear as number,
          params.endYear as number
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'noaa': {
        const noaaFetcher = new NOAAFetcher();
        const result = await noaaFetcher.fetchSeries(
          params.queryType as 'hdd' | 'cdd' | 'temperature' | 'precipitation' | 'normals',
          {
            stationId: params.stationId as string,
            startDate: params.startDate as string,
            endDate: params.endDate as string,
          }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'worldbank': {
        const worldbankFetcher = new WorldBankFetcher();
        const result = await worldbankFetcher.fetchSeries(
          params.indicatorType as 'gdp' | 'gdp_per_capita' | 'gdp_growth' | 'inflation' | 'population' | 'trade_balance',
          {
            countryCode: params.countryCode as string,
            startYear: params.startYear as number,
            endYear: params.endYear as number,
          }
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'frankfurter': {
        const frankfurterFetcher = new FrankfurterFetcher();
        const result = await frankfurterFetcher.fetchSeries(
          params.currency as string,
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'feargreed': {
        const fearGreedFetcher = new FearGreedFetcher();
        const result = await fearGreedFetcher.fetchSeries(
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'defillama': {
        const defiLlamaFetcher = new DefiLlamaFetcher();
        const result = await defiLlamaFetcher.fetchSeries(
          params.target as string | undefined
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      case 'npm': {
        const npmFetcher = new NPMFetcher();
        const result = await npmFetcher.fetchSeries(
          params.packageName as string,
          params.days as number
        );

        if (!result.ok) {
          return result;
        }

        const jsonData = JSON.stringify(result.value);
        const encoder = new TextEncoder();
        return ok(encoder.encode(jsonData));
      }

      default:
        return err(apiError(
          ApiErrorCode.UNKNOWN,
          `Unknown fetcher type for feed ${metadata.id}`,
          { retryable: false }
        ));
    }
  } catch (error) {
    return err(apiError(
      ApiErrorCode.UNKNOWN,
      error instanceof Error ? error.message : 'Unknown error',
      { retryable: false }
    ));
  }
}

// =============================================================================
// Main Fetch Function
// =============================================================================

/**
 * Fetch data with P2P-first architecture.
 *
 * Fetch order:
 * 1. Check local cache (by content hash)
 * 2. Query DHT for peers who have this data
 * 3. Fetch from P2P peers (generates TransferReceipt)
 * 4. Fallback to API (last resort)
 *
 * After successful fetch, the data is:
 * - Hashed and verified against expected content hash (if available)
 * - Cached locally for future requests
 * - Announced to DHT so other peers can find us
 *
 * @param metadata - Feed metadata containing fetch configuration
 * @param options - Fetch options (timeouts, peer limits, etc.)
 * @returns Result with fetched data or error
 *
 * @example
 * ```ts
 * const metadata: FeedFetchMetadata = {
 *   id: feedId('...'),
 *   contentHash: hash('...'),
 *   source: { provider: 'coinbase', metadata: { productId: 'BTC-USD' } },
 *   category: 'crypto',
 * };
 *
 * const result = await fetchData(metadata);
 * if (result.ok) {
 *   console.log('Fetched from:', result.value.source);
 *   console.log('Data hash:', result.value.contentHash);
 *   if (result.value.receipt) {
 *     console.log('P2P receipt:', result.value.receipt.id);
 *   }
 * }
 * ```
 */
export async function fetchData(
  metadata: FeedFetchMetadata,
  options: Partial<FetchOptions> = {}
): Promise<Result<FetchResult, ApiError>> {
  const {
    maxPeers = 5,
    timeout = 30000,
    skipCache = false,
    skipP2P = false,
  } = options;

  const startTime = Date.now();

  // License gate: block explicit non-redistributable licenses; warn on unknowns.
  if (!metadata.license) {
    return err(apiError(
      ApiErrorCode.UNAUTHORIZED,
      'Missing license metadata for this feed',
      { retryable: false }
    ));
  }
  if (metadata.license.type === 'unknown') {
    return err(apiError(
      ApiErrorCode.UNAUTHORIZED,
      'License is unknown; redistribution not permitted',
      { retryable: false }
    ));
  }
  if (metadata.license.redistributionAllowed !== true) {
    return err(apiError(
      ApiErrorCode.UNAUTHORIZED,
      `Redistribution not allowed for license type ${metadata.license.type}`,
      { retryable: false }
    ));
  }

  // Step 1: Check local cache (if we have a content hash)
  if (!skipCache && metadata.contentHash) {
    const cachedData = await checkCache(metadata.contentHash);
    if (cachedData) {
      // Cache hit!
      recordFetchStats('cache', Date.now() - startTime);
      return ok({
        data: cachedData,
        source: 'cache',
        contentHash: metadata.contentHash,
        fetchedAt: timestamp(Date.now()),
        feedId: metadata.id,
        sizeBytes: cachedData.byteLength,
      });
    }
  }

  // Step 2: Query DHT for peers (if we have a content hash)
  if (!skipP2P && metadata.contentHash) {
    const peers = await queryDHT(metadata.contentHash, maxPeers);

    // Step 3: Try fetching from P2P peers
    if (peers.length > 0) {
      // Try peers in order (sorted by latency if available)
      const sortedPeers = peers.sort((a, b) => {
        if (a.latency && b.latency) return a.latency - b.latency;
        if (a.latency) return -1;
        if (b.latency) return 1;
        return 0;
      });

      for (const peer of sortedPeers) {
        // Check timeout
        if (Date.now() - startTime > timeout) {
          break;
        }

        const p2pResult = await fetchFromPeer(peer, metadata.contentHash, metadata.id);

        if (p2pResult.ok) {
          const { data, receipt } = p2pResult.value;

          // Verify hash matches
          const actualHash = await sha256(data);
          if (actualHash !== metadata.contentHash) {
            // Hash mismatch - try next peer
            continue;
          }

          // Success! Cache the data (announcements handled by ContentStore)
          await cacheData(metadata.contentHash, data, metadata.id, metadata.license.redistributionAllowed);

          recordFetchStats('p2p', Date.now() - startTime);
          return ok({
            data,
            source: 'p2p',
            contentHash: metadata.contentHash,
            receipt,
            fetchedAt: timestamp(Date.now()),
            feedId: metadata.id,
            sizeBytes: data.byteLength,
          });
        }
      }
    }
  }

  // Step 4: Fallback to API
  const apiResult = await fetchFromAPI(metadata);

  if (!apiResult.ok) {
    return apiResult;
  }

  const data = apiResult.value;

  // Hash the data
  const contentHash = await sha256(data);

  // Verify hash matches expected (if we had one)
  if (metadata.contentHash && contentHash !== metadata.contentHash) {
    return err(apiError(
      ApiErrorCode.INVALID_RESPONSE,
      `Content hash mismatch: expected ${metadata.contentHash}, got ${contentHash}`,
      { retryable: false }
    ));
  }

  // Cache the data and announce to DHT
  await cacheData(contentHash, data, metadata.id, metadata.license.redistributionAllowed);

  recordFetchStats('api', Date.now() - startTime);
  return ok({
    data,
    source: 'api',
    contentHash,
    fetchedAt: timestamp(Date.now()),
    feedId: metadata.id,
    sizeBytes: data.byteLength,
  });
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Parse fetched data as JSON.
 * Convenience wrapper for common use case.
 */
export function parseJSON<T = unknown>(fetchResult: FetchResult): Result<T, ApiError> {
  try {
    const decoder = new TextDecoder();
    const jsonString = decoder.decode(fetchResult.data);
    const parsed = JSON.parse(jsonString) as T;
    return ok(parsed);
  } catch (error) {
    return err(apiError(
      ApiErrorCode.PARSE_ERROR,
      error instanceof Error ? error.message : 'Failed to parse JSON',
      { retryable: false }
    ));
  }
}

/**
 * Fetch and parse data as JSON in one step.
 * Convenience wrapper for common use case.
 */
export async function fetchJSON<T = unknown>(
  metadata: FeedFetchMetadata,
  options?: Partial<FetchOptions>
): Promise<Result<T, ApiError>> {
  const fetchResult = await fetchData(metadata, options);

  if (!fetchResult.ok) {
    return fetchResult;
  }

  return parseJSON<T>(fetchResult.value);
}

// =============================================================================
// Fetch Statistics
// =============================================================================

/**
 * Get fetch statistics for monitoring.
 */
export interface FetchStats {
  /** Total fetches. */
  totalFetches: number;
  /** Cache hits. */
  cacheHits: number;
  /** P2P hits. */
  p2pHits: number;
  /** API hits. */
  apiHits: number;
  /** Cache hit rate (0-1). */
  cacheHitRate: number;
  /** P2P hit rate (0-1). */
  p2pHitRate: number;
  /** Average fetch time (milliseconds). */
  avgFetchTimeMs: number;
}

// Simple in-memory stats (reset on restart)
const stats = {
  totalFetches: 0,
  cacheHits: 0,
  p2pHits: 0,
  apiHits: 0,
  totalFetchTimeMs: 0,
};

/**
 * Record fetch statistics.
 */
function recordFetchStats(source: FetchSource, fetchTimeMs: number): void {
  stats.totalFetches++;
  stats.totalFetchTimeMs += fetchTimeMs;

  if (source === 'cache') {
    stats.cacheHits++;
  } else if (source === 'p2p') {
    stats.p2pHits++;
  } else if (source === 'api') {
    stats.apiHits++;
  }
}

/**
 * Get current fetch statistics.
 * Useful for monitoring and debugging.
 */
export function getFetchStats(): FetchStats {
  const { totalFetches, cacheHits, p2pHits, apiHits, totalFetchTimeMs } = stats;

  return {
    totalFetches,
    cacheHits,
    p2pHits,
    apiHits,
    cacheHitRate: totalFetches > 0 ? cacheHits / totalFetches : 0,
    p2pHitRate: totalFetches > 0 ? p2pHits / totalFetches : 0,
    avgFetchTimeMs: totalFetches > 0 ? totalFetchTimeMs / totalFetches : 0,
  };
}

/**
 * Reset fetch statistics.
 */
export function resetFetchStats(): void {
  stats.totalFetches = 0;
  stats.cacheHits = 0;
  stats.p2pHits = 0;
  stats.apiHits = 0;
  stats.totalFetchTimeMs = 0;
}
