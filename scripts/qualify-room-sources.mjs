/* global indexedDB, location, document */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { SOURCE_IDS, sourceRequest } from '../src/rooms/source-requests.ts';
import { startRun, finishRun } from './run-evidence.mjs';
import { sha256 } from './room-evidence.mjs';

const origin = process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5187';
const run = await startRun(process.cwd(), 'forecast-rooms', process.argv, { origin,
  topology: 'One Mac, real Chrome and Doppler; live publishers plus separately labelled injected correction/failure cases' });
const report = { status: 'running', sources: [], checks: [], errors: [] };
let browser, page;
async function state() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const open = indexedDB.open('d4da-forecast-rooms-v1'); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
    try { return await new Promise((resolve, reject) => { const request = db.transaction('rooms').objectStore('rooms').get(decodeURIComponent(location.hash.split('/')[1])); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
    finally { db.close(); }
  });
}
async function until(predicate) { for (let i = 0; i < 240; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 250)); } throw new Error('Timed out waiting for retained room update'); }
async function compare() {
  await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await page.getByText('Forecasts saved.', { exact: true }).waitFor();
  assert.equal(await page.locator('[role=alert]').count(), 0);
  assert.equal(await page.locator('tbody tr').count(), 4);
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  page = await context.newPage(); page.setDefaultTimeout(120000);
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto(origin);
  const build = await (await page.request.get(origin + '/room-build.json')).json();
  report.build = { sourceHash: build.source.sourceHash, outputHash: build.outputHash };
  await fs.writeFile(path.join(run.directory, 'build.json'), JSON.stringify(build, null, 2));
  for (const id of SOURCE_IDS) {
    await page.getByRole('link', { name: 'D4DA rooms', exact: true }).click();
    await page.locator('[data-starter="' + id + '"]').click();
    await page.getByText('eligible observations', { exact: false }).waitFor();
    await compare(); const before = await state();
    await page.getByRole('button', { name: '1 · Add streams' }).click();
    const requested = page.waitForResponse(response => new URL(response.url()).pathname === sourceRequest(id).path);
    await page.getByRole('button', { name: 'Check source update', exact: true }).click();
    const response = await requested;
    assert.equal(response.status(), 200, id + ': public source rejected');
    await page.getByText(/New observations saved as a new version\.|No changed observations in this release\./).waitFor();
    // CDP's text response.body() drops EIA's UTF-8 BOM. Inspect the exact
    // bytes accepted by the application, whose identity comes from this response.
    const responseHash = response.headers()['x-d4da-source-hash'];
    const raw = Buffer.from(await page.evaluate(async hash => {
      const db = await new Promise((resolve, reject) => { const open = indexedDB.open('d4da-forecast-rooms-v1'); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
      try { return await new Promise((resolve, reject) => { const request = db.transaction('artifacts').objectStore('artifacts').get(hash); request.onsuccess = () => request.result ? resolve(Array.from(request.result)) : reject(new Error('Accepted source bytes missing')); request.onerror = () => reject(request.error); }); }
      finally { db.close(); }
    }, responseHash));
    assert.equal(responseHash, sha256(raw));
    await fs.writeFile(path.join(run.directory, id + '-source.bin'), raw);
    const after = await state();
    assert.deepEqual(after.runs, before.runs, id + ': earlier runs changed');
    assert.deepEqual(after.results, before.results, id + ': earlier results changed');
    assert.ok(after.acquisitions.length > before.acquisitions.length);
    await page.getByRole('button', { name: 'Check source update', exact: true }).click();
    await page.getByText('No changed observations in this release.', { exact: true }).waitFor();
    assert.equal((await state()).versions.length, after.versions.length, id + ': repeated update created versions');
    await compare();
    await page.getByText('Continuous updates and experiments', { exact: true }).click();
    const poll = page.getByLabel('Check source every five minutes while this room is open', { exact: true });
    await poll.check(); await page.getByText(/Source unchanged at/).waitFor(); await poll.uncheck();
    const final = await state();
    report.sources.push({ id, httpStatus: response.status(), sourceHash: sha256(raw), bytes: raw.length,
      headers: response.headers(), beforeVersions: before.versions.length, afterVersions: after.versions.length,
      sourceVersions: after.versions.map(version => version.recordHash), forecastCount: final.results.length,
      originalSnapshots: before.runs.map(record => record.payload.snapshotHash), laterSnapshots: final.runs.slice(before.runs.length).map(record => record.payload.snapshotHash) });
    console.log(JSON.stringify({ stage: 'live-source', id, versions: after.versions.length, forecasts: final.results.length }));
  }
  report.checks.push('Every real publisher request, source receipt/hash, retained acquisition, idempotent repeat, manual update, polling, and Doppler comparison before/after');

  // Controlled fixture: change an actual returned pageview value. This proves
  // the update mechanism, not a new publisher observation or forecasting skill.
  const id = 'bitcoin-attention', request = sourceRequest(id);
  const original = JSON.parse(await fs.readFile(path.join(run.directory, id + '-source.bin'), 'utf8'));
  original.items[0].views += 17;
  const correction = Buffer.from(JSON.stringify(original));
  const headers = { ...report.sources.at(-1).headers, 'content-length': String(correction.length), 'x-d4da-source-hash': sha256(correction),
    'x-d4da-source-fetched-at': new Date().toISOString(), 'x-d4da-source-url': request.url, 'x-d4da-source-through': request.through };
  delete headers['content-encoding']; delete headers['transfer-encoding'];
  await context.route('**' + request.path, route => route.fulfill({ status: 200, headers, body: correction }));
  const beforeCorrection = await state();
  await page.getByLabel('Refresh selected forecasts when accepted target data changes', { exact: true }).check();
  const beforeUpdate = await state();
  await page.getByLabel('Check source every five minutes while this room is open', { exact: true }).check();
  await until(async () => (await state()).versions.length === beforeCorrection.versions.length + 1);
  await until(async () => (await state()).results.length >= beforeUpdate.results.length + 4);
  await page.getByLabel('Check source every five minutes while this room is open', { exact: true }).uncheck();
  await page.getByLabel('Refresh selected forecasts when accepted target data changes', { exact: true }).uncheck();
  const corrected = await state(); assert.deepEqual(corrected.runs.slice(0, beforeCorrection.runs.length), beforeCorrection.runs);
  assert.notEqual(corrected.runs.at(-1).payload.snapshotHash, beforeCorrection.runs.at(-1).payload.snapshotHash);
  assert.equal(corrected.runs.at(-1).payload.snapshot.values[0], beforeCorrection.runs.at(-1).payload.snapshot.values[0] + 17);
  await fs.writeFile(path.join(run.directory, 'controlled-correction.json'), JSON.stringify({ injected: true, beforeVersions: beforeCorrection.versions.length,
    afterVersions: corrected.versions.length, originalRuns: beforeCorrection.runs.map(run => run.recordHash), correctedRuns: corrected.runs.map(run => run.recordHash) }, null, 2));
  report.checks.push('Injected correction through real polling produces a new immutable version and automatic Doppler/baseline forecasts, preserving original runs');
  await context.unroute('**' + request.path);
  await context.route('**' + request.path, route => route.fulfill({ status: 200, headers: { ...headers, 'x-d4da-source-hash': 'sha256:corrupt' }, body: correction }));
  await page.getByRole('button', { name: '1 · Add streams' }).click();
  await page.getByRole('button', { name: 'Check source update', exact: true }).click();
  await page.getByRole('alert').waitFor(); assert.match(await page.getByRole('alert').innerText(), /receipt/);
  assert.equal((await state()).versions.length, corrected.versions.length);
  assert.ok((await state()).failures.length > corrected.failures.length);
  await context.unroute('**' + request.path);
  await page.reload(); await page.getByText('eligible observations', { exact: false }).waitFor();
  assert.equal((await state()).versions.length, corrected.versions.length);
  assert.deepEqual((await state()).runs, corrected.runs);
  report.checks.push('Wrong digest is rejected and recorded; reload preserves accepted versions and all forecasts');
  await page.screenshot({ path: path.join(run.directory, 'source-updates.png'), fullPage: true });
  assert.deepEqual(report.errors, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser?.close(); await finishRun(run, report); console.log(JSON.stringify({ directory: run.directory, ...report })); }
