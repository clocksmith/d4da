#!/usr/bin/env tsx
/**
 * Seed Data Generator
 *
 * Fetches real historical data for the 8 pre-populated example questions
 * and writes public/data/seed.json. Series with missing API keys are skipped
 * gracefully — the app falls back to live fetch for those.
 *
 * Usage:
 *   npm run seed:generate
 *
 * Optional env vars (series skipped if absent):
 *   FRED_API_KEY        — https://fred.stlouisfed.org/docs/api/api_key.html
 *   NOAA_TOKEN          — https://www.ncdc.noaa.gov/cdo-web/token
 *   BLS_API_KEY         — https://www.bls.gov/developers/
 *   EPA_API_KEY         — https://aqs.epa.gov/aqsweb/documents/data_api.html
 *   GITHUB_TOKEN        — optional, raises rate limit
 */

import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

const OUT = join(process.cwd(), 'public', 'data', 'seed.json');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slug(days: number): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

async function fetchJSON(url: string, headers?: Record<string, string>): Promise<unknown> {
  const resp = await fetch(url, { headers: { 'User-Agent': 'd4da-seed/1.0', ...headers } });
  if (!resp.ok) throw new Error(`${resp.status} ${resp.url}`);
  return resp.json();
}

interface Point { t: number; v: number }

// ---------------------------------------------------------------------------
// Per-provider fetchers
// ---------------------------------------------------------------------------

async function fetchCoinbase(productId: string, days: number): Promise<Point[]> {
  // Coinbase Advanced Trade candles endpoint, daily granularity
  const end = Math.floor(Date.now() / 1000);
  const start = end - days * 86400;
  // Coinbase paginates to max 300 candles — fetch in chunks if needed
  const chunkDays = 300;
  const points: Point[] = [];
  for (let chunkStart = start; chunkStart < end; chunkStart += chunkDays * 86400) {
    const chunkEnd = Math.min(chunkStart + chunkDays * 86400, end);
    const url = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=86400&start=${chunkStart}&end=${chunkEnd}`;
    const candles = (await fetchJSON(url)) as number[][];
    // [time, low, high, open, close, volume]
    for (const c of candles) {
      if (c[0] && c[4] !== undefined) points.push({ t: c[0] * 1000, v: c[4] });
    }
  }
  return points.sort((a, b) => a.t - b.t);
}

async function fetchFearGreed(days: number): Promise<Point[]> {
  const data = (await fetchJSON(`https://api.alternative.me/fng/?limit=${days}&format=json`)) as {
    data: Array<{ value: string; timestamp: string }>;
  };
  return data.data
    .map((d) => ({ t: parseInt(d.timestamp) * 1000, v: parseFloat(d.value) }))
    .sort((a, b) => a.t - b.t);
}

async function fetchDefiLlamaTVL(): Promise<Point[]> {
  const data = (await fetchJSON('https://api.llama.fi/v2/historicalChainTvl')) as Array<{
    date: number;
    tvl: number;
  }>;
  return data.map((d) => ({ t: d.date * 1000, v: d.tvl })).sort((a, b) => a.t - b.t);
}

async function fetchFred(seriesId: string, days: number): Promise<Point[]> {
  const key = process.env.FRED_API_KEY;
  if (!key) { console.warn(`  skip: FRED_API_KEY not set`); return []; }
  const { start } = slug(days);
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&observation_start=${start}&api_key=${key}&file_type=json`;
  const data = (await fetchJSON(url)) as { observations: Array<{ date: string; value: string }> };
  return data.observations
    .filter((o) => o.value !== '.')
    .map((o) => ({ t: new Date(o.date).getTime(), v: parseFloat(o.value) }));
}

async function fetchFrankfurter(currency: string, days: number): Promise<Point[]> {
  const { start, end } = slug(days);
  const url = `https://api.frankfurter.app/${start}..${end}?from=USD&to=${currency}`;
  const data = (await fetchJSON(url)) as { rates: Record<string, Record<string, number>> };
  return Object.entries(data.rates)
    .map(([date, rates]) => ({ t: new Date(date).getTime(), v: rates[currency] ?? 0 }))
    .sort((a, b) => a.t - b.t);
}

