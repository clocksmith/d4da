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
// Blockchain.info Feeds
// =============================================================================

export function createBitcoinHashRateFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin Hash Rate (blockchain.info)',
    description: `Bitcoin network hash rate from blockchain.info API.

Total estimated hashes per second across all miners.
Key security and mining economics indicator.

**Source:** blockchain.info Charts API
**Update:** Daily
**Metric:** hash-rate`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bitcoin', 'mining', 'hash-rate', 'crypto', 'security', 'daily'],
    unit: 'H/s',
    coverage: { start: new Date('2009-01-03').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.blockchain.info/charts/hash-rate?timespan=2years&format=json', provider: 'blockchain.info', method: 'Public REST API (no key)', metadata: { metric: 'hash-rate' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.blockchain.com/explorer/api', notes: 'Blockchain.info public chart data' },
    pricing: { type: 'free' },
  });
}

export function createBitcoinTxCountFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin Daily Transactions (blockchain.info)',
    description: `Daily Bitcoin transaction count from blockchain.info.

Total confirmed transactions per day. Proxy for network usage and adoption.

**Source:** blockchain.info Charts API
**Update:** Daily
**Metric:** n-transactions`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bitcoin', 'transactions', 'onchain', 'crypto', 'adoption', 'daily'],
    unit: 'count',
    coverage: { start: new Date('2009-01-03').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.blockchain.info/charts/n-transactions?timespan=2years&format=json', provider: 'blockchain.info', method: 'Public REST API (no key)', metadata: { metric: 'n-transactions' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.blockchain.com/explorer/api', notes: 'Blockchain.info public chart data' },
    pricing: { type: 'free' },
  });
}

export function createBitcoinDifficultyFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Bitcoin Mining Difficulty (blockchain.info)',
    description: `Bitcoin mining difficulty from blockchain.info.

Adjusts every 2016 blocks (~2 weeks) to maintain 10-minute block times.
Higher difficulty = more total hash power competing for rewards.

**Source:** blockchain.info Charts API
**Update:** Per epoch (~2 weeks)
**Metric:** difficulty`,
    category: 'crypto',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['bitcoin', 'mining', 'difficulty', 'crypto', 'daily'],
    unit: 'difficulty',
    coverage: { start: new Date('2009-01-03').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://api.blockchain.info/charts/difficulty?timespan=2years&format=json', provider: 'blockchain.info', method: 'Public REST API (no key)', metadata: { metric: 'difficulty' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.blockchain.com/explorer/api', notes: 'Blockchain.info public chart data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// PyPI Downloads Feeds
// =============================================================================

export function createPyPITorchFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'PyPI Downloads: PyTorch',
    description: `Daily download counts for the PyTorch Python package from pypistats.org.

Proxy for deep learning framework adoption in the Python ecosystem.

**Source:** pypistats.org API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['pypi', 'pytorch', 'torch', 'python', 'ai', 'downloads', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://pypistats.org/api/packages/torch/overall?mirrors=false', provider: 'pypistats.org', method: 'Public REST API (no key)', metadata: { packageName: 'torch' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://pypistats.org/', notes: 'PyPI stats public data' },
    pricing: { type: 'free' },
  });
}

export function createPyPINumpyFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'PyPI Downloads: NumPy',
    description: `Daily download counts for the NumPy Python package from pypistats.org.

The foundational scientific computing library for Python.
Extremely high download volume as a dependency of virtually all data science packages.

**Source:** pypistats.org API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['pypi', 'numpy', 'python', 'scientific', 'downloads', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://pypistats.org/api/packages/numpy/overall?mirrors=false', provider: 'pypistats.org', method: 'Public REST API (no key)', metadata: { packageName: 'numpy' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://pypistats.org/', notes: 'PyPI stats public data' },
    pricing: { type: 'free' },
  });
}

