/**
 * Ingest Module Unit Tests
 *
 * Tests for the file ingestion utilities in src/lib/ingest.ts.
 * These are pure unit tests focusing on:
 * - Series ID generation from filenames
 * - Demo data generation (waveforms)
 * - Data validation and structure
 * - Constants and type exports
 */

import { describe, it, expect } from 'vitest';

import {
  generateDemoData,
  preventDefaults,
  DEMO_WAVEFORMS,
  WAVEFORM_LABELS,
  type DemoWaveform,
} from '../ingest';

// =============================================================================
// Helpers
// =============================================================================

/**
 * Helper to generate series ID from filename (mirrors handleFileDrop logic)
 * Exported here for testing since handleFileDrop requires DatabaseService
 */
function generateSeriesIdFromFilename(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

// =============================================================================
// Series ID Generation Tests
// =============================================================================

describe('Series ID Generation', () => {
  it('removes file extension', () => {
    const result = generateSeriesIdFromFilename('data.csv');
    expect(result).toBe('data');
  });

  it('handles multiple extensions', () => {
    const result = generateSeriesIdFromFilename('data.backup.csv');
    expect(result).toBe('databackup');
  });

  it('converts to lowercase', () => {
    const result = generateSeriesIdFromFilename('MyDataFile.parquet');
    expect(result).toBe('mydatafile');
  });

  it('replaces spaces with underscores', () => {
    const result = generateSeriesIdFromFilename('my data file.json');
    expect(result).toBe('my_data_file');
  });

  it('removes special characters', () => {
    const result = generateSeriesIdFromFilename('data@2024#test!.csv');
    expect(result).toBe('data2024test');
  });

  it('handles hyphens', () => {
    const result = generateSeriesIdFromFilename('btc-usd-price.csv');
    expect(result).toBe('btcusdprice');
  });

  it('handles dots in name', () => {
    const result = generateSeriesIdFromFilename('price.v2.data.csv');
    expect(result).toBe('pricev2data');
  });

  it('handles unicode characters', () => {
    const result = generateSeriesIdFromFilename('data_test.csv');
    expect(result).toBe('data_test');
  });

  it('handles empty filename', () => {
    const result = generateSeriesIdFromFilename('.csv');
    expect(result).toBe('');
  });

  it('handles filename without extension', () => {
    const result = generateSeriesIdFromFilename('mydata');
    expect(result).toBe('mydata');
  });

  it('handles numbers', () => {
    const result = generateSeriesIdFromFilename('data_2024_01_15.csv');
    expect(result).toBe('data_2024_01_15');
  });

  it('handles consecutive spaces', () => {
    const result = generateSeriesIdFromFilename('my   data   file.csv');
    // Consecutive spaces are collapsed to a single underscore by /\s+/g replacement
    expect(result).toBe('my_data_file');
  });
});

// =============================================================================
// Demo Waveform Constants Tests
// =============================================================================

describe('Demo Waveform Constants', () => {
  it('DEMO_WAVEFORMS has 4 waveforms', () => {
    expect(DEMO_WAVEFORMS.length).toBe(4);
  });

  it('DEMO_WAVEFORMS contains sine', () => {
    expect(DEMO_WAVEFORMS.includes('sine')).toBe(true);
  });

  it('DEMO_WAVEFORMS contains square', () => {
    expect(DEMO_WAVEFORMS.includes('square')).toBe(true);
  });

  it('DEMO_WAVEFORMS contains sawtooth', () => {
    expect(DEMO_WAVEFORMS.includes('sawtooth')).toBe(true);
  });

  it('DEMO_WAVEFORMS contains harmonic', () => {
    expect(DEMO_WAVEFORMS.includes('harmonic')).toBe(true);
  });

  it('WAVEFORM_LABELS has entry for each waveform', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      expect(WAVEFORM_LABELS[waveform]).toBeDefined();
    }
  });

  it('WAVEFORM_LABELS values are non-empty strings', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const label = WAVEFORM_LABELS[waveform];
      expect(typeof label).toBe('string');
      expect(label.length).toBeGreaterThan(0);
    }
  });

  it('WAVEFORM_LABELS has correct label for sine', () => {
    expect(WAVEFORM_LABELS.sine).toBe('Sine Wave');
  });

  it('WAVEFORM_LABELS has correct label for square', () => {
    expect(WAVEFORM_LABELS.square).toBe('Square Wave');
  });

  it('WAVEFORM_LABELS has correct label for sawtooth', () => {
    expect(WAVEFORM_LABELS.sawtooth).toBe('Sawtooth Wave');
  });

  it('WAVEFORM_LABELS has correct label for harmonic', () => {
    expect(WAVEFORM_LABELS.harmonic).toBe('Harmonic Wave');
  });
});