async function fetchNpm(packageName: string, days: number): Promise<Point[]> {
  const { start, end } = slug(days);
  const url = `https://api.npmjs.org/downloads/range/${start}:${end}/${encodeURIComponent(packageName)}`;
  const data = (await fetchJSON(url)) as { downloads: Array<{ day: string; downloads: number }> };
  return (data.downloads ?? []).map((d) => ({ t: new Date(d.day).getTime(), v: d.downloads }));
}

async function fetchBlockchain(metric: string): Promise<Point[]> {
  const url = `https://api.blockchain.info/charts/${metric}?timespan=2years&format=json&cors=true`;
  const data = (await fetchJSON(url)) as { values: Array<{ x: number; y: number }> };
  return (data.values ?? []).map((d) => ({ t: d.x * 1000, v: d.y }));
}

async function fetchPyPI(packageName: string): Promise<Point[]> {
  const url = `https://pypistats.org/api/packages/${encodeURIComponent(packageName)}/overall?mirrors=false`;
  const data = (await fetchJSON(url)) as { data: Array<{ category: string; date: string; downloads: number }> };
  return (data.data ?? [])
    .filter((d) => d.category === 'without_mirrors')
    .map((d) => ({ t: new Date(d.date).getTime(), v: d.downloads }))
    .sort((a, b) => a.t - b.t);
}

async function fetchCO2(): Promise<Point[]> {
  const url = 'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_daily_mlo.csv';
  const resp = await fetch(url, { headers: { 'User-Agent': 'd4da-seed/1.0' } });
  if (!resp.ok) return [];
  const text = await resp.text();
  const points: Point[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) continue;
    const year = parseInt(parts[0] ?? '', 10);
    const month = parseInt(parts[1] ?? '', 10);
    const day = parseInt(parts[2] ?? '', 10);
    const co2 = parseFloat(parts[4] ?? '');
    if (isNaN(year) || isNaN(month) || isNaN(day) || isNaN(co2) || co2 < 0) continue;
    points.push({ t: new Date(Date.UTC(year, month - 1, day)).getTime(), v: co2 });
  }
  return points.sort((a, b) => a.t - b.t);
}

async function fetchECB(seriesKey: string): Promise<Point[]> {
  const parts = seriesKey.split('/');
  const flowRef = parts[0] ?? 'FM';
  const key = parts[1] ?? seriesKey;
  const url = `https://data-api.ecb.europa.eu/service/data/${flowRef}/${key}?format=jsondata&detail=dataonly`;
  const data = (await fetchJSON(url, { Accept: 'application/json' })) as {
    dataSets: Array<{ series: Record<string, { observations: Record<string, number[]> }> }>;
    structure: { dimensions: { observation: Array<{ id: string; values: Array<{ id: string }> }> } };
  };
  const dataset = data.dataSets[0];
  const structure = data.structure;
  if (!dataset || !structure) return [];
  const timeDim = structure.dimensions.observation.find((d) => d.id === 'TIME_PERIOD');
  const timePeriods = timeDim?.values ?? [];
  const firstKey = Object.keys(dataset.series)[0];
  if (!firstKey) return [];
  const observations = dataset.series[firstKey]?.observations ?? {};
  const points: Point[] = [];
  for (const [idx, vals] of Object.entries(observations)) {
    const period = timePeriods[parseInt(idx, 10)];
    const value = vals[0];
    if (!period || value === undefined) continue;
    const periodId = period.id ?? '';
    let t: number;
    if (/^\d{4}-\d{2}-\d{2}$/.test(periodId)) t = new Date(periodId).getTime();
    else if (/^\d{4}-\d{2}$/.test(periodId)) t = new Date(`${periodId}-01`).getTime();
    else if (/^\d{4}$/.test(periodId)) t = new Date(`${periodId}-01-01`).getTime();
    else continue;
    if (!isNaN(t)) points.push({ t, v: value });
  }
  return points.sort((a, b) => a.t - b.t);
}

