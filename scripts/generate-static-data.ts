/**
 * Static Data Generator
 *
 * Fetches open data sources and generates static JSON files
 * for the static export build
 */

import { TimeSeries, BiTemporalPoint, ForecastVintage } from '../src/db/types';
import { InMemoryStore } from '../src/db/abstract-store';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Generate sample time series data
 * In production, this would fetch from real APIs like:
 * - NOAA Weather Data
 * - World Bank Open Data
 * - US Census Bureau
 * - COVID-19 APIs
 * - Financial data (Alpha Vantage, etc.)
 */
async function generateSampleData(): Promise<InMemoryStore> {
  const store = new InMemoryStore();
  const now = new Date();

  // Sample: Global Temperature Anomaly (simulated)
  const tempSeries: TimeSeries = {
    id: 'global-temp-anomaly',
    name: 'Global Temperature Anomaly',
    tags: ['climate', 'temperature', 'environment'],
    unit: '°C',
    source: 'Simulated Data',
    points: [],
  };

  // Generate monthly data for the past 5 years
  for (let i = 60; i >= 0; i--) {
    const eventTime = new Date(now);
    eventTime.setMonth(eventTime.getMonth() - i);

    // Simulate temperature anomaly with trend and seasonality
    const trend = 0.02 * (60 - i); // Warming trend
    const seasonal = 0.3 * Math.sin((2 * Math.PI * i) / 12); // Seasonal variation
    const noise = (Math.random() - 0.5) * 0.2;
    const value = 0.8 + trend + seasonal + noise;

    tempSeries.points.push({
      event_time: eventTime,
      ingestion_time: new Date(eventTime.getTime() + 24 * 60 * 60 * 1000), // Ingested 1 day later
      value: parseFloat(value.toFixed(3)),
      metadata: {
        source: 'climate-model-v1',
      },
    });
  }

  await store.putTimeSeries(tempSeries);

  // Sample: CO2 Concentration (simulated)
  const co2Series: TimeSeries = {
    id: 'atmospheric-co2',
    name: 'Atmospheric CO2 Concentration',
    tags: ['climate', 'co2', 'environment'],
    unit: 'ppm',
    source: 'Simulated Data',
    points: [],
  };

  for (let i = 60; i >= 0; i--) {
    const eventTime = new Date(now);
    eventTime.setMonth(eventTime.getMonth() - i);

    const trend = 420 + 0.2 * (60 - i); // Rising CO2
    const seasonal = 3 * Math.sin((2 * Math.PI * i) / 12);
    const noise = (Math.random() - 0.5) * 1;
    const value = trend + seasonal + noise;

    co2Series.points.push({
      event_time: eventTime,
      ingestion_time: new Date(eventTime.getTime() + 12 * 60 * 60 * 1000), // Ingested 12 hours later
      value: parseFloat(value.toFixed(2)),
    });
  }

  await store.putTimeSeries(co2Series);

  // Sample: Stock Market Index (simulated)
  const stockSeries: TimeSeries = {
    id: 'market-index-sp500',
    name: 'S&P 500 Index',
    tags: ['finance', 'stocks', 'market'],
    unit: 'points',
    source: 'Simulated Data',
    points: [],
  };

  let stockValue = 4000;
  for (let i = 365; i >= 0; i--) {
    const eventTime = new Date(now);
    eventTime.setDate(eventTime.getDate() - i);

    // Random walk with slight upward trend
    const change = (Math.random() - 0.45) * 50;
    stockValue = Math.max(3000, stockValue + change);

    stockSeries.points.push({
      event_time: eventTime,
      ingestion_time: new Date(eventTime.getTime() + 60 * 1000), // Ingested 1 minute later
      value: parseFloat(stockValue.toFixed(2)),
    });
  }

  await store.putTimeSeries(stockSeries);

  // Generate forecast vintages for temperature (show forecast evolution)
  for (let vintageAge = 6; vintageAge >= 0; vintageAge--) {
    const forecastGenerated = new Date(now);
    forecastGenerated.setMonth(forecastGenerated.getMonth() - vintageAge);

    const vintage: ForecastVintage = {
      seriesId: 'global-temp-anomaly',
      forecastGeneratedAt: forecastGenerated,
      method: 'ARIMA(2,1,2)',
      points: [],
    };

    // Forecast next 12 months from the vintage date
    for (let i = 1; i <= 12; i++) {
      const forecastTime = new Date(forecastGenerated);
      forecastTime.setMonth(forecastTime.getMonth() + i);

      // Older vintages are less accurate
      const baseValue = 1.0 + 0.02 * i;
      const error = (Math.random() - 0.5) * 0.3 * (1 + vintageAge * 0.2);

      vintage.points.push({
        event_time: forecastTime,
        ingestion_time: forecastGenerated,
        value: parseFloat((baseValue + error).toFixed(3)),
        metadata: {
          forecast: true,
          horizon: i,
        },
      });
    }

    await store.putForecastVintage(vintage);
  }

  return store;
}

/**
 * Main execution
 */
async function main() {
  console.log('Generating static data...');

  const store = await generateSampleData();
  const data = store.exportToJSON();

  // Create public/data directory
  const dataDir = path.join(process.cwd(), 'public', 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  // Write main data file
  const dataPath = path.join(dataDir, 'timeseries.json');
  fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));

  console.log(`✓ Generated ${data.series.length} time series`);
  console.log(`✓ Generated ${data.vintages.length} forecast vintages`);
  console.log(`✓ Written to ${dataPath}`);

  // Generate individual series files for efficient loading
  for (const series of data.series) {
    const seriesPath = path.join(dataDir, `${series.id}.json`);
    const vintages = data.vintages.filter(v => v.seriesId === series.id);
    fs.writeFileSync(
      seriesPath,
      JSON.stringify({ series, vintages }, null, 2)
    );
  }

  console.log(`✓ Generated ${data.series.length} individual series files`);
}

main().catch(console.error);
