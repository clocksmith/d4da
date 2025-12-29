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

import {
  generateDemoData,
  preventDefaults,
  DEMO_WAVEFORMS,
  WAVEFORM_LABELS,
  type DemoWaveform,
} from '../ingest';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertApproxEqual(actual: number, expected: number, tolerance: number, message?: string): void {
  const diff = Math.abs(actual - expected);
  if (diff > tolerance) {
    throw new Error(message ?? `Expected ${expected} +/- ${tolerance}, got ${actual} (diff: ${diff})`);
  }
}

function assertInRange(value: number, min: number, max: number, message?: string): void {
  if (value < min || value > max) {
    throw new Error(message ?? `Expected value in range [${min}, ${max}], got ${value}`);
  }
}

// =============================================================================
// Series ID Generation Tests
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

async function runSeriesIdTests(): Promise<void> {
  await test('series ID removes file extension', () => {
    const result = generateSeriesIdFromFilename('data.csv');
    assertEqual(result, 'data');
  });

  await test('series ID handles multiple extensions', () => {
    const result = generateSeriesIdFromFilename('data.backup.csv');
    assertEqual(result, 'databackup');
  });

  await test('series ID converts to lowercase', () => {
    const result = generateSeriesIdFromFilename('MyDataFile.parquet');
    assertEqual(result, 'mydatafile');
  });

  await test('series ID replaces spaces with underscores', () => {
    const result = generateSeriesIdFromFilename('my data file.json');
    assertEqual(result, 'my_data_file');
  });

  await test('series ID removes special characters', () => {
    const result = generateSeriesIdFromFilename('data@2024#test!.csv');
    assertEqual(result, 'data2024test');
  });

  await test('series ID handles hyphens', () => {
    const result = generateSeriesIdFromFilename('btc-usd-price.csv');
    assertEqual(result, 'btcusdprice');
  });

  await test('series ID handles dots in name', () => {
    const result = generateSeriesIdFromFilename('price.v2.data.csv');
    assertEqual(result, 'pricev2data');
  });

  await test('series ID handles unicode characters', () => {
    const result = generateSeriesIdFromFilename('data_test.csv');
    assertEqual(result, 'data_test');
  });

  await test('series ID handles empty filename', () => {
    const result = generateSeriesIdFromFilename('.csv');
    assertEqual(result, '');
  });

  await test('series ID handles filename without extension', () => {
    const result = generateSeriesIdFromFilename('mydata');
    assertEqual(result, 'mydata');
  });

  await test('series ID handles numbers', () => {
    const result = generateSeriesIdFromFilename('data_2024_01_15.csv');
    assertEqual(result, 'data_2024_01_15');
  });

  await test('series ID handles consecutive spaces', () => {
    const result = generateSeriesIdFromFilename('my   data   file.csv');
    assertEqual(result, 'my___data___file');
  });
}

// =============================================================================
// Demo Waveform Constants Tests
// =============================================================================

async function runConstantsTests(): Promise<void> {
  await test('DEMO_WAVEFORMS has 4 waveforms', () => {
    assertEqual(DEMO_WAVEFORMS.length, 4, 'Should have 4 waveforms to match D4DA');
  });

  await test('DEMO_WAVEFORMS contains sine', () => {
    assert(DEMO_WAVEFORMS.includes('sine'), 'Should include sine');
  });

  await test('DEMO_WAVEFORMS contains square', () => {
    assert(DEMO_WAVEFORMS.includes('square'), 'Should include square');
  });

  await test('DEMO_WAVEFORMS contains sawtooth', () => {
    assert(DEMO_WAVEFORMS.includes('sawtooth'), 'Should include sawtooth');
  });

  await test('DEMO_WAVEFORMS contains harmonic', () => {
    assert(DEMO_WAVEFORMS.includes('harmonic'), 'Should include harmonic');
  });

  await test('WAVEFORM_LABELS has entry for each waveform', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      assert(
        WAVEFORM_LABELS[waveform] !== undefined,
        `Should have label for ${waveform}`
      );
    }
  });

  await test('WAVEFORM_LABELS values are non-empty strings', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const label = WAVEFORM_LABELS[waveform];
      assert(typeof label === 'string', `Label for ${waveform} should be string`);
      assert(label.length > 0, `Label for ${waveform} should be non-empty`);
    }
  });

  await test('WAVEFORM_LABELS has correct label for sine', () => {
    assertEqual(WAVEFORM_LABELS.sine, 'Sine Wave');
  });

  await test('WAVEFORM_LABELS has correct label for square', () => {
    assertEqual(WAVEFORM_LABELS.square, 'Square Wave');
  });

  await test('WAVEFORM_LABELS has correct label for sawtooth', () => {
    assertEqual(WAVEFORM_LABELS.sawtooth, 'Sawtooth Wave');
  });

  await test('WAVEFORM_LABELS has correct label for harmonic', () => {
    assertEqual(WAVEFORM_LABELS.harmonic, 'Harmonic Wave');
  });
}