async function fetchSolar(): Promise<Point[]> {
  const url = 'https://services.swpc.noaa.gov/json/solar-cycle/observed-solar-cycle-indices.json';
  const data = (await fetchJSON(url)) as Array<{ 'time-tag': string; ssn: number }>;
  return data
    .filter((d) => /^\d{4}-\d{2}$/.test(d['time-tag']) && d.ssn >= 0)
    .map((d) => ({ t: new Date(`${d['time-tag']}-01`).getTime(), v: d.ssn }))
    .sort((a, b) => a.t - b.t);
}

async function fetchHackerNews(keyword: string, weeks: number): Promise<Point[]> {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const points: Point[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const weekStart = now - (i + 1) * weekMs;
    const weekEnd = now - i * weekMs;
    const startUnix = Math.floor(weekStart / 1000);
    const endUnix = Math.floor(weekEnd / 1000);
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(keyword)}&tags=story&numericFilters=created_at_i>${startUnix},created_at_i<${endUnix}&hitsPerPage=0`;
    const data = (await fetchJSON(url)) as { nbHits: number };
    points.push({ t: weekStart, v: data.nbHits });
    // Small delay to be respectful of rate limits
    if (i > 0) await new Promise((r) => setTimeout(r, 150));
  }
  return points;
}

async function fetchIMF(indicator: string, countryCode: string): Promise<Point[]> {
  const url = `https://www.imf.org/external/datamapper/api/v1/${encodeURIComponent(indicator)}/${encodeURIComponent(countryCode)}`;
  const data = (await fetchJSON(url, { Accept: 'application/json' })) as {
    values: Record<string, Record<string, Record<string, number | null>>>;
  };
  const countryData = data.values[indicator]?.[countryCode] ?? {};
  return Object.entries(countryData)
    .filter(([, v]) => v !== null)
    .map(([year, v]) => ({ t: new Date(Date.UTC(parseInt(year, 10), 0, 1)).getTime(), v: v as number }))
    .sort((a, b) => a.t - b.t);
}

async function fetchCrates(crateName: string): Promise<Point[]> {
  const url = `https://crates.io/api/v1/crates/${encodeURIComponent(crateName)}/downloads`;
  const data = (await fetchJSON(url, { 'User-Agent': 'd4da-seed/1.0 (https://github.com/d4da)' })) as {
    version_downloads: Array<{ version: string; downloads: number; date: string }>;
  };
  const dailyTotals = new Map<string, number>();
  for (const vd of data.version_downloads ?? []) {
    dailyTotals.set(vd.date, (dailyTotals.get(vd.date) ?? 0) + vd.downloads);
  }
  return Array.from(dailyTotals.entries())
    .map(([date, v]) => ({ t: new Date(date).getTime(), v }))
    .sort((a, b) => a.t - b.t);
}

async function fetchWikipedia(article: string, days: number): Promise<Point[]> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const encoded = encodeURIComponent(article.replace(/ /g, '_'));
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/all-agents/${encoded}/daily/${fmt(start)}/${fmt(end)}`;
  const data = (await fetchJSON(url)) as { items: Array<{ timestamp: string; views: number }> };
  return (data.items ?? []).map((d) => ({
    t: new Date(`${d.timestamp.slice(0, 4)}-${d.timestamp.slice(4, 6)}-${d.timestamp.slice(6, 8)}`).getTime(),
    v: d.views,
  }));
}

async function fetchUsgsEarthquakeCount(days: number): Promise<Point[]> {
  const { start, end } = slug(days);
  const url = `https://earthquake.usgs.gov/fdsnws/event/1/count?format=geojson&starttime=${start}&endtime=${end}&minmagnitude=4.5&groupby=day`;
  // USGS count endpoint with groupby=day
  const url2 = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}&endtime=${end}&minmagnitude=4.5`;
  const data = (await fetchJSON(url2)) as { features: Array<{ properties: { time: number } }> };
  // Group by day
  const counts: Record<string, number> = {};
  for (const f of data.features) {
    const day = new Date(f.properties.time).toISOString().slice(0, 10);
    counts[day] = (counts[day] ?? 0) + 1;
  }
  return Object.entries(counts)
    .map(([day, count]) => ({ t: new Date(day).getTime(), v: count }))
    .sort((a, b) => a.t - b.t);
}

async function fetchGitHubCommitActivity(repo: string): Promise<Point[]> {
  const headers: Record<string, string> = {};
  const token = process.env.GITHUB_TOKEN;
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const url = `https://api.github.com/repos/${repo}/stats/commit_activity`;
  const data = (await fetchJSON(url, headers)) as Array<{ week: number; total: number }>;
  if (!Array.isArray(data)) return [];
  return data
    .filter((w) => w.total > 0)
    .map((w) => ({ t: w.week * 1000, v: w.total }));
}