export function createPyPIOpenAIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'PyPI Downloads: OpenAI SDK',
    description: `Daily download counts for the OpenAI Python package from pypistats.org.

Tracks adoption of OpenAI API in the Python ecosystem.
Strong proxy for AI API usage and developer AI adoption.

**Source:** pypistats.org API
**Update:** Daily`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['pypi', 'openai', 'ai', 'python', 'downloads', 'daily'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 365 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://pypistats.org/api/packages/openai/overall?mirrors=false', provider: 'pypistats.org', method: 'Public REST API (no key)', metadata: { packageName: 'openai' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://pypistats.org/', notes: 'PyPI stats public data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// arXiv Paper Count Feeds
// =============================================================================

export function createArXivCSAIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'arXiv Monthly Papers: cs.AI',
    description: `Monthly paper submission count for cs.AI (Artificial Intelligence) on arXiv.

Tracks the volume of AI research publications over time.
Rapid growth since 2022 reflects the explosion of LLM and foundation model research.

**Source:** arXiv Atom API
**Update:** Monthly aggregation
**Category:** cs.AI`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['arxiv', 'research', 'ai', 'papers', 'monthly', 'academia'],
    unit: 'papers/month',
    coverage: { start: new Date('2015-01-01').getTime(), end: Date.now(), frequency: 'monthly', timezone: 'UTC' },
    source: { url: 'https://export.arxiv.org/api/query?search_query=cat:cs.AI&max_results=1', provider: 'arXiv', method: 'Public Atom API (no key)', metadata: { category: 'cs.AI' } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://arxiv.org/help/license', notes: 'arXiv metadata is CC0 public domain' },
    pricing: { type: 'free' },
  });
}

export function createArXivCSLGFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'arXiv Monthly Papers: cs.LG',
    description: `Monthly paper submission count for cs.LG (Machine Learning) on arXiv.

The largest CS category on arXiv by volume. Tracks the machine learning research pipeline.

**Source:** arXiv Atom API
**Update:** Monthly aggregation
**Category:** cs.LG`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['arxiv', 'research', 'machine-learning', 'papers', 'monthly', 'academia'],
    unit: 'papers/month',
    coverage: { start: new Date('2015-01-01').getTime(), end: Date.now(), frequency: 'monthly', timezone: 'UTC' },
    source: { url: 'https://export.arxiv.org/api/query?search_query=cat:cs.LG&max_results=1', provider: 'arXiv', method: 'Public Atom API (no key)', metadata: { category: 'cs.LG' } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://arxiv.org/help/license', notes: 'arXiv metadata is CC0 public domain' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// CO2 / Mauna Loa Feed
// =============================================================================

export function createMaunaLoaCO2Feed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Mauna Loa CO2 (NOAA GML)',
    description: `Daily atmospheric CO2 concentration from NOAA Mauna Loa Observatory.

The longest continuous atmospheric CO2 measurement record in the world (since 1958).
Shows the Keeling Curve: rising trend with seasonal oscillation.
Primary evidence for anthropogenic climate change.

**Source:** NOAA Global Monitoring Laboratory
**Location:** Mauna Loa, Hawaii (3397m elevation)
**Update:** Daily
**Unit:** Parts per million (ppm)`,
    category: 'environment',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'co2', 'climate', 'greenhouse-gas', 'mauna-loa', 'environment', 'daily'],
    unit: 'ppm',
    coverage: { start: new Date('1958-03-29').getTime(), end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_daily_mlo.csv', provider: 'NOAA GML', method: 'Public CSV download (no key)' },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://gml.noaa.gov/ccgg/trends/', notes: 'US Government public domain data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// ECB Interest Rate Feeds
// =============================================================================

export function createECBDepositRateFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'ECB Deposit Facility Rate',
    description: `ECB deposit facility rate from the Statistical Data Warehouse.

The rate paid on deposits held by commercial banks at the ECB overnight.
Primary tool of ECB monetary policy. Went negative in 2014, rose sharply 2022-2023.

**Source:** ECB Statistical Data Warehouse
**Series:** FM/B.U2.EUR.1M_RATE.MR.A
**Update:** Per ECB meeting decision`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['ecb', 'interest-rate', 'monetary-policy', 'europe', 'euro', 'macro'],
    unit: 'percent',
    coverage: { start: new Date('1999-01-01').getTime(), end: Date.now(), frequency: 'monthly', timezone: 'Europe/Frankfurt' },
    source: { url: 'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.1M_RATE.MR.A?format=jsondata', provider: 'ECB SDW', method: 'SDMX-JSON REST API (no key)', metadata: { seriesKey: 'FM/B.U2.EUR.1M_RATE.MR.A' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.ecb.europa.eu/stats/', notes: 'ECB public statistical data' },
    pricing: { type: 'free' },
  });
}

