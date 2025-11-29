/**
 * Data Fetchers
 *
 * API clients for fetching public data from various sources.
 * All fetchers use Result<T, ApiError> for explicit error handling.
 */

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

// Re-export Result types and retry utilities for consumers
export type { Result, ApiError, Ok, Err, RetryOptions } from '../../lib/result';
export { ok, err, isOk, isErr, unwrap, unwrapOr, apiError, ApiErrorCode, retry, retryAsync } from '../../lib/result';