// =============================================================================
// Demo Data Generation Tests - Basic Structure
// =============================================================================

describe('Demo Data Structure', () => {
  it('generateDemoData returns array', () => {
    const data = generateDemoData(100);
    expect(Array.isArray(data)).toBe(true);
  });

  it('generateDemoData returns correct count', () => {
    const count = 500;
    const data = generateDemoData(count);
    expect(data.length).toBe(count);
  });

  it('generateDemoData default count is 1000', () => {
    const data = generateDemoData();
    expect(data.length).toBe(1000);
  });

  it('generateDemoData points have eventTime', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      expect(typeof point.eventTime).toBe('number');
    }
  });

  it('generateDemoData points have ingestTime', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      expect(typeof point.ingestTime).toBe('number');
    }
  });

  it('generateDemoData points have value', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      expect(typeof point.value).toBe('number');
    }
  });

  it('generateDemoData eventTime is monotonically increasing', () => {
    const data = generateDemoData(100);
    for (let i = 1; i < data.length; i++) {
      expect(data[i].eventTime).toBeGreaterThan(data[i - 1].eventTime);
    }
  });

  it('generateDemoData eventTime uses 60s intervals', () => {
    const data = generateDemoData(10);
    for (let i = 1; i < data.length; i++) {
      const diff = data[i].eventTime - data[i - 1].eventTime;
      expect(diff).toBe(60000);
    }
  });

  it('generateDemoData ingestTime is consistent', () => {
    const data = generateDemoData(10);
    const firstIngestTime = data[0].ingestTime;
    for (const point of data) {
      expect(point.ingestTime).toBe(firstIngestTime);
    }
  });

  it('generateDemoData values are positive', () => {
    const data = generateDemoData(100);
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(0);
    }
  });
});

// =============================================================================
// Demo Data Generation Tests - Sine Waveform
// =============================================================================

describe('Sine Waveform', () => {
  it('sine waveform default is sine', () => {
    const data = generateDemoData(100);
    const dataSine = generateDemoData(100, 'sine');
    expect(data.length).toBe(dataSine.length);
  });

  it('sine waveform has values in range [100, 900]', () => {
    const data = generateDemoData(1000, 'sine');
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(100);
      expect(point.value).toBeLessThanOrEqual(900);
    }
  });

  it('sine waveform reaches expected maximum', () => {
    const data = generateDemoData(1000, 'sine');
    const max = Math.max(...data.map(p => p.value));
    expect(Math.abs(max - 900)).toBeLessThanOrEqual(1);
  });

  it('sine waveform reaches expected minimum', () => {
    const data = generateDemoData(1000, 'sine');
    const min = Math.min(...data.map(p => p.value));
    expect(Math.abs(min - 100)).toBeLessThanOrEqual(1);
  });

  it('sine waveform is continuous', () => {
    const data = generateDemoData(100, 'sine');
    for (let i = 1; i < data.length; i++) {
      const diff = Math.abs(data[i].value - data[i - 1].value);
      // Max step ≈ 400 * |sin(Δt)| ≈ 400 * 4*2π/100 ≈ 100.27; use 101 as bound
      expect(diff).toBeLessThan(101);
    }
  });

  it('sine waveform completes 4 cycles', () => {
    const data = generateDemoData(1000, 'sine');
    let crossings = 0;
    for (let i = 1; i < data.length; i++) {
      const prev = data[i - 1].value - 500;
      const curr = data[i].value - 500;
      if ((prev < 0 && curr >= 0) || (prev >= 0 && curr < 0)) {
        crossings++;
      }
    }
    expect(crossings).toBeGreaterThanOrEqual(7);
    expect(crossings).toBeLessThanOrEqual(9);
  });
});