export function createECBEuribor3MFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'EURIBOR 3-Month Rate (ECB)',
    description: `3-Month EURIBOR interbank rate from ECB Statistical Data Warehouse.

Euro Interbank Offered Rate — benchmark rate for short-term borrowing in Europe.
Used in mortgage pricing, derivatives, and corporate lending across the eurozone.

**Source:** ECB Statistical Data Warehouse
**Series:** FM/B.U2.EUR.3M_EURIBOR3MD_.R.A
**Update:** Daily`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['ecb', 'euribor', 'interest-rate', 'europe', 'euro', 'interbank', 'macro'],
    unit: 'percent',
    coverage: { start: new Date('1999-01-04').getTime(), end: Date.now(), frequency: 'daily', timezone: 'Europe/Frankfurt' },
    source: { url: 'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.3M_EURIBOR3MD_.R.A?format=jsondata', provider: 'ECB SDW', method: 'SDMX-JSON REST API (no key)', metadata: { seriesKey: 'FM/B.U2.EUR.3M_EURIBOR3MD_.R.A' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.ecb.europa.eu/stats/', notes: 'ECB public statistical data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Solar Activity Feed
// =============================================================================

export function createSolarActivityFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Solar Activity: Sunspot Number (NOAA SWPC)',
    description: `International Sunspot Number from NOAA Space Weather Prediction Center.

Monthly sunspot number tracking Solar Cycle 25 (started December 2019).
Expected to peak 2024-2025 with ~180 SSN. 11-year periodicity.
Correlated with satellite communication disruptions, GPS accuracy, and power grid effects.

**Source:** NOAA SWPC Solar Cycle Indices
**Update:** Monthly
**Current Cycle:** Solar Cycle 25`,
    category: 'environment',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'solar', 'sunspot', 'space-weather', 'environment', 'monthly', 'cycle'],
    unit: 'SSN',
    coverage: { start: new Date('1749-01-01').getTime(), end: Date.now(), frequency: 'monthly', timezone: 'UTC' },
    source: { url: 'https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json', provider: 'NOAA SWPC', method: 'Public JSON API (no key)' },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.swpc.noaa.gov/', notes: 'US Government public domain data' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// HackerNews Story Count Feeds
// =============================================================================

export function createHNBitcoinFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'HN Stories: Bitcoin (Algolia)',
    description: `Weekly count of HackerNews stories mentioning Bitcoin, via Algolia search.

Tracks developer and tech-community interest in Bitcoin over time.
High variance reflects news event spikes (halvings, ETF approvals, crashes).

**Source:** HackerNews Algolia API
**Update:** Weekly aggregation
**Keyword:** bitcoin`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['hackernews', 'bitcoin', 'social', 'developer', 'weekly', 'interest'],
    unit: 'stories/week',
    coverage: { start: Date.now() - 52 * 7 * 86400000, end: Date.now(), frequency: 'weekly', timezone: 'UTC' },
    source: { url: 'https://hn.algolia.com/api/v1/search?query=bitcoin&tags=story&hitsPerPage=0', provider: 'HackerNews Algolia', method: 'Public REST API (no key)', metadata: { keyword: 'bitcoin', weeks: 52 } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://hn.algolia.com/api', notes: 'HackerNews data is public domain' },
    pricing: { type: 'free' },
  });
}

export function createHNOpenAIFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'HN Stories: OpenAI (Algolia)',
    description: `Weekly count of HackerNews stories mentioning OpenAI, via Algolia search.

Strong upward trend post-ChatGPT launch (Nov 2022). Tracks AI hype cycle in tech community.

**Source:** HackerNews Algolia API
**Update:** Weekly aggregation
**Keyword:** openai`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['hackernews', 'openai', 'ai', 'social', 'developer', 'weekly', 'interest'],
    unit: 'stories/week',
    coverage: { start: Date.now() - 52 * 7 * 86400000, end: Date.now(), frequency: 'weekly', timezone: 'UTC' },
    source: { url: 'https://hn.algolia.com/api/v1/search?query=openai&tags=story&hitsPerPage=0', provider: 'HackerNews Algolia', method: 'Public REST API (no key)', metadata: { keyword: 'openai', weeks: 52 } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://hn.algolia.com/api', notes: 'HackerNews data is public domain' },
    pricing: { type: 'free' },
  });
}

