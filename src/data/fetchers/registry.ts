import type { Result, ApiError } from '../../lib/result';
import { err, apiError, ApiErrorCode } from '../../lib/result';
import type { MTASeries } from './mta';
import type { FAO_COMMODITIES } from './fao';
import { normalizeNoaaStationId } from '../source-registry';
export interface ProviderSeries {
    points: Array<{
        eventTime: number;
        value: number;
    }>;
}
type Params = Record<string, unknown>;
type Operation = (params: Params) => Promise<Result<ProviderSeries, ApiError>>;
// The single native API dispatch. Source-specific response fields and error codes survive.
const operations: Record<string, Operation> = {
    coinbase: async (params) => {
        const { CoinbaseFetcher } = await import('./coinbase');
        const coinbaseFetcher = new CoinbaseFetcher();
        const result = await coinbaseFetcher.fetchSeries(params.productId as string, params.days as number);
        return result;
    },
    coingecko: async (params) => {
        const { CoinGeckoFetcher } = await import('./coingecko');
        const coingeckoFetcher = new CoinGeckoFetcher();
        const result = await coingeckoFetcher.fetchSeries(params.coinId as string, params.days as number);
        return result;
    },
    openmeteo: async (params) => {
        const { OpenMeteoFetcher } = await import('./openmeteo');
        const openmeteoFetcher = new OpenMeteoFetcher();
        const result = await openmeteoFetcher.fetchSeries(params.location as {
            lat: number;
            lon: number;
            name: string;
        }, params.days as number);
        return result;
    },
    wikipedia: async (params) => {
        const { WikipediaFetcher } = await import('./wikipedia');
        const wikipediaFetcher = new WikipediaFetcher();
        const result = await wikipediaFetcher.fetchSeries(params.article as string, params.days as number, 'en.wikipedia.org', params.agent === 'user' ? 'user' : 'all-agents');
        return result;
    },
    github: async (params) => {
        const { GitHubFetcher } = await import('./github');
        const githubFetcher = new GitHubFetcher(params.token as string | undefined);
        const result = await githubFetcher.fetchSeries(params.repoPath as string);
        return result;
    },
    manifold: async (params) => {
        const { ManifoldFetcher } = await import('./manifold');
        const fetcher = new ManifoldFetcher();
        const topicSlug = (params.topicSlug as string) ?? 'us-politics';
        const marketsResult = await fetcher.fetchMarketsByTopic(topicSlug, { limit: 10 });
        if (!marketsResult.ok || marketsResult.value.length === 0)
            throw new Error(marketsResult.ok ? 'No markets found' : marketsResult.error.message);
        const topMarket = marketsResult.value.sort((a, b) => (b.volume || 0) - (a.volume || 0))[0]!;
        const seriesResult = await fetcher.fetchSeries(topMarket.id);
        return seriesResult;
    },
    fred: async (params) => {
        const { FREDFetcher } = await import('./fred');
        const apiKey = params.apiKey as string;
        if (!apiKey) {
            return err(apiError(ApiErrorCode.UNAUTHORIZED, 'FRED API key required', { retryable: false }));
        }
        const fredFetcher = new FREDFetcher(apiKey);
        const result = await fredFetcher.fetchSeries(params.seriesId as string);
        return result;
    },
    cdc: async (params) => {
        const { CDCFetcher } = await import('./cdc');
        const cdcFetcher = new CDCFetcher();
        const result = await cdcFetcher.fetchSeries(params.datasetType as 'ili' | 'covid' | 'mortality', {
            region: params.region as string,
            state: params.state as string,
            count: params.count as number,
            jurisdiction: params.jurisdiction as string | undefined,
        });
        return result;
    },
    usgs: async (params) => {
        const { USGSFetcher } = await import('./usgs');
        const usgsFetcher = new USGSFetcher();
        const result = await usgsFetcher.fetchSeries(params.queryType as 'global' | 'daily_count' | 'regional', {
            minMagnitude: params.minMagnitude as number,
            days: params.days as number,
            latitude: params.latitude as number,
            longitude: params.longitude as number,
        });
        return result;
    },
    epa: async (params) => {
        const { EPAFetcher } = await import('./epa');
        const epaFetcher = new EPAFetcher(params.apiKey as string | undefined);
        const result = await epaFetcher.fetchSeries(params.queryType as 'current' | 'historical' | 'forecast', {
            zipCode: params.zipCode as string,
            latitude: params.latitude as number,
            longitude: params.longitude as number,
        });
        return result;
    },
    bls: async (params) => {
        const { BLSFetcher } = await import('./bls');
        const blsFetcher = new BLSFetcher(params.apiKey as string | undefined);
        const result = await blsFetcher.fetchSeries(params.seriesId as string, params.startYear as number, params.endYear as number);
        return result;
    },
    noaa: async (params) => {
        const { NOAAFetcher } = await import('./noaa');
        const noaaFetcher = new NOAAFetcher(params.apiKey as string | undefined);
        const result = await noaaFetcher.fetchSeries(params.queryType as 'hdd' | 'cdd' | 'temperature' | 'precipitation' | 'normals', {
            stationId: params.stationId as string,
            startDate: params.startDate as string,
            endDate: params.endDate as string,
        });
        return result;
    },
    worldbank: async (params) => {
        const { WorldBankFetcher } = await import('./worldbank');
        const worldbankFetcher = new WorldBankFetcher();
        const result = await worldbankFetcher.fetchSeries(params.indicatorType as 'gdp' | 'gdp_per_capita' | 'gdp_growth' | 'inflation' | 'population' | 'trade_balance', {
            countryCode: params.countryCode as string,
            startYear: params.startYear as number,
            endYear: params.endYear as number,
        });
        return result;
    },
    frankfurter: async (params) => {
        const { FrankfurterFetcher } = await import('./frankfurter');
        const frankfurterFetcher = new FrankfurterFetcher();
        const result = await frankfurterFetcher.fetchSeries(params.currency as string, params.days as number);
        return result;
    },
    feargreed: async (params) => {
        const { FearGreedFetcher } = await import('./feargreed');
        const fearGreedFetcher = new FearGreedFetcher();
        const result = await fearGreedFetcher.fetchSeries(params.days as number);
        return result;
    },
    defillama: async (params) => {
        const { DefiLlamaFetcher } = await import('./defillama');
        const defiLlamaFetcher = new DefiLlamaFetcher();
        const result = await defiLlamaFetcher.fetchSeries(params.target as string | undefined);
        return result;
    },
    npm: async (params) => {
        const { NPMFetcher } = await import('./npm');
        const npmFetcher = new NPMFetcher();
        const result = await npmFetcher.fetchSeries(params.packageName as string, params.days as number);
        return result;
    },
    blockchain: async (params) => {
        const { BlockchainFetcher } = await import('./blockchain');
        const fetcher = new BlockchainFetcher();
        const result = await fetcher.fetchSeries(params.metric as string);
        return result;
    },
    pypi: async (params) => {
        const { PyPIFetcher } = await import('./pypi');
        const fetcher = new PyPIFetcher();
        const result = await fetcher.fetchSeries(params.packageName as string);
        return result;
    },
    arxiv: async (params) => {
        const { ArXivFetcher } = await import('./arxiv');
        const fetcher = new ArXivFetcher();
        const result = await fetcher.fetchMonthlyCounts(params.category as string);
        return result;
    },
    co2: async (params) => {
        const { CO2Fetcher } = await import('./co2');
        const fetcher = new CO2Fetcher();
        const result = await fetcher.fetchSeries(params.days as number);
        return result;
    },
    ecb_sdw: async (params) => {
        const { ECBFetcher } = await import('./ecb');
        const fetcher = new ECBFetcher();
        const result = await fetcher.fetchSeries(params.seriesKey as string);
        return result;
    },
    solar: async (params) => {
        const { SolarFetcher } = await import('./solar');
        const fetcher = new SolarFetcher();
        const result = await fetcher.fetchSeries();
        return result;
    },
    hackernews: async (params) => {
        const { HackerNewsFetcher } = await import('./hackernews');
        const fetcher = new HackerNewsFetcher();
        const result = await fetcher.fetchWeeklyCounts(params.keyword as string, params.weeks as number);
        return result;
    },
    imf: async (params) => {
        const { IMFFetcher } = await import('./imf');
        const fetcher = new IMFFetcher();
        const result = await fetcher.fetchSeries(params.indicator as string, params.countryCode as string);
        return result;
    },
    crates: async (params) => {
        const { CratesFetcher } = await import('./crates');
        const fetcher = new CratesFetcher();
        const result = await fetcher.fetchSeries(params.crateName as string);
        return result;
    },
    yahoo: async (params) => {
        const { YahooFinanceFetcher } = await import('./yahoo');
        const fetcher = new YahooFinanceFetcher();
        const result = await fetcher.fetchSeries(params.symbol as string, params.days as number);
        return result;
    },
    eia: async (params) => {
        const apiKey = (params.apiKey as string | undefined);
        if (!apiKey)
            throw new Error('No EIA API key');
        const { EIAFetcher } = await import('./eia');
        const fetcher = new EIAFetcher();
        const result = await fetcher.fetchSeries(params.fuelType as string, apiKey);
        return result;
    },
    methane: async (params) => {
        const { MethaneFetcher } = await import('./methane');
        const fetcher = new MethaneFetcher();
        const result = await fetcher.fetchSeries(params.months as number);
        return result;
    },
    mta: async (params) => {
        const { MTAFetcher } = await import('./mta');
        const fetcher = new MTAFetcher();
        const result = await fetcher.fetchSeries(params.series as MTASeries);
        return result;
    },
    kpindex: async (params) => {
        const { KpIndexFetcher } = await import('./kpindex');
        const fetcher = new KpIndexFetcher();
        const result = await fetcher.fetchSeries(params.years as number);
        return result;
    },
    fao: async (params) => {
        const { FAOFetcher } = await import('./fao');
        const fetcher = new FAOFetcher();
        const result = await fetcher.fetchSeries(params.commodity as keyof typeof FAO_COMMODITIES);
        return result;
    },
    polymarket: async (params) => {
        const { PolymarketFetcher } = await import('./polymarket');
        return new PolymarketFetcher().fetchSeries(params.marketSlug as string, (params.outcome as string) ?? 'Yes');
    },
};
export async function fetchProviderSeries(provider: string, params: Params): Promise<Result<ProviderSeries, ApiError>> {
    const operation = Object.hasOwn(operations, provider) ? operations[provider] : undefined;
    if (!operation)
        return err(apiError(ApiErrorCode.UNKNOWN, 'Unsupported provider: ' + provider, { retryable: false }));
    return operation(params);
}
/** Catalog callers may request a market list; the explorer explicitly requests one series. */
export async function fetchProviderData(provider: string, params: Params): Promise<Result<unknown, ApiError>> {
    if (provider === 'manifold') {
        const { ManifoldFetcher } = await import('./manifold');
        const fetcher = new ManifoldFetcher();
        return params.marketId ? fetcher.fetchSeries(params.marketId as string)
            : fetcher.fetchMarketsByTopic((params.topicSlug as string) ?? 'us-politics', { limit: 100 });
    }
    if (provider === 'polymarket' && !params.marketSlug) {
        const { PolymarketFetcher } = await import('./polymarket');
        return new PolymarketFetcher().fetchMarketsByCategory((params.category as string) ?? 'Politics', { limit: 100, activeOnly: true });
    }
    return fetchProviderSeries(provider, params);
}
type ExplorerSeries = {
    points: Array<{
        timestamp: number;
        value: number;
    }>;
    source: 'api' | 'demo';
    note?: string;
};
const demos: Record<string, (id: string, params: Params) => Promise<ExplorerSeries>> = {
    coinbase: async (id, params) => {
        const { createDemoCryptoData } = await import('./coinbase');
        const points = createDemoCryptoData(params.productId as string, params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    manifold: async (id, params) => {
        const { createDemoManifoldData } = await import('./manifold');
        const points = createDemoManifoldData(id, 180, 0.5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value * 100 }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    polymarket: async (id, params) => {
        const { createDemoPolymarketData } = await import('./polymarket');
        const points = createDemoPolymarketData(id, 180, 0.5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value * 100 }));
        const note = '☡ Demo mode (browser CORS blocks Polymarket API)';
        return { points, source: 'demo', note };
    },
    fred: async (id, params) => {
        const { createDemoFREDData } = await import('./fred');
        const seriesId = params.seriesId as string;
        const points = createDemoFREDData(seriesId, 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (rate limits / browser restrictions)';
        return { points, source: 'demo', note };
    },
    cdc: async (id, params) => {
        const { createDemoCDCData } = await import('./cdc');
        const datasetType = (params.datasetType as 'ili' | 'covid' | 'mortality') ?? 'ili';
        const points = createDemoCDCData(datasetType, datasetType === 'covid' ? 365 : 104).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    usgs: async (id, params) => {
        const { createDemoUSGSData } = await import('./usgs');
        const queryType = (params.queryType as 'global' | 'daily_count') ?? 'global';
        const points = createDemoUSGSData(queryType, 180).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    epa: async (id, params) => {
        const { createDemoEPAData } = await import('./epa');
        const queryType = (params.queryType as 'current' | 'historical') ?? 'current';
        const points = createDemoEPAData(queryType, 30).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (AirNow key / browser restrictions)';
        return { points, source: 'demo', note };
    },
    bls: async (id, params) => {
        const { createDemoBLSData } = await import('./bls');
        const points = createDemoBLSData(params.seriesId as string, 120).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (rate limits / browser restrictions)';
        return { points, source: 'demo', note };
    },
    noaa: async (id, params) => {
        const { createDemoNOAAData } = await import('./noaa');
        const queryType = (params.queryType as 'hdd' | 'cdd' | 'temperature') ?? 'temperature';
        const points = createDemoNOAAData(queryType, 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (NOAA token / browser restrictions)';
        return { points, source: 'demo', note };
    },
    worldbank: async (id, params) => {
        const { createDemoWorldBankData } = await import('./worldbank');
        const indicatorType = (params.indicatorType as 'gdp' | 'gdp_growth' | 'inflation' | 'population') ?? 'gdp';
        const points = createDemoWorldBankData(indicatorType, 30).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    frankfurter: async (id, params) => {
        const { createDemoFrankfurterData } = await import('./frankfurter');
        const points = createDemoFrankfurterData(params.currency as string, params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    feargreed: async (id, params) => {
        const { createDemoFearGreedData } = await import('./feargreed');
        const points = createDemoFearGreedData(params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    defillama: async (id, params) => {
        const { createDemoDefiLlamaData } = await import('./defillama');
        const points = createDemoDefiLlamaData(params.target as string ?? 'global', 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    npm: async (id, params) => {
        const { createDemoNPMData } = await import('./npm');
        const points = createDemoNPMData(params.packageName as string, params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    blockchain: async (id, params) => {
        const { createDemoBlockchainData } = await import('./blockchain');
        const points = createDemoBlockchainData(params.metric as string ?? 'hash-rate').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    pypi: async (id, params) => {
        const { createDemoPyPIData } = await import('./pypi');
        const points = createDemoPyPIData(params.packageName as string ?? 'numpy').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    arxiv: async (id, params) => {
        const { createDemoArXivData } = await import('./arxiv');
        const points = createDemoArXivData(params.category as string ?? 'cs.AI').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (arXiv requires many requests; use seed data for best results)';
        return { points, source: 'demo', note };
    },
    co2: async (id, params) => {
        const { createDemoCO2Data } = await import('./co2');
        const points = createDemoCO2Data(params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    ecb_sdw: async (id, params) => {
        const { createDemoECBData } = await import('./ecb');
        const points = createDemoECBData(params.seriesKey as string ?? 'deposit_rate').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    solar: async (id, params) => {
        const { createDemoSolarData } = await import('./solar');
        const points = createDemoSolarData().map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    hackernews: async (id, params) => {
        const { createDemoHackerNewsData } = await import('./hackernews');
        const points = createDemoHackerNewsData(params.keyword as string ?? 'bitcoin', params.weeks as number ?? 52).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    imf: async (id, params) => {
        const { createDemoIMFData } = await import('./imf');
        const points = createDemoIMFData(params.indicator as string ?? 'NGDP_RPCH', params.countryCode as string ?? 'USA').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    crates: async (id, params) => {
        const { createDemoCratesData } = await import('./crates');
        const points = createDemoCratesData(params.crateName as string ?? 'tokio').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    yahoo: async (id, params) => {
        const { createDemoYahooData } = await import('./yahoo');
        const points = createDemoYahooData(params.symbol as string ?? 'GC=F', params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    eia: async (id, params) => {
        const { createDemoEIAData } = await import('./eia');
        const points = createDemoEIAData(params.fuelType as string ?? 'SUN').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (EIA key required for real data)';
        return { points, source: 'demo', note };
    },
    methane: async (id, params) => {
        const { createDemoCH4Data } = await import('./methane');
        const points = createDemoCH4Data(params.months as number ?? 120).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    mta: async (id, params) => {
        const { createDemoMTAData } = await import('./mta');
        const points = createDemoMTAData(params.series as MTASeries ?? 'subway').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    kpindex: async (id, params) => {
        const { createDemoKpData } = await import('./kpindex');
        const points = createDemoKpData(params.years as number ?? 5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
    fao: async (id, params) => {
        const { createDemoFAOData } = await import('./fao');
        const points = createDemoFAOData(params.commodity as string ?? 'wheat').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
        const note = '☡ Demo fallback (browser/network restrictions)';
        return { points, source: 'demo', note };
    },
};
/** Demo policy belongs to the explorer. Demo results never enter catalog/room acceptance. */
export async function fetchExplorerSeries(query: {
    id: string;
    provider: string;
    params: Params;
}, apiKey?: string): Promise<ExplorerSeries> {
    const params: Params = { ...query.params, ...(apiKey ? { apiKey } : {}) };
    if (query.provider === 'noaa')
        params.stationId = normalizeNoaaStationId(params.stationId);
    const demo = Object.hasOwn(demos, query.provider) ? demos[query.provider] : undefined;
    try {
        if (query.provider === 'polymarket')
            throw new Error('Browser provider policy requires demo mode');
        const result = await fetchProviderSeries(query.provider, params);
        if (!result.ok)
            throw new Error(result.error.message);
        return { points: result.value.points.map(p => ({ timestamp: Number(p.eventTime), value: p.value * (query.provider === 'manifold' ? 100 : 1) })), source: 'api' };
    }
    catch (error) {
        if (!demo)
            throw error;
        console.warn('[' + query.provider + '] API unavailable, using labeled demo:', error);
        return demo(query.id, params);
    }
}
