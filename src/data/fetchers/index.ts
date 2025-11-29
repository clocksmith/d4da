/**
 * Data Fetchers
 *
 * API clients for fetching public data from various sources.
 */

export { FREDFetcher, FRED_SERIES, createDemoFREDData } from './fred';
export type { FREDSeries, FREDObservation, TimeSeriesPoint as FREDTimeSeriesPoint, FetchResult as FREDFetchResult } from './fred';

export { CoinbaseFetcher, COINBASE_PRODUCTS, createDemoCryptoData } from './coinbase';
export type { CoinbaseCandle, TimeSeriesPoint as CoinbaseTimeSeriesPoint, FetchResult as CoinbaseFetchResult } from './coinbase';
