/**
 * Bootstrap Data Module
 *
 * Seed data for the D4DA catalog. These feeds represent the initial
 * public datasets that establish the network's value proposition.
 *
 * Crisis Alpha Dataset:
 * - Bitcoin (BTC-USD) from Coinbase
 * - Gold (GC=F) from Yahoo Finance
 * - Global Supply Chain Pressure Index (GSCPI) from NY Fed
 *
 * @see TODO.md Section 1.4 "Bootstrap Data"
 */

import type { FeedMetadata, CID, Address, Timestamp, Frequency } from '../catalog/types';
import { createFeedMetadata, address, cid, timestamp } from '../catalog/types';

// =============================================================================
// Bootstrap Address (Platform-controlled for seed data)
// =============================================================================

/** Platform address for bootstrap feeds (deterministic). */
export const BOOTSTRAP_ADDRESS = address('0x0000000000000000000000000000000000000001');

/** Placeholder CID for data not yet stored on IPFS. */
export const PLACEHOLDER_CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi' as CID;

// =============================================================================
// Crisis Alpha Feeds
// =============================================================================

/**
 * Bitcoin (BTC-USD) daily price from Coinbase.
 * Public API with free access.
 */
export function createBitcoinFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin USD (Coinbase)',
    description: `Daily Bitcoin price data from Coinbase Pro API.

This feed provides the daily closing price for BTC-USD, updated each day at market close.
Data is sourced from the official Coinbase Pro public API endpoint.

**Source:** Coinbase Pro API
**Update:** Daily at 00:00 UTC
**History:** From 2015 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bitcoin', 'btc', 'crypto', 'coinbase', 'price', 'daily'],
    unit: 'USD',
    coverage: {
      start: new Date('2015-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.pro.coinbase.com/products/BTC-USD/candles?granularity=86400',
      provider: 'Coinbase Pro',
      method: 'Public REST API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Gold Futures (GC=F) daily price from Yahoo Finance.
 * Historical commodity data for correlation analysis.
 */
export function createGoldFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Gold Futures (Yahoo Finance)',
    description: `Daily Gold Futures (GC=F) price data from Yahoo Finance.

This feed provides the daily OHLCV data for COMEX Gold Futures,
commonly used as a safe-haven asset benchmark and inflation hedge indicator.

**Source:** Yahoo Finance
**Update:** Daily (market days)
**History:** From 2000 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['gold', 'commodities', 'futures', 'safe-haven', 'gc', 'price', 'daily'],
    unit: 'USD',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://query1.finance.yahoo.com/v7/finance/download/GC=F',
      provider: 'Yahoo Finance',
      method: 'Public download endpoint',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Global Supply Chain Pressure Index from NY Fed.
 * Critical macro indicator for supply chain stress.
 */
