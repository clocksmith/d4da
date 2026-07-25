import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DatabaseService, type NetworkStatsSnapshot, type PeerHistoryRecord } from '../../lib/db';
import { attachContentDatabase } from '../../lib/content-store';
import { pluginHost } from '../../plugins/host';
import { preventDefaults, handleFileDrop } from '../../lib/ingest';
import { generateTransitionDelays, type TransitionState } from '../../lib/renderer';
import { bootstrapNetwork, exposeNetworkForDashboard, getNetworkManagerInstance, getNetworkMesh, getNetworkPeerId, getNetworkSignaling, type PeerId } from '../../network';
import { getWallet, type WalletInfo, type WalletState } from '../../identity/wallet';
import { getBootstrapFeeds } from '../../data/bootstrap';
import { getBundledSnapshot, hasBundledSnapshots } from '../../data/seedLoader';
import type { FeedMetadata } from '../../catalog/types';
import type { MTASeries } from '../../data/fetchers/mta';
import type { FAO_COMMODITIES } from '../../data/fetchers/fao';
import { createVerifiedData, serializeForTransfer, verifyDataPacket, verifiedDataRegistry, type VerifiedDataPacket } from '../../network/verified-data';
import { getApiKey } from '../../lib/api-keys';
import { buildSearchIndex, type IntentSearchIndex, type SearchResult } from '../../lib/intent-search';
import { trackProductEvent } from '../../lib/product-analytics';
import { shouldPersistFetchedSeries, type SeriesRoute } from './data-policy';

export type DataSource = SeriesRoute;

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
  supported: boolean;
  limitations?: string[];
};

export type SeriesData = {
  id: string;
  label: string;
  timestamps: Float64Array;
  values: Float64Array;
  color: string;
  source: DataSource;
  peerId?: string;
  provider: string;
  license: LicenseInfo;
  pointCount: number;
  loadedAt?: number;
  note?: string;
};

export type FetchLogEntry = {
  id: string;
  seriesId: string;
  label: string;
  source: DataSource;
  peerId?: string;
  points: number;
  latencyMs: number;
  sizeBytes: number;
  timestamp: number;
  note?: string;
};

export type PeerStatus = {
  peerId: string;
  meshConnected: boolean;
  meshPeers: number;
  dhtReady: boolean;
  signalingConnected: boolean;
  networkPeers: number;
  networkPeerList: string[];
};

export type SourceMetadata = {
  sourceUrl?: string;
  provider?: string;
  method?: string;
  frequency: string;
  coverageStart: number;
  coverageEnd: number;
};

type TabInventoryRecord = {
  updatedAt: number;
  seriesIds: string[];
};

const TAB_INVENTORY_PREFIX = 'd4da_local_data_tab:';
// Note: background tabs throttle timers heavily; keep TTL large enough to avoid
// "flapping" availability when a tab is not in the foreground.
const TAB_INVENTORY_HEARTBEAT_MS = 10000;
const TAB_INVENTORY_TTL_MS = 5 * 60 * 1000;
const P2P_INVENTORY_ANNOUNCE_MS = 15000;

// D4DA Brand Colors: 8 neon colors for series visualization
const SERIES_COLORS = [
  '#daf902',
  '#7fff7f',
  '#00eeee',
  '#ff6ec7',
  '#bf5fff',
  '#ff9f1c',
  '#00bfff',
  '#ff1493',
];