export function createHNRustFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'HN Stories: Rust Language (Algolia)',
    description: `Weekly count of HackerNews stories mentioning the Rust programming language.

Tracks the steady rise of Rust adoption in systems programming and web dev.

**Source:** HackerNews Algolia API
**Update:** Weekly aggregation
**Keyword:** rust`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['hackernews', 'rust', 'programming', 'social', 'developer', 'weekly'],
    unit: 'stories/week',
    coverage: { start: Date.now() - 52 * 7 * 86400000, end: Date.now(), frequency: 'weekly', timezone: 'UTC' },
    source: { url: 'https://hn.algolia.com/api/v1/search?query=rust&tags=story&hitsPerPage=0', provider: 'HackerNews Algolia', method: 'Public REST API (no key)', metadata: { keyword: 'rust', weeks: 52 } },
    license: { type: 'cc0', redistributionAllowed: true, url: 'https://hn.algolia.com/api', notes: 'HackerNews data is public domain' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// IMF DataMapper Feeds
// =============================================================================

export function createIMFUSGDPFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Real GDP Growth (IMF)',
    description: `US real GDP growth rate (%) from IMF DataMapper.

Annual real GDP growth for the United States.
World's largest economy; key driver of global demand and dollar strength.

**Source:** IMF World Economic Outlook Database
**Indicator:** NGDP_RPCH
**Update:** Annual (April and October WEO updates)`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['imf', 'gdp', 'growth', 'usa', 'macro', 'annual', 'economy'],
    unit: 'percent',
    coverage: { start: new Date('1980-01-01').getTime(), end: Date.now(), frequency: 'irregular', timezone: 'UTC' },
    source: { url: 'https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/USA', provider: 'IMF DataMapper', method: 'Public REST API (no key)', metadata: { indicator: 'NGDP_RPCH', countryCode: 'USA' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.imf.org/en/Publications/WEO', notes: 'IMF data is publicly available' },
    pricing: { type: 'free' },
  });
}

export function createIMFChinaGDPFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'China Real GDP Growth (IMF)',
    description: `China real GDP growth rate (%) from IMF DataMapper.

Annual growth for the world's second-largest economy.
Slowing from double-digit rates to ~5% as China transitions to consumption-led growth.

**Source:** IMF World Economic Outlook Database
**Indicator:** NGDP_RPCH
**Update:** Annual`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['imf', 'gdp', 'growth', 'china', 'macro', 'annual', 'emerging-markets'],
    unit: 'percent',
    coverage: { start: new Date('1980-01-01').getTime(), end: Date.now(), frequency: 'irregular', timezone: 'UTC' },
    source: { url: 'https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/CHN', provider: 'IMF DataMapper', method: 'Public REST API (no key)', metadata: { indicator: 'NGDP_RPCH', countryCode: 'CHN' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.imf.org/en/Publications/WEO', notes: 'IMF data is publicly available' },
    pricing: { type: 'free' },
  });
}

export function createIMFWorldInflationFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'World Inflation Rate (IMF)',
    description: `Global consumer price inflation rate (%) from IMF DataMapper.

World aggregate inflation. Spiked sharply in 2021-2022 post-COVID supply chain disruptions.

**Source:** IMF World Economic Outlook Database
**Indicator:** PCPIPCH
**Update:** Annual`,
    category: 'macro',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['imf', 'inflation', 'cpi', 'global', 'macro', 'annual'],
    unit: 'percent',
    coverage: { start: new Date('1980-01-01').getTime(), end: Date.now(), frequency: 'irregular', timezone: 'UTC' },
    source: { url: 'https://www.imf.org/external/datamapper/api/v1/PCPIPCH/WORLD', provider: 'IMF DataMapper', method: 'Public REST API (no key)', metadata: { indicator: 'PCPIPCH', countryCode: 'WORLD' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://www.imf.org/en/Publications/WEO', notes: 'IMF data is publicly available' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Crates.io Downloads Feeds
// =============================================================================

export function createCratesTokioFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Crates.io Downloads: Tokio',
    description: `Daily download counts for the Tokio Rust async runtime from crates.io.

The de facto standard async runtime for Rust. Very high download volume as
a dependency of Axum, Tonic, and most Rust web services.

**Source:** crates.io API
**Update:** Daily (~90 days rolling window)`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['crates', 'rust', 'tokio', 'async', 'downloads', 'daily', 'developer'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 90 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://crates.io/api/v1/crates/tokio/downloads', provider: 'crates.io', method: 'Public REST API (no key, User-Agent required)', metadata: { crateName: 'tokio' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://crates.io/data-access', notes: 'Crates.io public download stats' },
    pricing: { type: 'free' },
  });
}

export function createCratesSerDeFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Crates.io Downloads: Serde',
    description: `Daily download counts for the Serde Rust serialization framework from crates.io.

The most downloaded Rust crate. Almost every Rust project that handles JSON or data
structures depends on serde. Excellent proxy for overall Rust ecosystem health.

**Source:** crates.io API
**Update:** Daily (~90 days rolling window)`,
    category: 'social',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['crates', 'rust', 'serde', 'serialization', 'downloads', 'daily', 'developer'],
    unit: 'downloads/day',
    coverage: { start: Date.now() - 90 * 86400000, end: Date.now(), frequency: 'daily', timezone: 'UTC' },
    source: { url: 'https://crates.io/api/v1/crates/serde/downloads', provider: 'crates.io', method: 'Public REST API (no key, User-Agent required)', metadata: { crateName: 'serde' } },
    license: { type: 'public_domain', redistributionAllowed: true, url: 'https://crates.io/data-access', notes: 'Crates.io public download stats' },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Yahoo Finance Feeds
