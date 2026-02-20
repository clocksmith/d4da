/**
 * File ingestion utilities for drag-and-drop interface
 * Phase 1: Air-gap bridge for Parquet/CSV/JSON files
 */
import { DatabaseService } from './db';

export async function handleFileDrop(
  db: DatabaseService,
  fileList: FileList,
  onStatus: (msg: string) => void
): Promise<void> {
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];

    // Generate a series ID from filename
    // Remove extension and convert to snake_case
    const seriesId = file.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    onStatus(`Ingesting ${file.name} as series: ${seriesId}...`);

    try {
      const start = performance.now();
      await db.ingestFile(file, seriesId);
      const duration = performance.now() - start;
      onStatus(`★ Ingested ${file.name} in ${duration.toFixed(0)}ms (series: ${seriesId})`);
    } catch (err) {
      console.error(`Failed to ingest ${file.name}:`, err);
      onStatus(`☒ Failed to ingest ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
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
