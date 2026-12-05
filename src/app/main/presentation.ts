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
