/**
 * File ingestion utilities for drag-and-drop interface
 * Phase 1: Air-gap bridge for Parquet/CSV/JSON files
 */
import { parseCsvFields } from './csv';
import type { BiTemporalPoint } from './types';

/** Return null for the supported legacy format, which still goes through DuckDB. */
export function parseExplorerCsv(text: string, seriesId: string, ingestTime: number): BiTemporalPoint[] | null {
  const [header, ...rows] = parseCsvFields(text);
  const columns = header?.map(value => value.trim());
  if (columns?.includes('t_event') && columns.includes('t_ingest') && columns.includes('value')) return null;

  if (columns?.join(',') !== 'date,value' && columns?.join(',') !== 'date,value,source_release') {
    throw new Error('Use a CSV with date,value headers (for example, 2025-01-01,42).');
  }
  if (!rows.length || rows.length > 100_000) throw new Error('Use a CSV with 1 to 100,000 data rows.');
  const dates = new Set<number>();
  return rows.flatMap((fields, index) => {
    const row = index + 2;
    if (fields.length !== columns.length) throw new Error(`Row ${row} has the wrong number of columns.`);
    const [date, rawValue, release] = fields.map(value => value.trim());
    const eventTime = csvTime(date);
    if (!Number.isFinite(eventTime)) throw new Error(`Row ${row} needs a date such as 2025-01-01 or a timestamp with a time zone.`);
    if (!rawValue) return [];
    const value = Number(rawValue);
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(rawValue) || !Number.isFinite(value)) {
      throw new Error(`Row ${row} needs a finite numeric value.`);
    }
    if (dates.has(eventTime)) throw new Error(`Row ${row} repeats a date. Use one value per date.`);
    dates.add(eventTime);
    const sourceReleaseTime = release ? csvTime(release, true) : null;
    if (sourceReleaseTime !== null && !Number.isFinite(sourceReleaseTime)) {
      throw new Error(`Row ${row} needs a valid source release date or timestamp with a time zone.`);
    }
    return { seriesId, eventTime, ingestTime, value, sourceReleaseTime };
  });
}

function csvTime(value: string, endOfDay = false): number {
  const day = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!day || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) return NaN;
  if (value === day) return Date.parse(day + (endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'));
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    ? Date.parse(value)
    : NaN;
}

export function preventDefaults(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Demo waveform types - 4 basic waveforms that rotate in sync with taglines
 */
export type DemoWaveform = 'sine' | 'square' | 'sawtooth' | 'harmonic';

/**
 * All available demo waveforms (4 to match D4DA)
 */
export const DEMO_WAVEFORMS: DemoWaveform[] = ['sine', 'square', 'sawtooth', 'harmonic'];

/**
 * Labels for each waveform type
 */
export const WAVEFORM_LABELS: Record<DemoWaveform, string> = {
  sine: 'Sine Wave',
  square: 'Square Wave',
  sawtooth: 'Sawtooth Wave',
  harmonic: 'Harmonic Wave',
};

/**
 * Helper to generate demo data for testing
 * Generates 4 basic waveforms - continuous cycles that tile seamlessly
 */
export function generateDemoData(
  count: number = 1000,
  waveform: DemoWaveform = 'sine'
): {
  eventTime: number;
  ingestTime: number;
  value: number;
}[] {
  const now = Date.now();
  // Use exactly 4 complete cycles so they tile perfectly
  const cycles = 4;

  switch (waveform) {
    case 'sine':
      return generateSine(count, now, cycles);
    case 'square':
      return generateSquare(count, now, cycles);
    case 'sawtooth':
      return generateSawtooth(count, now, cycles);
    case 'harmonic':
      return generateHarmonic(count, now, cycles);
    default:
      return generateSine(count, now, cycles);
  }
}

// Simple sine wave - continuous cycling
function generateSine(count: number, now: number, cycles: number) {
  const data: { eventTime: number; ingestTime: number; value: number }[] = [];

  for (let i = 0; i < count; i++) {
    const t = (i / count) * cycles * Math.PI * 2;
    data.push({
      eventTime: now - (count - i) * 60000,
      ingestTime: now,
      value: 500 + 400 * Math.sin(t),
    });
  }
  return data;
}

// Square wave - continuous cycling
function generateSquare(count: number, now: number, cycles: number) {
  const data: { eventTime: number; ingestTime: number; value: number }[] = [];

  for (let i = 0; i < count; i++) {
    const phase = ((i / count) * cycles) % 1;
    data.push({
      eventTime: now - (count - i) * 60000,
      ingestTime: now,
      value: phase < 0.5 ? 800 : 200,
    });
  }
  return data;
}

// Sawtooth wave - continuous cycling
function generateSawtooth(count: number, now: number, cycles: number) {
  const data: { eventTime: number; ingestTime: number; value: number }[] = [];

  for (let i = 0; i < count; i++) {
    const phase = ((i / count) * cycles) % 1;
    data.push({
      eventTime: now - (count - i) * 60000,
      ingestTime: now,
      value: 200 + 600 * phase,
    });
  }
  return data;
}

// Harmonic wave - sum of integer harmonics for complex but tileable waveform
// Uses integer frequency multipliers so it tiles perfectly at cycle boundaries
function generateHarmonic(count: number, now: number, cycles: number) {
  const data: { eventTime: number; ingestTime: number; value: number }[] = [];

  // Integer harmonics (1, 2, 3, 5, 7) tile perfectly
  // Phase offsets are fractions of 2*pi that still allow perfect tiling
  const harmonics = [
    { freq: 1, amp: 1.0, phase: 0 },
    { freq: 2, amp: 0.5, phase: Math.PI / 4 },
    { freq: 3, amp: 0.3, phase: Math.PI / 2 },
    { freq: 5, amp: 0.15, phase: Math.PI },
    { freq: 7, amp: 0.08, phase: 3 * Math.PI / 2 },
  ];

  // Pre-calculate the max possible value for normalization
  const maxAmp = harmonics.reduce((sum, h) => sum + h.amp, 0);

  for (let i = 0; i < count; i++) {
    const t = (i / count) * cycles * Math.PI * 2;
    let value = 0;
    for (const h of harmonics) {
      value += Math.sin(t * h.freq + h.phase) * h.amp;
    }
    // Normalize to 0-1 range then scale
    const normalized = (value / maxAmp + 1) / 2;
    data.push({
      eventTime: now - (count - i) * 60000,
      ingestTime: now,
      value: 200 + 600 * normalized,
    });
  }
  return data;
}
