import { parseCsvFields } from './csv.ts';
import type { ObservationRevision } from './types';

type SourceDefinition = { id: string; parser: string; cadence: string; descriptor: { stepMs?: number; rights: { sourceUrl: string } } };
export type SourceRow = Omit<ObservationRevision, 'id' | 'supersedes'>;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid source object');
  return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 100000) throw new Error('Invalid source rows');
  return value;
}
function date(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw new Error('Invalid source date');
  return value;
}
function number(value: unknown): string {
  if (value === null || value === '' || value === '.') return '';
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(value)) || !Number.isFinite(Number(value))) throw new Error('Invalid source value');
  return String(value);
}

/** Shared by captured builds and live ingestion; never fabricates missing observations. */
export function parseSourcePairs(entry: SourceDefinition, raw: Uint8Array): [string, string][] {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(raw).replace(/^\uFEFF/, '');
  let pairs: [string, string][];
  if (entry.parser === 'wikimedia') {
    const items = array(object(JSON.parse(text)).items);
    const article = decodeURIComponent(new URL(entry.descriptor.rights.sourceUrl).pathname.split('/')[9]);
    pairs = items.map(item => {
      const row = object(item);
      if (row.project !== 'en.wikipedia' || row.article !== article || row.access !== 'all-access' || row.agent !== 'user' || row.granularity !== 'daily' || typeof row.timestamp !== 'string' || !/^\d{8}00$/.test(row.timestamp) || typeof row.views !== 'number' || !Number.isSafeInteger(row.views) || row.views < 0) throw new Error('Wikimedia series identity or values changed');
      return [date(row.timestamp.slice(0, 4) + '-' + row.timestamp.slice(4, 6) + '-' + row.timestamp.slice(6, 8)), number(row.views)];
    });
  } else if (entry.parser === 'openmeteo') {
    const data = object(JSON.parse(text));
    const units = object(data.daily_units), daily = object(data.daily);
    if (units.temperature_2m_mean !== '°C' || units.time !== 'iso8601' || data.utc_offset_seconds !== 0 || typeof data.latitude !== 'number' || typeof data.longitude !== 'number' || Math.abs(data.latitude - 40.7128) > 0.2 || Math.abs(data.longitude + 74.006) > 0.2) throw new Error('Weather location, units or timezone changed');
    const times = array(daily.time), values = array(daily.temperature_2m_mean);
    if (times.length !== values.length) throw new Error('Weather array lengths differ');
    pairs = times.map((time, i) => [date(time), number(values[i])]);
  } else {
    const [header, ...lines] = parseCsvFields(text);
    const dateIndex = header.indexOf(entry.parser === 'ecb-csv' ? 'TIME_PERIOD' : 'observation_date');
    const seriesId = new URL(entry.descriptor.rights.sourceUrl).searchParams.get('id');
    const valueIndex = header.indexOf(entry.parser === 'ecb-csv' ? 'OBS_VALUE' : seriesId ?? '');
    if (dateIndex < 0 || valueIndex < 0 || lines.length > 100000) throw new Error('Source CSV schema changed');
    pairs = lines.map(row => {
      if (row.length !== header.length) throw new Error('Source CSV row shape changed');
      if (entry.parser === 'ecb-csv' && (row[header.indexOf('KEY')] !== 'EXR.D.USD.EUR.SP00.A' || row[header.indexOf('FREQ')] !== 'D' || row[header.indexOf('CURRENCY')] !== 'USD' || row[header.indexOf('CURRENCY_DENOM')] !== 'EUR')) throw new Error('ECB series identity changed');
      return [date(row[dateIndex]), number(row[valueIndex])];
    });
  }
  pairs.sort((a, b) => a[0].localeCompare(b[0]));
  if (!pairs.length) throw new Error('Source returned no observations');
  for (let i = 1; i < pairs.length; i++) if (pairs[i][0] === pairs[i - 1][0]) throw new Error('Duplicate source date');
  return pairs;
}

export function sourceRows(entry: SourceDefinition, pairs: [string, string][], through = pairs.at(-1)?.[0]): SourceRow[] {
  if (!through) throw new Error('Missing source cutoff');
  date(through);
  let selected = pairs.filter(([day]) => day <= through);
  if (entry.cadence === 'weekly-last') {
    const weeks = new Map<string, string>();
    for (const [day, value] of selected) {
      if (value === '') continue;
      const friday = new Date(day + 'T00:00:00Z');
      friday.setUTCDate(friday.getUTCDate() + (5 - friday.getUTCDay() + 7) % 7);
      const label = friday.toISOString().slice(0, 10);
      if (label <= through) weeks.set(label, value);
    }
    selected = [...weeks];
  } else {
    // A publisher can include unreleased trailing dates. Internal missing days
    // remain a hard error, rather than silently changing the sampling calendar.
    while (selected.at(-1)?.[1] === '') selected.pop();
  }
  if (!selected.length) throw new Error('Source returned no completed observations');
  for (let i = 0; i < selected.length; i++) {
    if (selected[i][1] === '') throw new Error('Missing source observation');
    if (i && Date.parse(selected[i][0]) - Date.parse(selected[i - 1][0]) !== entry.descriptor.stepMs) throw new Error('Source calendar gap');
  }
  return selected.map(([day, value]) => ({ eventTime: day + 'T00:00:00.000Z', value,
    quality: entry.parser === 'openmeteo' ? 'estimated' : 'reported', sourceRelease: null, releasePrecision: 'unknown' }));
}