async function fetchOpenMeteo(lat: number, lon: number, days: number): Promise<Point[]> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${fmt(start)}&end_date=${fmt(end)}&daily=temperature_2m_mean&timezone=UTC`;
  const data = (await fetchJSON(url)) as { daily: { time: string[]; temperature_2m_mean: (number | null)[] } };
  return data.daily.time
    .map((d, i) => ({ t: new Date(d).getTime(), v: data.daily.temperature_2m_mean[i] ?? 0 }))
    .filter((p) => p.v !== 0);
}

async function fetchCdcFluView(): Promise<Point[]> {
  // CDC FluView ILINet data via the CDC GRASP API (public, no key required)
  const url = 'https://gis.cdc.gov/grasp/fluview/fluportaldashboard.html';
  // Use the public JSON endpoint for national ILI data
  const apiUrl = 'https://gis.cdc.gov/grasp/FluView/FluViewPhase2CustomDownload/GetPhase2CustomDownloadData';
  const body = JSON.stringify({
    AppVersion: 'Public',
    DatasourceDT: [{ ID: 1, Name: 'ILINet' }],
    RegionTypeId: 3, // National
    SubRegionsList: [{ ID: 1, Name: 'National' }],
    SeasonsList: [{ ID: 60 }, { ID: 61 }, { ID: 62 }, { ID: 63 }],
  });
  const resp = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!resp.ok) return [];
  const data = (await resp.json()) as {
    ListILI?: Array<{ WEEK: number; YEAR: number; PERCENT_WEIGHTED_ILI: string }>;
  };
  return (data.ListILI ?? [])
    .map((d) => {
      // Convert year+week to approximate date
      const jan1 = new Date(d.YEAR, 0, 1).getTime();
      return { t: jan1 + (d.WEEK - 1) * 7 * 86_400_000, v: parseFloat(d.PERCENT_WEIGHTED_ILI) || 0 };
    })
    .filter((d) => d.v > 0)
    .sort((a, b) => a.t - b.t);
}

async function fetchNoaaTemperature(stationId: string, days: number): Promise<Point[]> {
  const token = process.env.NOAA_TOKEN;
  if (!token) { console.warn('  skip: NOAA_TOKEN not set'); return []; }
  const { start, end } = slug(days);
  const url = `https://www.ncdc.noaa.gov/cdo-web/api/v2/data?datasetid=GHCND&stationid=${stationId}&datatypeid=TAVG&startdate=${start}&enddate=${end}&limit=1000&units=metric`;
  const data = (await fetchJSON(url, { token })) as {
    results?: Array<{ date: string; value: number }>;
  };
  return (data.results ?? []).map((r) => ({ t: new Date(r.date).getTime(), v: r.value / 10 }));
}