// =============================================================================

export function createSilverFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Silver Futures (Yahoo Finance)',
    description: `Daily Silver Futures (SI=F) price data from Yahoo Finance.

COMEX silver futures, widely used as an industrial metal and precious metal benchmark.
Correlates with gold, industrial demand, and inflation expectations.

**Source:** Yahoo Finance
**Update:** Daily (market days)
**History:** From 2000 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['silver', 'commodities', 'futures', 'precious-metals', 'si', 'price', 'daily'],
    unit: 'USD',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/SI=F?interval=1d&range=1y',
      provider: 'Yahoo Finance',
      method: 'Public chart API',
      metadata: { symbol: 'SI=F', days: 365 },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',
      notes: 'Public market data from Yahoo Finance',
    },
    pricing: { type: 'free' },
  });
}

export function createWTIOilYahooFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'WTI Crude Oil Futures (Yahoo Finance)',
    description: `Daily WTI Crude Oil Futures (CL=F) price data from Yahoo Finance.

NYMEX WTI crude oil futures, the primary US oil benchmark.
Drives energy costs, inflation, and geopolitical risk assessment.

**Source:** Yahoo Finance
**Update:** Daily (market days)
**History:** From 2000 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['oil', 'wti', 'crude', 'commodities', 'futures', 'energy', 'cl', 'price', 'daily'],
    unit: 'USD',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1d&range=1y',
      provider: 'Yahoo Finance',
      method: 'Public chart API',
      metadata: { symbol: 'CL=F', days: 365 },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',
      notes: 'Public market data from Yahoo Finance',
    },
    pricing: { type: 'free' },
  });
}

export function createSP500YahooFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'S&P 500 Index (Yahoo Finance)',
    description: `Daily S&P 500 Index (^GSPC) from Yahoo Finance.

The broad US equity benchmark tracking 500 large-cap stocks.
Widely used as a proxy for overall market risk appetite.

**Source:** Yahoo Finance
**Update:** Daily (market days)
**History:** From 1950 to present`,
    category: 'equities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['sp500', 'equities', 'stock-market', 'index', 'us', 'yahoo', 'daily'],
    unit: 'index',
    coverage: {
      start: new Date('1950-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1y',
      provider: 'Yahoo Finance',
      method: 'Public chart API',
      metadata: { symbol: '^GSPC', days: 365 },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',
      notes: 'Public market data from Yahoo Finance',
    },
    pricing: { type: 'free' },
  });
}

export function createVIXFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'CBOE VIX Volatility Index (Yahoo Finance)',
    description: `Daily CBOE Volatility Index (^VIX) from Yahoo Finance.

The "fear gauge" of the stock market. Measures implied volatility of S&P 500 options.
Values above 30 indicate high fear; below 20 indicates complacency.

**Source:** Yahoo Finance
**Update:** Daily (market days)
**History:** From 2000 to present`,
    category: 'equities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['vix', 'volatility', 'fear', 'options', 'sp500', 'cboe', 'equities', 'daily'],
    unit: 'index',
    coverage: {
      start: new Date('2000-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?interval=1d&range=1y',
      provider: 'Yahoo Finance',
      method: 'Public chart API',
      metadata: { symbol: '^VIX', days: 365 },
    },
    license: {
      type: 'api_tos',
      redistributionAllowed: true,
      url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',
      notes: 'Public market data from Yahoo Finance',
    },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// EIA Energy Generation Feeds
// =============================================================================

export function createEIASolarFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Solar Electricity Generation (EIA)',
    description: `Monthly US solar electricity generation from the U.S. Energy Information Administration.

Tracks the dramatic growth of utility-scale solar power in the United States.
Data back to 2001 showing the exponential rise of solar capacity.

**Source:** EIA Electric Power Operational Data
**Fuel Type:** SUN (Solar)
**Update:** Monthly
**History:** From 2001 to present`,
    category: 'energy',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['eia', 'solar', 'energy', 'electricity', 'generation', 'renewable', 'monthly'],
    unit: 'thousand MWh',
    coverage: {
      start: new Date('2001-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.eia.gov/v2/electricity/electric-power-operational-data/data/',
      provider: 'EIA',
      method: 'EIA Open Data API (key required)',
      metadata: { fuelType: 'SUN' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.eia.gov/about/copyrights_reuse.php',
      notes: 'US Government public domain data',
    },
    pricing: { type: 'free' },
  });
}

