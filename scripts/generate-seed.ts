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

async function fetchYahoo(symbol: string, days: number): Promise<Point[]> {
  const range = days <= 30 ? '1mo' : days <= 90 ? '3mo' : days <= 180 ? '6mo' : '1y';
  const encoded = encodeURIComponent(symbol);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=${range}`;
  const data = (await fetchJSON(url)) as {
    chart: { result: Array<{ timestamp: number[]; indicators: { quote: Array<{ close: (number | null)[] }> } }> };
  };
  const result = data.chart?.result?.[0];
  if (!result) return [];
  const timestamps = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  return timestamps
    .map((t, i) => ({ t: t * 1000, v: closes[i] ?? 0 }))
    .filter((p) => p.v !== 0);
}

async function fetchKpIndex(years: number): Promise<Point[]> {
  const end = new Date();
  const start = new Date(end.getTime() - years * 365.25 * 86_400_000);

  // Try JSON API first, fall back to the historical text file if the API is down.
  try {
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const url = `https://kp.gfz-potsdam.de/app/json/?start=${fmt(start)}&end=${fmt(end)}&index=Kp`;
    const data = (await fetchJSON(url)) as Array<{ datetime: string; Kp: number }>;
    if (Array.isArray(data) && data.length > 0) {
      const daily = new Map<string, number>();
      for (const d of data) {
        const day = d.datetime.slice(0, 10);
        daily.set(day, Math.max(daily.get(day) ?? 0, d.Kp));
      }
      return Array.from(daily.entries())
        .map(([day, v]) => ({ t: new Date(day).getTime(), v }))
        .sort((a, b) => a.t - b.t);
    }
  } catch { /* JSON API down — try text file fallback */ }

  // Fallback: parse the full historical text file (CC BY 4.0, GFZ Potsdam)
  const resp = await fetch('https://kp.gfz-potsdam.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt', {
    headers: { 'User-Agent': 'd4da-seed/1.0' },
  });
  if (!resp.ok) return [];
  const text = await resp.text();
  const startMs = start.getTime();
  const daily = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || line.trim() === '') continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 22) continue;
    const y = parseInt(parts[0]!, 10);
    const m = parseInt(parts[1]!, 10) - 1;
    const d = parseInt(parts[2]!, 10);
    const dt = new Date(Date.UTC(y, m, d));
    if (dt.getTime() < startMs) continue;
    // Kp1..Kp8 are columns index 5..12 (0-based after YYYY MM DD days days_m Bsr dB)
    // Actually: YYYY MM DD days days_m Bsr dB Kp1 Kp2 ... Kp8
    // indices:  0    1  2  3    4      5   6  7   8       14
    let maxKp = -1;
    for (let i = 7; i <= 14; i++) {
      const kp = parseFloat(parts[i] ?? '-1');
      if (kp >= 0 && kp > maxKp) maxKp = kp;
    }
    if (maxKp >= 0) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      daily.set(key, maxKp);
    }
  }
  return Array.from(daily.entries())
    .map(([day, v]) => ({ t: new Date(day).getTime(), v }))
    .sort((a, b) => a.t - b.t);
}

async function fetchMTA(series: string): Promise<Point[]> {
  const datasetId = 'vxuj-8kew';
  const url = `https://data.ny.gov/resource/${datasetId}.json?$order=date DESC&$limit=2000`;
  const data = (await fetchJSON(url)) as Array<Record<string, string>>;
  const key = series === 'subway' ? 'subways_total_estimated_ridership'
    : series === 'bus' ? 'buses_total_estimated_ridership'
    : 'subways_total_estimated_ridership';
  return data
    .map((d) => ({ t: new Date(d.date ?? '').getTime(), v: parseFloat(d[key] ?? '0') }))
    .filter((p) => !isNaN(p.t) && p.v > 0)
    .sort((a, b) => a.t - b.t);
}

