import process from 'node:process';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import console from 'node:console';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseSourcePairs, sourceRows } from '../src/rooms/source-data.ts';
import { gunzipSync } from 'node:zlib';
import { deriveCapturedSeries } from '../src/data/captured-series.ts';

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
  let pairs = parseSourcePairs(entry, raw);
  if (entry.explorerId) {
    const daily = pairs.filter(([, value]) => value !== '' && value !== '.' && Number.isFinite(Number(value)));
    seed.series.push({ id: entry.explorerId, t: daily.map(([date]) => Date.parse(date)), v: daily.map(([, value]) => Number(value)),
      sourceHash: entry.sourceHash, attribution: entry.descriptor.rights.attribution, licenseUrl: entry.descriptor.rights.licenseUrl });
  }
  const rows = sourceRows(entry, pairs);
  assert.ok(rows.length > entry.season);
  pairs = rows.map(row => [row.eventTime.slice(0, 10), row.value]);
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
// Additional public explorer captures do not become forecasting-room templates.
const captures = JSON.parse(await fs.readFile(new URL('../src/data/explorer-captures.json', import.meta.url), 'utf8'));
for (const entry of captures) {
  const stored = await fs.readFile(publicFile(entry.sourcePath));
  assert.equal(digest(stored), entry.storedHash, entry.id + ': retained compressed bytes');
  const raw = gunzipSync(stored);
  assert.equal(digest(raw), entry.sourceHash, entry.id + ': exact origin bytes');
  assert.equal(raw.length, entry.sourceBytes);
  const values = deriveCapturedSeries(entry.parser, JSON.parse(raw), entry.start, entry.end);
  assert.ok(!seed.series.some(series => series.id === entry.id), 'duplicate explorer ID');
  seed.series.push({ id: entry.id, ...values, sourceHash: entry.sourceHash, sourceUrl: entry.sourceUrl,
    capturedAt: entry.capturedAt, attribution: entry.attribution, licenseUrl: entry.licenseUrl, note: entry.note });
  if (entry.capturedAt > seed.generated) seed.generated = entry.capturedAt;
  console.log(entry.id + ': ' + values.t.length + ' captured daily observations');
}
const seedPath = new URL('../public/data/seed.json', import.meta.url);
const seedBytes = Buffer.from(JSON.stringify(seed) + '\n');
if (!check || prepareSeed) { await fs.mkdir(new URL('.', seedPath), { recursive: true }); await fs.writeFile(seedPath, seedBytes); }
else assert.deepEqual(await fs.readFile(seedPath), seedBytes, 'explorer seed differs from captured sources');