export function createGSCPIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Global Supply Chain Pressure Index (NY Fed)',
    description: `The Global Supply Chain Pressure Index (GSCPI) from the Federal Reserve Bank of New York.

The GSCPI integrates transportation cost data and manufacturing indicators
to provide a comprehensive measure of global supply chain conditions.
Higher values indicate more supply chain pressure.

**Source:** Federal Reserve Bank of New York
**Update:** Monthly
**History:** From 1997 to present
**Citation:** Benigno, G., J. di Giovanni, J. J. J. Groen, and A. I. Noble (2022)`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['gscpi', 'supply-chain', 'macro', 'fed', 'new-york', 'monthly', 'economics'],
    unit: 'index',
    coverage: {
      start: new Date('1997-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://www.newyorkfed.org/research/gscpi.html',
      provider: 'Federal Reserve Bank of New York',
      method: 'Official data download',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// FRED Economic Data Feeds
// =============================================================================

/**
 * Federal Funds Effective Rate from FRED.
 */
export function createFedFundsRateFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Federal Funds Effective Rate (FRED)',
    description: `The effective federal funds rate from the Federal Reserve Economic Data (FRED).

The federal funds rate is the interest rate at which depository institutions
trade federal funds (balances held at Federal Reserve Banks) with each other overnight.
This is the primary policy rate for the Federal Reserve.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Daily
**Series ID:** DFF`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'interest-rate', 'federal-reserve', 'fed-funds', 'monetary-policy', 'daily'],
    unit: 'percent',
    coverage: {
      start: new Date('1954-07-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/DFF',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Consumer Price Index (CPI) from FRED.
 */
export function createCPIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Consumer Price Index (FRED)',
    description: `Consumer Price Index for All Urban Consumers (CPI-U) from FRED.

The CPI measures the average change over time in the prices paid by urban consumers
for a market basket of consumer goods and services. This is the primary inflation
measure used by the Federal Reserve.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Monthly
**Series ID:** CPIAUCSL`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'cpi', 'inflation', 'consumer-prices', 'bls', 'monthly'],
    unit: 'index',
    coverage: {
      start: new Date('1947-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/CPIAUCSL',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Unemployment Rate from FRED.
 */
export function createUnemploymentRateFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Unemployment Rate (FRED)',
    description: `Civilian Unemployment Rate from FRED.

The unemployment rate represents the number of unemployed as a percentage
of the labor force. This is a key indicator of labor market health.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Monthly
**Series ID:** UNRATE`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'unemployment', 'labor-market', 'bls', 'monthly'],
    unit: 'percent',
    coverage: {
      start: new Date('1948-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/UNRATE',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Crypto Exchange Data Feeds
// =============================================================================

/**
 * Ethereum (ETH-USD) from public APIs.
 */
export function createEthereumFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Ethereum USD (Coinbase)',
    description: `Daily Ethereum price data from Coinbase Pro API.

ETH-USD daily closing prices, the second-largest cryptocurrency by market cap.
Used for DeFi analysis, L2 gas estimation, and cross-asset correlation.

**Source:** Coinbase Pro API
**Update:** Daily at 00:00 UTC
**History:** From 2016 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['ethereum', 'eth', 'crypto', 'coinbase', 'price', 'daily', 'defi'],
    unit: 'USD',
    coverage: {
      start: new Date('2016-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.pro.coinbase.com/products/ETH-USD/candles?granularity=86400',
      provider: 'Coinbase Pro',
      method: 'Public REST API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Solana (SOL-USD) from public APIs.
 */
export function createSolanaFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Solana USD (Coinbase)',
    description: `Daily Solana price data from Coinbase Pro API.

SOL-USD daily closing prices for the high-performance L1 blockchain.
Used for DeFi analysis and cross-chain correlation studies.

**Source:** Coinbase Pro API
**Update:** Daily at 00:00 UTC
**History:** From 2021 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['solana', 'sol', 'crypto', 'coinbase', 'price', 'daily', 'l1'],
    unit: 'USD',
    coverage: {
      start: new Date('2021-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.pro.coinbase.com/products/SOL-USD/candles?granularity=86400',
      provider: 'Coinbase Pro',
      method: 'Public REST API',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Weather Data Feeds
// =============================================================================

/**
 * NOAA Temperature Data - New York.
 */
export function createNYCWeatherFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NYC Daily Temperature (NOAA)',
    description: `Daily temperature data for New York City from NOAA.

Historical temperature observations from Central Park weather station.
Includes daily high, low, and average temperatures.

**Source:** NOAA National Centers for Environmental Information
**Station:** Central Park, NY (USW00094728)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'weather', 'temperature', 'nyc', 'new-york', 'daily', 'climate'],
    unit: 'fahrenheit',
    coverage: {
      start: new Date('1869-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://www.ncdc.noaa.gov/cdo-web/api/v2/data',
      provider: 'NOAA NCEI',
      method: 'Climate Data Online API',
      metadata: {
        stationId: 'USW00094728',
        datasetId: 'GHCND',
      },
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * NOAA Temperature Data - Los Angeles.
 */
export function createLAWeatherFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'LA Daily Temperature (NOAA)',
    description: `Daily temperature data for Los Angeles from NOAA.

Historical temperature observations from Los Angeles International Airport.
Includes daily high, low, and average temperatures.

**Source:** NOAA National Centers for Environmental Information
**Station:** Los Angeles Intl Airport (USW00023174)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'weather', 'temperature', 'la', 'los-angeles', 'daily', 'climate'],
    unit: 'fahrenheit',
    coverage: {
      start: new Date('1944-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/Los_Angeles',
    },
    source: {
      url: 'https://www.ncdc.noaa.gov/cdo-web/api/v2/data',
      provider: 'NOAA NCEI',
      method: 'Climate Data Online API',
      metadata: {
        stationId: 'USW00023174',
        datasetId: 'GHCND',
      },
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * NOAA Temperature Data - Chicago.
 */
export function createChicagoWeatherFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Chicago Daily Temperature (NOAA)',
    description: `Daily temperature data for Chicago from NOAA.

Historical temperature observations from Chicago O'Hare International Airport.
Includes daily high, low, and average temperatures.

**Source:** NOAA National Centers for Environmental Information
**Station:** Chicago O'Hare Intl Airport (USW00094846)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'weather', 'temperature', 'chicago', 'daily', 'climate'],
    unit: 'fahrenheit',
    coverage: {
      start: new Date('1958-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/Chicago',
    },
    source: {
      url: 'https://www.ncdc.noaa.gov/cdo-web/api/v2/data',
      provider: 'NOAA NCEI',
      method: 'Climate Data Online API',
      metadata: {
        stationId: 'USW00094846',
        datasetId: 'GHCND',
      },
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Bootstrap Feed Registry
// =============================================================================

/**
 * All bootstrap feeds for catalog seeding.
 */
export function getBootstrapFeeds(): FeedMetadata[] {
  return [
    // Crisis Alpha
    createBitcoinFeed(),
    createGoldFeed(),
    createGSCPIFeed(),
    // FRED Economic
    createFedFundsRateFeed(),
    createCPIFeed(),
    createUnemploymentRateFeed(),
    // Crypto
    createEthereumFeed(),
    createSolanaFeed(),
    // Weather
    createNYCWeatherFeed(),
    createLAWeatherFeed(),
    createChicagoWeatherFeed(),
  ];
}

/**
 * Get bootstrap feed by name (case-insensitive).
 */
export function getBootstrapFeedByName(name: string): FeedMetadata | undefined {
  const feeds = getBootstrapFeeds();
  const lowerName = name.toLowerCase();
  return feeds.find(f => f.name.toLowerCase().includes(lowerName));
}

/**
 * Get bootstrap feeds by category.
 */
export function getBootstrapFeedsByCategory(category: FeedMetadata['category']): FeedMetadata[] {
  return getBootstrapFeeds().filter(f => f.category === category);
}