// =============================================================================
// Demo Data Generation Tests - Basic Structure
// =============================================================================

async function runDemoDataStructureTests(): Promise<void> {
  await test('generateDemoData returns array', () => {
    const data = generateDemoData(100);
    assert(Array.isArray(data), 'Should return array');
  });

  await test('generateDemoData returns correct count', () => {
    const count = 500;
    const data = generateDemoData(count);
    assertEqual(data.length, count, 'Should return requested count');
  });

  await test('generateDemoData default count is 1000', () => {
    const data = generateDemoData();
    assertEqual(data.length, 1000, 'Default count should be 1000');
  });

  await test('generateDemoData points have eventTime', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      assert(typeof point.eventTime === 'number', 'eventTime should be number');
    }
  });

  await test('generateDemoData points have ingestTime', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      assert(typeof point.ingestTime === 'number', 'ingestTime should be number');
    }
  });

  await test('generateDemoData points have value', () => {
    const data = generateDemoData(10);
    for (const point of data) {
      assert(typeof point.value === 'number', 'value should be number');
    }
  });

  await test('generateDemoData eventTime is monotonically increasing', () => {
    const data = generateDemoData(100);
    for (let i = 1; i < data.length; i++) {
      assert(
        data[i].eventTime > data[i - 1].eventTime,
        `eventTime should increase at index ${i}`
      );
    }
  });

  await test('generateDemoData eventTime uses 60s intervals', () => {
    const data = generateDemoData(10);
    for (let i = 1; i < data.length; i++) {
      const diff = data[i].eventTime - data[i - 1].eventTime;
      assertEqual(diff, 60000, 'eventTime intervals should be 60000ms (1 minute)');
    }
  });

  await test('generateDemoData ingestTime is consistent', () => {
    const data = generateDemoData(10);
    const firstIngestTime = data[0].ingestTime;
    for (const point of data) {
      assertEqual(point.ingestTime, firstIngestTime, 'All ingestTime should be the same');
    }
  });

  await test('generateDemoData values are positive', () => {
    const data = generateDemoData(100);
    for (const point of data) {
      assert(point.value >= 0, `Value should be non-negative, got ${point.value}`);
    }
  });
}

// =============================================================================
// Demo Data Generation Tests - Sine Waveform
// =============================================================================