export function createEIAWindFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Wind Electricity Generation (EIA)',
    description: `Monthly US wind electricity generation from the U.S. Energy Information Administration.

Tracks the rapid expansion of wind power capacity in the United States.
Key indicator for renewable energy transition and grid reliability.

**Source:** EIA Electric Power Operational Data
**Fuel Type:** WND (Wind)
**Update:** Monthly
**History:** From 2001 to present`,
    category: 'energy',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['eia', 'wind', 'energy', 'electricity', 'generation', 'renewable', 'monthly'],
    unit: 'thousand MWh',
    coverage: {
      start: new Date('2001-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.eia.gov/v2/electricity/electric-power-operational-data/data/',
      provider: 'EIA',
      method: 'EIA Open Data API (key required)',
      metadata: { fuelType: 'WND' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.eia.gov/about/copyrights_reuse.php',
      notes: 'US Government public domain data',
    },
    pricing: { type: 'free' },
  });
}

export function createEIACoalFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Coal Electricity Generation (EIA)',
    description: `Monthly US coal electricity generation from the U.S. Energy Information Administration.

Tracks the long-term decline of coal power in the United States as natural gas
and renewables displace it. Critical indicator for energy transition policy.

**Source:** EIA Electric Power Operational Data
**Fuel Type:** COW (Coal)
**Update:** Monthly
**History:** From 2001 to present`,
    category: 'energy',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['eia', 'coal', 'energy', 'electricity', 'generation', 'fossil-fuel', 'monthly'],
    unit: 'thousand MWh',
    coverage: {
      start: new Date('2001-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.eia.gov/v2/electricity/electric-power-operational-data/data/',
      provider: 'EIA',
      method: 'EIA Open Data API (key required)',
      metadata: { fuelType: 'COW' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.eia.gov/about/copyrights_reuse.php',
      notes: 'US Government public domain data',
    },
    pricing: { type: 'free' },
  });
}

export function createEIANaturalGasFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Natural Gas Electricity Generation (EIA)',
    description: `Monthly US natural gas electricity generation from the U.S. Energy Information Administration.

Natural gas is now the dominant US electricity fuel source, having surpassed coal.
Key driver of Henry Hub prices and utility company performance.

**Source:** EIA Electric Power Operational Data
**Fuel Type:** NG (Natural Gas)
**Update:** Monthly
**History:** From 2001 to present`,
    category: 'energy',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['eia', 'natural-gas', 'energy', 'electricity', 'generation', 'fossil-fuel', 'monthly'],
    unit: 'thousand MWh',
    coverage: {
      start: new Date('2001-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.eia.gov/v2/electricity/electric-power-operational-data/data/',
      provider: 'EIA',
      method: 'EIA Open Data API (key required)',
      metadata: { fuelType: 'NG' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.eia.gov/about/copyrights_reuse.php',
      notes: 'US Government public domain data',
    },
    pricing: { type: 'free' },
  });
}

