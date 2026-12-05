export interface LicenseInfo {
  type: 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'public_domain' | 'unknown';
  shareable: boolean;
  url?: string;
}

export type DataSourceDef = {
  id: string;
  label: string;
  provider: string;
  params: Record<string, unknown>;
  category?: string;
  tags?: string[];
  unit?: string;
  supported: boolean;
  license?: LicenseInfo;
  sourceUrl?: string;
  limitations?: string[];
};

export interface SourceDescription {
    name?: string;
    category?: string;
    tags?: string[];
    unit?: string;
    source: { provider?: string; url?: string; metadata?: Record<string, unknown> };
    license?: { type: string; redistributionAllowed: boolean; url?: string };
}

/** Conflicting catalog/provider assertions never become a publication grant. */
export function sourceLicense(source: Pick<DataSourceDef, 'license'>): LicenseInfo {
    return source.license ?? { type: 'unknown', shareable: false };
}
export const PROVIDER_LICENSES: Record<string, LicenseInfo> = {
    coinbase: { type: 'api_tos', shareable: true, url: 'https://www.coinbase.com/legal/user_agreement' },
    coingecko: { type: 'api_tos', shareable: true, url: 'https://www.coingecko.com/en/terms' },
    openmeteo: { type: 'cc_by', shareable: true, url: 'https://open-meteo.com/en/terms' },
    wikipedia: { type: 'cc0', shareable: true, url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    github: { type: 'api_tos', shareable: true, url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service' },
    manifold: { type: 'cc0', shareable: true, url: 'https://docs.manifold.markets/api' },
    polymarket: { type: 'api_tos', shareable: true, url: 'https://docs.polymarket.com/' },
    fred: { type: 'api_tos', shareable: false, url: 'https://fred.stlouisfed.org/legal/terms/' },
    cdc: { type: 'public_domain', shareable: true, url: 'https://www.cdc.gov/other/agencymaterials.html' },
    usgs: { type: 'public_domain', shareable: true, url: 'https://earthquake.usgs.gov/data/' },
    epa: { type: 'public_domain', shareable: true, url: 'https://docs.airnowapi.org/' },
    bls: { type: 'public_domain', shareable: true, url: 'https://www.bls.gov/bls/linksite.htm' },
    noaa: { type: 'public_domain', shareable: true, url: 'https://www.ncdc.noaa.gov/cdo-web/webservices/v2' },
    worldbank: { type: 'cc_by', shareable: true, url: 'https://datacatalog.worldbank.org/public-licenses' },
    frankfurter: { type: 'cc_by', shareable: true, url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' },
    feargreed: { type: 'cc_by', shareable: true, url: 'https://alternative.me/crypto/fear-and-greed-index/' },
    defillama: { type: 'cc0', shareable: true, url: 'https://defillama.com/docs/api' },
    npm: { type: 'public_domain', shareable: true, url: 'https://github.com/npm/registry/blob/main/docs/download-counts.md' },
    blockchain: { type: 'public_domain', shareable: true, url: 'https://www.blockchain.com/explorer/api' },
    pypi: { type: 'public_domain', shareable: true, url: 'https://pypistats.org/' },
    arxiv: { type: 'cc0', shareable: true, url: 'https://arxiv.org/help/license' },
    co2: { type: 'public_domain', shareable: true, url: 'https://gml.noaa.gov/ccgg/trends/' },
    ecb_sdw: { type: 'public_domain', shareable: true, url: 'https://www.ecb.europa.eu/stats/' },
    solar: { type: 'public_domain', shareable: true, url: 'https://www.swpc.noaa.gov/' },
    hackernews: { type: 'cc0', shareable: true, url: 'https://hn.algolia.com/api' },
    imf: { type: 'public_domain', shareable: true, url: 'https://www.imf.org/en/Publications/WEO' },
    crates: { type: 'public_domain', shareable: true, url: 'https://crates.io/data-access' },
    yahoo: { type: 'api_tos', shareable: true, url: 'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html' },
    eia: { type: 'public_domain', shareable: true, url: 'https://www.eia.gov/about/copyrights_reuse.php' },
    methane: { type: 'public_domain', shareable: true, url: 'https://gml.noaa.gov/ccgg/trends/ch4/' },
    mta: { type: 'public_domain', shareable: true, url: 'https://data.ny.gov/Transportation/MTA-Daily-Ridership-Data-Beginning-2020/vxuj-8kew' },
    kpindex: { type: 'cc_by', shareable: true, url: 'https://kp.gfz-potsdam.de/' },
    fao: { type: 'cc_by', shareable: true, url: 'https://www.fao.org/contact-us/terms/en/' },
};
const HOST_PROVIDERS: Record<string, string> = {
    'coinbase.com': 'coinbase', 'coingecko.com': 'coingecko', 'github.com': 'github',
    'fred.stlouisfed.org': 'fred', 'open-meteo.com': 'openmeteo', 'wikipedia.org': 'wikipedia',
    'wikimedia.org': 'wikipedia', 'manifold.markets': 'manifold', 'polymarket.com': 'polymarket',
    'cdc.gov': 'cdc', 'usgs.gov': 'usgs', 'airnowapi.org': 'epa', 'epa.gov': 'epa', 'bls.gov': 'bls',
    'ncdc.noaa.gov': 'noaa', 'worldbank.org': 'worldbank', 'frankfurter.app': 'frankfurter',
    'alternative.me': 'feargreed', 'llama.fi': 'defillama', 'npmjs.org': 'npm',
};
export function identifyProvider(source: {
    provider?: string;
    url?: string;
}): string {
    const provider = source.provider?.toLowerCase() ?? '';
    if (Object.hasOwn(PROVIDER_LICENSES, provider)) return provider;
    if (provider.includes('coinbase'))
        return 'coinbase';
    if (provider.includes('coingecko'))
        return 'coingecko';
    if (provider.includes('open-meteo') || provider.includes('openmeteo'))
        return 'openmeteo';
    if (provider.includes('noaa gml') && (provider.includes('ch4') || provider.includes('methane')))
        return 'methane';
    if (provider.includes('noaa gml') || provider.includes('mauna loa'))
        return 'co2';
    if (provider.includes('noaa swpc') || provider.includes('swpc'))
        return 'solar';
    if (provider.includes('noaa'))
        return 'noaa';
    if (provider.includes('wikipedia') || provider.includes('wikimedia'))
        return 'wikipedia';
    if (provider.includes('github'))
        return 'github';
    if (provider.includes('manifold'))
        return 'manifold';
    if (provider.includes('polymarket'))
        return 'polymarket';
    if (provider.includes('fred') || provider.includes('federal reserve economic data'))
        return 'fred';
    if (provider === 'cdc')
        return 'cdc';
    if (provider === 'usgs')
        return 'usgs';
    if (provider.includes('epa'))
        return 'epa';
    if (provider === 'bls')
        return 'bls';
    if (provider.includes('world bank'))
        return 'worldbank';
    if (provider.includes('ecb sdw') || provider === 'ecb statistical data warehouse')
        return 'ecb_sdw';
    if (provider.includes('frankfurter') || provider.includes('ecb'))
        return 'frankfurter';
    if (provider.includes('fear') && provider.includes('greed') || provider.includes('alternative.me'))
        return 'feargreed';
    if (provider.includes('defi llama') || provider.includes('defillama'))
        return 'defillama';
    if (provider === 'npm' || provider.includes('npmjs'))
        return 'npm';
    if (provider.includes('blockchain.info') || provider === 'blockchain')
        return 'blockchain';
    if (provider === 'pypi' || provider.includes('pypistats'))
        return 'pypi';
    if (provider === 'arxiv')
        return 'arxiv';
    if (provider === 'hackernews algolia' || provider.includes('hackernews') || provider.includes('hacker news algolia'))
        return 'hackernews';
    if (provider === 'imf datamapper' || provider.includes('imf'))
        return 'imf';
    if (provider === 'crates.io' || provider.includes('crates.io'))
        return 'crates';
    if (provider.includes('yahoo finance') || provider === 'yahoo')
        return 'yahoo';
    if (provider.includes('eia') || provider.includes('energy information'))
        return 'eia';
    if (provider.includes('nyc mta') || provider === 'nyc mta' || provider.includes('data.ny.gov'))
        return 'mta';
    if (provider.includes('kp') || provider.includes('gfz') || provider.includes('geomagnetic'))
        return 'kpindex';
    if (provider.includes('fao') || provider.includes('faostat'))
        return 'fao';
    if (provider === 'worldbank')
        return 'worldbank';
    if (provider.includes('airnow'))
        return 'epa';
    if (provider.includes('ncdc'))
        return 'noaa';
    let host = '';
    try {
        host = new URL(source.url ?? '').hostname;
    }
    catch { /* no URL identity */ }
    for (const [domain, id] of Object.entries(HOST_PROVIDERS))
        if (host === domain || host.endsWith('.' + domain))
            return id;
    return provider || 'unknown';
}
export function parseUrl(value: string): URL | null {
    try {
        return new URL(value);
    }
    catch {
        return null;
    }
}
export function extractWikipediaArticleFromUrl(url: string): string | null {
    const match = url.match(/\/all-agents\/([^/]+)\/(daily|monthly)\b/i);
    if (!match)
        return null;
    try {
        const decoded = decodeURIComponent(match[1] ?? '');
        return decoded.replace(/_/g, ' ');
    }
    catch {
        return (match[1] ?? '').replace(/_/g, ' ');
    }
}
export function extractCoinGeckoCoinIdFromUrl(url: string): string | null {
    const match = url.match(/\/coins\/([^/]+)\/market_chart/i);
    return match?.[1] ?? null;
}
export function extractCoinbaseProductIdFromUrl(url: string): string | null {
    const match = url.match(/\/products\/([^/]+)\/candles/i);
    return match?.[1] ?? null;
}
export function extractGitHubRepoPathFromUrl(url: string): string | null {
    const match = url.match(/\/repos\/([^/]+\/[^/]+)\/stats/i);
    return match?.[1] ?? null;
}
export function inferLocationName(feed: { name: string }): string {
    const cleaned = feed.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const cityMatch = cleaned.match(/^(.*?)(?:\s+(?:Daily|Temperature|Weather|Heating|Cooling))/i);
    return cityMatch?.[1]?.trim() || cleaned;
}
export function extractOpenMeteoLocation(url: string, fallbackName: string): {
    lat: number;
    lon: number;
    name: string;
} | null {
    const parsed = parseUrl(url);
    if (!parsed)
        return null;
    const lat = Number(parsed.searchParams.get('latitude'));
    const lon = Number(parsed.searchParams.get('longitude'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon))
        return null;
    return { lat, lon, name: fallbackName };
}
export function parseDaysFromUrl(url: string, fallback: number): number {
    const parsed = parseUrl(url);
    const days = Number(parsed?.searchParams.get('days'));
    return Number.isFinite(days) && days > 0 ? days : fallback;
}
export function normalizeNoaaStationId(stationId: unknown): string {
    const value = String(stationId ?? '').trim();
    if (!value)
        return 'GHCND:USW00094728';
    return value.startsWith('GHCND:') ? value : `GHCND:${value}`;
}
export function inferNoaaQueryType(feed: { tags?: string[] }, meta: Record<string, unknown>): 'hdd' | 'cdd' | 'temperature' {
    const raw = String(meta.queryType ?? '').toLowerCase();
    if (raw === 'hdd' || raw === 'cdd' || raw === 'temperature')
        return raw;
    const tags = new Set((feed.tags ?? []).map((tag) => tag.toLowerCase()));
    if (tags.has('hdd') || tags.has('heating'))
        return 'hdd';
    if (tags.has('cdd') || tags.has('cooling'))
        return 'cdd';
    return 'temperature';
}
export function buildDataSources(feeds: SourceDescription[]): DataSourceDef[] {
    return feeds.map((entry) => {
        const feed = { ...entry, name: entry.name ?? entry.source.provider ?? 'Unknown source' };
        const provider = identifyProvider(feed.source);
        const meta = (feed.source.metadata ?? {}) as Record<string, unknown>;
        const id = feed.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 30);
        const sourceUrl = feed.source.url ?? '';
        const inferredLocation = inferLocationName(feed);
        if (provider === 'coinbase') {
            return {
                id,
                label: feed.name,
                provider: 'coinbase',
                params: {
                    productId: meta.productId ?? extractCoinbaseProductIdFromUrl(sourceUrl) ?? 'BTC-USD',
                    days: meta.days ?? 365,
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'coingecko') {
            return {
                id,
                label: feed.name,
                provider: 'coingecko',
                params: {
                    coinId: meta.coinId ?? extractCoinGeckoCoinIdFromUrl(sourceUrl) ?? 'bitcoin',
                    days: meta.days ?? parseDaysFromUrl(sourceUrl, 365),
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'openmeteo') {
            return {
                id,
                label: feed.name,
                provider: 'openmeteo',
                params: {
                    location: meta.location ?? extractOpenMeteoLocation(sourceUrl, inferredLocation) ?? { lat: 40.7128, lon: -74.006, name: inferredLocation },
                    days: meta.days ?? parseDaysFromUrl(sourceUrl, 90),
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'methane') {
            return { id, label: feed.name, provider: 'methane', params: { months: meta.months ?? 0 }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'co2') {
            return { id, label: feed.name, provider: 'co2', params: { days: meta.days ?? 365 }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'solar') {
            return { id, label: feed.name, provider: 'solar', params: {}, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'noaa') {
            return {
                id,
                label: feed.name,
                provider: 'noaa',
                params: {
                    queryType: inferNoaaQueryType(feed, meta),
                    stationId: normalizeNoaaStationId(meta.stationId),
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
                limitations: ['Origin request requires a NOAA token'],
            };
        }
        if (provider === 'wikipedia') {
            const article = (meta.article as string | undefined) ?? extractWikipediaArticleFromUrl(sourceUrl) ?? 'Bitcoin';
            return { id, label: feed.name, provider: 'wikipedia', params: { article, days: meta.days ?? 90, agent: meta.agent ?? 'all-agents' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'github') {
            return { id, label: feed.name, provider: 'github', params: { repoPath: meta.repoPath ?? extractGitHubRepoPathFromUrl(sourceUrl) ?? 'bitcoin/bitcoin' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'manifold') {
            return {
                id,
                label: feed.name,
                provider: 'manifold',
                params: { topicSlug: meta.topicSlug, searchTerms: meta.searchTerms },
                category: feed.category,
                tags: feed.tags,
                supported: true,
                limitations: ['Origin request may be unavailable under browser network restrictions'],
            };
        }
        if (provider === 'polymarket') {
            return {
                id,
                label: feed.name,
                provider: 'polymarket',
                params: { category: meta.category, tags: meta.tags },
                category: feed.category,
                tags: feed.tags,
                supported: true,
                limitations: ['Origin request is blocked by the provider browser policy; bundled snapshot only'],
            };
        }
        if (provider === 'fred') {
            const urlMatch = feed.source.url?.match(/\/series\/([A-Z0-9]+)/);
            const seriesId = (meta.seriesId as string | undefined) ?? urlMatch?.[1] ?? 'DFF';
            return { id, label: feed.name, provider: 'fred', params: { seriesId }, category: feed.category, tags: feed.tags, supported: true, limitations: ['Origin request requires a FRED key and remains subject to provider limits'] };
        }
        if (provider === 'cdc') {
            return {
                id,
                label: feed.name,
                provider: 'cdc',
                params: {
                    datasetType: meta.datasetType ?? 'ili',
                    region: meta.region ?? 'National',
                    state: meta.state ?? 'US',
                    jurisdiction: meta.jurisdiction ?? 'United States',
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'usgs') {
            return {
                id,
                label: feed.name,
                provider: 'usgs',
                params: {
                    queryType: meta.queryType ?? 'global',
                    minMagnitude: meta.minMagnitude ?? 4.5,
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'epa') {
            return {
                id,
                label: feed.name,
                provider: 'epa',
                params: {
                    queryType: meta.queryType === 'current' ? 'historical' : (meta.queryType ?? 'historical'),
                    zipCode: meta.zipCode ?? '10001',
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
                limitations: ['Origin request requires an AirNow API key'],
            };
        }
        if (provider === 'bls') {
            return {
                id,
                label: feed.name,
                provider: 'bls',
                params: {
                    seriesId: meta.seriesId ?? 'LNS14000000',
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
                limitations: ['Origin request remains subject to BLS rate limits'],
            };
        }
        if (provider === 'worldbank') {
            return {
                id,
                label: feed.name,
                provider: 'worldbank',
                params: {
                    indicatorType: meta.indicatorType ?? 'gdp',
                    countryCode: meta.countryCode ?? 'WLD',
                },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'ecb_sdw') {
            return { id, label: feed.name, provider: 'ecb_sdw', params: { seriesKey: meta.seriesKey ?? 'FM/B.U2.EUR.1M_RATE.MR.A' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'frankfurter') {
            return {
                id,
                label: feed.name,
                provider: 'frankfurter',
                params: { currency: meta.currency ?? 'EUR', days: meta.days ?? 365 },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'feargreed') {
            return {
                id,
                label: feed.name,
                provider: 'feargreed',
                params: { days: meta.days ?? 365 },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'defillama') {
            return {
                id,
                label: feed.name,
                provider: 'defillama',
                params: { target: meta.target },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'npm') {
            return {
                id,
                label: feed.name,
                provider: 'npm',
                params: { packageName: meta.packageName ?? 'react', days: meta.days ?? 365 },
                category: feed.category,
                tags: feed.tags,
                supported: true,
            };
        }
        if (provider === 'blockchain') {
            return { id, label: feed.name, provider: 'blockchain', params: { metric: meta.metric ?? 'hash-rate' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'pypi') {
            return { id, label: feed.name, provider: 'pypi', params: { packageName: meta.packageName ?? 'numpy' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'arxiv') {
            return { id, label: feed.name, provider: 'arxiv', params: { category: meta.category ?? 'cs.AI' }, category: feed.category, tags: feed.tags, supported: true, limitations: ['arXiv counts are seed-only; requires many API calls to compute'] };
        }
        if (provider === 'hackernews') {
            return { id, label: feed.name, provider: 'hackernews', params: { keyword: meta.keyword ?? 'bitcoin', weeks: meta.weeks ?? 52 }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'imf') {
            return { id, label: feed.name, provider: 'imf', params: { indicator: meta.indicator ?? 'NGDP_RPCH', countryCode: meta.countryCode ?? 'USA' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'crates') {
            return { id, label: feed.name, provider: 'crates', params: { crateName: meta.crateName ?? 'tokio' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'yahoo') {
            const symbol = (meta.symbol as string | undefined) ?? 'GC=F';
            return { id, label: feed.name, provider: 'yahoo', params: { symbol, days: meta.days ?? 365 }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'eia') {
            return { id, label: feed.name, provider: 'eia', params: { fuelType: meta.fuelType ?? 'SUN' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'mta') {
            return { id, label: feed.name, provider: 'mta', params: { series: meta.series ?? 'subway' }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'kpindex') {
            return { id, label: feed.name, provider: 'kpindex', params: { years: meta.years ?? 5 }, category: feed.category, tags: feed.tags, supported: true };
        }
        if (provider === 'fao') {
            return { id, label: feed.name, provider: 'fao', params: { commodity: meta.commodity ?? 'wheat' }, category: feed.category, tags: feed.tags, supported: true };
        }
        // Keep everything visible in the UI (do not drop catalog entries)
        return {
            id,
            label: feed.name,
            provider: provider || 'unknown',
            params: meta,
            category: feed.category,
            tags: feed.tags,
            supported: false,
            limitations: ['Fetcher not implemented in this client'],
        };
    }).map((source, index) => {
        const feed = feeds[index];
        const asserted = Object.hasOwn(PROVIDER_LICENSES, source.provider) ? PROVIDER_LICENSES[source.provider] : undefined;
        const compatible = asserted && feed.license?.type === asserted.type;
        return { ...source, unit: feed.unit, sourceUrl: feed.source.url,
            license: compatible ? { type: asserted.type, shareable: asserted.shareable && feed.license?.redistributionAllowed === true,
                url: feed.license?.url } : { type: 'unknown', shareable: false, url: feed.license?.url } };
    });
}
const API_DEFAULTS: Record<string, (meta: Record<string, unknown>) => Record<string, unknown>> = {
    coinbase: (meta) => ({
        productId: meta.productId ?? 'BTC-USD',
        days: meta.days ?? 365,
    }),
    fred: (meta) => ({
        seriesId: meta.seriesId ?? 'DFF',
        apiKey: meta.apiKey ?? '',
    }),
    coingecko: (meta) => ({
        coinId: meta.coinId ?? 'bitcoin',
        days: meta.days ?? 365,
    }),
    github: (meta) => ({
        repoPath: meta.repoPath ?? 'bitcoin/bitcoin',
        token: meta.token,
    }),
    openmeteo: (meta) => ({
        location: meta.location ?? { lat: 40.7128, lon: -74.0060, name: 'New York' },
        days: meta.days ?? 365,
    }),
    wikipedia: (meta) => ({
        article: meta.article ?? 'Bitcoin',
        days: meta.days ?? 365,
    }),
    manifold: (meta) => ({
        marketId: meta.marketId,
        topicSlug: meta.topicSlug,
    }),
    polymarket: (meta) => ({
        marketSlug: meta.marketSlug,
        outcome: meta.outcome ?? 'Yes',
        category: meta.category,
    }),
    cdc: (meta) => ({
        datasetType: meta.datasetType ?? 'ili',
        region: meta.region,
        state: meta.state,
        count: meta.count ?? 104,
    }),
    usgs: (meta) => ({
        queryType: meta.queryType ?? 'global',
        minMagnitude: meta.minMagnitude ?? 4.5,
        days: meta.days ?? 30,
        latitude: meta.latitude,
        longitude: meta.longitude,
    }),
    epa: (meta) => ({
        queryType: meta.queryType ?? 'current',
        zipCode: meta.zipCode ?? '10001',
        latitude: meta.latitude,
        longitude: meta.longitude,
    }),
    bls: (meta) => ({
        seriesId: meta.seriesId ?? 'LNS14000000',
        startYear: meta.startYear,
        endYear: meta.endYear,
    }),
    noaa: (meta) => ({
        queryType: meta.queryType ?? 'temperature',
        stationId: meta.stationId ?? 'GHCND:USW00094728',
        startDate: meta.startDate,
        endDate: meta.endDate,
    }),
    worldbank: (meta) => ({
        indicatorType: meta.indicatorType ?? 'gdp',
        countryCode: meta.countryCode ?? 'WLD',
        startYear: meta.startYear,
        endYear: meta.endYear,
    }),
    frankfurter: (meta) => ({
        currency: meta.currency ?? 'EUR',
        days: meta.days ?? 365,
    }),
    feargreed: (meta) => ({
        days: meta.days ?? 365,
    }),
    defillama: (meta) => ({
        target: meta.target ?? meta.chain,
    }),
    npm: (meta) => ({
        packageName: meta.packageName ?? 'react',
        days: meta.days ?? 365,
    }),
};
/** Exact identity is shared with the explorer; API list/range options remain explicit. */
export function selectSource(metadata: SourceDescription): { fetcher: string; params: Record<string, unknown> } {
    const selected = buildDataSources([metadata])[0];
    if (!selected.supported) return { fetcher: 'unknown', params: {} };
    const meta = metadata.source.metadata ?? {};
    const profile = Object.hasOwn(API_DEFAULTS, selected.provider) ? API_DEFAULTS[selected.provider](meta) : {};
    const params = { ...profile, ...meta, ...selected.params };
    // The API historically requests longer ranges and market lists. These choices
    // cannot replace the asset/station/article/series encoded by the source URL.
    if (profile.days !== undefined) params.days = meta.days ?? profile.days;
    if (profile.count !== undefined) params.count = meta.count ?? profile.count;
    if (selected.provider === 'epa' && meta.queryType !== undefined) params.queryType = meta.queryType;
    return { fetcher: selected.provider, params };
}