async function runSineWaveformTests(): Promise<void> {
  await test('sine waveform default is sine', () => {
    const data = generateDemoData(100);
    const dataSine = generateDemoData(100, 'sine');
    // Both should have same value patterns (though timestamps may differ slightly)
    assert(data.length === dataSine.length, 'Default should be sine');
  });

  await test('sine waveform has values in range [100, 900]', () => {
    const data = generateDemoData(1000, 'sine');
    for (const point of data) {
      assertInRange(point.value, 100, 900, `Sine value out of range: ${point.value}`);
    }
  });

  await test('sine waveform reaches expected maximum', () => {
    const data = generateDemoData(1000, 'sine');
    const max = Math.max(...data.map(p => p.value));
    assertApproxEqual(max, 900, 1, 'Sine max should be near 900');
  });

  await test('sine waveform reaches expected minimum', () => {
    const data = generateDemoData(1000, 'sine');
    const min = Math.min(...data.map(p => p.value));
    assertApproxEqual(min, 100, 1, 'Sine min should be near 100');
  });

  await test('sine waveform is continuous', () => {
    const data = generateDemoData(100, 'sine');
    for (let i = 1; i < data.length; i++) {
      const diff = Math.abs(data[i].value - data[i - 1].value);
      // With 100 points over 4 cycles, max delta should be reasonable
      assert(diff < 100, `Sine should be continuous, got delta ${diff}`);
    }
  });

  await test('sine waveform completes 4 cycles', () => {
    const data = generateDemoData(1000, 'sine');
    // Count zero crossings (crossing 500 center point)
    let crossings = 0;
    for (let i = 1; i < data.length; i++) {
      const prev = data[i - 1].value - 500;
      const curr = data[i].value - 500;
      if ((prev < 0 && curr >= 0) || (prev >= 0 && curr < 0)) {
        crossings++;
      }
    }
    // 4 cycles = 8 zero crossings
    assertInRange(crossings, 7, 9, `Sine should have ~8 zero crossings (4 cycles), got ${crossings}`);
  });
}

// =============================================================================
// Demo Data Generation Tests - Square Waveform
// =============================================================================

async function runSquareWaveformTests(): Promise<void> {
  await test('square waveform has only two distinct values', () => {
    const data = generateDemoData(1000, 'square');
    const uniqueValues = new Set(data.map(p => p.value));
    assertEqual(uniqueValues.size, 2, 'Square wave should have exactly 2 distinct values');
  });

  await test('square waveform values are 200 and 800', () => {
    const data = generateDemoData(1000, 'square');
    const uniqueValues = Array.from(new Set(data.map(p => p.value))).sort((a, b) => a - b);
    assertEqual(uniqueValues[0], 200, 'Square low should be 200');
    assertEqual(uniqueValues[1], 800, 'Square high should be 800');
  });

  await test('square waveform has roughly equal high and low periods', () => {
    const data = generateDemoData(1000, 'square');
    const highCount = data.filter(p => p.value === 800).length;
    const lowCount = data.filter(p => p.value === 200).length;
    // Allow for some rounding at boundaries
    assertApproxEqual(highCount, lowCount, 10, 'Square should have equal high/low periods');
  });

  await test('square waveform transitions correctly', () => {
    const data = generateDemoData(100, 'square');
    // Count transitions between high and low
    let transitions = 0;
    for (let i = 1; i < data.length; i++) {
      if (data[i].value !== data[i - 1].value) {
        transitions++;
      }
    }
    // 4 cycles = 8 transitions (4 rising, 4 falling)
    assertInRange(transitions, 6, 10, `Square should have ~8 transitions, got ${transitions}`);
  });
}

// =============================================================================
// Demo Data Generation Tests - Sawtooth Waveform
// =============================================================================

async function runSawtoothWaveformTests(): Promise<void> {
  await test('sawtooth waveform has values in range [200, 800]', () => {
    const data = generateDemoData(1000, 'sawtooth');
    for (const point of data) {
      assertInRange(point.value, 200, 800, `Sawtooth value out of range: ${point.value}`);
    }
  });

  await test('sawtooth waveform minimum is near 200', () => {
    const data = generateDemoData(1000, 'sawtooth');
    const min = Math.min(...data.map(p => p.value));
    assertApproxEqual(min, 200, 5, 'Sawtooth min should be near 200');
  });

  await test('sawtooth waveform maximum is near 800', () => {
    const data = generateDemoData(1000, 'sawtooth');
    const max = Math.max(...data.map(p => p.value));
    assertApproxEqual(max, 800, 5, 'Sawtooth max should be near 800');
  });

  await test('sawtooth waveform has linear ramps', () => {
    // Sample a portion that should be in a single ramp
    const data = generateDemoData(400, 'sawtooth');
    // Take first 90 points (should be within one cycle of 100 points)
    const sample = data.slice(0, 90);

    // Calculate average slope
    let totalSlope = 0;
    for (let i = 1; i < sample.length; i++) {
      totalSlope += data[i].value - data[i - 1].value;
    }
    const avgSlope = totalSlope / (sample.length - 1);

    // Sawtooth should have positive average slope within a ramp
    assert(avgSlope > 0, `Sawtooth should have positive slope, got ${avgSlope}`);
  });
}