// Provider license metadata.
// Note: This is used for client-side gating of P2P redistribution.
const PROVIDER_LICENSES: Record<string, LicenseInfo> = {
  coinbase: { type: 'api_tos', shareable: true, url: 'https://www.coinbase.com/legal/user_agreement' },
  coingecko: { type: 'api_tos', shareable: true, url: 'https://www.coingecko.com/en/terms' },
  openmeteo: { type: 'cc_by', shareable: true, url: 'https://open-meteo.com/en/terms' },
  wikipedia: { type: 'cc_by_sa', shareable: true, url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  github: { type: 'api_tos', shareable: true, url: 'https://docs.github.com/en/site-policy/github-terms/github-terms-of-service' },
  manifold: { type: 'cc0', shareable: true, url: 'https://docs.manifold.markets/api' },
  polymarket: { type: 'api_tos', shareable: true, url: 'https://docs.polymarket.com/' },
  fred: { type: 'public_domain', shareable: true, url: 'https://fred.stlouisfed.org/legal/' },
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

// Example QUESTIONS: 8 correlation queries — free first, FRED-required last.
// Free questions (Q1-Q4) each use 3 sources for richer cross-category exploration.
// FRED key-required (Q5-Q8) unlocked when API key is configured.
const EXAMPLE_QUESTIONS: Array<{
  question: string;
  description: string;
  datasets: { id: string; label: string; provider: string; params: Record<string, unknown> }[];
}> = [
  // --- Free sources (no API key needed), 3 sources each ---
  // First 4 = autoplay demo rotation
  {
    question: 'Compare AI attention with broad equity prices',
    description: 'Explore aligned Wikipedia interest, OpenAI SDK adoption, and S&P 500 history without implying a causal relationship.',
    datasets: [
      { id: 'ai_interest_wikipedia', label: 'AI Wikipedia Views', provider: 'wikipedia', params: { article: 'Artificial intelligence', days: 90 } },
      { id: 'npm_downloads_openai_sdk', label: 'OpenAI SDK Downloads', provider: 'npm', params: { packageName: 'openai' } },
      { id: 's_p_500_index_yahoo_finance', label: 'S&P 500 (Yahoo)', provider: 'yahoo', params: { symbol: '^GSPC', days: 365 } },
    ],
  },
  {
    question: 'Compare geomagnetic activity with safe-haven assets',
    description: 'Explore aligned Kp index, gold futures, and JPY/USD history for shifted associations.',
    datasets: [
      { id: 'kp_geomagnetic_index_gfz_potsd', label: 'Kp Index (GFZ)', provider: 'kpindex', params: { years: 5 } },
      { id: 'gold_futures_yahoo_finance', label: 'Gold Futures (Yahoo)', provider: 'yahoo', params: { symbol: 'GC=F', days: 365 } },
      { id: 'jpy_usd_exchange_rate_ecb', label: 'JPY/USD (ECB)', provider: 'frankfurter', params: { currency: 'JPY', days: 365 } },
    ],
  },
  {
    question: 'Compare commuter flows with market-risk measures',
    description: 'Explore aligned NYC subway ridership, VIX volatility, and EUR/USD history.',
    datasets: [
      { id: 'nyc_subway_daily_ridership_mta', label: 'NYC Subway (MTA)', provider: 'mta', params: { series: 'subway' } },
      { id: 'cboe_vix_volatility_index_yaho', label: 'VIX (Yahoo)', provider: 'yahoo', params: { symbol: '^VIX', days: 365 } },
      { id: 'eur_usd_exchange_rate_ecb', label: 'EUR/USD (ECB)', provider: 'frankfurter', params: { currency: 'EUR', days: 365 } },
    ],
  },
  {
    question: 'Compare weather anomalies with traded assets',
    description: 'Explore aligned NYC temperature, crude oil futures, and GBP/USD history.',
    datasets: [
      { id: 'nyc_daily_temperature_open_met', label: 'NYC Temp (Open-Meteo)', provider: 'openmeteo', params: { location: { lat: 40.7128, lon: -74.006, name: 'New York City' }, days: 365 } },
      { id: 'wti_crude_oil_futures_yahoo_fi', label: 'WTI Oil (Yahoo)', provider: 'yahoo', params: { symbol: 'CL=F', days: 365 } },
      { id: 'gbp_usd_exchange_rate_ecb', label: 'GBP/USD (ECB)', provider: 'frankfurter', params: { currency: 'GBP', days: 365 } },
    ],
  },
  // --- Free but not autoplay ---
  {
    question: 'Compare research and builder signals with equity prices',
    description: 'Explore aligned arXiv CS.AI papers, PyTorch downloads, and S&P 500 history.',
    datasets: [
      { id: 'arxiv_monthly_papers_cs_ai', label: 'arXiv CS.AI Papers', provider: 'arxiv', params: { category: 'cs.AI' } },
      { id: 'pypi_downloads_pytorch', label: 'PyTorch Downloads (PyPI)', provider: 'pypi', params: { packageName: 'torch' } },
      { id: 's_p_500_index_yahoo_finance', label: 'S&P 500 (Yahoo)', provider: 'yahoo', params: { symbol: '^GSPC', days: 365 } },
    ],
  },
  {
    question: 'Compare food-price stress with currencies and commodities',
    description: 'Explore aligned FAO wheat prices, EUR/USD, and crude oil history.',
    datasets: [
      { id: 'wheat_producer_prices_fao_faos', label: 'Wheat Price (FAO)', provider: 'fao', params: { commodity: 'wheat' } },
      { id: 'eur_usd_exchange_rate_ecb', label: 'EUR/USD (ECB)', provider: 'frankfurter', params: { currency: 'EUR', days: 365 } },
      { id: 'wti_crude_oil_futures_yahoo_fi', label: 'WTI Oil (Yahoo)', provider: 'yahoo', params: { symbol: 'CL=F', days: 365 } },
    ],
  },
  // --- Key-required ---
  {
    question: 'Compare heat, power generation, and inflation history',
    description: 'Explore aligned NOAA temperature, EIA energy generation, and FRED CPI observations.',
    datasets: [
      { id: 'nyc_daily_temperature_noaa', label: 'NYC Temp (NOAA)', provider: 'noaa', params: { queryType: 'temperature', stationId: 'USW00094728' } },
      { id: 'us_solar_electricity_generatio', label: 'US Solar Gen (EIA)', provider: 'eia', params: { fuelType: 'solar' } },
      { id: 'consumer_price_index_fred', label: 'CPI (FRED)', provider: 'fred', params: { seriesId: 'CPIAUCSL' } },
    ],
  },
  {
    question: 'Compare labor, policy, and equity histories',
    description: 'Explore aligned BLS unemployment, Fed Funds Rate, and S&P 500 observations.',
    datasets: [
      { id: 'unemployment_rate_bls', label: 'Unemployment (BLS)', provider: 'bls', params: { seriesId: 'LNS14000000' } },
      { id: 'federal_funds_effective_rate_f', label: 'Fed Funds Rate (FRED)', provider: 'fred', params: { seriesId: 'DFF' } },
      { id: 's_p_500_index_yahoo_finance', label: 'S&P 500 (Yahoo)', provider: 'yahoo', params: { symbol: '^GSPC', days: 365 } },
    ],
  },
];

// Search placeholder hints — cycle in sync with the tagline/demo clock.
const SEARCH_PLACEHOLDERS = [
  // Thematic — echoes the 4 autoplay questions
  'AI attention vs semiconductors...',
  'geomagnetic stress vs gold...',
  'subway ridership vs volatility...',
  'weather anomalies vs crude oil...',
  // General exploration
  'arxiv papers vs stock market...',
  'wheat prices vs exchange rates...',
  'npm downloads vs equities...',
  'temperature vs energy prices...',
  'developer adoption vs repricing...',
  'commuter flows vs risk appetite...',
  'food stress vs currencies...',
  'research signals vs software stocks...',
];

// Taglines (kept lightweight; main UI shows only one at a time)
const D4DA_TAGLINES: Array<{ text: string; styled: boolean }> = [
  // D4DA 4 Data A_ / Data 4 D4DA A_ pairs
  { text: 'D4DA 4 Data Access', styled: true },
  { text: 'Data 4 D4DA Access', styled: true },
  { text: 'D4DA 4 Data Archiving', styled: true },
  { text: 'Data 4 D4DA Archiving', styled: true },
  { text: 'D4DA 4 Data Availability', styled: true },
  { text: 'Data 4 D4DA Availability', styled: true },
  { text: 'D4DA 4 Data Analysis', styled: true },
  { text: 'Data 4 D4DA Analysis', styled: true },
  { text: 'D4DA 4 Data Alignment', styled: true },
  { text: 'Data 4 D4DA Alignment', styled: true },
  { text: 'D4DA 4 Data Attestation', styled: true },
  { text: 'Data 4 D4DA Attestation', styled: true },
  { text: 'D4DA 4 Data Auditability', styled: true },
  { text: 'Data 4 D4DA Auditability', styled: true },
  { text: 'D4DA 4 Data Accountability', styled: true },
  { text: 'Data 4 D4DA Accountability', styled: true },
  { text: 'D4DA 4 Data Authenticity', styled: true },
  { text: 'Data 4 D4DA Authenticity', styled: true },
  { text: 'D4DA 4 Data Assurance', styled: true },
  { text: 'Data 4 D4DA Assurance', styled: true },
  { text: 'D4DA 4 Data Aggregation', styled: true },
  { text: 'Data 4 D4DA Aggregation', styled: true },
  // D4DA 4 D_ A_ / Data 4 D_ A_ pairs
  { text: 'D4DA 4 Decentralized Archives', styled: true },
  { text: 'Data 4 Decentralized Archives', styled: true },
  { text: 'D4DA 4 Distributed Accountability', styled: true },
  { text: 'Data 4 Distributed Accountability', styled: true },
  { text: 'D4DA 4 Durable Attestation', styled: true },
  { text: 'Data 4 Durable Attestation', styled: true },
  { text: 'D4DA 4 Democratic Accountability', styled: true },
  { text: 'Data 4 Democratic Accountability', styled: true },
];

const TAGLINE_NO_REPEAT = 16;
const TAGLINE_AWORD_WEIGHT = 3; // unused A-word gets this multiplier vs 1

function pickNextTagline(history: number[]): number {
  const historySet = new Set(history);
  const recentAWords = new Set(
    history.map((i) => D4DA_TAGLINES[i]!.text.split(' ').pop()!.toLowerCase())
  );

  const candidates = D4DA_TAGLINES.map((_, i) => i).filter((i) => !historySet.has(i));
  // Fall back to full list if history has consumed everything (shouldn't happen with 30 entries)
  const pool = candidates.length > 0 ? candidates : D4DA_TAGLINES.map((_, i) => i);

  const weights = pool.map((i) => {
    const aWord = D4DA_TAGLINES[i]!.text.split(' ').pop()!.toLowerCase();
    return recentAWords.has(aWord) ? 1 : TAGLINE_AWORD_WEIGHT;
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let rand = Math.random() * total;
  for (let j = 0; j < pool.length; j++) {
    rand -= weights[j]!;
    if (rand <= 0) return pool[j]!;
  }
  return pool[pool.length - 1]!;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function extractWikipediaArticleFromUrl(url: string): string | null {
  const match = url.match(/\/all-agents\/([^/]+)\/(daily|monthly)\b/i);
  if (!match) return null;
  try {
    const decoded = decodeURIComponent(match[1] ?? '');
    return decoded.replace(/_/g, ' ');
  } catch {
    return (match[1] ?? '').replace(/_/g, ' ');
  }
}

function extractCoinGeckoCoinIdFromUrl(url: string): string | null {
  const match = url.match(/\/coins\/([^/]+)\/market_chart/i);
  return match?.[1] ?? null;
}

function extractCoinbaseProductIdFromUrl(url: string): string | null {
  const match = url.match(/\/products\/([^/]+)\/candles/i);
  return match?.[1] ?? null;
}

function extractGitHubRepoPathFromUrl(url: string): string | null {
  const match = url.match(/\/repos\/([^/]+\/[^/]+)\/stats/i);
  return match?.[1] ?? null;
}

function inferLocationName(feed: FeedMetadata): string {
  const cleaned = feed.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const cityMatch = cleaned.match(/^(.*?)(?:\s+(?:Daily|Temperature|Weather|Heating|Cooling))/i);
  return cityMatch?.[1]?.trim() || cleaned;
}

function extractOpenMeteoLocation(url: string, fallbackName: string): { lat: number; lon: number; name: string } | null {
  const parsed = parseUrl(url);
  if (!parsed) return null;

  const lat = Number(parsed.searchParams.get('latitude'));
  const lon = Number(parsed.searchParams.get('longitude'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return { lat, lon, name: fallbackName };
}

function parseDaysFromUrl(url: string, fallback: number): number {
  const parsed = parseUrl(url);
  const days = Number(parsed?.searchParams.get('days'));
  return Number.isFinite(days) && days > 0 ? days : fallback;
}

function normalizeNoaaStationId(stationId: unknown): string {
  const value = String(stationId ?? '').trim();
  if (!value) return 'GHCND:USW00094728';
  return value.startsWith('GHCND:') ? value : `GHCND:${value}`;
}

function inferNoaaQueryType(feed: FeedMetadata, meta: Record<string, unknown>): 'hdd' | 'cdd' | 'temperature' {
  const raw = String(meta.queryType ?? '').toLowerCase();
  if (raw === 'hdd' || raw === 'cdd' || raw === 'temperature') return raw;

  const tags = new Set((feed.tags ?? []).map((tag) => tag.toLowerCase()));
  if (tags.has('hdd') || tags.has('heating')) return 'hdd';
  if (tags.has('cdd') || tags.has('cooling')) return 'cdd';
  return 'temperature';
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim().toLowerCase()).filter(Boolean);
}

function sameNormalizedArray(left: unknown, right: unknown): boolean {
  const leftNorm = normalizeTags(left);
  const rightNorm = normalizeTags(right);
  if (leftNorm.length !== rightNorm.length) return false;
  return leftNorm.every((value, index) => value === rightNorm[index]);
}

function buildDataSources(feeds: FeedMetadata[]): DataSourceDef[] {
  return feeds.map((feed) => {
    const provider = feed.source.provider?.toLowerCase() ?? 'unknown';
    const meta = (feed.source.metadata ?? {}) as Record<string, unknown>;
    const id = feed.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30);

    const sourceUrl = feed.source.url ?? '';
    const inferredLocation = inferLocationName(feed);

    if (provider.includes('coinbase')) {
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
    if (provider.includes('coingecko')) {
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
    if (provider.includes('open-meteo') || provider.includes('openmeteo')) {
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
    if (provider.includes('noaa gml') && (provider.includes('ch4') || provider.includes('methane'))) {
      return { id, label: feed.name, provider: 'methane', params: { months: meta.months ?? 0 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('noaa gml') || provider.includes('mauna loa')) {
      return { id, label: feed.name, provider: 'co2', params: { days: meta.days ?? 365 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('noaa swpc') || provider.includes('swpc')) {
      return { id, label: feed.name, provider: 'solar', params: {}, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('noaa')) {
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
    if (provider.includes('wikipedia') || provider.includes('wikimedia')) {
      const article = (meta.article as string | undefined) ?? extractWikipediaArticleFromUrl(sourceUrl) ?? 'Bitcoin';
      return { id, label: feed.name, provider: 'wikipedia', params: { article, days: meta.days ?? 90 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('github')) {
      return { id, label: feed.name, provider: 'github', params: { repoPath: meta.repoPath ?? extractGitHubRepoPathFromUrl(sourceUrl) ?? 'bitcoin/bitcoin' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('manifold')) {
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
    if (provider.includes('polymarket')) {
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
    if (provider.includes('fred') || provider.includes('federal reserve economic data')) {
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
    if (provider.includes('epa')) {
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
    if (provider.includes('world bank')) {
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
    if (provider.includes('ecb sdw') || provider === 'ecb statistical data warehouse') {
      return { id, label: feed.name, provider: 'ecb_sdw', params: { seriesKey: meta.seriesKey ?? 'FM/B.U2.EUR.1M_RATE.MR.A' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('frankfurter') || provider.includes('ecb')) {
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
    if (provider.includes('fear') && provider.includes('greed') || provider.includes('alternative.me')) {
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
    if (provider.includes('defi llama') || provider.includes('defillama')) {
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
    if (provider === 'npm' || provider.includes('npmjs')) {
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
    if (provider.includes('blockchain.info') || provider === 'blockchain') {
      return { id, label: feed.name, provider: 'blockchain', params: { metric: meta.metric ?? 'hash-rate' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider === 'pypi' || provider.includes('pypistats')) {
      return { id, label: feed.name, provider: 'pypi', params: { packageName: meta.packageName ?? 'numpy' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider === 'arxiv') {
      return { id, label: feed.name, provider: 'arxiv', params: { category: meta.category ?? 'cs.AI' }, category: feed.category, tags: feed.tags, supported: true, limitations: ['arXiv counts are seed-only; requires many API calls to compute'] };
    }
    if (provider === 'hackernews algolia' || provider.includes('hackernews') || provider.includes('hacker news algolia')) {
      return { id, label: feed.name, provider: 'hackernews', params: { keyword: meta.keyword ?? 'bitcoin', weeks: meta.weeks ?? 52 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider === 'imf datamapper' || provider.includes('imf')) {
      return { id, label: feed.name, provider: 'imf', params: { indicator: meta.indicator ?? 'NGDP_RPCH', countryCode: meta.countryCode ?? 'USA' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider === 'crates.io' || provider.includes('crates.io')) {
      return { id, label: feed.name, provider: 'crates', params: { crateName: meta.crateName ?? 'tokio' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('yahoo finance') || provider === 'yahoo') {
      const symbol = (meta.symbol as string | undefined) ?? 'GC=F';
      return { id, label: feed.name, provider: 'yahoo', params: { symbol, days: meta.days ?? 365 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('eia') || provider.includes('energy information')) {
      return { id, label: feed.name, provider: 'eia', params: { fuelType: meta.fuelType ?? 'SUN' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('nyc mta') || provider === 'nyc mta' || provider.includes('data.ny.gov')) {
      return { id, label: feed.name, provider: 'mta', params: { series: meta.series ?? 'subway' }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('kp') || provider.includes('gfz') || provider.includes('geomagnetic')) {
      return { id, label: feed.name, provider: 'kpindex', params: { years: meta.years ?? 5 }, category: feed.category, tags: feed.tags, supported: true };
    }
    if (provider.includes('fao') || provider.includes('faostat')) {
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
  });
}

// P2P Data sharing: pending requests waiting for responses
const pendingP2PRequests = new Map<string, {
  seriesId: string;
  resolve: (data: { timestamps: number[]; values: number[]; peerId: string } | null) => void;
  timeout: ReturnType<typeof setTimeout>;
}>();

function handleP2PDataResponse(from: string, seriesId: string, data: { timestamps: number[]; values: number[] } | null, msgId: string) {
  const req = pendingP2PRequests.get(msgId);
  if (req && data) {
    clearTimeout(req.timeout);
    pendingP2PRequests.delete(msgId);
    req.resolve({ ...data, peerId: from });
    console.log(`[P2P] Received ${data.timestamps.length} points for ${seriesId} from peer ${from.slice(0, 8)}`);
  }
}

async function tryP2PFetch(seriesId: string, timeoutMs = 5000): Promise<{ timestamps: number[]; values: number[]; peerId: string } | null> {
  const mesh = getNetworkMesh();
  if (!mesh || mesh.getStats().directPeers === 0) return null;

  return new Promise((resolve) => {
    const msgId = mesh.requestData(seriesId);
    const timeout = setTimeout(() => {
      pendingP2PRequests.delete(msgId);
      resolve(null);
    }, timeoutMs);
    pendingP2PRequests.set(msgId, { seriesId, resolve, timeout });
  });
}

function calcSize(timestamps: { length: number }, values: { length: number }) {
  return (timestamps.length + values.length) * 8;
}

function getOrCreateTabId(): string {
  try {
    const key = 'd4da_tab_id';
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function readDeviceTabInventories(nowMs: number): Set<string> {
  const available = new Set<string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(TAB_INVENTORY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const record = JSON.parse(raw) as TabInventoryRecord;
      if (!record?.updatedAt || !Array.isArray(record.seriesIds)) continue;
      if (nowMs - record.updatedAt > TAB_INVENTORY_TTL_MS) continue;
      record.seriesIds.forEach((id) => available.add(id));
    }
  } catch {
    // Ignore malformed or inaccessible storage.
  }
  return available;
}

export function useMainController() {
  // Services (singleton per hook lifetime)
  const db = useMemo(() => {
    const service = new DatabaseService();
    attachContentDatabase(service);
    pluginHost.setDatabase(service);
    return service;
  }, []);

  // Bootstrap network once
  useEffect(() => {
    bootstrapNetwork()
      .then(() => exposeNetworkForDashboard())
      .catch((err) => console.warn('[Main] Network bootstrap failed (offline mode):', err));
  }, []);

  const bootstrapFeeds = useMemo(() => getBootstrapFeeds(), []);
  const dataSources = useMemo(() => buildDataSources(bootstrapFeeds), [bootstrapFeeds]);
  const sourceMetadataById = useMemo(() => new Map(
    dataSources.map((source, index) => {
      const feed = bootstrapFeeds[index]!;
      return [source.id, {
        sourceUrl: feed.source.url,
        provider: feed.source.provider,
        method: feed.source.method,
        frequency: feed.coverage.frequency,
        coverageStart: Number(feed.coverage.start),
        coverageEnd: Number(feed.coverage.end),
      } satisfies SourceMetadata] as const;
    }),
  ), [bootstrapFeeds, dataSources]);
  const searchIndex = useMemo(() => buildSearchIndex(bootstrapFeeds), [bootstrapFeeds]);
  const tabId = useMemo(() => getOrCreateTabId(), []);

  const [series, setSeries] = useState<SeriesData[]>([]);
  const [status, setStatus] = useState('Initializing Worker...');
  const [notices, setNotices] = useState<string[]>([]);
  const [highlightedSourceIds, setHighlightedSourceIds] = useState<Set<string>>(new Set());
  const [previewSourceIds, setPreviewSourceIds] = useState<Set<string>>(new Set());
  const [isDragOver, setDragOver] = useState(false);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [currentQuery, setCurrentQuery] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [hoverData, setHoverData] = useState<{ date: string; values: { label: string; value: number; color: string }[] } | null>(null);

  // Tagline cycling state
  const [taglineIndex, setTaglineIndex] = useState(0);
  const [displayedText, setDisplayedText] = useState(D4DA_TAGLINES[0].text);
  const [taglineVisible, setTaglineVisible] = useState(true);
  const [fourAnimKey, setFourAnimKey] = useState(0);
  const taglineHistoryRef = useRef<number[]>([0]);
  const [searchPlaceholder, setSearchPlaceholder] = useState(SEARCH_PLACEHOLDERS[0]!);

  const [isDemo, setIsDemo] = useState(false);
  const [seedReady, setSeedReady] = useState(false);

  // Transition animation state
  const [transition, setTransition] = useState<TransitionState | null>(null);
  const seriesValuesRef = useRef<Float64Array>(new Float64Array(0));
  useEffect(() => {
    if (series.length > 0 && series[0]?.values) seriesValuesRef.current = series[0].values;
  }, [series]);

  const animRunIdRef = useRef(0);
  const animTimeoutsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const clearAnimTimeouts = useCallback(() => {
    animTimeoutsRef.current.forEach(clearTimeout);
    animTimeoutsRef.current = [];
  }, []);

  const ANIM_PHASE_MS = 433;

  // Animate out old series, swap in newSeries, animate in.
  // Per-series transitions: every line gets its own drop/rise animation.
  const replaceSeriesAnimated = useCallback((newSeries: typeof series) => {
    clearAnimTimeouts();
    const runId = ++animRunIdRef.current;
    const oldSeries = seriesRef.current;
    const animT0 = performance.now();

    console.log(`[Anim] replaceSeriesAnimated: runId=${runId}, old=${oldSeries.length} series, new=${newSeries.length} series`);

    // Animation resolution from all involved series
    const allLens = [...oldSeries.map(s => s.values.length), ...newSeries.map(s => s.values.length)];
    const animPoints = Math.min(2000, Math.max(...allLens, 100));
    const delays = generateTransitionDelays(animPoints);

    // Sample a Float64Array to animPoints using proportional mapping.
    // Must match the canvas index mapping: animIdx = floor((i / (N-1)) * animPoints)
    // so that at progress=1, animated values exactly equal actual data values.
    const sample = (values: Float64Array): Float64Array => {
      const out = new Float64Array(animPoints);
      if (values.length > 1) {
        for (let j = 0; j < animPoints; j++) {
          const dataIdx = Math.min(Math.floor((j / (animPoints - 1)) * (values.length - 1)), values.length - 1);
          out[j] = values[dataIdx]!;
        }
      } else if (values.length === 1) {
        out.fill(values[0]!);
      }
      return out;
    };

    // Per-series data for each phase
    const dropPerSeries = oldSeries.map(s => ({
      fromValues: sample(s.values),
      toValues: new Float64Array(animPoints),
    }));
    const risePerSeries = newSeries.map(s => ({
      fromValues: new Float64Array(animPoints),
      toValues: sample(s.values),
    }));

    if (oldSeries.length > 0) {
      // Drop old, then rise new
      console.log(`[Anim] DROP start: runId=${runId}, ${oldSeries.length} series, ${animPoints} pts at +${Math.round(performance.now() - animT0)}ms`);
      setTransition({ progress: 0, phase: 'drop', delays, perSeries: dropPerSeries });

      const t1 = setTimeout(() => {
        if (animRunIdRef.current !== runId) {
          console.log(`[Anim] DROP->RISE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
          return;
        }
        console.log(`[Anim] RISE start: runId=${runId}, ${newSeries.length} series at +${Math.round(performance.now() - animT0)}ms`);
        setSeries(newSeries);
        setTransition({ progress: 0, phase: 'rise', delays, perSeries: risePerSeries });

        const t2 = setTimeout(() => {
          if (animRunIdRef.current !== runId) {
            console.log(`[Anim] RISE->DONE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
            return;
          }
          console.log(`[Anim] DONE: runId=${runId} at +${Math.round(performance.now() - animT0)}ms`);
          setTransition(null);
        }, ANIM_PHASE_MS);
        animTimeoutsRef.current.push(t2);
      }, ANIM_PHASE_MS);
      animTimeoutsRef.current.push(t1);
    } else {
      // Nothing to drop — rise immediately
      console.log(`[Anim] RISE (no drop): runId=${runId}, ${newSeries.length} series, ${animPoints} pts`);
      setSeries(newSeries);
      setTransition({ progress: 0, phase: 'rise', delays, perSeries: risePerSeries });

      const t1 = setTimeout(() => {
        if (animRunIdRef.current !== runId) {
          console.log(`[Anim] RISE->DONE skipped: runId=${runId} stale (current=${animRunIdRef.current})`);
          return;
        }
        console.log(`[Anim] DONE: runId=${runId} at +${Math.round(performance.now() - animT0)}ms`);
        setTransition(null);
      }, ANIM_PHASE_MS);
      animTimeoutsRef.current.push(t1);
    }
  }, [clearAnimTimeouts]);

  const stopDemo = useCallback(() => {
    clearAnimTimeouts();
    setTransition(null);
    setIsDemo(false);
  }, [clearAnimTimeouts]);

  // Wallet state
  const [walletState, setWalletState] = useState<WalletState>('disconnected');
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);

  // P2P / peer status
  const [peerStatus, setPeerStatus] = useState<PeerStatus>({
    peerId: 'Not connected',
    meshConnected: false,
    meshPeers: 0,
    dhtReady: false,
    signalingConnected: false,
    networkPeers: 0,
    networkPeerList: [],
  });

  // Fetch activity log
  const [fetchLog, setFetchLog] = useState<FetchLogEntry[]>([]);
  const [p2pAvailableIds, setP2PAvailableIds] = useState<Set<string>>(new Set());

  const logFetch = useCallback((entry: Omit<FetchLogEntry, 'id' | 'timestamp'>) => {
    setFetchLog((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
    trackProductEvent('series_loaded', {
      series_id: entry.seriesId,
      route: entry.source,
      points: entry.points,
    });
  }, []);

  const addNotice = useCallback((message: string) => {
    setNotices((prev) => (prev.includes(message) ? prev : [message, ...prev].slice(0, 3)));
  }, []);

  // Easter egg: 4 clicks within 4 seconds navigates to /d4da
  const easterEggClicks = useRef<number[]>([]);
  const handleLogoClick = useCallback(() => {
    const now = Date.now();
    easterEggClicks.current = easterEggClicks.current.filter((t) => now - t < 4000);
    easterEggClicks.current.push(now);
    if (easterEggClicks.current.length >= 4) {
      easterEggClicks.current = [];
      window.location.href = '/d4da';
    }
  }, []);

  // Drag/drop ingestion
  useEffect(() => {
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
      document.body.addEventListener(eventName, preventDefaults);
    });
    return () => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        document.body.removeEventListener(eventName, preventDefaults);
      });
    };
  }, []);

  const ingestFiles = useCallback(async (files: FileList) => {
    if (!files.length) return;
    await handleFileDrop(db, files, setStatus);

    const lastFile = files[0]!;
    const seriesId = lastFile.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    try {
      const res = await db.querySeries(seriesId);
      {
        const filtered = seriesRef.current.filter((s) => s.id !== seriesId);
        const newSeries: SeriesData = {
          id: seriesId,
          label: lastFile.name,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[filtered.length % SERIES_COLORS.length]!,
          source: 'cache',
          provider: 'file_upload',
          license: { type: 'unknown', shareable: false },
          pointCount: res.timestamps.length,
          loadedAt: Date.now(),
          note: '☛ Local file ingest',
        };
        replaceSeriesAnimated([...filtered, newSeries]);
      }
      stopDemo();
      setStatus(`Loaded ${res.timestamps.length.toLocaleString()} points`);
    } catch (err) {
      console.error('Could not query dropped series:', err);
      setStatus(`☒ Could not visualize ${seriesId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [db, replaceSeriesAnimated, stopDemo]);

  const onDrop = useCallback(async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;
    await ingestFiles(e.dataTransfer.files);
  }, [ingestFiles]);

  // Peer status polling
  useEffect(() => {
    const updatePeerStatus = () => {
      const peerId = getNetworkPeerId();
      const signaling = getNetworkSignaling();
      const manager = getNetworkManagerInstance();
      const mesh = getNetworkMesh();

      const stats = manager?.getStats?.();
      const meshStats = mesh?.getStats?.();
      const meshPeers = meshStats?.directPeers || 0;
      const meshConnected = mesh?.isReady?.() || false;
      const networkPeerList: string[] = mesh?.getConnectedPeers?.() || [];

      setPeerStatus({
        peerId: peerId || 'Not connected',
        meshConnected,
        meshPeers,
        dhtReady: !!peerId,
        signalingConnected: signaling?.isReady?.() || false,
        networkPeers: meshPeers || (stats?.discovery?.connectedPeers || 0),
        networkPeerList,
      });
    };

    updatePeerStatus();
    const interval = setInterval(updatePeerStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  // Track series for P2P replies (UI state -> refs)
  const seriesRef = useRef<SeriesData[]>([]);
  useEffect(() => {
    seriesRef.current = series;
  }, [series]);

  // Track peer->content map (for replication heuristics)
  const peerDataMapRef = useRef<Map<string, Set<string>>>(new Map());

  const localDataRef = useRef<Set<string>>(new Set());
  const writeTabInventory = useCallback(() => {
    try {
      const key = `${TAB_INVENTORY_PREFIX}${tabId}`;
      const record: TabInventoryRecord = {
        updatedAt: Date.now(),
        seriesIds: Array.from(localDataRef.current),
      };
      localStorage.setItem(key, JSON.stringify(record));
    } catch {
      // Ignore
    }
  }, [tabId]);

  const recomputeP2PAvailable = useCallback(() => {
    const now = Date.now();
    const fromTabs = readDeviceTabInventories(now);

    // Prune stale peer inventories if they're no longer connected.
    const mesh = getNetworkMesh();
    const connectedPeers = new Set<string>(mesh?.getConnectedPeers?.() ?? []);
    for (const peerId of peerDataMapRef.current.keys()) {
      if (!connectedPeers.has(peerId)) {
        peerDataMapRef.current.delete(peerId);
      }
    }

    // Merge in what connected peers have announced (best-effort; may be stale until next announce).
    for (const peerSeries of peerDataMapRef.current.values()) {
      peerSeries.forEach((id) => fromTabs.add(id));
    }

    setP2PAvailableIds(fromTabs);
  }, []);

  useEffect(() => {
    // Seed initial view immediately.
    recomputeP2PAvailable();

    // Heartbeat keeps "current state" accurate per tab.
    writeTabInventory();
    const interval = setInterval(() => {
      writeTabInventory();
      recomputeP2PAvailable();
    }, TAB_INVENTORY_HEARTBEAT_MS);

    const onStorage = (e: StorageEvent) => {
      if (!e.key) return;
      if (e.key.startsWith(TAB_INVENTORY_PREFIX)) recomputeP2PAvailable();
    };
    window.addEventListener('storage', onStorage);

    const onBeforeUnload = () => {
      try {
        localStorage.removeItem(`${TAB_INVENTORY_PREFIX}${tabId}`);
      } catch {
        // Ignore
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [recomputeP2PAvailable, tabId, writeTabInventory]);

  const announceLocalData = useCallback(() => {
    const mesh = getNetworkMesh();
    if (!mesh || localDataRef.current.size === 0) return;
    mesh.announceData(Array.from(localDataRef.current));
  }, []);

  // Keep peer inventories fresh even if a peer connects after we've fetched data.
  useEffect(() => {
    const interval = setInterval(() => {
      const mesh = getNetworkMesh();
      if (!mesh || mesh.getStats().directPeers === 0) return;
      announceLocalData();
    }, P2P_INVENTORY_ANNOUNCE_MS);
    return () => clearInterval(interval);
  }, [announceLocalData]);

  const addToLocalData = useCallback((seriesId: string, license: LicenseInfo) => {
    if (!license.shareable) return;
    if (seriesId.startsWith('demo_')) return;
    if (localDataRef.current.has(seriesId)) return;
    localDataRef.current.add(seriesId);
    announceLocalData();
    writeTabInventory();
    recomputeP2PAvailable();
  }, [announceLocalData, recomputeP2PAvailable, writeTabInventory]);

  // P2P request/response handlers
  useEffect(() => {
    let handlersSetUp = false;

    const setupP2PHandlers = () => {
      if (handlersSetUp) return;
      const mesh = getNetworkMesh();
      if (!mesh) return;
      handlersSetUp = true;

      mesh['handlers'].onDataRequest = async (from: string, seriesId: string, msgId: string) => {
        const myPeerId = getNetworkPeerId();

        const verifiedData = verifiedDataRegistry.getBySeries(seriesId);
        if (verifiedData && myPeerId) {
          const packet = serializeForTransfer(verifiedData, myPeerId);
          mesh.sendDataResponse(from as PeerId, seriesId, msgId, { timestamps: verifiedData.timestamps, values: verifiedData.values }, packet);
          return;
        }

        const localSeries = seriesRef.current.find((s) => s.id === seriesId);
        if (localSeries) {
          mesh.sendDataResponse(from as PeerId, seriesId, msgId, { timestamps: Array.from(localSeries.timestamps), values: Array.from(localSeries.values) });
          return;
        }

        try {
          const cached = await db.querySeries(seriesId);
          if (cached.timestamps.length > 0) {
            mesh.sendDataResponse(from as PeerId, seriesId, msgId, { timestamps: Array.from(cached.timestamps), values: Array.from(cached.values) });
            return;
          }
        } catch {
          // Fall through
        }
        mesh.sendDataResponse(from as PeerId, seriesId, msgId, null);
      };

      mesh['handlers'].onDataResponse = async (
        from: string,
        seriesId: string,
        data: { timestamps: number[]; values: number[] } | null,
        msgId: string,
        verified?: VerifiedDataPacket,
      ) => {
        if (verified) {
          const result = await verifyDataPacket(verified);
          if (result.valid && data) {
            verifiedDataRegistry.store({
              contentHash: verified.hash as any,
              seriesId,
              timestamps: data.timestamps,
              values: data.values,
              attestation: verified.attestation,
              createdAt: Date.now() as any,
            });
          }
        }
        handleP2PDataResponse(from, seriesId, data, msgId);
      };

      mesh['handlers'].onDataHave = (from: string, seriesIds: string[]) => {
        if (!peerDataMapRef.current.has(from)) peerDataMapRef.current.set(from, new Set());
        const peerSet = peerDataMapRef.current.get(from)!;
        seriesIds.forEach((id) => peerSet.add(id));
        recomputeP2PAvailable();
      };

      // Announce what we have as soon as a new peer connects, so other tabs/devices
      // don't need to wait for a later fetch or periodic heartbeat.
      const originalOnPeerConnected = mesh['handlers'].onPeerConnected;
      mesh['handlers'].onPeerConnected = (peerId: PeerId) => {
        originalOnPeerConnected?.(peerId);
        announceLocalData();
      };

      // Best-effort cleanup (prevents permanently stale peer inventory).
      const originalOnPeerDisconnected = mesh['handlers'].onPeerDisconnected;
      mesh['handlers'].onPeerDisconnected = (peerId: PeerId) => {
        originalOnPeerDisconnected?.(peerId);
        peerDataMapRef.current.delete(peerId);
        recomputeP2PAvailable();
      };
    };

    setupP2PHandlers();
    let attempts = 0;
    const fastInterval = setInterval(() => {
      if (attempts++ < 20) setupP2PHandlers();
    }, 100);
    const slowInterval = setInterval(setupP2PHandlers, 1000);
    const timeout = setTimeout(() => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
    }, 30000);

    return () => {
      clearInterval(fastInterval);
      clearInterval(slowInterval);
      clearTimeout(timeout);
    };
  }, [db]);

  // Persist lightweight network stats for /dash charts.
  const recordNetworkStats = useCallback(async () => {
    const manager = getNetworkManagerInstance();
    const mesh = getNetworkMesh();

    const baseStats = manager?.getStats?.();
    const discovery = baseStats?.discovery;
    const dht = baseStats?.dht;
    const transfer = baseStats?.transfer;
    const meshStats = mesh?.getStats?.();

    const peerList = mesh?.getConnectedPeers?.() ?? [];

    const snapshot: NetworkStatsSnapshot = {
      timestamp: Date.now(),
      peers: {
        total: discovery?.totalPeers ?? meshStats?.knownPeers ?? peerList.length,
        active: discovery?.activePeers ?? peerList.length,
        connected: discovery?.connectedPeers ?? meshStats?.directPeers ?? peerList.length,
      },
      dht: {
        routingSize: dht?.routingTableSize ?? 0,
        contentHashes: dht?.contentHashes ?? 0,
        providers: dht?.totalProviders ?? 0,
      },
      mesh: {
        direct: meshStats?.directPeers ?? 0,
        known: meshStats?.knownPeers ?? 0,
        relayed: meshStats?.messagesRelayed ?? 0,
      },
      transfer: {
        requests: transfer?.totalRequests ?? 0,
        success: transfer?.successfulTransfers ?? 0,
        failed: transfer?.failedTransfers ?? 0,
        bytes: transfer?.totalBytesReceived ?? 0,
      },
      storage: { items: 0, bytes: 0 },
      receipts: { total: 0, settled: 0 },
    };

    await db.insertNetworkStats(snapshot);

    if (peerList.length > 0) {
      const peerRecords: PeerHistoryRecord[] = peerList.map((peerId) => ({
        timestamp: snapshot.timestamp,
        peerId,
        state: 'connected',
        reputation: 100,
        transferCount: 0,
      }));
      await db.insertPeerHistory(peerRecords);
    }
  }, [db]);

  useEffect(() => {
    let alive = true;
    let interval: ReturnType<typeof setInterval> | null = null;

    db.init()
      .then(() => {
        if (!alive) return;

        // Initial sample (best-effort; network can be offline).
        recordNetworkStats().catch(() => {});

        interval = setInterval(() => {
          recordNetworkStats().catch(() => {});
        }, 30000);
      })
      .catch(() => {});

    return () => {
      alive = false;
      if (interval) clearInterval(interval);
    };
  }, [db, recordNetworkStats]);

  // Tagline and search-hint cycling.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayedText(D4DA_TAGLINES[0]!.text);
      setSearchPlaceholder(SEARCH_PLACEHOLDERS[0]!);
      setTaglineVisible(true);
      return;
    }

    let typewriterInterval: ReturnType<typeof setInterval> | null = null;
    let localTickCount = 0; // local counter for placeholder cycling

    const tick = async () => {
      if (document.hidden) return;

      // --- Tagline + search placeholder (always runs, even if demo data isn't ready yet) ---
      const nextIdx = pickNextTagline(taglineHistoryRef.current);
      taglineHistoryRef.current = [...taglineHistoryRef.current, nextIdx].slice(-TAGLINE_NO_REPEAT);
      setTaglineIndex(nextIdx);
      setFourAnimKey((prev) => prev + 1);

      // Typewriter — both tagline and placeholder type in sync on the same 30ms clock
      if (typewriterInterval) clearInterval(typewriterInterval);
      const newText = D4DA_TAGLINES[nextIdx]!.text;
      const newPlaceholder = SEARCH_PLACEHOLDERS[localTickCount % SEARCH_PLACEHOLDERS.length]!;
      localTickCount++;
      let charIndex = 0;
      setDisplayedText('');
      setTaglineVisible(true);
      setSearchPlaceholder('');
      typewriterInterval = setInterval(() => {
        charIndex++;
        setDisplayedText(newText.slice(0, charIndex));
        setSearchPlaceholder(newPlaceholder.slice(0, charIndex));
        if (charIndex >= newText.length && charIndex >= newPlaceholder.length) {
          clearInterval(typewriterInterval!);
          typewriterInterval = null;
        }
      }, 30);

    };

    tick();

    const cycleInterval = setInterval(tick, 4444);

    const handleVisibilityChange = () => {
      if (!document.hidden) setFourAnimKey((prev) => prev + 1);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(cycleInterval);
      if (typewriterInterval) clearInterval(typewriterInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // DB init + seed
  useEffect(() => {
    db.init()
      .then(async () => {
        setStatus('Ready');
        setSeedReady(await hasBundledSnapshots());
      })
      .catch((err) => {
        console.error('Initialization failed:', err);
        setStatus(`☒ Initialization failed: ${err.message}`);
      });
  }, [db]);

  const connectWallet = useCallback(async () => {
    const wallet = getWallet();
    setWalletState('connecting');
    const result = await wallet.connect();
    if (result.ok) {
      setWalletState('connected');
      setWalletInfo(result.value);
    } else {
      setWalletState('error');
      console.error('Wallet connection failed:', result.error);
    }
  }, []);

  const disconnectWallet = useCallback(() => {
    const wallet = getWallet();
    wallet.disconnect();
    setWalletState('disconnected');
    setWalletInfo(null);
  }, []);

  const fetchSeries = useCallback(async (
    query: DataSourceDef,
    colorIndex?: number,
    onResult?: (entry: SeriesData) => void,
    {
      allowDemoFallback = false,
      bypassLocalCache = false,
    }: { allowDemoFallback?: boolean; bypassLocalCache?: boolean } = {},
  ) => {
    if (!query.supported) {
      addNotice(`☡ ${query.label}: not supported in this client yet`);
      return;
    }

    // Direct UI click (no onResult) should stop demo; batch calls from runQuestion skip this
    // since runQuestion handles stopDemo itself.
    if (!onResult) {
      stopDemo();
      setSeries((prev) => prev.filter((s) => s.source !== 'demo'));
    }

    const startTime = performance.now();
    setLoadingIds((prev) => new Set([...prev, query.id]));
    setCurrentQuery(query.id);

    // 1) Cache
    try {
      if (bypassLocalCache) throw new Error('Explicit network fetch');
      const cached = await db.querySeries(query.id);
      if (cached.timestamps.length > 0) {
        const latencyMs = Math.round(performance.now() - startTime);
        const sizeBytes = calcSize(cached.timestamps, cached.values);
        logFetch({ seriesId: query.id, label: query.label, source: 'cache', points: cached.timestamps.length, latencyMs, sizeBytes, note: '☛ Cache hit' });
        setStatus(`★ ${query.label} (cache)`);

        const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };
        {
          const entry: SeriesData = {
            id: query.id,
            label: query.label,
            timestamps: cached.timestamps,
            values: cached.values,
            color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
            source: 'cache',
            provider: query.provider,
            license,
            pointCount: cached.timestamps.length,
            loadedAt: Date.now(),
            note: 'Local cache hit; the content digest is recomputed, but this cache schema does not retain the original retrieval time.',
          };
          if (onResult) {
            onResult(entry);
          } else {
            const filtered = seriesRef.current.filter((s) => s.id !== query.id);
            replaceSeriesAnimated([...filtered, entry]);
          }
        }
        addToLocalData(query.id, license);
        return;
      }
    } catch {
      // ignore cache miss errors
    }

    // 2) P2P
    const mesh = getNetworkMesh();
    if (mesh && mesh.getStats().directPeers > 0) {
      setStatus(`☍ Asking ${mesh.getStats().directPeers} peers for ${query.label}...`);
      const p2pResult = await tryP2PFetch(query.id, 5000);
      if (p2pResult) {
        const latencyMs = Math.round(performance.now() - startTime);
        const sizeBytes = calcSize(p2pResult.timestamps, p2pResult.values);
        logFetch({ seriesId: query.id, label: query.label, source: 'p2p', peerId: p2pResult.peerId, points: p2pResult.timestamps.length, latencyMs, sizeBytes, note: '☛ P2P fetch' });
        setStatus(`★ ${query.label} (peer ${p2pResult.peerId.slice(0, 8)})`);

        await db.insertPoints(
          p2pResult.timestamps.map((ts, i) => ({ seriesId: query.id, eventTime: ts, ingestTime: Date.now(), value: p2pResult.values[i]! })),
          query.id,
        );

        const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };
        {
          const entry: SeriesData = {
            id: query.id,
            label: query.label,
            timestamps: new Float64Array(p2pResult.timestamps),
            values: new Float64Array(p2pResult.values),
            color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
            source: 'p2p',
            peerId: p2pResult.peerId,
            provider: query.provider,
            license,
            pointCount: p2pResult.timestamps.length,
            loadedAt: Date.now(),
            note: query.limitations?.[0],
          };
          if (onResult) {
            onResult(entry);
          } else {
            const filtered = seriesRef.current.filter((s) => s.id !== query.id);
            replaceSeriesAnimated([...filtered, entry]);
          }
        }

        addToLocalData(query.id, license);
        return;
      }
    }

    // 3) API fallback (last resort)
    setStatus(`☁ Fetching ${query.label} from API...`);

    try {
      let points: { timestamp: number; value: number }[] = [];
      let source: DataSource = 'api';
      let note: string | undefined;

      switch (query.provider) {
        case 'coinbase': {
          try {
            const { CoinbaseFetcher } = await import('../../data/fetchers/coinbase');
            const fetcher = new CoinbaseFetcher();
            const result = await fetcher.fetchSeries(query.params.productId as string, query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Coinbase] API failed, using demo data:', e);
            const { createDemoCryptoData } = await import('../../data/fetchers/coinbase');
            points = createDemoCryptoData(query.params.productId as string, query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'coingecko': {
          const { CoinGeckoFetcher } = await import('../../data/fetchers/coingecko');
          const fetcher = new CoinGeckoFetcher();
          const result = await fetcher.fetchSeries(query.params.coinId as string, query.params.days as number);
          if (!result.ok) throw new Error(result.error.message);
          points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          break;
        }
        case 'openmeteo': {
          const { OpenMeteoFetcher } = await import('../../data/fetchers/openmeteo');
          const fetcher = new OpenMeteoFetcher();
          const loc = query.params.location as { lat: number; lon: number; name: string };
          const result = await fetcher.fetchSeries(loc, query.params.days as number);
          if (!result.ok) throw new Error(result.error.message);
          points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          break;
        }
        case 'wikipedia': {
          const { WikipediaFetcher } = await import('../../data/fetchers/wikipedia');
          const fetcher = new WikipediaFetcher();
          const result = await fetcher.fetchSeries(query.params.article as string, query.params.days as number);
          if (!result.ok) throw new Error(result.error.message);
          points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          break;
        }
        case 'github': {
          const { GitHubFetcher } = await import('../../data/fetchers/github');
          const fetcher = new GitHubFetcher();
          const result = await fetcher.fetchSeries(query.params.repoPath as string);
          if (!result.ok) throw new Error(result.error.message);
          points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          break;
        }
        case 'manifold': {
          try {
            const { ManifoldFetcher } = await import('../../data/fetchers/manifold');
            const fetcher = new ManifoldFetcher();
            const topicSlug = (query.params.topicSlug as string) ?? 'us-politics';
            const marketsResult = await fetcher.fetchMarketsByTopic(topicSlug, { limit: 10 });
            if (!marketsResult.ok || marketsResult.value.length === 0) throw new Error(marketsResult.ok ? 'No markets found' : marketsResult.error.message);
            const topMarket = marketsResult.value.sort((a, b) => (b.volume || 0) - (a.volume || 0))[0]!;
            const seriesResult = await fetcher.fetchSeries(topMarket.id);
            if (!seriesResult.ok) throw new Error(seriesResult.error.message);
            points = seriesResult.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value * 100 }));
          } catch (e) {
            console.warn('[Manifold] API failed, using demo data:', e);
            const { createDemoManifoldData } = await import('../../data/fetchers/manifold');
            points = createDemoManifoldData(query.id, 180, 0.5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value * 100 }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'polymarket': {
          const { createDemoPolymarketData } = await import('../../data/fetchers/polymarket');
          points = createDemoPolymarketData(query.id, 180, 0.5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value * 100 }));
          source = 'demo';
          note = '☡ Demo mode (browser CORS blocks Polymarket API)';
          // demo fallback — note on series card is sufficient
          break;
        }
        case 'fred': {
          try {
            const { FREDFetcher } = await import('../../data/fetchers/fred');
            const fetcher = new FREDFetcher(getApiKey('fred') ?? undefined);
            const seriesId = query.params.seriesId as string;
            const result = await fetcher.fetchSeries(seriesId);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[FRED] API failed, using demo data:', e);
            const { createDemoFREDData } = await import('../../data/fetchers/fred');
            const seriesId = query.params.seriesId as string;
            points = createDemoFREDData(seriesId, 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (rate limits / browser restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'cdc': {
          try {
            const { CDCFetcher } = await import('../../data/fetchers/cdc');
            const fetcher = new CDCFetcher();
            const datasetType = query.params.datasetType as 'ili' | 'covid' | 'mortality';
            const result = await fetcher.fetchSeries(datasetType, {
              region: query.params.region as string | undefined,
              state: query.params.state as string | undefined,
              jurisdiction: query.params.jurisdiction as string | undefined,
            });
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[CDC] API failed, using demo data:', e);
            const { createDemoCDCData } = await import('../../data/fetchers/cdc');
            const datasetType = (query.params.datasetType as 'ili' | 'covid' | 'mortality') ?? 'ili';
            points = createDemoCDCData(datasetType, datasetType === 'covid' ? 365 : 104).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'usgs': {
          try {
            const { USGSFetcher } = await import('../../data/fetchers/usgs');
            const fetcher = new USGSFetcher();
            const result = await fetcher.fetchSeries(
              (query.params.queryType as 'global' | 'daily_count' | 'regional') ?? 'global',
              { minMagnitude: query.params.minMagnitude as number | undefined },
            );
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[USGS] API failed, using demo data:', e);
            const { createDemoUSGSData } = await import('../../data/fetchers/usgs');
            const queryType = (query.params.queryType as 'global' | 'daily_count') ?? 'global';
            points = createDemoUSGSData(queryType, 180).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'epa': {
          try {
            const { EPAFetcher } = await import('../../data/fetchers/epa');
            const fetcher = new EPAFetcher(getApiKey('epa') ?? undefined);
            const result = await fetcher.fetchSeries(
              (query.params.queryType as 'current' | 'historical' | 'forecast') ?? 'current',
              { zipCode: query.params.zipCode as string | undefined },
            );
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[EPA] API failed, using demo data:', e);
            const { createDemoEPAData } = await import('../../data/fetchers/epa');
            const queryType = (query.params.queryType as 'current' | 'historical') ?? 'current';
            points = createDemoEPAData(queryType, 30).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (AirNow key / browser restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'bls': {
          try {
            const { BLSFetcher } = await import('../../data/fetchers/bls');
            const fetcher = new BLSFetcher(getApiKey('bls') ?? undefined);
            const result = await fetcher.fetchSeries(query.params.seriesId as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[BLS] API failed, using demo data:', e);
            const { createDemoBLSData } = await import('../../data/fetchers/bls');
            points = createDemoBLSData(query.params.seriesId as string, 120).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (rate limits / browser restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'noaa': {
          try {
            const { NOAAFetcher } = await import('../../data/fetchers/noaa');
            const fetcher = new NOAAFetcher(getApiKey('noaa') ?? undefined);
            const queryType = (query.params.queryType as 'hdd' | 'cdd' | 'temperature') ?? 'temperature';
            const result = await fetcher.fetchSeries(queryType, {
              stationId: normalizeNoaaStationId(query.params.stationId),
            });
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[NOAA] API failed, using demo data:', e);
            const { createDemoNOAAData } = await import('../../data/fetchers/noaa');
            const queryType = (query.params.queryType as 'hdd' | 'cdd' | 'temperature') ?? 'temperature';
            points = createDemoNOAAData(queryType, 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (NOAA token / browser restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'worldbank': {
          try {
            const { WorldBankFetcher } = await import('../../data/fetchers/worldbank');
            const fetcher = new WorldBankFetcher();
            const result = await fetcher.fetchSeries(
              (query.params.indicatorType as 'gdp' | 'gdp_per_capita' | 'gdp_growth' | 'inflation' | 'population' | 'trade_balance') ?? 'gdp',
              { countryCode: query.params.countryCode as string | undefined },
            );
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[WorldBank] API failed, using demo data:', e);
            const { createDemoWorldBankData } = await import('../../data/fetchers/worldbank');
            const indicatorType = (query.params.indicatorType as 'gdp' | 'gdp_growth' | 'inflation' | 'population') ?? 'gdp';
            points = createDemoWorldBankData(indicatorType, 30).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'frankfurter': {
          try {
            const { FrankfurterFetcher } = await import('../../data/fetchers/frankfurter');
            const fetcher = new FrankfurterFetcher();
            const result = await fetcher.fetchSeries(query.params.currency as string, query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Frankfurter] API failed, using demo data:', e);
            const { createDemoFrankfurterData } = await import('../../data/fetchers/frankfurter');
            points = createDemoFrankfurterData(query.params.currency as string, query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'feargreed': {
          try {
            const { FearGreedFetcher } = await import('../../data/fetchers/feargreed');
            const fetcher = new FearGreedFetcher();
            const result = await fetcher.fetchSeries(query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[FearGreed] API failed, using demo data:', e);
            const { createDemoFearGreedData } = await import('../../data/fetchers/feargreed');
            points = createDemoFearGreedData(query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'defillama': {
          try {
            const { DefiLlamaFetcher } = await import('../../data/fetchers/defillama');
            const fetcher = new DefiLlamaFetcher();
            const result = await fetcher.fetchSeries(query.params.target as string | undefined);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[DefiLlama] API failed, using demo data:', e);
            const { createDemoDefiLlamaData } = await import('../../data/fetchers/defillama');
            points = createDemoDefiLlamaData(query.params.target as string ?? 'global', 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'npm': {
          try {
            const { NPMFetcher } = await import('../../data/fetchers/npm');
            const fetcher = new NPMFetcher();
            const result = await fetcher.fetchSeries(query.params.packageName as string, query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[NPM] API failed, using demo data:', e);
            const { createDemoNPMData } = await import('../../data/fetchers/npm');
            points = createDemoNPMData(query.params.packageName as string, query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'blockchain': {
          try {
            const { BlockchainFetcher } = await import('../../data/fetchers/blockchain');
            const fetcher = new BlockchainFetcher();
            const result = await fetcher.fetchSeries(query.params.metric as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Blockchain] API failed, using demo data:', e);
            const { createDemoBlockchainData } = await import('../../data/fetchers/blockchain');
            points = createDemoBlockchainData(query.params.metric as string ?? 'hash-rate').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'pypi': {
          try {
            const { PyPIFetcher } = await import('../../data/fetchers/pypi');
            const fetcher = new PyPIFetcher();
            const result = await fetcher.fetchSeries(query.params.packageName as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[PyPI] API failed, using demo data:', e);
            const { createDemoPyPIData } = await import('../../data/fetchers/pypi');
            points = createDemoPyPIData(query.params.packageName as string ?? 'numpy').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'arxiv': {
          try {
            const { ArXivFetcher } = await import('../../data/fetchers/arxiv');
            const fetcher = new ArXivFetcher();
            const result = await fetcher.fetchMonthlyCounts(query.params.category as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[arXiv] API failed, using demo data:', e);
            const { createDemoArXivData } = await import('../../data/fetchers/arxiv');
            points = createDemoArXivData(query.params.category as string ?? 'cs.AI').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (arXiv requires many requests; use seed data for best results)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'co2': {
          try {
            const { CO2Fetcher } = await import('../../data/fetchers/co2');
            const fetcher = new CO2Fetcher();
            const result = await fetcher.fetchSeries(query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[CO2] API failed, using demo data:', e);
            const { createDemoCO2Data } = await import('../../data/fetchers/co2');
            points = createDemoCO2Data(query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'ecb_sdw': {
          try {
            const { ECBFetcher } = await import('../../data/fetchers/ecb');
            const fetcher = new ECBFetcher();
            const result = await fetcher.fetchSeries(query.params.seriesKey as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[ECB SDW] API failed, using demo data:', e);
            const { createDemoECBData } = await import('../../data/fetchers/ecb');
            points = createDemoECBData(query.params.seriesKey as string ?? 'deposit_rate').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'solar': {
          try {
            const { SolarFetcher } = await import('../../data/fetchers/solar');
            const fetcher = new SolarFetcher();
            const result = await fetcher.fetchSeries();
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Solar] API failed, using demo data:', e);
            const { createDemoSolarData } = await import('../../data/fetchers/solar');
            points = createDemoSolarData().map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'hackernews': {
          try {
            const { HackerNewsFetcher } = await import('../../data/fetchers/hackernews');
            const fetcher = new HackerNewsFetcher();
            const result = await fetcher.fetchWeeklyCounts(query.params.keyword as string, query.params.weeks as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[HackerNews] API failed, using demo data:', e);
            const { createDemoHackerNewsData } = await import('../../data/fetchers/hackernews');
            points = createDemoHackerNewsData(query.params.keyword as string ?? 'bitcoin', query.params.weeks as number ?? 52).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'imf': {
          try {
            const { IMFFetcher } = await import('../../data/fetchers/imf');
            const fetcher = new IMFFetcher();
            const result = await fetcher.fetchSeries(query.params.indicator as string, query.params.countryCode as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[IMF] API failed, using demo data:', e);
            const { createDemoIMFData } = await import('../../data/fetchers/imf');
            points = createDemoIMFData(query.params.indicator as string ?? 'NGDP_RPCH', query.params.countryCode as string ?? 'USA').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'crates': {
          try {
            const { CratesFetcher } = await import('../../data/fetchers/crates');
            const fetcher = new CratesFetcher();
            const result = await fetcher.fetchSeries(query.params.crateName as string);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Crates.io] API failed, using demo data:', e);
            const { createDemoCratesData } = await import('../../data/fetchers/crates');
            points = createDemoCratesData(query.params.crateName as string ?? 'tokio').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'yahoo': {
          try {
            const { YahooFinanceFetcher } = await import('../../data/fetchers/yahoo');
            const fetcher = new YahooFinanceFetcher();
            const result = await fetcher.fetchSeries(query.params.symbol as string, query.params.days as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Yahoo Finance] API failed, using demo data:', e);
            const { createDemoYahooData } = await import('../../data/fetchers/yahoo');
            points = createDemoYahooData(query.params.symbol as string ?? 'GC=F', query.params.days as number ?? 365).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'eia': {
          try {
            const apiKey = getApiKey('eia');
            if (!apiKey) throw new Error('No EIA API key');
            const { EIAFetcher } = await import('../../data/fetchers/eia');
            const fetcher = new EIAFetcher();
            const result = await fetcher.fetchSeries(query.params.fuelType as string, apiKey);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[EIA] API failed, using demo data:', e);
            const { createDemoEIAData } = await import('../../data/fetchers/eia');
            points = createDemoEIAData(query.params.fuelType as string ?? 'SUN').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (EIA key required for real data)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'methane': {
          try {
            const { MethaneFetcher } = await import('../../data/fetchers/methane');
            const fetcher = new MethaneFetcher();
            const result = await fetcher.fetchSeries(query.params.months as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[Methane] API failed, using demo data:', e);
            const { createDemoCH4Data } = await import('../../data/fetchers/methane');
            points = createDemoCH4Data(query.params.months as number ?? 120).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'mta': {
          try {
            const { MTAFetcher } = await import('../../data/fetchers/mta');
            const fetcher = new MTAFetcher();
            const result = await fetcher.fetchSeries(query.params.series as MTASeries);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[MTA] API failed, using demo data:', e);
            const { createDemoMTAData } = await import('../../data/fetchers/mta');
            points = createDemoMTAData(query.params.series as MTASeries ?? 'subway').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'kpindex': {
          try {
            const { KpIndexFetcher } = await import('../../data/fetchers/kpindex');
            const fetcher = new KpIndexFetcher();
            const result = await fetcher.fetchSeries(query.params.years as number);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[KpIndex] API failed, using demo data:', e);
            const { createDemoKpData } = await import('../../data/fetchers/kpindex');
            points = createDemoKpData(query.params.years as number ?? 5).map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        case 'fao': {
          try {
            const { FAOFetcher } = await import('../../data/fetchers/fao');
            const fetcher = new FAOFetcher();
            const result = await fetcher.fetchSeries(query.params.commodity as keyof typeof FAO_COMMODITIES);
            if (!result.ok) throw new Error(result.error.message);
            points = result.value.points.map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
          } catch (e) {
            console.warn('[FAO] API failed, using demo data:', e);
            const { createDemoFAOData } = await import('../../data/fetchers/fao');
            points = createDemoFAOData(query.params.commodity as string ?? 'wheat').map((p) => ({ timestamp: Number(p.eventTime), value: p.value }));
            source = 'demo';
            note = '☡ Demo fallback (browser/network restrictions)';
            // demo fallback — note on series card is sufficient
          }
          break;
        }
        default:
          throw new Error(`Unknown provider: ${query.provider}`);
      }

      if (source === 'demo' && !allowDemoFallback) {
        throw new Error(
          'Origin data is unavailable. Choose “Use bundled snapshot” explicitly to continue with example data.',
        );
      }
      if (points.length === 0) throw new Error('No data returned');

      let res: { timestamps: Float64Array; values: Float64Array };
      if (!shouldPersistFetchedSeries(source)) {
        res = {
          timestamps: new Float64Array(points.map((point) => point.timestamp)),
          values: new Float64Array(points.map((point) => point.value)),
        };
      } else {
        await db.insertPoints(points.map((p) => ({ seriesId: query.id, eventTime: p.timestamp, ingestTime: Date.now(), value: p.value })), query.id);
        res = await db.querySeries(query.id);
      }

      const latencyMs = Math.round(performance.now() - startTime);
      const sizeBytes = points.length * 16;
      logFetch({ seriesId: query.id, label: query.label, source, points: points.length, latencyMs, sizeBytes, note });

      const license = PROVIDER_LICENSES[query.provider] || { type: 'unknown' as const, shareable: false };

      // Create verified data for P2P redistribution (only when shareable and we have a peer identity)
      const myPeerId = getNetworkPeerId();
      if (myPeerId && license.shareable && source !== 'demo') {
        const verifiedData = await createVerifiedData({
          seriesId: query.id,
          timestamps: Array.from(res.timestamps),
          values: Array.from(res.values),
          sourcePeerId: myPeerId,
          provider: query.provider,
          license: license.type,
          shareable: license.shareable,
          sourceUrl: license.url,
        });
        verifiedDataRegistry.store(verifiedData);
      }

      {
        const entry: SeriesData = {
          id: query.id,
          label: query.label,
          timestamps: res.timestamps,
          values: res.values,
          color: SERIES_COLORS[(colorIndex ?? seriesRef.current.filter((s) => s.id !== query.id).length) % SERIES_COLORS.length]!,
          source,
          provider: query.provider,
          license,
          pointCount: res.timestamps.length,
          loadedAt: Date.now(),
          note: note ?? query.limitations?.[0],
        };
        if (onResult) {
          onResult(entry);
        } else {
          const filtered = seriesRef.current.filter((s) => s.id !== query.id);
          replaceSeriesAnimated([...filtered, entry]);
        }
      }

      addToLocalData(query.id, license);
      setStatus(`★ ${query.label}`);
    } catch (err) {
      console.error('Fetch failed:', err);
      setStatus(`☒ ${query.label} failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingIds((prev) => {
        const next = new Set(prev);
        next.delete(query.id);
        return next;
      });
      setCurrentQuery((prev) => (prev === query.id ? null : prev));
    }
  }, [addNotice, addToLocalData, db, logFetch, replaceSeriesAnimated, stopDemo]);

  const findMatchingSource = useCallback((dataset: { provider: string; params: Record<string, unknown> }): DataSourceDef | null => {
    const normalizeWikipediaTitle = (t: unknown) =>
      String(t ?? '')
        .replace(/_/g, ' ')
        .trim()
        .toLowerCase();

    return dataSources.find((src) => {
      if (src.provider !== dataset.provider) return false;
      switch (dataset.provider) {
        case 'coinbase': return src.params.productId === dataset.params.productId;
        case 'coingecko': return src.params.coinId === dataset.params.coinId;
        case 'wikipedia': return normalizeWikipediaTitle(src.params.article) === normalizeWikipediaTitle(dataset.params.article);
        case 'github': return src.params.repoPath === dataset.params.repoPath;
        case 'fred': return src.params.seriesId === dataset.params.seriesId;
        case 'manifold': return src.params.topicSlug === dataset.params.topicSlug;
        case 'polymarket':
          return src.params.category === dataset.params.category || sameNormalizedArray(src.params.tags, dataset.params.tags);
        case 'cdc':
          return src.params.datasetType === dataset.params.datasetType
            && (dataset.params.region === undefined || src.params.region === dataset.params.region)
            && (dataset.params.state === undefined || src.params.state === dataset.params.state)
            && (dataset.params.jurisdiction === undefined || src.params.jurisdiction === dataset.params.jurisdiction);
        case 'usgs':
          return src.params.queryType === dataset.params.queryType;
        case 'epa':
          return src.params.queryType === dataset.params.queryType && src.params.zipCode === dataset.params.zipCode;
        case 'bls':
          return src.params.seriesId === dataset.params.seriesId;
        case 'noaa':
          return src.params.queryType === dataset.params.queryType
            && normalizeNoaaStationId(src.params.stationId) === normalizeNoaaStationId(dataset.params.stationId);
        case 'worldbank':
          return src.params.indicatorType === dataset.params.indicatorType && src.params.countryCode === dataset.params.countryCode;
        case 'openmeteo': {
          const srcLoc = src.params.location as { lat: number; lon: number } | undefined;
          const dsLoc = dataset.params.location as { lat: number; lon: number } | undefined;
          return !!srcLoc && !!dsLoc && Math.abs(srcLoc.lat - dsLoc.lat) < 0.1 && Math.abs(srcLoc.lon - dsLoc.lon) < 0.1;
        }
        case 'frankfurter':
          return src.params.currency === dataset.params.currency;
        case 'feargreed':
          return true; // Only one Fear & Greed index
        case 'defillama':
          return src.params.target === dataset.params.target;
        case 'npm':
          return src.params.packageName === dataset.params.packageName;
        case 'blockchain':
          return src.params.metric === dataset.params.metric;
        case 'pypi':
          return src.params.packageName === dataset.params.packageName;
        case 'arxiv':
          return src.params.category === dataset.params.category;
        case 'co2':
          return true;  // Single global CO2 series
        case 'ecb_sdw':
          return src.params.seriesKey === dataset.params.seriesKey;
        case 'solar':
          return true;  // Single solar activity series
        case 'hackernews':
          return src.params.keyword === dataset.params.keyword;
        case 'imf':
          return src.params.indicator === dataset.params.indicator && src.params.countryCode === dataset.params.countryCode;
        case 'crates':
          return src.params.crateName === dataset.params.crateName;
        case 'yahoo': return src.params.symbol === dataset.params.symbol;
        case 'eia': return src.params.fuelType === dataset.params.fuelType;
        case 'methane': return true; // Single global series
        case 'mta': return src.params.series === dataset.params.series;
        case 'kpindex': return true; // Single global series
        case 'fao': return src.params.commodity === dataset.params.commodity;
        default: return false;
      }
    }) ?? null;
  }, [dataSources]);

  const getQuestionSources = useCallback((question: (typeof EXAMPLE_QUESTIONS)[0]): DataSourceDef[] => {
    const resolved: DataSourceDef[] = [];

    for (const ds of question.datasets) {
      const match = findMatchingSource(ds);
      if (match) {
        resolved.push(match);
        continue;
      }

      // Fallback: pick any supported source for that provider so the UI always maps to chips.
      const fallback = dataSources.find((s) => s.provider === ds.provider && s.supported) ?? null;
      if (fallback) resolved.push(fallback);
    }

    // De-dupe by id while preserving order.
    const uniq: DataSourceDef[] = [];
    const seen = new Set<string>();
    for (const s of resolved) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      uniq.push(s);
    }

    // Guarantee at least 2 mapped sources for the UI.
    if (uniq.length < 2) {
      for (const s of dataSources) {
        if (!s.supported) continue;
        if (seen.has(s.id)) continue;
        uniq.push(s);
        seen.add(s.id);
        if (uniq.length >= 2) break;
      }
    }

    return uniq;
  }, [dataSources, findMatchingSource]);

  const previewQuestionSources = useCallback((question: (typeof EXAMPLE_QUESTIONS)[0]) => {
    const sources = getQuestionSources(question);
    setPreviewSourceIds(new Set(sources.map((s) => s.id)));
  }, [getQuestionSources]);

  const clearPreviewQuestionSources = useCallback(() => {
    setPreviewSourceIds(new Set());
  }, []);

  /**
   * Search datasets by free-text query (Tier 1: BoW + lexical).
   * Returns matching DataSourceDefs ranked by relevance.
   */
  const searchDatasets = useCallback((query: string): SearchResult[] => {
    // Get a generous pool, then filter to sources the user can actually fetch
    const KEY_PROVIDERS = ['fred', 'noaa', 'epa', 'bls'];
    const raw = searchIndex.searchCorrelation(query, 4);
    const available = raw.filter(r => {
      const src = dataSources.find(s => s.id === r.entry.id);
      if (!src || !src.supported) return false;
      if (KEY_PROVIDERS.includes(src.provider) && !getApiKey(src.provider as 'fred' | 'noaa' | 'epa' | 'bls')) return false;
      return true;
    });
    return available.slice(0, 3);
  }, [searchIndex, dataSources]);

  const runQuestion = useCallback(async (
    question: (typeof EXAMPLE_QUESTIONS)[0],
    selectedIds?: Set<string>,
    {
      autoplay = false,
      allowDemoFallback = false,
    }: { autoplay?: boolean; allowDemoFallback?: boolean } = {},
  ) => {
    if (!autoplay) {
      setSeries([]);
      stopDemo();
    }

    let matchedSources = getQuestionSources(question);
    if (selectedIds && selectedIds.size > 0) {
      matchedSources = matchedSources.filter((s) => selectedIds.has(s.id));
    }
    if (matchedSources.length === 0) return;

    const newHighlightIds = new Set(matchedSources.map((s) => s.id));
    setHighlightedSourceIds(newHighlightIds);

    // Bundled snapshots stay outside the origin/cache namespace.
    if (autoplay) {
      setIsDemo(true);
      setNotices([]);
      const collected: SeriesData[] = [];
      for (let i = 0; i < matchedSources.length; i++) {
        const src = matchedSources[i]!;
        try {
          const snapshot = await getBundledSnapshot(src.id);
          if (snapshot?.t.length) {
            const license = PROVIDER_LICENSES[src.provider] || { type: 'unknown' as const, shareable: false };
            collected.push({
              id: src.id,
              label: src.label,
              timestamps: new Float64Array(snapshot.t),
              values: new Float64Array(snapshot.v),
              color: SERIES_COLORS[i % SERIES_COLORS.length]!,
              source: 'demo',
              provider: src.provider,
              license,
              pointCount: snapshot.t.length,
              loadedAt: Date.now(),
              note: 'Bundled example snapshot; not retrieved from the origin for this run.',
            });
          }
        } catch { /* skip missing */ }
      }
      if (collected.length > 0) replaceSeriesAnimated(collected);
      setStatus(`★ ${question.question}`);
      return;
    }

    // Normal path: full fetch with loading UI
    setStatus(`Loading: ${question.question}`);
    const ids = matchedSources.map((s) => s.id);
    setLoadingIds((prev) => new Set([...prev, ...ids]));

    const collected: SeriesData[] = [];
    await Promise.allSettled(
      matchedSources.map((source, i) => fetchSeries(
        source,
        i,
        (entry) => {
          collected.push(entry);
        },
        { allowDemoFallback, bypassLocalCache: true },
      ))
    );

    if (collected.length > 0) {
      replaceSeriesAnimated(collected);
      setStatus(`★ ${question.question}`);
    } else {
      setStatus('☒ No origin series loaded');
      addNotice('Origin data was unavailable. Choose “Use bundled snapshot” if you want to continue with explicitly labeled example data.');
    }

    setLoadingIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, [addNotice, db, fetchSeries, getQuestionSources, replaceSeriesAnimated, stopDemo]);

  /**
   * Run a free-text query as if it were a question card.
   * Searches for matching datasets, then fetches and displays them.
   */
  const runSearchQuery = useCallback(async (query: string) => {
    const results = searchIndex.searchCorrelation(query, 3);
    if (results.length === 0) return;

    const datasets = results.map(r => ({
      id: r.entry.id,
      label: r.entry.label,
      provider: r.entry.provider,
      params: r.entry.params,
    }));

    const syntheticQuestion = {
      question: query,
      description: `Search: ${results.map(r => r.entry.label).join(' vs ')}`,
      datasets,
    };

    await runQuestion(syntheticQuestion);
  }, [searchIndex, runQuestion]);

  return {
    dataSources,
    sourceMetadataById,
    exampleQuestions: EXAMPLE_QUESTIONS,
    getQuestionSources,

    series,
    setSeries,
    status,
    notices,
    highlightedSourceIds,
    previewSourceIds,
    previewQuestionSources,
    clearPreviewQuestionSources,

    isDragOver,
    setDragOver,
    onDrop,
    ingestFiles,

    loadingIds,
    currentQuery,

    viewMode,
    setViewMode,
    hoverData,
    setHoverData,
    transition,

    taglineVisible,
    setTaglineVisible,
    displayedText,
    fourAnimKey,
    handleLogoClick,
    searchPlaceholder,
    isDemo,
    snapshotAvailable: seedReady,

    peerStatus,

    fetchLog,
    clearFetchLog: () => setFetchLog([]),
    p2pAvailableIds,
    clearNotices: () => setNotices([]),

    walletState,
    walletInfo,
    connectWallet,
    disconnectWallet,

    fetchSeries,
    runQuestion,
    searchDatasets,
    runSearchQuery,
    searchIndex,
    stopDemo,
  };
}
