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
  {
    question: 'Does the internet notice a solar storm?',
    description: 'Daily geomagnetic activity beside Aurora pageviews. A full year of sky events and human attention.',
    datasets: [
      { id: 'kp_geomagnetic_index_gfz_potsd', label: 'Geomagnetic activity', provider: 'kpindex', params: { years: 5 } },
      { id: 'aurora_attention_wikipedia', label: 'Aurora attention', provider: 'wikipedia', params: { article: 'Aurora', agent: 'user' } },
    ],
  },
  {
    question: 'Does earthquake attention outlast the shaking?',
    description: 'Cataloged M4.5+ earthquakes versus Earthquake pageviews. Compare the spikes and the quiet stretches.',
    datasets: [
      { id: 'daily_earthquake_count_usgs', label: 'Daily earthquakes', provider: 'usgs', params: { queryType: 'daily_count', minMagnitude: 4.5 } },
      { id: 'earthquake_attention_wikipedia', label: 'Earthquake attention', provider: 'wikipedia', params: { article: 'Earthquake', agent: 'user' } },
    ],
  },
  {
    question: 'How do energy prices and interest rates move?',
    description: 'Compare WTI spot prices with the effective federal funds rate.',
    datasets: [
      { id: 'wti_crude_oil_price_fred', label: 'WTI spot price', provider: 'fred', params: { seriesId: 'DCOILWTICO' } },
      { id: 'federal_funds_effective_rate_f', label: 'Federal funds rate', provider: 'fred', params: { seriesId: 'DFF' } },
    ],
  },
  {
    question: 'What changes with the weather?',
    description: 'Explore New York temperature reanalysis beside WTI spot prices.',
    datasets: [
      { id: 'nyc_daily_temperature_open_met', label: 'NYC temperature', provider: 'openmeteo', params: { location: { lat: 40.7128, lon: -74.006, name: 'New York City' }, days: 365 } },
      { id: 'wti_crude_oil_price_fred', label: 'WTI spot price', provider: 'fred', params: { seriesId: 'DCOILWTICO' } },
    ],
  },
  {
    question: 'When does attention to AI change?',
    description: 'Compare public AI pageviews and interest-rate history. Association does not establish a cause.',
    datasets: [
      { id: 'ai_interest_wikipedia', label: 'AI pageviews', provider: 'wikipedia', params: { article: 'Artificial intelligence', days: 90 } },
      { id: 'federal_funds_effective_rate_f', label: 'Federal funds rate', provider: 'fred', params: { seriesId: 'DFF' } },
    ],
  },
  {
    question: 'Which patterns are seasonal?',
    description: 'Explore daily temperature and AI pageviews with different rhythms.',
    datasets: [
      { id: 'nyc_daily_temperature_open_met', label: 'NYC temperature', provider: 'openmeteo', params: { location: { lat: 40.7128, lon: -74.006, name: 'New York City' }, days: 365 } },
      { id: 'ai_interest_wikipedia', label: 'AI pageviews', provider: 'wikipedia', params: { article: 'Artificial intelligence', days: 90 } },
    ],
  },
];

export const SEARCH_PLACEHOLDERS = [
  'NYC Open-Meteo vs AI pageviews…',
  'oil prices vs interest rates…',
  'Search a topic, place or dataset…',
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