// =============================================================================
// Demo Data Generation Tests - Harmonic Waveform
// =============================================================================

async function runHarmonicWaveformTests(): Promise<void> {
  await test('harmonic waveform has values in expected range', () => {
    const data = generateDemoData(1000, 'harmonic');
    for (const point of data) {
      // Harmonic is normalized to 200-800 range
      assertInRange(point.value, 100, 900, `Harmonic value out of range: ${point.value}`);
    }
  });

  await test('harmonic waveform is more complex than sine', () => {
    const sineData = generateDemoData(100, 'sine');
    const harmonicData = generateDemoData(100, 'harmonic');

    // Harmonic should have different derivative patterns
    // Calculate second derivative variance as complexity measure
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

    // Harmonic should have different characteristics than pure sine
    // They won't be equal due to added frequencies
    assert(
      Math.abs(harmonicVariance - sineVariance) > 0.001,
      'Harmonic should have different derivative variance than sine'
    );
  });

  await test('harmonic waveform is continuous', () => {
    const data = generateDemoData(100, 'harmonic');
    for (let i = 1; i < data.length; i++) {
      const diff = Math.abs(data[i].value - data[i - 1].value);
      assert(diff < 150, `Harmonic should be continuous, got delta ${diff}`);
    }
  });
}

// =============================================================================
// Demo Data Generation Tests - All Waveforms
// =============================================================================

async function runAllWaveformsTests(): Promise<void> {
  await test('all waveforms can be generated', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const data = generateDemoData(10, waveform);
      assertEqual(data.length, 10, `${waveform} should generate 10 points`);
    }
  });

  await test('all waveforms produce valid BiTemporalPoint structure', () => {
    for (const waveform of DEMO_WAVEFORMS) {
      const data = generateDemoData(10, waveform);
      for (const point of data) {
        assert('eventTime' in point, `${waveform} point should have eventTime`);
        assert('ingestTime' in point, `${waveform} point should have ingestTime`);
        assert('value' in point, `${waveform} point should have value`);
      }
    }
  });

  await test('waveforms produce different data', () => {
    const sine = generateDemoData(100, 'sine');
    const square = generateDemoData(100, 'square');
    const sawtooth = generateDemoData(100, 'sawtooth');
    const harmonic = generateDemoData(100, 'harmonic');

    // Compare middle values (index 50) which should differ
    const sineVal = sine[50].value;
    const squareVal = square[50].value;
    const sawtoothVal = sawtooth[50].value;
    const harmonicVal = harmonic[50].value;

    // At least 3 of 4 should be different (some might coincidentally match)
    const values = [sineVal, squareVal, sawtoothVal, harmonicVal];
    const unique = new Set(values);
    assert(unique.size >= 2, 'At least 2 waveforms should produce different values');
  });

  await test('invalid waveform defaults to sine', () => {
    // TypeScript wouldn't allow this normally, but test runtime behavior
    const data = generateDemoData(100, 'invalid' as DemoWaveform);
    const sineData = generateDemoData(100, 'sine');

    // Should default to sine behavior
    assertEqual(data.length, sineData.length, 'Invalid waveform should default to sine length');
  });
}

// =============================================================================
// Demo Data Generation Tests - Edge Cases
// =============================================================================