export function createEIANuclearFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'US Nuclear Electricity Generation (EIA)',
    description: `Monthly US nuclear electricity generation from the U.S. Energy Information Administration.

Nuclear power provides ~20% of US electricity with zero carbon emissions.
Stable baseload generation increasingly relevant to clean energy discussions.

**Source:** EIA Electric Power Operational Data
**Fuel Type:** NUC (Nuclear)
**Update:** Monthly
**History:** From 2001 to present`,
    category: 'energy',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['eia', 'nuclear', 'energy', 'electricity', 'generation', 'baseload', 'monthly'],
    unit: 'thousand MWh',
    coverage: {
      start: new Date('2001-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://api.eia.gov/v2/electricity/electric-power-operational-data/data/',
      provider: 'EIA',
      method: 'EIA Open Data API (key required)',
      metadata: { fuelType: 'NUC' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://www.eia.gov/about/copyrights_reuse.php',
      notes: 'US Government public domain data',
    },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Methane (NOAA GML) Feed
// =============================================================================

export function createMaunaLoaCH4Feed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Global Atmospheric Methane CH4 (NOAA GML)',
    description: `Monthly global average atmospheric methane (CH4) concentration from NOAA GML.

Methane is a potent greenhouse gas (~80x CO2 warming potential over 20 years).
Currently ~1920 ppb, rising ~10 ppb/year. Key climate change indicator.

**Source:** NOAA Global Monitoring Laboratory
**Update:** Monthly
**History:** From 1983 to present`,
    category: 'environment',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['noaa', 'methane', 'ch4', 'greenhouse-gas', 'climate', 'atmosphere', 'monthly'],
    unit: 'ppb',
    coverage: {
      start: new Date('1983-01-01').getTime(),
      end: Date.now(),
      frequency: 'monthly',
      timezone: 'UTC',
    },
    source: {
      url: 'https://gml.noaa.gov/webdata/ccgg/trends/ch4/ch4_mm_gl.txt',
      provider: 'NOAA GML CH4',
      method: 'Public data file (no key required)',
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://gml.noaa.gov/ccgg/trends/ch4/',
      notes: 'US Government public domain data from NOAA',
    },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// NYC MTA Ridership Feeds
// =============================================================================

export function createMTASubwayFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NYC Subway Daily Ridership (MTA)',
    description: `Daily NYC subway ridership estimates from the Metropolitan Transportation Authority.

Tracks the COVID-19 impact and recovery of NYC subway ridership from 2020 onward.
Pre-pandemic: ~3.5M daily riders. COVID nadir: ~300K. Current: ~2.5M+.

**Source:** MTA Daily Ridership Data via data.ny.gov Socrata API
**Update:** Daily
**History:** From 2020-03-01 to present`,
    category: 'mobility',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['mta', 'subway', 'nyc', 'ridership', 'transit', 'mobility', 'daily', 'covid'],
    unit: 'riders',
    coverage: {
      start: new Date('2020-03-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://data.ny.gov/resource/vxuj-8kew.json',
      provider: 'NYC MTA',
      method: 'Socrata REST API (no key required)',
      metadata: { series: 'subway' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://data.ny.gov/Transportation/MTA-Daily-Ridership-Data-Beginning-2020/vxuj-8kew',
      notes: 'NY State open data, public domain',
    },
    pricing: { type: 'free' },
  });
}

export function createMTABusFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'NYC Bus Daily Ridership (MTA)',
    description: `Daily NYC bus ridership estimates from the Metropolitan Transportation Authority.

Bus ridership recovery has lagged subway recovery. Key indicator for
urban mobility patterns and surface transit demand.

**Source:** MTA Daily Ridership Data via data.ny.gov Socrata API
**Update:** Daily
**History:** From 2020-03-01 to present`,
    category: 'mobility',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['mta', 'bus', 'nyc', 'ridership', 'transit', 'mobility', 'daily', 'covid'],
    unit: 'riders',
    coverage: {
      start: new Date('2020-03-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'America/New_York',
    },
    source: {
      url: 'https://data.ny.gov/resource/vxuj-8kew.json',
      provider: 'NYC MTA',
      method: 'Socrata REST API (no key required)',
      metadata: { series: 'bus' },
    },
    license: {
      type: 'public_domain',
      redistributionAllowed: true,
      url: 'https://data.ny.gov/Transportation/MTA-Daily-Ridership-Data-Beginning-2020/vxuj-8kew',
      notes: 'NY State open data, public domain',
    },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// Kp Geomagnetic Index Feed
// =============================================================================

export function createKpIndexFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Kp Geomagnetic Index (GFZ Potsdam)',
    description: `Daily maximum Kp geomagnetic index from GFZ Potsdam.

The Kp index measures global geomagnetic disturbances on a 0-9 scale.
Values of 5+ indicate geomagnetic storms that can disrupt satellites,
radio communications, and power grids.

**Source:** GFZ German Research Centre for Geosciences
**Update:** Daily (3-hourly source, aggregated to daily max)
**History:** From 1932 to present`,
    category: 'environment',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['kp', 'geomagnetic', 'space-weather', 'solar', 'gfz', 'environment', 'daily'],
    unit: 'Kp',
    coverage: {
      start: new Date('1932-01-01').getTime(),
      end: Date.now(),
      frequency: 'daily',
      timezone: 'UTC',
    },
    source: {
      url: 'https://kp.gfz-potsdam.de/app/json/',
      provider: 'Kp GFZ Potsdam',
      method: 'Public JSON API (no key required)',
      metadata: { years: 5 },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://kp.gfz-potsdam.de/',
      notes: 'GFZ Potsdam data, CC-BY license',
    },
    pricing: { type: 'free' },
  });
}

// =============================================================================
// FAO Agricultural Commodity Price Feeds
// =============================================================================

