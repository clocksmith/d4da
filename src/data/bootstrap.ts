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

/**
 * Placeholder CID for feeds that should be fetched from origin API.
 * Feeds with this CID will bypass P2P lookup and fetch directly from source.
 * Once data is fetched, a real content hash is computed and cached.
 */
export const ORIGIN_ONLY_CID = 'origin:fetch-from-source' as CID;

/** @deprecated Use ORIGIN_ONLY_CID instead */
export const PLACEHOLDER_CID = ORIGIN_ONLY_CID;

/**
 * Check if a CID indicates origin-only fetch (not available on P2P).
 */
export function isOriginOnly(feedCid: CID | string): boolean {
  return feedCid === ORIGIN_ONLY_CID || feedCid.startsWith('origin:');
}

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
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://www.coinbase.com/legal/user_agreement',
      notes: 'Public market data from Coinbase Pro API',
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
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',
      notes: 'Public market data from Yahoo Finance',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.newyorkfed.org/research/gscpi.html',
      notes: 'US Government public domain data',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Gold Price London Fix from FRED.
 */
export function createGoldPriceFREDFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Gold Price London Fix (FRED)',
    description: `Gold Fixing Price 10:30 A.M. (London Fix) in U.S. Dollars from FRED.

London Bullion Market Association gold price, widely used as the global
benchmark for gold valuation and safe-haven analysis.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Monthly
**Series ID:** GOLDAMGBD228NLBM`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'gold', 'commodities', 'london-fix', 'safe-haven', 'monthly'],
    unit: 'USD',
    coverage: {
      start: new Date('1968-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly' as Frequency,
      timezone: 'Europe/London',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/GOLDAMGBD228NLBM',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * S&P 500 Index from FRED.
 */
export function createSP500Feed(): FeedMetadata {
  return createFeedMetadata({
    name: 'S&P 500 Index (FRED)',
    description: `S&P 500 stock market index from FRED.

The S&P 500 tracks the stock performance of 500 of the largest companies
listed on US stock exchanges. Primary benchmark for US equity markets.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Daily
**Series ID:** SP500`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'sp500', 'equities', 'stock-market', 'daily'],
    unit: 'index',
    coverage: {
      start: new Date('2013-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily' as Frequency,
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/SP500',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * WTI Crude Oil Price from FRED.
 */
export function createWTIOilFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'WTI Crude Oil Price (FRED)',
    description: `Crude Oil Prices: West Texas Intermediate (WTI) - Cushing, Oklahoma from FRED.

WTI is the primary benchmark for US crude oil pricing. Tracks daily
spot price used in energy cost and inflation analysis.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Daily
**Series ID:** DCOILWTICO`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'oil', 'wti', 'crude', 'commodities', 'energy', 'daily'],
    unit: 'USD',
    coverage: {
      start: new Date('1986-01-02').getTime(),
      end: Date.now(),
      frequency: 'daily' as Frequency,
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/DCOILWTICO',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Broad US Dollar Index from FRED.
 */
export function createDollarIndexFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Dollar Index (FRED)',
    description: `Nominal Broad U.S. Dollar Index from FRED.

Weighted average of the foreign exchange value of the US dollar against
currencies of a broad group of major US trading partners.

**Source:** FRED (Federal Reserve Economic Data)
**Update:** Daily
**Series ID:** DTWEXBGS`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fred', 'dollar', 'usd', 'forex', 'currency', 'daily'],
    unit: 'index',
    coverage: {
      start: new Date('2006-01-02').getTime(),
      end: Date.now(),
      frequency: 'daily' as Frequency,
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://fred.stlouisfed.org/series/DTWEXBGS',
      provider: 'Federal Reserve Economic Data (FRED)',
      method: 'FRED API',
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://fred.stlouisfed.org/legal/',
      notes: 'US Government public domain data from Federal Reserve',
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
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://www.coinbase.com/legal/user_agreement',
      notes: 'Public market data from Coinbase Pro API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Solana (SOL-USD) from public APIs.
 * NOTE: This is a data feed. D4DA infrastructure uses Base L2, but we can track any asset.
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
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://www.coinbase.com/legal/user_agreement',
      notes: 'Public market data from Coinbase Pro API',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.ncdc.noaa.gov/cdo-web/webservices/v2',
      notes: 'US Government public domain data from NOAA',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.ncdc.noaa.gov/cdo-web/webservices/v2',
      notes: 'US Government public domain data from NOAA',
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
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.ncdc.noaa.gov/cdo-web/webservices/v2',
      notes: 'US Government public domain data from NOAA',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// CoinGecko Crypto Feeds
// =============================================================================

/**
 * Cardano (ADA) from CoinGecko.
 */
export function createCardanoFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Cardano USD (CoinGecko)',
    description: `Daily Cardano price data from CoinGecko API.

ADA-USD daily prices with market cap and volume data.
Third-generation proof-of-stake blockchain platform.

**Source:** CoinGecko API
**Update:** Daily
**History:** From 2017 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['cardano', 'ada', 'crypto', 'coingecko', 'price', 'daily', 'pos'],
    unit: 'USD',
    coverage: {
      start: new Date('2017-10-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.coingecko.com/api/v3/coins/cardano/market_chart?vs_currency=usd&days=365',
      provider: 'CoinGecko',
      method: 'Public REST API',
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://www.coingecko.com/en/api_terms',
      notes: 'Public market data from CoinGecko API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Dogecoin (DOGE) from CoinGecko.
 */
export function createDogecoinFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Dogecoin USD (CoinGecko)',
    description: `Daily Dogecoin price data from CoinGecko API.

DOGE-USD daily prices with market cap and volume data.
Originally started as a meme coin, now a widely-traded cryptocurrency.

**Source:** CoinGecko API
**Update:** Daily
**History:** From 2014 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['dogecoin', 'doge', 'crypto', 'coingecko', 'price', 'daily', 'meme'],
    unit: 'USD',
    coverage: {
      start: new Date('2014-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.coingecko.com/api/v3/coins/dogecoin/market_chart?vs_currency=usd&days=365',
      provider: 'CoinGecko',
      method: 'Public REST API',
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://www.coingecko.com/en/api_terms',
      notes: 'Public market data from CoinGecko API',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Open-Meteo Weather Feeds
// =============================================================================

/**
 * London Temperature from Open-Meteo.
 */
export function createLondonWeatherFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'London Daily Temperature (Open-Meteo)',
    description: `Daily temperature data for London from Open-Meteo.

Historical temperature observations including daily mean, max, and min.
Completely free API with no key required.

**Source:** Open-Meteo Archive API
**Location:** London, UK (51.5074 deg N, 0.1278 deg W)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['open-meteo', 'weather', 'temperature', 'london', 'uk', 'daily', 'climate'],
    unit: 'celsius',
    coverage: {
      start: new Date('1940-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'Europe/London',
    },
    source: {
      url: 'https://archive-api.open-meteo.com/v1/archive?latitude=51.5074&longitude=-0.1278&daily=temperature_2m_mean',
      provider: 'Open-Meteo',
      method: 'Public REST API (no key required)',
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://open-meteo.com/en/terms',
      notes: 'CC-BY 4.0 license for Open-Meteo data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Tokyo Temperature from Open-Meteo.
 */
export function createTokyoWeatherFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Tokyo Daily Temperature (Open-Meteo)',
    description: `Daily temperature data for Tokyo from Open-Meteo.

Historical temperature observations including daily mean, max, and min.
Completely free API with no key required.

**Source:** Open-Meteo Archive API
**Location:** Tokyo, Japan (35.6762 deg N, 139.6503 deg E)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['open-meteo', 'weather', 'temperature', 'tokyo', 'japan', 'daily', 'climate'],
    unit: 'celsius',
    coverage: {
      start: new Date('1940-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'Asia/Tokyo',
    },
    source: {
      url: 'https://archive-api.open-meteo.com/v1/archive?latitude=35.6762&longitude=139.6503&daily=temperature_2m_mean',
      provider: 'Open-Meteo',
      method: 'Public REST API (no key required)',
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://open-meteo.com/en/terms',
      notes: 'CC-BY 4.0 license for Open-Meteo data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Wikipedia Interest Feeds
// =============================================================================

/**
 * Bitcoin Wikipedia Page Views.
 */
export function createBitcoinInterestFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin Interest (Wikipedia)',
    description: `Daily page views for the Bitcoin Wikipedia article.

Tracks public interest in Bitcoin based on Wikipedia traffic.
Useful as a sentiment/attention indicator for crypto markets.

**Source:** Wikimedia REST API
**Article:** Bitcoin (English Wikipedia)
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['wikipedia', 'pageviews', 'bitcoin', 'interest', 'sentiment', 'daily', 'attention'],
    unit: 'views',
    coverage: {
      start: new Date('2015-07-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/all-agents/Bitcoin/daily',
      provider: 'Wikimedia',
      method: 'Public REST API (no key required)',
    },
    license: {
      type: 'cc0',
      redistributionAllowed: true,
      url: 'https://dumps.wikimedia.org/legal.html',
      notes: 'Wikimedia pageview data is CC0 public domain',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Artificial Intelligence Wikipedia Page Views.
 */
export function createAIInterestFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'AI Interest (Wikipedia)',
    description: `Daily page views for the Artificial Intelligence Wikipedia article.

Tracks public interest in AI based on Wikipedia traffic.
Useful as a proxy for AI hype cycles and public awareness.

**Source:** Wikimedia REST API
**Article:** Artificial intelligence (English Wikipedia)
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['wikipedia', 'pageviews', 'ai', 'artificial-intelligence', 'interest', 'sentiment', 'daily'],
    unit: 'views',
    coverage: {
      start: new Date('2015-07-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/all-agents/Artificial_intelligence/daily',
      provider: 'Wikimedia',
      method: 'Public REST API (no key required)',
    },
    license: {
      type: 'cc0',
      redistributionAllowed: true,
      url: 'https://dumps.wikimedia.org/legal.html',
      notes: 'Wikimedia pageview data is CC0 public domain',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Prediction Market Feeds (Manifold + Polymarket)
// =============================================================================

/**
 * Manifold Markets: Fed Rate Decisions
 * Prediction market probabilities for Federal Reserve policy.
 */
export function createManifoldFedRatesFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Fed Rate Predictions (Manifold)',
    description: `Prediction market probabilities for Federal Reserve interest rate decisions from Manifold Markets.

This feed aggregates prediction market data for Fed policy outcomes,
enabling correlation analysis with traditional macro indicators and crypto prices.

**Source:** Manifold Markets API
**Update:** Hourly (probability snapshots)
**Use Case:** Compare market expectations vs FRED DFF, BTC price movements`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['manifold', 'prediction-market', 'fed', 'rates', 'macro', 'hourly', 'forecasting'],
    unit: 'probability',
    coverage: {
      start: new Date('2021-12-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.manifold.markets/v0/markets',
      provider: 'Manifold Markets',
      method: 'Public REST API (no key required)',
      metadata: {
        topicSlug: 'economics',
        searchTerms: ['fed', 'federal reserve', 'interest rate', 'fomc'],
      },
    },
    license: {
      type: 'cc0',
      redistributionAllowed: true,
      url: 'https://docs.manifold.markets/api',
      notes: 'Manifold API is free to use for any purpose',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Manifold Markets: AI Capability Milestones
 * Prediction market probabilities for AI development milestones.
 */
export function createManifoldAIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'AI Milestones (Manifold)',
    description: `Prediction market probabilities for AI capability milestones from Manifold Markets.

Tracks market expectations for AGI timelines, GPT releases, AI benchmarks, and
capability developments. Useful for correlating with NVIDIA stock, cloud GPU pricing.

**Source:** Manifold Markets API
**Update:** Hourly
**Topics:** AGI timelines, model releases, capability benchmarks`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['manifold', 'prediction-market', 'ai', 'technology', 'agi', 'forecasting', 'hourly'],
    unit: 'probability',
    coverage: {
      start: new Date('2021-12-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.manifold.markets/v0/markets',
      provider: 'Manifold Markets',
      method: 'Public REST API (no key required)',
      metadata: {
        topicSlug: 'ai',
        searchTerms: ['agi', 'gpt', 'artificial intelligence', 'ai safety'],
      },
    },
    license: {
      type: 'cc0',
      redistributionAllowed: true,
      url: 'https://docs.manifold.markets/api',
      notes: 'Manifold API is free to use for any purpose',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Manifold Markets: US Elections
 * Historical and current election prediction market data.
 */
export function createManifoldElectionsFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Elections (Manifold)',
    description: `Prediction market probabilities for US elections from Manifold Markets.

Historical probability time series for presidential, congressional, and gubernatorial races.
Compare with weather data (voter turnout), VIX (uncertainty), sector ETFs (policy impact).

**Source:** Manifold Markets API
**Update:** Hourly
**History:** From 2022 to present`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['manifold', 'prediction-market', 'elections', 'politics', 'us-politics', 'forecasting'],
    unit: 'probability',
    coverage: {
      start: new Date('2022-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://api.manifold.markets/v0/markets',
      provider: 'Manifold Markets',
      method: 'Public REST API (no key required)',
      metadata: {
        topicSlug: 'us-politics',
        searchTerms: ['election', 'president', 'congress', 'senate'],
      },
    },
    license: {
      type: 'cc0',
      redistributionAllowed: true,
      url: 'https://docs.manifold.markets/api',
      notes: 'Manifold API is free to use for any purpose',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Polymarket: US Elections
 * High-liquidity election prediction market data.
 */
export function createPolymarketElectionsFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Elections (Polymarket)',
    description: `Prediction market prices for US elections from Polymarket CLOB.

High-liquidity, real-money prediction market data with full price history.
Polymarket is the world's largest prediction market with deep liquidity.

**Source:** Polymarket CLOB API
**Update:** Hourly (daily aggregates available)
**Advantage:** Real-money markets, high liquidity, professional traders`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['polymarket', 'prediction-market', 'elections', 'politics', 'us-politics', 'clob'],
    unit: 'probability',
    coverage: {
      start: new Date('2020-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://clob.polymarket.com/prices-history',
      provider: 'Polymarket',
      method: 'CLOB REST API (1000 req/hr free tier)',
      metadata: {
        category: 'Politics',
      },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://docs.polymarket.com/',
      notes: 'Public market data, free tier available',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Polymarket: Crypto Prices
 * Prediction market probabilities for crypto price milestones.
 */
export function createPolymarketCryptoFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Crypto Predictions (Polymarket)',
    description: `Prediction market prices for cryptocurrency milestones from Polymarket.

Markets for BTC/ETH price targets, ETF approvals, regulatory outcomes.
Compare with actual spot prices for market efficiency analysis.

**Source:** Polymarket CLOB API
**Update:** Hourly
**Markets:** BTC $100K, ETH $5K, crypto regulation, ETF approvals`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['polymarket', 'prediction-market', 'crypto', 'bitcoin', 'ethereum', 'forecasting'],
    unit: 'probability',
    coverage: {
      start: new Date('2021-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://clob.polymarket.com/prices-history',
      provider: 'Polymarket',
      method: 'CLOB REST API (1000 req/hr free tier)',
      metadata: {
        category: 'Crypto',
      },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://docs.polymarket.com/',
      notes: 'Public market data, free tier available',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Polymarket: Geopolitical Events
 * Prediction markets for geopolitical outcomes (wars, treaties, etc).
 */
export function createPolymarketGeopoliticalFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Geopolitical Events (Polymarket)',
    description: `Prediction market prices for geopolitical events from Polymarket.

Markets for conflict outcomes, ceasefires, territorial changes, diplomatic events.
Useful for correlating with defense stocks, commodity prices, currency movements.

**Source:** Polymarket CLOB API
**Update:** Hourly
**Markets:** Ukraine/Russia, China/Taiwan, Middle East, trade agreements`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['polymarket', 'prediction-market', 'geopolitics', 'conflict', 'international', 'defense'],
    unit: 'probability',
    coverage: {
      start: new Date('2022-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://clob.polymarket.com/prices-history',
      provider: 'Polymarket',
      method: 'CLOB REST API (1000 req/hr free tier)',
      metadata: {
        tags: ['geopolitics', 'war', 'conflict'],
      },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://docs.polymarket.com/',
      notes: 'Public market data, free tier available',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// GitHub Development Activity Feeds
// =============================================================================

/**
 * Bitcoin Core Development Activity.
 */
export function createBitcoinDevFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin Core Development (GitHub)',
    description: `Weekly commit activity for the bitcoin/bitcoin repository.

Tracks development activity on Bitcoin Core, the reference implementation.
Higher activity may indicate protocol upgrades or security fixes.

**Source:** GitHub REST API
**Repository:** bitcoin/bitcoin
**Update:** Weekly (52 weeks of data)`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['github', 'commits', 'bitcoin', 'development', 'open-source', 'weekly'],
    unit: 'commits',
    coverage: {
      start: Date.now() - 52 * 7 * 24 * 60 * 60 * 1000,
      end: Date.now(),
      frequency: 'weekly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.github.com/repos/bitcoin/bitcoin/stats/commit_activity',
      provider: 'GitHub',
      method: 'Public REST API (60 req/hr without auth)',
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service',
      notes: 'Public repository activity from GitHub API',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * Ethereum Development Activity.
 */
export function createEthereumDevFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Ethereum Development (GitHub)',
    description: `Weekly commit activity for the ethereum/go-ethereum repository.

Tracks development activity on go-ethereum (geth), the main Ethereum client.
Higher activity may indicate protocol upgrades or EIP implementations.

**Source:** GitHub REST API
**Repository:** ethereum/go-ethereum
**Update:** Weekly (52 weeks of data)`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['github', 'commits', 'ethereum', 'geth', 'development', 'open-source', 'weekly'],
    unit: 'commits',
    coverage: {
      start: Date.now() - 52 * 7 * 24 * 60 * 60 * 1000,
      end: Date.now(),
      frequency: 'weekly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.github.com/repos/ethereum/go-ethereum/stats/commit_activity',
      provider: 'GitHub',
      method: 'Public REST API (60 req/hr without auth)',
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service',
      notes: 'Public repository activity from GitHub API',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// CDC Health Data Feeds
// =============================================================================

/**
 * CDC FluView ILI (Influenza-Like Illness) rates.
 * Weekly surveillance data for flu activity.
 */
export function createCDCFluViewFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'FluView ILI Rates (CDC)',
    description: `Weekly Influenza-Like Illness surveillance data from CDC FluView.

Tracks the percentage of outpatient visits for ILI across the US.
Leading indicator for retail sales, absenteeism, and healthcare demand.

**Source:** CDC FluView
**Update:** Weekly
**History:** From 2010 to present`,
    category: 'health',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['cdc', 'flu', 'health', 'surveillance', 'ili', 'weekly', 'seasonal'],
    unit: 'percent',
    coverage: {
      start: new Date('2010-01-01').getTime(),
      end: Date.now(),
      frequency: 'weekly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://data.cdc.gov/resource/uqfn-ihza.json',
      provider: 'CDC',
      method: 'SODA API (no key required)',
      metadata: {
        datasetType: 'ili',
        region: 'National',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.cdc.gov/other/agencymaterials.html',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * CDC COVID-19 case data (historical).
 */
export function createCDCCovidFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'COVID-19 Cases (CDC)',
    description: `Historical COVID-19 case surveillance data from CDC.

Daily new case counts by state and nationally.
Useful for analyzing pandemic impacts on markets and behavior.

**Source:** CDC COVID Data Tracker
**Update:** Daily (historical)
**History:** From 2020 to 2023`,
    category: 'health',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['cdc', 'covid', 'health', 'pandemic', 'cases', 'daily', 'historical'],
    unit: 'cases',
    coverage: {
      start: new Date('2020-01-21').getTime(),
      end: new Date('2023-05-11').getTime(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://data.cdc.gov/resource/9mfq-cb36.json',
      provider: 'CDC',
      method: 'SODA API (no key required)',
      metadata: {
        datasetType: 'covid',
        state: 'US',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.cdc.gov/other/agencymaterials.html',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * NCHS weekly mortality data.
 */
export function createCDCMortalityFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Weekly Mortality (NCHS)',
    description: `Weekly provisional death counts from NCHS.

Tracks all-cause mortality and COVID-specific deaths.
Correlates with insurance stocks, healthcare REITs.

**Source:** NCHS (National Center for Health Statistics)
**Update:** Weekly
**History:** From 2020 to present`,
    category: 'health',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['cdc', 'nchs', 'mortality', 'health', 'weekly', 'deaths'],
    unit: 'deaths',
    coverage: {
      start: new Date('2020-01-01').getTime(),
      end: Date.now(),
      frequency: 'weekly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://data.cdc.gov/resource/muzy-jte6.json',
      provider: 'CDC',
      method: 'SODA API (no key required)',
      metadata: {
        datasetType: 'mortality',
        jurisdiction: 'United States',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.cdc.gov/other/agencymaterials.html',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// USGS Earthquake Feeds
// =============================================================================

/**
 * USGS global significant earthquakes.
 */
export function createUSGSEarthquakesFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Global Earthquakes M4.5+ (USGS)',
    description: `Global earthquakes magnitude 4.5+ from USGS.

Real-time and historical earthquake data worldwide.
Supply chain disruption signals for commodities and manufacturing.

**Source:** USGS Earthquake Hazards Program
**Update:** Real-time
**Minimum Magnitude:** 4.5`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['usgs', 'earthquake', 'seismic', 'geophysical', 'global', 'real-time'],
    unit: 'magnitude',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=4.5',
      provider: 'USGS',
      method: 'FDSN Web Service (no key required)',
      metadata: {
        queryType: 'global',
        minMagnitude: 4.5,
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://earthquake.usgs.gov/data/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * USGS daily earthquake count.
 */
export function createUSGSDailyQuakesFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Daily Earthquake Count (USGS)',
    description: `Daily count of M4.5+ earthquakes globally.

Aggregated daily counts for trend analysis.
Useful for risk assessment and reinsurance modeling.

**Source:** USGS Earthquake Hazards Program
**Update:** Daily aggregation`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['usgs', 'earthquake', 'seismic', 'daily', 'count', 'aggregation'],
    unit: 'count',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson',
      provider: 'USGS',
      method: 'FDSN Web Service (no key required)',
      metadata: {
        queryType: 'daily_count',
        minMagnitude: 4.5,
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://earthquake.usgs.gov/data/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// EPA Air Quality Feeds
// =============================================================================

/**
 * EPA AQI for New York.
 */
export function createEPAAQINYCFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Air Quality Index NYC (EPA)',
    description: `Air Quality Index for New York City from EPA AirNow.

Hourly AQI readings including PM2.5, ozone, and other pollutants.
Correlates with health outcomes, outdoor activity, and productivity.

**Source:** EPA AirNow
**Update:** Hourly
**Location:** New York, NY`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['epa', 'aqi', 'air-quality', 'pollution', 'nyc', 'hourly', 'health'],
    unit: 'aqi',
    coverage: {
      start: new Date('2015-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://www.airnowapi.org/aq/observation/zipCode/current/',
      provider: 'EPA AirNow',
      method: 'AirNow API',
      metadata: {
        queryType: 'current',
        zipCode: '10001',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://docs.airnowapi.org/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * EPA AQI for Los Angeles.
 */
export function createEPAAQILAFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Air Quality Index LA (EPA)',
    description: `Air Quality Index for Los Angeles from EPA AirNow.

Hourly AQI readings. LA often has higher pollution levels.
Important for health research and outdoor industry analysis.

**Source:** EPA AirNow
**Update:** Hourly
**Location:** Los Angeles, CA`,
    category: 'custom',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['epa', 'aqi', 'air-quality', 'pollution', 'los-angeles', 'hourly'],
    unit: 'aqi',
    coverage: {
      start: new Date('2015-01-01').getTime(),
      end: Date.now(),
      frequency: 'hourly',
      timezone: 'America/Los_Angeles',
    },
    source: {
      url: 'https://www.airnowapi.org/aq/observation/zipCode/current/',
      provider: 'EPA AirNow',
      method: 'AirNow API',
      metadata: {
        queryType: 'current',
        zipCode: '90001',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://docs.airnowapi.org/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// BLS Employment Feeds
// =============================================================================

/**
 * BLS Unemployment Rate.
 */
export function createBLSUnemploymentFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Unemployment Rate (BLS)',
    description: `Civilian unemployment rate from Bureau of Labor Statistics.

Monthly unemployment rate (seasonally adjusted).
Key indicator of labor market health and economic cycles.

**Source:** Bureau of Labor Statistics
**Series:** LNS14000000
**Update:** Monthly`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bls', 'unemployment', 'labor', 'employment', 'monthly', 'macro'],
    unit: 'percent',
    coverage: {
      start: new Date('1948-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://api.bls.gov/publicAPI/v2/timeseries/data/',
      provider: 'BLS',
      method: 'BLS Public Data API',
      metadata: {
        seriesId: 'LNS14000000',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.bls.gov/bls/linksite.htm',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * BLS Total Nonfarm Payrolls.
 */
export function createBLSNonfarmFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Nonfarm Payrolls (BLS)',
    description: `Total nonfarm employment from Bureau of Labor Statistics.

Monthly employment count (thousands, seasonally adjusted).
One of the most market-moving economic indicators.

**Source:** Bureau of Labor Statistics
**Series:** CES0000000001
**Update:** Monthly (first Friday)`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bls', 'nonfarm', 'payrolls', 'employment', 'jobs', 'monthly'],
    unit: 'thousands',
    coverage: {
      start: new Date('1939-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://api.bls.gov/publicAPI/v2/timeseries/data/',
      provider: 'BLS',
      method: 'BLS Public Data API',
      metadata: {
        seriesId: 'CES0000000001',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.bls.gov/bls/linksite.htm',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// NOAA Climate Feeds
// =============================================================================

/**
 * NOAA Heating Degree Days for NYC.
 */
export function createNOAAHeatingDaysFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Heating Degree Days NYC (NOAA)',
    description: `Heating Degree Days from NOAA for New York City.

HDD = max(0, 65 - avg_daily_temp). Proxy for energy demand.
Correlates with natural gas prices and utility stocks.

**Source:** NOAA Climate Data Online
**Station:** Central Park, NY
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'hdd', 'heating', 'energy', 'degree-days', 'daily', 'climate'],
    unit: 'degree-days',
    coverage: {
      start: new Date('1950-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://www.ncdc.noaa.gov/cdo-web/api/v2/data',
      provider: 'NOAA NCEI',
      method: 'Climate Data Online API',
      metadata: {
        queryType: 'hdd',
        stationId: 'GHCND:USW00094728',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.ncdc.noaa.gov/cdo-web/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * NOAA Cooling Degree Days for Phoenix.
 */
export function createNOAACoolingDaysFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Cooling Degree Days Phoenix (NOAA)',
    description: `Cooling Degree Days from NOAA for Phoenix.

CDD = max(0, avg_daily_temp - 65). Proxy for AC demand.
Correlates with electricity prices and utility stocks.

**Source:** NOAA Climate Data Online
**Station:** Phoenix Sky Harbor, AZ
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'cdd', 'cooling', 'energy', 'degree-days', 'daily', 'climate'],
    unit: 'degree-days',
    coverage: {
      start: new Date('1950-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/Phoenix',
    },
    source: {
      url: 'https://www.ncdc.noaa.gov/cdo-web/api/v2/data',
      provider: 'NOAA NCEI',
      method: 'Climate Data Online API',
      metadata: {
        queryType: 'cdd',
        stationId: 'GHCND:USW00023183',
      },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.ncdc.noaa.gov/cdo-web/',
      notes: 'US Government public domain data',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// World Bank Feeds
// =============================================================================

/**
 * World Bank Global GDP.
 */
export function createWorldBankGDPFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Global GDP (World Bank)',
    description: `World GDP in current US dollars from World Bank.

Annual global GDP aggregation. Baseline for macro analysis.

**Source:** World Bank Open Data
**Indicator:** NY.GDP.MKTP.CD
**Update:** Annual`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['worldbank', 'gdp', 'global', 'macro', 'annual', 'economy'],
    unit: 'USD',
    coverage: {
      start: new Date('1960-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.worldbank.org/v2/country/WLD/indicator/NY.GDP.MKTP.CD',
      provider: 'World Bank',
      method: 'World Bank API (no key required)',
      metadata: {
        indicatorType: 'gdp',
        countryCode: 'WLD',
      },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://datacatalog.worldbank.org/public-licenses',
      notes: 'World Bank Creative Commons CC BY 4.0',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * World Bank China GDP Growth.
 */
export function createWorldBankChinaGDPFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'China GDP Growth (World Bank)',
    description: `China GDP growth rate from World Bank.

Annual GDP growth for the world's second-largest economy.
Key indicator for global trade and commodity demand.

**Source:** World Bank Open Data
**Indicator:** NY.GDP.MKTP.KD.ZG
**Update:** Annual`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['worldbank', 'gdp', 'china', 'growth', 'emerging-markets', 'annual'],
    unit: 'percent',
    coverage: {
      start: new Date('1961-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.worldbank.org/v2/country/CN/indicator/NY.GDP.MKTP.KD.ZG',
      provider: 'World Bank',
      method: 'World Bank API (no key required)',
      metadata: {
        indicatorType: 'gdp_growth',
        countryCode: 'CN',
      },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://datacatalog.worldbank.org/public-licenses',
      notes: 'World Bank Creative Commons CC BY 4.0',
    },
    pricing: {
      type: 'free',
    },
  });
}

/**
 * World Bank Global Inflation.
 */
export function createWorldBankInflationFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Global Inflation (World Bank)',
    description: `Global consumer price inflation from World Bank.

Annual inflation rate (CPI) for the world aggregate.
Macro backdrop for monetary policy and asset allocation.

**Source:** World Bank Open Data
**Indicator:** FP.CPI.TOTL.ZG
**Update:** Annual`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['worldbank', 'inflation', 'cpi', 'global', 'macro', 'annual'],
    unit: 'percent',
    coverage: {
      start: new Date('1960-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.worldbank.org/v2/country/WLD/indicator/FP.CPI.TOTL.ZG',
      provider: 'World Bank',
      method: 'World Bank API (no key required)',
      metadata: {
        indicatorType: 'inflation',
        countryCode: 'WLD',
      },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://datacatalog.worldbank.org/public-licenses',
      notes: 'World Bank Creative Commons CC BY 4.0',
    },
    pricing: {
      type: 'free',
    },
  });
}

// =============================================================================
// Frankfurter Exchange Rates
// =============================================================================

export function createEURUSDFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'EUR/USD Exchange Rate (ECB)',
    description: `Daily EUR/USD exchange rate from the European Central Bank via Frankfurter API.

Free, no API key required. Updated every working day.

**Source:** ECB via Frankfurter API
**Update:** Daily (business days)
**History:** From 1999 to present`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['forex', 'eur', 'usd', 'ecb', 'exchange-rate', 'currency', 'daily'],
    unit: 'USD per EUR',
    coverage: { start: new Date('1999-01-04').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.frankfurter.app/1999-01-04..?from=USD&to=EUR', provider: 'Frankfurter', method: 'Public REST API (no key)', metadata: { currency: 'EUR' } },
    license: { type: 'cc_by', redistributionAllowed: true, url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html', notes: 'ECB reference rates, free to redistribute' },
    pricing: { type: 'free' },
  });
}

export function createGBPUSDFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'GBP/USD Exchange Rate (ECB)',
    description: `Daily GBP/USD exchange rate from the European Central Bank via Frankfurter API.

**Source:** ECB via Frankfurter API
**Update:** Daily (business days)`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['forex', 'gbp', 'usd', 'ecb', 'exchange-rate', 'currency', 'daily'],
    unit: 'USD per GBP',
    coverage: { start: new Date('1999-01-04').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.frankfurter.app/1999-01-04..?from=USD&to=GBP', provider: 'Frankfurter', method: 'Public REST API (no key)', metadata: { currency: 'GBP' } },
    license: { type: 'cc_by', redistributionAllowed: true, url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html', notes: 'ECB reference rates' },
    pricing: { type: 'free' },
  });
}

export function createJPYUSDFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'JPY/USD Exchange Rate (ECB)',
    description: `Daily JPY/USD exchange rate from the European Central Bank via Frankfurter API.

**Source:** ECB via Frankfurter API
**Update:** Daily (business days)`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['forex', 'jpy', 'usd', 'ecb', 'exchange-rate', 'currency', 'daily', 'japan'],
    unit: 'USD per JPY',
    coverage: { start: new Date('1999-01-04').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.frankfurter.app/1999-01-04..?from=USD&to=JPY', provider: 'Frankfurter', method: 'Public REST API (no key)', metadata: { currency: 'JPY' } },
    license: { type: 'cc_by', redistributionAllowed: true, url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html', notes: 'ECB reference rates' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Fear & Greed Index
// =============================================================================

export function createFearGreedFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Crypto Fear & Greed Index',
    description: `Daily Crypto Fear & Greed Index from alternative.me.

Measures market sentiment on a scale of 0 (Extreme Fear) to 100 (Extreme Greed).
Factors: volatility, volume, social media, dominance, trends, surveys.

**Source:** alternative.me
**Update:** Daily
**History:** From 2018 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fear-greed', 'sentiment', 'crypto', 'bitcoin', 'daily', 'index'],
    unit: 'index (0-100)',
    coverage: { start: new Date('2018-02-01').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.alternative.me/fng/?limit=365&format=json', provider: 'Fear & Greed', method: 'Public REST API (no key)' },
    license: { type: 'cc_by', redistributionAllowed: true, url: 'https://alternative.me/crypto/fear-and-greed-index/', notes: 'Free public API, attribution requested' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// DeFi Llama TVL
// =============================================================================

export function createDefiGlobalTVLFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'DeFi Global TVL (DeFi Llama)',
    description: `Total Value Locked across all DeFi protocols, from DeFi Llama.

Tracks the total USD value locked in DeFi smart contracts across all chains.
Key barometer for DeFi adoption and crypto capital allocation.

**Source:** DeFi Llama API
**Update:** Daily
**History:** From 2020 to present`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['defi', 'tvl', 'defillama', 'ethereum', 'daily', 'locked-value'],
    unit: 'USD',
    coverage: { start: new Date('2020-01-01').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.llama.fi/v2/historicalChainTvl', provider: 'DeFi Llama', method: 'Public REST API (no key)' },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://defillama.com/docs/api', notes: 'DeFi Llama open data' },
    pricing: { type: 'free' },
  });
}

export function createDefiEthereumTVLFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Ethereum TVL (DeFi Llama)',
    description: `Total Value Locked on Ethereum, from DeFi Llama.

**Source:** DeFi Llama API
**Update:** Daily`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['defi', 'tvl', 'defillama', 'ethereum', 'daily'],
    unit: 'USD',
    coverage: { start: new Date('2020-01-01').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.llama.fi/v2/historicalChainTvl/Ethereum', provider: 'DeFi Llama', method: 'Public REST API (no key)', metadata: { target: 'Ethereum' } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://defillama.com/docs/api', notes: 'DeFi Llama open data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// NPM Downloads
// =============================================================================

export function createNPMReactFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NPM Downloads: React',
    description: `Daily download counts for the React npm package.

Proxy for frontend framework adoption and developer ecosystem health.

**Source:** NPM Registry API
**Update:** Daily
**History:** Rolling 18 months`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['npm', 'react', 'javascript', 'downloads', 'developer', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.npmjs.org/downloads/range/last-year/react', provider: 'NPM', method: 'Public REST API (no key)', metadata: { packageName: 'react' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://github.com/npm/registry/blob/main/docs/download-counts.md', notes: 'NPM public download stats' },
    pricing: { type: 'free' },
  });
}

export function createNPMTypeScriptFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NPM Downloads: TypeScript',
    description: `Daily download counts for the TypeScript npm package.

Proxy for TypeScript adoption across the JavaScript ecosystem.

**Source:** NPM Registry API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['npm', 'typescript', 'javascript', 'downloads', 'developer', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.npmjs.org/downloads/range/last-year/typescript', provider: 'NPM', method: 'Public REST API (no key)', metadata: { packageName: 'typescript' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://github.com/npm/registry/blob/main/docs/download-counts.md', notes: 'NPM public download stats' },
    pricing: { type: 'free' },
  });
}

export function createNPMOpenAIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NPM Downloads: OpenAI SDK',
    description: `Daily download counts for the OpenAI npm package.

Proxy for AI API adoption among developers.

**Source:** NPM Registry API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['npm', 'openai', 'ai', 'downloads', 'developer', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.npmjs.org/downloads/range/last-year/openai', provider: 'NPM', method: 'Public REST API (no key)', metadata: { packageName: 'openai' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://github.com/npm/registry/blob/main/docs/download-counts.md', notes: 'NPM public download stats' },
    pricing: { type: 'free' },
  });
}

export function createNYCOpenMeteoFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NYC Daily Temperature (Open-Meteo)',
    description: `Daily temperature data for New York City from Open-Meteo.

Historical temperature observations including daily mean, max, and min.
Completely free API with no key required.

**Source:** Open-Meteo Archive API
**Location:** New York City, USA (40.7128 N, 74.0060 W)
**Update:** Daily`,
    category: 'weather',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['open-meteo', 'weather', 'temperature', 'nyc', 'new-york', 'usa', 'daily', 'climate'],
    unit: 'celsius',
    coverage: { start: new Date('1940-01-01').getTime(), end: Date.now(), frequency: 'daily', timezone: 'America/New_York' },
    source: {
      url: 'https://archive-api.open-meteo.com/v1/archive?latitude=40.7128&longitude=-74.0060&daily=temperature_2m_mean',
      provider: 'Open-Meteo',
      method: 'Public REST API (no key required)',
    },
    license: { type: 'cc_by', redistributionAllowed: true, url: 'https://open-meteo.com/en/terms', notes: 'CC-BY 4.0 license for Open-Meteo data' },
    pricing: { type: 'free' },
  });
}

export function createNPMLangChainFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NPM Downloads: LangChain',
    description: `Daily download counts for the langchain npm package.

Proxy for AI framework adoption beyond direct API use.
Contrasts with OpenAI SDK to show orchestration vs raw API preference.

**Source:** NPM Registry API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['npm', 'langchain', 'ai', 'downloads', 'developer', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.npmjs.org/downloads/range/last-year/langchain', provider: 'NPM', method: 'Public REST API (no key)', metadata: { packageName: 'langchain' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://github.com/npm/registry/blob/main/docs/download-counts.md', notes: 'NPM public download stats' },
    pricing: { type: 'free' },
  });
}

export function createEthereumInterestFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Ethereum Interest (Wikipedia)',
    description: `Daily page views for the Ethereum Wikipedia article.

Tracks public interest in Ethereum based on Wikipedia traffic.
Parallel to Bitcoin Interest — enables BTC vs ETH cultural momentum comparison.

**Source:** Wikimedia REST API
**Article:** Ethereum (English Wikipedia)
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['wikipedia', 'pageviews', 'ethereum', 'eth', 'interest', 'sentiment', 'daily', 'attention'],
    unit: 'views',
    coverage: { start: new Date('2015-07-30').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: {
      url: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/all-agents/Ethereum/daily',
      provider: 'Wikimedia',
      method: 'Public REST API (no key required)',
    },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://dumps.wikimedia.org/legal.html', notes: 'Wikimedia pageview data is CC0 public domain' },
    pricing: { type: 'free' },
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
    createGoldPriceFREDFeed(),
    createSP500Feed(),
    createWTIOilFeed(),
    createDollarIndexFeed(),
    // Crypto (Coinbase)
    createEthereumFeed(),
    createSolanaFeed(),
    // Crypto (CoinGecko)
    createCardanoFeed(),
    createDogecoinFeed(),
    // Weather (NOAA)
    createNYCWeatherFeed(),
    createLAWeatherFeed(),
    createChicagoWeatherFeed(),
    // Weather (Open-Meteo)
    createNYCOpenMeteoFeed(),
    createLondonWeatherFeed(),
    createTokyoWeatherFeed(),
    // Wikipedia Interest
    createBitcoinInterestFeed(),
    createAIInterestFeed(),
    createEthereumInterestFeed(),
    // GitHub Development
    createBitcoinDevFeed(),
    createEthereumDevFeed(),
    // Prediction Markets (Manifold)
    createManifoldFedRatesFeed(),
    createManifoldAIFeed(),
    createManifoldElectionsFeed(),
    // Prediction Markets (Polymarket)
    createPolymarketElectionsFeed(),
    createPolymarketCryptoFeed(),
    createPolymarketGeopoliticalFeed(),
    // CDC Health Data
    createCDCFluViewFeed(),
    createCDCCovidFeed(),
    createCDCMortalityFeed(),
    // USGS Earthquakes
    createUSGSEarthquakesFeed(),
    createUSGSDailyQuakesFeed(),
    // EPA Air Quality
    createEPAAQINYCFeed(),
    createEPAAQILAFeed(),
    // BLS Employment
    createBLSUnemploymentFeed(),
    createBLSNonfarmFeed(),
    // NOAA Climate (Degree Days)
    createNOAAHeatingDaysFeed(),
    createNOAACoolingDaysFeed(),
    // World Bank Global Data
    createWorldBankGDPFeed(),
    createWorldBankChinaGDPFeed(),
    createWorldBankInflationFeed(),
    // Frankfurter Exchange Rates
    createEURUSDFeed(),
    createGBPUSDFeed(),
    createJPYUSDFeed(),
    // Fear & Greed Index
    createFearGreedFeed(),
    // DeFi Llama TVL
    createDefiGlobalTVLFeed(),
    createDefiEthereumTVLFeed(),
    // NPM Downloads
    createNPMReactFeed(),
    createNPMTypeScriptFeed(),
    createNPMOpenAIFeed(),
    createNPMLangChainFeed(),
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