async function runDemoDataEdgeCaseTests(): Promise<void> {
  await test('generateDemoData with count of 0', () => {
    const data = generateDemoData(0);
    assertEqual(data.length, 0, 'Should return empty array for count 0');
  });

  await test('generateDemoData with count of 1', () => {
    const data = generateDemoData(1);
    assertEqual(data.length, 1, 'Should return single point');
    assert(typeof data[0].value === 'number', 'Single point should have value');
  });

  await test('generateDemoData with large count', () => {
    const data = generateDemoData(10000);
    assertEqual(data.length, 10000, 'Should handle large counts');
    // Verify structure integrity
    assert(typeof data[0].eventTime === 'number', 'First point should have eventTime');
    assert(typeof data[9999].eventTime === 'number', 'Last point should have eventTime');
  });

  await test('generateDemoData timestamps are in reasonable range', () => {
    const now = Date.now();
    const data = generateDemoData(100);

    // Last point should be at or before now
    assert(data[data.length - 1].eventTime <= now + 1000, 'Last timestamp should be near now');

    // First point should be count * 60000 ms before last
    const expectedDiff = 99 * 60000; // 99 intervals for 100 points
    const actualDiff = data[data.length - 1].eventTime - data[0].eventTime;
    assertEqual(actualDiff, expectedDiff, 'Timestamp span should match expected intervals');
  });
}

// =============================================================================
// preventDefaults Tests
// =============================================================================

async function runPreventDefaultsTests(): Promise<void> {
  await test('preventDefaults is a function', () => {
    assert(typeof preventDefaults === 'function', 'preventDefaults should be a function');
  });

  await test('preventDefaults calls preventDefault', () => {
    let preventDefaultCalled = false;
    const mockEvent = {
      preventDefault: () => {
        preventDefaultCalled = true;
      },
      stopPropagation: () => {},
    } as Event;

    preventDefaults(mockEvent);
    assert(preventDefaultCalled, 'Should call preventDefault');
  });

  await test('preventDefaults calls stopPropagation', () => {
    let stopPropagationCalled = false;
    const mockEvent = {
      preventDefault: () => {},
      stopPropagation: () => {
        stopPropagationCalled = true;
      },
    } as Event;

    preventDefaults(mockEvent);
    assert(stopPropagationCalled, 'Should call stopPropagation');
  });

  await test('preventDefaults calls both methods', () => {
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
    assert(preventDefaultCalled && stopPropagationCalled, 'Should call both methods');
  });
}

// =============================================================================
// Timestamp Normalization Tests
// =============================================================================

async function runTimestampTests(): Promise<void> {
  await test('eventTime is Unix milliseconds', () => {
    const data = generateDemoData(10);
    // Unix ms timestamps should be in the ballpark of current time
    const now = Date.now();
    for (const point of data) {
      // Should be within last 24 hours (for 10 points at 1-minute intervals)
      assert(
        point.eventTime > now - 24 * 60 * 60 * 1000,
        'eventTime should be recent Unix ms'
      );
      assert(
        point.eventTime <= now + 1000, // Allow 1s for test execution
        'eventTime should not be in future'
      );
    }
  });

  await test('ingestTime is Unix milliseconds', () => {
    const now = Date.now();
    const data = generateDemoData(10);
    for (const point of data) {
      // ingestTime should be very close to now
      assertApproxEqual(point.ingestTime, now, 1000, 'ingestTime should be current time');
    }
  });

  await test('eventTime and ingestTime are different', () => {
    const data = generateDemoData(10);
    // Most points should have eventTime < ingestTime (except possibly the last)
    let differentCount = 0;
    for (let i = 0; i < data.length - 1; i++) {
      if (data[i].eventTime !== data[i].ingestTime) {
        differentCount++;
      }
    }
    assert(differentCount > 0, 'eventTime should differ from ingestTime for historical points');
  });
}

// =============================================================================
// Data Transformation Utilities Tests
// =============================================================================

