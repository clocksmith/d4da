export const SERIES_COLORS = [
  '#daf902',
  '#7fff7f',
  '#00eeee',
  '#ff6ec7',
  '#bf5fff',
  '#ff9f1c',
  '#00bfff',
  '#ff1493',
];

export const EXAMPLE_QUESTIONS: Array<{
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

export const SEARCH_PLACEHOLDERS = [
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

export const D4DA_TAGLINES: Array<{ text: string; styled: boolean }> = [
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

export const TAGLINE_NO_REPEAT = 16;

export const TAGLINE_AWORD_WEIGHT = 3;

export function pickNextTagline(history: number[]): number {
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
