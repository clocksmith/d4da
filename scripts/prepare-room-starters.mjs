import process from 'node:process';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import console from 'node:console';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Offline derivation only. Updating a capture requires explicitly replacing the
// source bytes and its catalog digest; builds never fetch changing origin data.
const file = new URL('../src/rooms/starter-catalog.json', import.meta.url);
const catalog = JSON.parse(await fs.readFile(file, 'utf8'));
const prepareSeed = process.argv.includes('--prepare-seed');
const check = process.argv.includes('--check') || prepareSeed;
const seed = { version: 1, generated: catalog.map(entry => entry.capturedAt).sort().at(-1), series: [] };
const digest = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const publicFile = path => new URL('../public' + path, import.meta.url);
for (const entry of catalog) {
  const raw = await fs.readFile(publicFile(entry.sourcePath));
  assert.equal(digest(raw), entry.sourceHash, entry.id + ': source digest');
  assert.equal(raw.length, entry.sourceBytes);
  let pairs;
  if (entry.parser === 'wikimedia') {
    pairs = JSON.parse(raw).items.map(row => [row.timestamp.slice(0, 4) + '-' + row.timestamp.slice(4, 6) + '-' + row.timestamp.slice(6, 8), String(row.views)]);
  } else if (entry.parser === 'openmeteo') {
    const data = JSON.parse(raw);
    assert.equal(data.daily_units.temperature_2m_mean, '°C');
    assert.equal(data.utc_offset_seconds, 0);
    pairs = data.daily.time.map((date, i) => [date, data.daily.temperature_2m_mean[i] == null ? '' : String(data.daily.temperature_2m_mean[i])]);
  } else {
    const [header, ...lines] = raw.toString().trim().split(/\r?\n/).map(row => row.split(','));
    const dateIndex = entry.parser === 'ecb-csv' ? header.indexOf('TIME_PERIOD') : header.indexOf('observation_date');
    const valueIndex = entry.parser === 'ecb-csv' ? header.indexOf('OBS_VALUE') : 1;
    assert.ok(dateIndex >= 0 && valueIndex >= 0);
    pairs = lines.map(row => [row[dateIndex], row[valueIndex]]);
  }
  pairs.sort((a, b) => a[0].localeCompare(b[0]));
  if (entry.explorerId) {
    const daily = pairs.filter(([, value]) => value !== '' && value !== '.' && Number.isFinite(Number(value)));
    seed.series.push({ id: entry.explorerId, t: daily.map(([date]) => Date.parse(date)), v: daily.map(([, value]) => Number(value)),
      sourceHash: entry.sourceHash, attribution: entry.descriptor.rights.attribution, licenseUrl: entry.descriptor.rights.licenseUrl });
  }
  if (entry.cadence === 'weekly-last') {
    const lastDate = pairs.at(-1)[0];
    const weeks = new Map();
    for (const [date, value] of pairs) {
      if (!value || value === '.') continue;
      const day = new Date(date + 'T00:00:00Z');
      day.setUTCDate(day.getUTCDate() + (5 - day.getUTCDay() + 7) % 7);
      const friday = day.toISOString().slice(0, 10);
      if (friday <= lastDate) weeks.set(friday, value);
    }
    pairs = [...weeks];
  }
  assert.ok(pairs.length > entry.season && pairs.length <= 100000);
  for (let i = 0; i < pairs.length; i++) {
    const [date, value] = pairs[i];
    assert.match(date, /^\d{4}-\d\d-\d\d$/);
    assert.ok(value !== '' && Number.isFinite(Number(value)), entry.id + ': missing value');
    if (i) assert.equal(Date.parse(date) - Date.parse(pairs[i - 1][0]), entry.descriptor.stepMs, entry.id + ': calendar gap');
  }
  const rows = pairs.map(([date, value]) => ({ eventTime: date + 'T00:00:00.000Z', value,
    quality: entry.parser === 'openmeteo' ? 'estimated' : 'reported', sourceRelease: null, releasePrecision: 'unknown' }));
  const bytes = Buffer.from(JSON.stringify({ schema: 'd4da.starter-series/v1', sourceHash: entry.sourceHash, rows }) + '\n');
  const summary = { hash: digest(bytes), count: rows.length, first: pairs[0][0], last: pairs.at(-1)[0],
    preview: pairs.filter((_, i) => i % Math.max(1, Math.floor(pairs.length / 72)) === 0 || i === pairs.length - 1).map(pair => Number(pair[1])) };
  if (check) {
    assert.deepEqual(await fs.readFile(publicFile(entry.path)), bytes, entry.id + ': derived bytes');
    for (const [key, value] of Object.entries(summary)) assert.deepEqual(entry[key], value, entry.id + ': ' + key);
  } else {
    await fs.writeFile(publicFile(entry.path), bytes);
    Object.assign(entry, summary);
  }
  console.log(entry.id + ': ' + rows.length + ' observations, ' + summary.first + ' to ' + summary.last);
}
if (!check) await fs.writeFile(file, JSON.stringify(catalog, null, 2) + '\n');
const seedPath = new URL('../public/data/seed.json', import.meta.url);
const seedBytes = Buffer.from(JSON.stringify(seed) + '\n');
if (!check || prepareSeed) { await fs.mkdir(new URL('.', seedPath), { recursive: true }); await fs.writeFile(seedPath, seedBytes); }
else assert.deepEqual(await fs.readFile(seedPath), seedBytes, 'explorer seed differs from captured sources');