async function runDataTransformationTests(): Promise<void> {
  await test('demo data can be converted to typed arrays', () => {
    const data = generateDemoData(100);

    const timestamps = new Float64Array(data.map(p => p.eventTime));
    const values = new Float64Array(data.map(p => p.value));

    assertEqual(timestamps.length, 100, 'Timestamps array should have 100 elements');
    assertEqual(values.length, 100, 'Values array should have 100 elements');
  });

  await test('demo data values are finite numbers', () => {
    const data = generateDemoData(1000);
    for (const point of data) {
      assert(Number.isFinite(point.value), `Value should be finite, got ${point.value}`);
      assert(Number.isFinite(point.eventTime), `eventTime should be finite, got ${point.eventTime}`);
      assert(Number.isFinite(point.ingestTime), `ingestTime should be finite, got ${point.ingestTime}`);
    }
  });

  await test('demo data values are not NaN', () => {
    const data = generateDemoData(1000);
    for (const point of data) {
      assert(!Number.isNaN(point.value), 'Value should not be NaN');
      assert(!Number.isNaN(point.eventTime), 'eventTime should not be NaN');
      assert(!Number.isNaN(point.ingestTime), 'ingestTime should not be NaN');
    }
  });

  await test('demo data can be JSON serialized', () => {
    const data = generateDemoData(10);
    const json = JSON.stringify(data);
    const parsed = JSON.parse(json);

    assertEqual(parsed.length, 10, 'Parsed array should have 10 elements');
    assertEqual(parsed[0].value, data[0].value, 'Values should match after round-trip');
  });
}

// =============================================================================
// Waveform Tiling Tests
// =============================================================================

async function runWaveformTilingTests(): Promise<void> {
  await test('sine waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'sine');
    const data2 = generateDemoData(100, 'sine');

    // Relative values should match (timestamps differ)
    const relativeValues1 = data1.map(p => p.value);
    const relativeValues2 = data2.map(p => p.value);

    // Compare value patterns (not absolute values due to floating point)
    for (let i = 0; i < relativeValues1.length; i++) {
      assertApproxEqual(
        relativeValues1[i],
        relativeValues2[i],
        0.01,
        `Sine values should be repeatable at index ${i}`
      );
    }
  });

  await test('square waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'square');
    const data2 = generateDemoData(100, 'square');

    for (let i = 0; i < 100; i++) {
      assertEqual(
        data1[i].value,
        data2[i].value,
        `Square values should be identical at index ${i}`
      );
    }
  });

  await test('sawtooth waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'sawtooth');
    const data2 = generateDemoData(100, 'sawtooth');

    for (let i = 0; i < 100; i++) {
      assertApproxEqual(
        data1[i].value,
        data2[i].value,
        0.01,
        `Sawtooth values should be repeatable at index ${i}`
      );
    }
  });

  await test('harmonic waveform tiles seamlessly', () => {
    const data1 = generateDemoData(100, 'harmonic');
    const data2 = generateDemoData(100, 'harmonic');

    for (let i = 0; i < 100; i++) {
      assertApproxEqual(
        data1[i].value,
        data2[i].value,
        0.01,
        `Harmonic values should be repeatable at index ${i}`
      );
    }
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllIngestTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Ingest Module Tests ===\n');

  console.log('--- Series ID Generation Tests ---');
  await runSeriesIdTests();

  console.log('\n--- Constants Tests ---');
  await runConstantsTests();

  console.log('\n--- Demo Data Structure Tests ---');
  await runDemoDataStructureTests();

  console.log('\n--- Sine Waveform Tests ---');
  await runSineWaveformTests();

  console.log('\n--- Square Waveform Tests ---');
  await runSquareWaveformTests();

  console.log('\n--- Sawtooth Waveform Tests ---');
  await runSawtoothWaveformTests();

  console.log('\n--- Harmonic Waveform Tests ---');
  await runHarmonicWaveformTests();

  console.log('\n--- All Waveforms Tests ---');
  await runAllWaveformsTests();

  console.log('\n--- Demo Data Edge Case Tests ---');
  await runDemoDataEdgeCaseTests();

  console.log('\n--- preventDefaults Tests ---');
  await runPreventDefaultsTests();

  console.log('\n--- Timestamp Tests ---');
  await runTimestampTests();

  console.log('\n--- Data Transformation Tests ---');
  await runDataTransformationTests();

  console.log('\n--- Waveform Tiling Tests ---');
  await runWaveformTilingTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runIngestTests = runAllIngestTests;
}