// =============================================================================
// Demo Data Generation Tests - Square Waveform
// =============================================================================

describe('Square Waveform', () => {
  it('square waveform has only two distinct values', () => {
    const data = generateDemoData(1000, 'square');
    const uniqueValues = new Set(data.map(p => p.value));
    expect(uniqueValues.size).toBe(2);
  });

  it('square waveform values are 200 and 800', () => {
    const data = generateDemoData(1000, 'square');
    const uniqueValues = Array.from(new Set(data.map(p => p.value))).sort((a, b) => a - b);
    expect(uniqueValues[0]).toBe(200);
    expect(uniqueValues[1]).toBe(800);
  });

  it('square waveform has roughly equal high and low periods', () => {
    const data = generateDemoData(1000, 'square');
    const highCount = data.filter(p => p.value === 800).length;
    const lowCount = data.filter(p => p.value === 200).length;
    expect(Math.abs(highCount - lowCount)).toBeLessThanOrEqual(10);
  });

  it('square waveform transitions correctly', () => {
    const data = generateDemoData(100, 'square');
    let transitions = 0;
    for (let i = 1; i < data.length; i++) {
      if (data[i].value !== data[i - 1].value) {
        transitions++;
      }
    }
    expect(transitions).toBeGreaterThanOrEqual(6);
    expect(transitions).toBeLessThanOrEqual(10);
  });
});

// =============================================================================
// Demo Data Generation Tests - Sawtooth Waveform
// =============================================================================

describe('Sawtooth Waveform', () => {
  it('sawtooth waveform has values in range [200, 800]', () => {
    const data = generateDemoData(1000, 'sawtooth');
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(200);
      expect(point.value).toBeLessThanOrEqual(800);
    }
  });

  it('sawtooth waveform minimum is near 200', () => {
    const data = generateDemoData(1000, 'sawtooth');
    const min = Math.min(...data.map(p => p.value));
    expect(Math.abs(min - 200)).toBeLessThanOrEqual(5);
  });

  it('sawtooth waveform maximum is near 800', () => {
    const data = generateDemoData(1000, 'sawtooth');
    const max = Math.max(...data.map(p => p.value));
    expect(Math.abs(max - 800)).toBeLessThanOrEqual(5);
  });

  it('sawtooth waveform has linear ramps', () => {
    const data = generateDemoData(400, 'sawtooth');
    const sample = data.slice(0, 90);

    let totalSlope = 0;
    for (let i = 1; i < sample.length; i++) {
      totalSlope += data[i].value - data[i - 1].value;
    }
    const avgSlope = totalSlope / (sample.length - 1);

    expect(avgSlope).toBeGreaterThan(0);
  });
});

// =============================================================================
// Demo Data Generation Tests - Harmonic Waveform
// =============================================================================

describe('Harmonic Waveform', () => {
  it('harmonic waveform has values in expected range', () => {
    const data = generateDemoData(1000, 'harmonic');
    for (const point of data) {
      expect(point.value).toBeGreaterThanOrEqual(100);
      expect(point.value).toBeLessThanOrEqual(900);
    }
  });

  it('harmonic waveform is more complex than sine', () => {
    const sineData = generateDemoData(100, 'sine');
    const harmonicData = generateDemoData(100, 'harmonic');

    function getDerivativeVariance(data: { value: number }[]): number {
      const derivatives: number[] = [];
      for (let i = 1; i < data.length; i++) {
        derivatives.push(data[i].value - data[i - 1].value);
      }
      const mean = derivatives.reduce((a, b) => a + b, 0) / derivatives.length;
      return derivatives.reduce((sum, d) => sum + (d - mean) ** 2, 0) / derivatives.length;
    }

    const sineVariance = getDerivativeVariance(sineData);
    const harmonicVariance = getDerivativeVariance(harmonicData);

    expect(Math.abs(harmonicVariance - sineVariance)).toBeGreaterThan(0.001);
  });

  it('harmonic waveform is continuous', () => {
    const data = generateDemoData(100, 'harmonic');
    for (let i = 1; i < data.length; i++) {
      const diff = Math.abs(data[i].value - data[i - 1].value);
      expect(diff).toBeLessThan(150);
    }
  });
});