async function fetchBlsUnemployment(seriesId: string): Promise<Point[]> {
  const key = process.env.BLS_API_KEY;
  const body = JSON.stringify({ seriesid: [seriesId], startyear: '2023', endyear: '2026', registrationkey: key ?? '' });
  const resp = await fetch('https://api.bls.gov/publicAPI/v2/timeseries/data/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!resp.ok) return [];
  const data = (await resp.json()) as {
    Results?: { series: Array<{ data: Array<{ year: string; periodName: string; value: string }> }> };
  };
  const series = data.Results?.series[0]?.data ?? [];
  return series
    .map((d) => ({
      t: new Date(`${d.periodName} 1, ${d.year}`).getTime(),
      v: parseFloat(d.value),
    }))
    .filter((d) => !isNaN(d.t) && !isNaN(d.v))
    .sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------------------
// Series manifest — maps ID → fetch function
// ID is the slug produced by buildDataSources() from the feed name.
// ---------------------------------------------------------------------------

const SERIES: Array<{
  id: string;
  label: string;
  fetch: () => Promise<Point[]>;
}> = [
  // Q1: crypto fear vs BTC price
  { id: 'bitcoin_usd_coinbase',       label: 'Bitcoin USD (Coinbase)',          fetch: () => fetchCoinbase('BTC-USD', 365) },
  { id: 'crypto_fear_greed_index',    label: 'Crypto Fear & Greed Index',       fetch: () => fetchFearGreed(365) },
  { id: 'defi_global_tvl_defi_llama', label: 'DeFi Global TVL (DeFi Llama)',    fetch: () => fetchDefiLlamaTVL() },

  // Q2: Fed vs currencies + unemployment
  { id: 'federal_funds_effective_rate_fr', label: 'Federal Funds Effective Rate (FRED)', fetch: () => fetchFred('DFF', 365) },
  { id: 'eur_usd_exchange_rate_ecb',   label: 'EUR/USD Exchange Rate (ECB)',     fetch: () => fetchFrankfurter('EUR', 365) },
  { id: 'jpy_usd_exchange_rate_ecb',   label: 'JPY/USD Exchange Rate (ECB)',     fetch: () => fetchFrankfurter('JPY', 365) },
  { id: 'gbp_usd_exchange_rate_ecb',   label: 'GBP/USD Exchange Rate (ECB)',     fetch: () => fetchFrankfurter('GBP', 365) },
  { id: 'unemployment_rate_bls',       label: 'Unemployment Rate (BLS)',         fetch: () => fetchBlsUnemployment('LNS14000000') },

  // Q3: AI hype vs adoption
  { id: 'ai_interest_wikipedia',      label: 'AI Interest (Wikipedia)',         fetch: () => fetchWikipedia('Artificial intelligence', 365) },
  { id: 'npm_downloads_openai_sdk',   label: 'NPM Downloads: OpenAI SDK',       fetch: () => fetchNpm('openai', 365) },

  // Q4: weather + health + air
  { id: 'nyc_daily_temperature_noaa', label: 'NYC Daily Temperature (NOAA)',    fetch: () => fetchNoaaTemperature('GHCND:USW00094728', 365) },
  { id: 'fluview_ili_rates_cdc',      label: 'FluView ILI Rates (CDC)',         fetch: () => fetchCdcFluView() },


  // Q5: dev ecosystem
  { id: 'npm_downloads_react',        label: 'NPM Downloads: React',            fetch: () => fetchNpm('react', 365) },
  { id: 'npm_downloads_typescript',   label: 'NPM Downloads: TypeScript',       fetch: () => fetchNpm('typescript', 365) },
  { id: 'ethereum_usd_coinbase',      label: 'Ethereum USD (Coinbase)',         fetch: () => fetchCoinbase('ETH-USD', 365) },

  // Q6: quakes + markets
  { id: 'daily_earthquake_count_usgs', label: 'Daily Earthquake Count (USGS)', fetch: () => fetchUsgsEarthquakeCount(365) },

  // Q7: open source builders — BTC dev + ETH dev + BTC price (ETH dev new)
  { id: 'bitcoin_core_development_githu', label: 'Bitcoin Core Development (GitHub)', fetch: () => fetchGitHubCommitActivity('bitcoin/bitcoin') },
  { id: 'ethereum_development_github',    label: 'Ethereum Development (GitHub)',      fetch: () => fetchGitHubCommitActivity('ethereum/go-ethereum') },

  // Q8: zero-correlation baseline — quakes already seeded above; add EUR/JPY already seeded above

  // New catalog entries (not in any question but useful for exploration)
  { id: 'nyc_daily_temperature_open_met', label: 'NYC Daily Temperature (Open-Meteo)', fetch: () => fetchOpenMeteo(40.7128, -74.0060, 365) },
  { id: 'npm_downloads_langchain',        label: 'NPM Downloads: LangChain',           fetch: () => fetchNpm('langchain', 365) },
  { id: 'ethereum_interest_wikipedia',    label: 'Ethereum Interest (Wikipedia)',       fetch: () => fetchWikipedia('Ethereum', 365) },

  // Blockchain.info
  { id: 'bitcoin_hash_rate_blockchain_i', label: 'Bitcoin Hash Rate (blockchain.info)',          fetch: () => fetchBlockchain('hash-rate') },
  { id: 'bitcoin_daily_transactions_blo', label: 'Bitcoin Daily Transactions (blockchain.info)', fetch: () => fetchBlockchain('n-transactions') },
  { id: 'bitcoin_mining_difficulty_bloc', label: 'Bitcoin Mining Difficulty (blockchain.info)',  fetch: () => fetchBlockchain('difficulty') },

  // PyPI
  { id: 'pypi_downloads_pytorch',         label: 'PyPI Downloads: PyTorch',            fetch: () => fetchPyPI('torch') },
  { id: 'pypi_downloads_numpy',           label: 'PyPI Downloads: NumPy',              fetch: () => fetchPyPI('numpy') },
  { id: 'pypi_downloads_openai_sdk',      label: 'PyPI Downloads: OpenAI SDK',         fetch: () => fetchPyPI('openai') },

  // CO2
  { id: 'mauna_loa_co2_noaa_gml',         label: 'Mauna Loa CO2 (NOAA GML)',           fetch: () => fetchCO2() },

  // ECB
  { id: 'ecb_deposit_facility_rate',      label: 'ECB Deposit Facility Rate',          fetch: () => fetchECB('FM/B.U2.EUR.1M_RATE.MR.A') },
  { id: 'euribor_3_month_rate_ecb',       label: 'EURIBOR 3-Month Rate (ECB)',         fetch: () => fetchECB('FM/B.U2.EUR.3M_EURIBOR3MD_.R.A') },

  // Solar
  { id: 'solar_activity_sunspot_number_', label: 'Solar Activity: Sunspot Number (NOAA SWPC)', fetch: () => fetchSolar() },

  // HackerNews
  { id: 'hn_stories_bitcoin_algolia',     label: 'HN Stories: Bitcoin (Algolia)',      fetch: () => fetchHackerNews('bitcoin', 52) },
  { id: 'hn_stories_openai_algolia',      label: 'HN Stories: OpenAI (Algolia)',       fetch: () => fetchHackerNews('openai', 52) },
  { id: 'hn_stories_rust_language_algol', label: 'HN Stories: Rust Language (Algolia)', fetch: () => fetchHackerNews('rust', 52) },

  // IMF
  { id: 'us_real_gdp_growth_imf',         label: 'US Real GDP Growth (IMF)',           fetch: () => fetchIMF('NGDP_RPCH', 'USA') },
  { id: 'china_real_gdp_growth_imf',      label: 'China Real GDP Growth (IMF)',        fetch: () => fetchIMF('NGDP_RPCH', 'CHN') },
  { id: 'world_inflation_rate_imf',       label: 'World Inflation Rate (IMF)',         fetch: () => fetchIMF('PCPIPCH', 'WORLD') },

  // Crates.io
  { id: 'crates_io_downloads_tokio',      label: 'Crates.io Downloads: Tokio',        fetch: () => fetchCrates('tokio') },
  { id: 'crates_io_downloads_serde',      label: 'Crates.io Downloads: Serde',        fetch: () => fetchCrates('serde') },
];

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log('Generating seed data...\n');
  mkdirSync(join(process.cwd(), 'public', 'data'), { recursive: true });

  const output: Array<{ id: string; t: number[]; v: number[] }> = [];

  for (const s of SERIES) {
    process.stdout.write(`  ${s.label}... `);
    try {
      const points = await s.fetch();
      if (points.length === 0) {
        console.log('(skipped)');
        continue;
      }
      output.push({ id: s.id, t: points.map((p) => p.t), v: points.map((p) => p.v) });
      console.log(`${points.length} points`);
    } catch (err) {
      console.log(`FAILED: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const seedFile = {
    version: 1,
    generated: new Date().toISOString(),
    series: output,
  };

  writeFileSync(OUT, JSON.stringify(seedFile));
  console.log(`\nWrote ${output.length} series to ${OUT}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
