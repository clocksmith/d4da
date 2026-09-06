import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const startedAt = new Date().toISOString();
const output = path.resolve('artifacts/forecast-rooms', 'room-foundations-' + startedAt.replace(/[:.]/g, '-'));
await fs.mkdir(output, { recursive: true });
const report = { schema: 'd4da.room-foundations-qualification/v1', startedAt, status: 'running', checks: [], failures: [],
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage(); page.on('pageerror', error => report.failures.push(String(error)));
  await page.goto(process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5185/');
  const databaseChunks = (await fs.readdir('dist/assets')).filter(file => /^db-[^.]+\.js$/.test(file));
  if (databaseChunks.length !== 1) throw new Error('Expected one built DatabaseService chunk');
  report.databaseModule = '/assets/' + databaseChunks[0];
  report.observed = await page.evaluate(async moduleUrl => {
    const module = await import(moduleUrl);
    // Rollup may shorten the exported name. Resolve the actual public proxy
    // by its prototype contract; do not reimplement its worker RPC in this test.
    const services = Object.values(module).filter(value => typeof value === 'function' && value.prototype?.insertPoints && value.prototype?.querySeries);
    if (services.length !== 1) throw new Error('Built DatabaseService export is ambiguous');
    const [DatabaseService] = services;
    const db = new DatabaseService(); await db.init();
    const id = "storage:'東京\"";
    await db.insertPoints([
      { eventTime: 10, ingestTime: 100, value: 1.25, metadata: { source: '日本語 · α', original: '1.2500000000001' }, sourceReleaseTime: 90 },
      { eventTime: 20, ingestTime: 110, value: 2.5, metadata: null },
      { eventTime: 10, ingestTime: 200, value: 9.5, metadata: { corrected: true }, sourceReleaseTime: 190 },
      { eventTime: 20, ingestTime: 300, value: 0, metadata: { retracted: true }, sourceReleaseTime: 290, retracted: true },
    ], id);
    const metadata = await db.executeQuery('SELECT series_id, metadata, source_release, retracted FROM points WHERE series_id = ? ORDER BY t_ingest', [id]);
    const before = await db.querySeries(id, { knowledgeCutoff: 150 });
    const vintage = await db.querySeries(id, { knowledgeCutoff: 150, cutoffMode: 'source-vintage' });
    const latest = await db.querySeries(id);
    if (JSON.stringify([...before.values]) !== '[1.25,2.5]' || JSON.stringify([...vintage.values]) !== '[1.25]' ||
        JSON.stringify([...latest.values]) !== '[9.5]') throw new Error('Worker cutoff/retraction results differ from the oracle');
    if (metadata[0].series_id !== id || JSON.parse(metadata[0].metadata).source !== '日本語 · α' ||
        metadata[1].metadata !== null || metadata[1].source_release !== null || metadata[3].retracted !== true) throw new Error('Arrow UTF-8, JSON metadata, nulls or validity bits changed');
    await db.ingestFile(new File([JSON.stringify([{ t_event: 30, t_ingest: 100, value: 3.25 }])], 'fixture.json'), 'file-check');
    if ((await db.querySeries('file-check')).values[0] !== 3.25) throw new Error('Real JSON file ingestion failed');
    return { userAgent: navigator.userAgent, metadata: JSON.parse(JSON.stringify(metadata, (_, value) => typeof value === 'bigint' ? value.toString() : value)),
      before: [...before.values], vintage: [...vintage.values], latest: [...latest.values] };
  }, report.databaseModule);
  report.checks.push('Built DatabaseService and real DuckDB worker preserve UTF-8, JSON metadata, nulls, corrections and retractions',
    'Room-observed and strict source-vintage cutoffs match the declared oracle', 'JSON file ingestion crosses the actual worker boundary');
  await page.getByRole('button', { name: 'Open EIA room', exact: true }).click();
  await page.getByText('585 eligible observations', { exact: false }).waitFor({ timeout: 30000 });
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/room-sources/eia-storage'));
  await page.getByRole('button', { name: 'Check source update' }).click();
  const response = await responsePromise;
  const raw = await response.body();
  await fs.writeFile(path.join(output, 'eia-current.json'), raw);
  if (response.status() !== 200) throw new Error('Live EIA acquisition returned HTTP ' + response.status());
  await page.getByText(/No changed observations in this release.|New observations saved as a new version./).waitFor();
  report.source = { status: response.status(), bytes: raw.length, headers: await response.allHeaders(),
    applicationResult: await page.locator('.room-notice').innerText() };
  report.checks.push('Built application checks the live EIA release through the bounded source bridge; exact response retained in this report');
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error?.stack ?? error); process.exitCode = 1; }
finally {
  await browser?.close(); report.completedAt = new Date().toISOString();
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, checks: report.checks, failure: report.failure }));
}