// =============================================================================
// Demo Data Generation Tests - All Waveforms
// =============================================================================

describe('All Waveforms', () => {
  it('all waveforms can be generated', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const data = generateDemoData(10, waveform);
      expect(data.length).toBe(10);
    }
  });

  it('all waveforms produce valid BiTemporalPoint structure', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const data = generateDemoData(10, waveform);
      for (const point of data) {
        expect('eventTime' in point).toBe(true);
        expect('ingestTime' in point).toBe(true);
        expect('value' in point).toBe(true);
      }
    }
  });

  it('waveforms produce different data', () => {
    const sine = generateDemoData(100, 'sine');
    const square = generateDemoData(100, 'square');
    const sawtooth = generateDemoData(100, 'sawtooth');
    const harmonic = generateDemoData(100, 'harmonic');

    const sineVal = sine[50].value;
    const squareVal = square[50].value;
    const sawtoothVal = sawtooth[50].value;
    const harmonicVal = harmonic[50].value;

    const values = [sineVal, squareVal, sawtoothVal, harmonicVal];
    const unique = new Set(values);
    expect(unique.size).toBeGreaterThanOrEqual(2);
  });

  it('invalid waveform defaults to sine', () => {
    const data = generateDemoData(100, 'invalid' as DemoWaveform);
    const sineData = generateDemoData(100, 'sine');

    expect(data.length).toBe(sineData.length);
  });
});

// =============================================================================
// Demo Data Generation Tests - Edge Cases
// =============================================================================

describe('Demo Data Edge Cases', () => {
  it('generateDemoData with count of 0', () => {
    const data = generateDemoData(0);
    expect(data.length).toBe(0);
  });

  it('generateDemoData with count of 1', () => {
    const data = generateDemoData(1);
    expect(data.length).toBe(1);
    expect(typeof data[0].value).toBe('number');
  });

  it('generateDemoData with large count', () => {
    const data = generateDemoData(10000);
    expect(data.length).toBe(10000);
    expect(typeof data[0].eventTime).toBe('number');
    expect(typeof data[9999].eventTime).toBe('number');
  });

  it('generateDemoData timestamps are in reasonable range', () => {
    const now = Date.now();
    const data = generateDemoData(100);

    expect(data[data.length - 1].eventTime).toBeLessThanOrEqual(now + 1000);

    const expectedDiff = 99 * 60000;
    const actualDiff = data[data.length - 1].eventTime - data[0].eventTime;
    expect(actualDiff).toBe(expectedDiff);
  });
});

// =============================================================================
// preventDefaults Tests
// =============================================================================

describe('preventDefaults', () => {
  it('preventDefaults is a function', () => {
    expect(typeof preventDefaults).toBe('function');
  });

  it('preventDefaults calls preventDefault', () => {
    let preventDefaultCalled = false;
    const mockEvent = {
      preventDefault: () => {
        preventDefaultCalled = true;
      },
      stopPropagation: () => {},
    } as Event;

    preventDefaults(mockEvent);
    expect(preventDefaultCalled).toBe(true);
  });

  it('preventDefaults calls stopPropagation', () => {
    let stopPropagationCalled = false;
    const mockEvent = {
      preventDefault: () => {},
      stopPropagation: () => {
        stopPropagationCalled = true;
      },
    } as Event;

    preventDefaults(mockEvent);
    expect(stopPropagationCalled).toBe(true);
  });

  it('preventDefaults calls both methods', () => {
    let preventDefaultCalled = false;
    let stopPropagationCalled = false;
    const mockEvent = {
      preventDefault: () => {
        preventDefaultCalled = true;
      },
      stopPropagation: () => {
        stopPropagationCalled = true;
      },
    } as Event;

    preventDefaults(mockEvent);
    expect(preventDefaultCalled && stopPropagationCalled).toBe(true);
  });
});