export function createFAOWheatFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Wheat Producer Prices (FAO FAOSTAT)',
    description: `Annual global wheat producer prices (USD/tonne) from the UN Food and Agriculture Organization.

Wheat is the world's most widely grown crop. Producer price data back to 1991,
tracking long-term food price trends and commodity cycles.

**Source:** FAO FAOSTAT Producer Prices database
**Update:** Annual
**History:** From 1991 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fao', 'wheat', 'food', 'agriculture', 'prices', 'commodities', 'annual'],
    unit: 'USD/tonne',
    coverage: {
      start: new Date('1991-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://fenix.fao.org/faostat/api/v1/en/data/PP',
      provider: 'FAO FAOSTAT',
      method: 'Public REST API (no key required)',
      metadata: { commodity: 'wheat' },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://www.fao.org/contact-us/terms/en/',
      notes: 'FAO data is freely available under CC-BY',
    },
    pricing: { type: 'free' },
  });
}

export function createFAOCoffeeFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Coffee Producer Prices (FAO FAOSTAT)',
    description: `Annual global coffee (green) producer prices (USD/tonne) from FAO FAOSTAT.

Global coffee prices reflect climate shocks in Brazil and Vietnam,
currency fluctuations, and shifting demand. High volatility commodity.

**Source:** FAO FAOSTAT Producer Prices database
**Update:** Annual
**History:** From 1991 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fao', 'coffee', 'food', 'agriculture', 'prices', 'commodities', 'annual'],
    unit: 'USD/tonne',
    coverage: {
      start: new Date('1991-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://fenix.fao.org/faostat/api/v1/en/data/PP',
      provider: 'FAO FAOSTAT',
      method: 'Public REST API (no key required)',
      metadata: { commodity: 'coffee' },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://www.fao.org/contact-us/terms/en/',
      notes: 'FAO data is freely available under CC-BY',
    },
    pricing: { type: 'free' },
  });
}

export function createFAOCocaoFeed(): FeedMetadata {
  return createFeedMetadata({
    name: 'Cocoa Producer Prices (FAO FAOSTAT)',
    description: `Annual global cocoa bean producer prices (USD/tonne) from FAO FAOSTAT.

Cocoa prices reflect West African crop conditions (Ghana, Ivory Coast),
disease pressures, and chocolate demand. Surged sharply in 2023-2024.

**Source:** FAO FAOSTAT Producer Prices database
**Update:** Annual
**History:** From 1991 to present`,
    category: 'commodities',
    cid: PLACEHOLDER_CID,
    contributorAddress: BOOTSTRAP_ADDRESS,
    tags: ['fao', 'cocoa', 'food', 'agriculture', 'prices', 'commodities', 'annual'],
    unit: 'USD/tonne',
    coverage: {
      start: new Date('1991-01-01').getTime(),
      end: Date.now(),
      frequency: 'irregular',
      timezone: 'UTC',
    },
    source: {
      url: 'https://fenix.fao.org/faostat/api/v1/en/data/PP',
      provider: 'FAO FAOSTAT',
      method: 'Public REST API (no key required)',
      metadata: { commodity: 'cocoa' },
    },
    license: {
      type: 'cc_by',
      redistributionAllowed: true,
      url: 'https://www.fao.org/contact-us/terms/en/',
      notes: 'FAO data is freely available under CC-BY',
    },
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
    // Blockchain.info
    createBitcoinHashRateFeed(),
    createBitcoinTxCountFeed(),
    createBitcoinDifficultyFeed(),
    // PyPI Downloads
    createPyPITorchFeed(),
    createPyPINumpyFeed(),
    createPyPIOpenAIFeed(),
    // arXiv Paper Counts
    createArXivCSAIFeed(),
    createArXivCSLGFeed(),
    // CO2 / Mauna Loa
    createMaunaLoaCO2Feed(),
    // ECB Interest Rates
    createECBDepositRateFeed(),
    createECBEuribor3MFeed(),
    // Solar Activity
    createSolarActivityFeed(),
    // HackerNews Story Counts
    createHNBitcoinFeed(),
    createHNOpenAIFeed(),
    createHNRustFeed(),
    // IMF DataMapper
    createIMFUSGDPFeed(),
    createIMFChinaGDPFeed(),
    createIMFWorldInflationFeed(),
    // Crates.io Downloads
    createCratesTokioFeed(),
    createCratesSerDeFeed(),
    // Yahoo Finance
    createSilverFeed(),
    createWTIOilYahooFeed(),
    createVIXFeed(),
    createSP500YahooFeed(),
    // EIA Energy Generation
    createEIASolarFeed(),
    createEIAWindFeed(),
    createEIACoalFeed(),
    createEIANaturalGasFeed(),
    createEIANuclearFeed(),
    // Methane (NOAA GML)
    createMaunaLoaCH4Feed(),
    // NYC MTA Ridership
    createMTASubwayFeed(),
    createMTABusFeed(),
    // Kp Geomagnetic Index
    createKpIndexFeed(),
    // FAO Agricultural Commodities
    createFAOWheatFeed(),
    createFAOCoffeeFeed(),
    createFAOCocaoFeed(),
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