async function fetchArXiv(category: string, months: number): Promise<Point[]> {
  // arXiv OAI-PMH is very slow for bulk. Use the search API with date ranges.
  const points: Point[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i, 0);
    const startStr = start.toISOString().slice(0, 10).replace(/-/g, '');
    const endStr = end.toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://export.arxiv.org/api/query?search_query=cat:${category}+AND+submittedDate:[${startStr}+TO+${endStr}]&max_results=0`;
    const resp = await fetch(url, { headers: { 'User-Agent': 'd4da-seed/1.0' } });
    if (!resp.ok) continue;
    const text = await resp.text();
    const match = text.match(/<opensearch:totalResults[^>]*>(\d+)/);
    const count = match ? parseInt(match[1]!, 10) : 0;
    points.push({ t: start.getTime(), v: count });
    if (i > 0) await new Promise((r) => setTimeout(r, 3000)); // arxiv rate limit: 1 req/3s
  }
  return points;
}

async function fetchFAO(commodity: string): Promise<Point[]> {
  const codes: Record<string, number> = { wheat: 15, maize: 56, rice: 27, coffee: 667, cocoa: 661, sugar: 161, soybean: 236 };
  const code = codes[commodity] ?? 15;
  const url = `https://fenixservices.fao.org/faostat/api/v1/en/data/PP?area=5000&item=${code}&element=5532&year_start=1991&output_type=objects`;
  const data = (await fetchJSON(url)) as { data: Array<{ Year: number; Value: number | null }> };
  return (data.data ?? [])
    .filter((d) => d.Value !== null)
    .map((d) => ({ t: new Date(Date.UTC(d.Year, 0, 1)).getTime(), v: d.Value as number }))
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
  // ===== Autoplay Q1-Q4 (key-free, must all succeed) =====

  // Q1: AI attention -> semis
  { id: 'ai_interest_wikipedia',         label: 'AI Interest (Wikipedia)',            fetch: () => fetchWikipedia('Artificial intelligence', 365) },
  { id: 'npm_downloads_openai_sdk',      label: 'NPM Downloads: OpenAI SDK',         fetch: () => fetchNpm('openai', 365) },
  { id: 's_p_500_index_yahoo_finance',   label: 'S&P 500 Index (Yahoo Finance)',     fetch: () => fetchYahoo('^GSPC', 365) },

  // Q2: geomagnetic stress -> safe havens
  { id: 'kp_geomagnetic_index_gfz_potsd', label: 'Kp Geomagnetic Index (GFZ)',      fetch: () => fetchKpIndex(5) },
  { id: 'gold_futures_yahoo_finance',     label: 'Gold Futures (Yahoo Finance)',     fetch: () => fetchYahoo('GC=F', 365) },
  { id: 'jpy_usd_exchange_rate_ecb',      label: 'JPY/USD Exchange Rate (ECB)',     fetch: () => fetchFrankfurter('JPY', 365) },

  // Q3: commuter flows -> market risk
  { id: 'nyc_subway_daily_ridership_mta', label: 'NYC Subway Daily Ridership (MTA)', fetch: () => fetchMTA('subway') },
  { id: 'cboe_vix_volatility_index_yaho', label: 'CBOE VIX (Yahoo Finance)',        fetch: () => fetchYahoo('^VIX', 365) },
  { id: 'eur_usd_exchange_rate_ecb',      label: 'EUR/USD Exchange Rate (ECB)',     fetch: () => fetchFrankfurter('EUR', 365) },

  // Q4: weather anomalies -> traded assets
  { id: 'nyc_daily_temperature_open_met', label: 'NYC Daily Temperature (Open-Meteo)', fetch: () => fetchOpenMeteo(40.7128, -74.0060, 365) },
  { id: 'wti_crude_oil_futures_yahoo_fi', label: 'WTI Crude Oil (Yahoo Finance)',      fetch: () => fetchYahoo('CL=F', 365) },
  { id: 'gbp_usd_exchange_rate_ecb',      label: 'GBP/USD Exchange Rate (ECB)',       fetch: () => fetchFrankfurter('GBP', 365) },

  // ===== Q5-Q6 (free but not autoplay) =====

  // Q5: research + builder signals -> software repricing
  { id: 'arxiv_monthly_papers_cs_ai',    label: 'arXiv CS.AI Papers',               fetch: () => fetchArXiv('cs.AI', 24) },
  { id: 'pypi_downloads_pytorch',        label: 'PyPI Downloads: PyTorch',           fetch: () => fetchPyPI('torch') },
  // S&P 500 already seeded above

  // Q6: food stress -> currencies + risk
  { id: 'wheat_producer_prices_fao_faos', label: 'Wheat Producer Prices (FAO)',      fetch: () => fetchFAO('wheat') },
  // EUR/USD and WTI Oil already seeded above

  // ===== Q7-Q8 (key-required, may skip) =====

  // Q7: heat -> power + inflation
  { id: 'nyc_daily_temperature_noaa',    label: 'NYC Daily Temperature (NOAA)',     fetch: () => fetchNoaaTemperature('GHCND:USW00094728', 365) },
  // EIA solar requires EIA_API_KEY
  { id: 'consumer_price_index_fred',     label: 'Consumer Price Index (FRED)',       fetch: () => fetchFred('CPIAUCSL', 1825) },

  // Q8: labor -> policy -> markets
  { id: 'unemployment_rate_bls',         label: 'Unemployment Rate (BLS)',           fetch: () => fetchBlsUnemployment('LNS14000000') },
  { id: 'federal_funds_effective_rate_f', label: 'Federal Funds Rate (FRED)',        fetch: () => fetchFred('DFF', 365) },
  // S&P 500 already seeded above

  // ===== Catalog extras (not in any question but useful for exploration) =====

  // Crypto
  { id: 'bitcoin_usd_coinbase',          label: 'Bitcoin USD (Coinbase)',            fetch: () => fetchCoinbase('BTC-USD', 365) },
  { id: 'ethereum_usd_coinbase',         label: 'Ethereum USD (Coinbase)',           fetch: () => fetchCoinbase('ETH-USD', 365) },
  { id: 'crypto_fear_greed_index',       label: 'Crypto Fear & Greed Index',        fetch: () => fetchFearGreed(365) },
  { id: 'defi_global_tvl_defi_llama',    label: 'DeFi Global TVL (DeFi Llama)',     fetch: () => fetchDefiLlamaTVL() },

  // Blockchain.info
  { id: 'bitcoin_hash_rate_blockchain_i', label: 'Bitcoin Hash Rate (blockchain.info)',          fetch: () => fetchBlockchain('hash-rate') },
  { id: 'bitcoin_daily_transactions_blo', label: 'Bitcoin Daily Transactions (blockchain.info)', fetch: () => fetchBlockchain('n-transactions') },

  // NPM
  { id: 'npm_downloads_react',           label: 'NPM Downloads: React',             fetch: () => fetchNpm('react', 365) },
  { id: 'npm_downloads_typescript',      label: 'NPM Downloads: TypeScript',        fetch: () => fetchNpm('typescript', 365) },

  // PyPI
  { id: 'pypi_downloads_numpy',          label: 'PyPI Downloads: NumPy',             fetch: () => fetchPyPI('numpy') },
  { id: 'pypi_downloads_openai_sdk',     label: 'PyPI Downloads: OpenAI SDK',        fetch: () => fetchPyPI('openai') },

  // CO2 + Solar + ECB
  { id: 'mauna_loa_co2_noaa_gml',        label: 'Mauna Loa CO2 (NOAA GML)',         fetch: () => fetchCO2() },
  { id: 'solar_activity_sunspot_number_', label: 'Solar Activity: Sunspot Number',   fetch: () => fetchSolar() },
  { id: 'ecb_deposit_facility_rate',     label: 'ECB Deposit Facility Rate',         fetch: () => fetchECB('FM/B.U2.EUR.1M_RATE.MR.A') },

  // GitHub
  { id: 'bitcoin_core_development_githu', label: 'Bitcoin Core Development (GitHub)', fetch: () => fetchGitHubCommitActivity('bitcoin/bitcoin') },

  // HackerNews
  { id: 'hn_stories_openai_algolia',     label: 'HN Stories: OpenAI (Algolia)',      fetch: () => fetchHackerNews('openai', 52) },

  // IMF
  { id: 'us_real_gdp_growth_imf',        label: 'US Real GDP Growth (IMF)',          fetch: () => fetchIMF('NGDP_RPCH', 'USA') },
  { id: 'world_inflation_rate_imf',      label: 'World Inflation Rate (IMF)',        fetch: () => fetchIMF('PCPIPCH', 'WORLD') },

  // Crates.io
  { id: 'crates_io_downloads_tokio',     label: 'Crates.io Downloads: Tokio',        fetch: () => fetchCrates('tokio') },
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