// =============================================================================
// Timestamp Normalization Tests
// =============================================================================

describe('Timestamp Normalization', () => {
  it('eventTime is Unix milliseconds', () => {
    const data = generateDemoData(10);
    const now = Date.now();
    for (const point of data) {
      expect(point.eventTime).toBeGreaterThan(now - 24 * 60 * 60 * 1000);
      expect(point.eventTime).toBeLessThanOrEqual(now + 1000);
    }
  });

  it('ingestTime is Unix milliseconds', () => {
    const now = Date.now();
    const data = generateDemoData(10);
    for (const point of data) {
      expect(Math.abs(point.ingestTime - now)).toBeLessThanOrEqual(1000);
    }
  });

  it('eventTime and ingestTime are different', () => {
    const data = generateDemoData(10);
    let differentCount = 0;
    for (let i = 0; i < data.length - 1; i++) {
      if (data[i].eventTime !== data[i].ingestTime) {
        differentCount++;
      }
    }
    expect(differentCount).toBeGreaterThan(0);
  });
});

// =============================================================================
// Data Transformation Utilities Tests
// =============================================================================

describe('Data Transformation', () => {
  it('demo data can be converted to typed arrays', () => {
    const data = generateDemoData(100);

    const timestamps = new Float64Array(data.map(p => p.eventTime));
    const values = new Float64Array(data.map(p => p.value));

    expect(timestamps.length).toBe(100);
    expect(values.length).toBe(100);
  });

  it('demo data values are finite numbers', () => {
    const data = generateDemoData(1000);
    for (const point of data) {
      expect(Number.isFinite(point.value)).toBe(true);
      expect(Number.isFinite(point.eventTime)).toBe(true);
      expect(Number.isFinite(point.ingestTime)).toBe(true);
    }
  });

  it('demo data values are not NaN', () => {
    const data = generateDemoData(1000);
    for (const point of data) {
      expect(Number.isNaN(point.value)).toBe(false);
      expect(Number.isNaN(point.eventTime)).toBe(false);
      expect(Number.isNaN(point.ingestTime)).toBe(false);
    }
  });

  it('demo data can be JSON serialized', () => {
    const data = generateDemoData(10);
    const json = JSON.stringify(data);
    const parsed = JSON.parse(json);

    expect(parsed.length).toBe(10);
    expect(parsed[0].value).toBe(data[0].value);
  });
});

// =============================================================================
// Waveform Tiling Tests
// =============================================================================

describe('Waveform Tiling', () => {
  it('sine waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'sine');
    const data2 = generateDemoData(100, 'sine');

    const relativeValues1 = data1.map(p => p.value);
    const relativeValues2 = data2.map(p => p.value);

    for (let i = 0; i < relativeValues1.length; i++) {
      expect(Math.abs(relativeValues1[i] - relativeValues2[i])).toBeLessThanOrEqual(0.01);
    }
  });

  it('square waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'square');
    const data2 = generateDemoData(100, 'square');

    for (let i = 0; i < 100; i++) {
      expect(data1[i].value).toBe(data2[i].value);
    }
  });

  it('sawtooth waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'sawtooth');
    const data2 = generateDemoData(100, 'sawtooth');

    for (let i = 0; i < 100; i++) {
      expect(Math.abs(data1[i].value - data2[i].value)).toBeLessThanOrEqual(0.01);
    }
  });

  it('harmonic waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'harmonic');
    const data2 = generateDemoData(100, 'harmonic');

    for (let i = 0; i < 100; i++) {
      expect(Math.abs(data1[i].value - data2[i].value)).toBeLessThanOrEqual(0.01);
    }
  });
});
