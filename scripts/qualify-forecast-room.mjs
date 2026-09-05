import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const startedAt = new Date().toISOString();
const output = path.resolve('artifacts/forecast-rooms', 'room-browser-' + startedAt.replace(/[:.]/g, '-'));
await fs.mkdir(output, { recursive: true });
const report = { schema: 'd4da.room-browser-qualification/v1', startedAt, status: 'running',
  code: { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirtyFiles: execFileSync('git', ['status', '--short'], { encoding: 'utf8' }).trim().split('\n') },
  packageSha256: createHash('sha256').update(await fs.readFile('vendor/doppler-gpu-0.5.1.tgz')).digest('hex'),
  checks: [], console: [] };
let browser;
let page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
  const context = await browser.newContext({ acceptDownloads: true });
  page = await context.newPage();
  page.on('console', message => { if (message.type() === 'error') report.console.push(message.text()); });
  page.on('pageerror', error => report.console.push(String(error)));
  await page.goto(process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5184/');
  await page.getByRole('button', { name: 'Open EIA room', exact: true }).click();
  await page.getByText('585 eligible observations', { exact: false }).waitFor({ timeout: 30000 });
  report.checks.push('Real bundled EIA history accepted');
  await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4 ||
    (document.querySelector('[role=alert]') && !document.querySelector('.room-status')), null, { timeout: 120000 });
  if (await page.locator('tbody tr').count() !== 4) throw new Error('Composed forecast failed: ' + await page.locator('[role=alert]').innerText());
  report.checks.push('Three baselines and actual signed Doppler Pack executed in application worker');
  report.results = await page.locator('table').innerText();
  report.adapter = await page.evaluate(async () => { const adapter = await navigator.gpu.requestAdapter(); return adapter ?
    Object.fromEntries(['vendor', 'architecture', 'device', 'description'].map(k => [k, adapter.info[k]])) : null; });
  if (/swiftshader|llvmpipe|software/i.test(JSON.stringify(report.adapter))) throw new Error('Software adapter');
  await page.screenshot({ path: path.join(output, 'forecasts.png'), fullPage: true });
  await context.route('**/forecast-models/**', route => route.abort());
  await page.reload();
  await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await page.getByText('Forecasts saved with their input cutoffs.', { exact: false }).waitFor({ timeout: 60000 });
  report.checks.push('Reload and repeat execution with the model origin disabled');
  await page.getByRole('button', { name: '3 · Share / fork' }).click();
  await page.getByRole('button', { name: 'Permit public sharing' }).click();
  await page.getByText('Public sharing permission saved.', { exact: true }).waitFor();
  const download = page.waitForEvent('download', { timeout: 60000 });
  await page.getByRole('button', { name: 'Export complete room' }).click();
  const file = await download;
  await file.saveAs(path.join(output, 'room.d4da.json'));
  report.checks.push('Complete portable export retained');
  report.exportBytes = (await fs.stat(path.join(output, 'room.d4da.json'))).size;
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error?.stack ?? error); process.exitCode = 1;
  if (page) {
    report.visibleState = await page.locator('body').innerText().catch(() => 'Page unavailable');
    await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
  }
}
finally {
  await browser?.close(); report.completedAt = new Date().toISOString();
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, checks: report.checks, failure: report.failure }));
}
