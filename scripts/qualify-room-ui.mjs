/* global navigator, document, requestAnimationFrame, innerWidth, getComputedStyle */
import { URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { sourceEvidence } from './room-evidence.mjs';

const origin = process.env.D4DA_QUALIFICATION_ORIGIN ?? 'http://127.0.0.1:5186';
const output = path.resolve('artifacts/room-release', new Date().toISOString().replace(/[:.]/g, '-') + '-ui');
await fs.mkdir(output, { recursive: true });
const report = { schema: 'd4da.room-ui-qualification/v1', origin, startedAt: new Date().toISOString(),
  source: await sourceEvidence(process.cwd()), status: 'running', rooms: [], errors: [], checks: [],
  topology: 'One Mac, Chrome; phone-sized viewport and touch emulation are not physical-phone evidence' };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  page = await context.newPage(); page.setDefaultTimeout(60000); context.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') report.errors.push({ message: message.text(), location: message.location() }); });
  await page.goto(origin);
  const buildResponse = await page.request.get(new URL('/room-build.json', origin).href);
  if (buildResponse.ok() && (buildResponse.headers()['content-type'] ?? '').includes('json')) {
    const build = await buildResponse.json();
    report.build = { sourceHash: build.source.sourceHash, outputHash: build.outputHash };
    await fs.writeFile(path.join(output, 'room-build.json'), JSON.stringify(build, null, 2));
  }
  await page.waitForSelector('[data-renderer="webgpu"]');
  report.adapter = await page.evaluate(async () => { const adapter = await navigator.gpu.requestAdapter(); return { vendor: adapter.info.vendor,
    architecture: adapter.info.architecture, description: adapter.info.description }; });
  assert.doesNotMatch(JSON.stringify(report.adapter), /swiftshader|llvmpipe|software/i);
  assert.equal(await page.locator('[data-starter]').count(), 7);
  await page.screenshot({ path: path.join(output, 'home-desktop.png'), fullPage: true });
  const surface = page.locator('.graph-surface'); const box = await surface.boundingBox();
  const beforePoints = Number(await surface.getAttribute('data-rendered-points'));
  await page.getByRole('button', { name: '3M', exact: true }).click();
  await page.waitForFunction(count => Number(document.querySelector('.graph-surface').dataset.renderedPoints) < count, beforePoints);
  report.interactiveFrameMs = [];
  for (let i = 0; i < 48; i++) {
    await page.mouse.move(box.x + 70 + (box.width - 100) * i / 48, box.y + box.height / 2);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    report.interactiveFrameMs.push(Number(await surface.getAttribute('data-render-ms')));
  }
  report.cpuFrameP99Ms = [...report.interactiveFrameMs].sort((a, b) => a - b).at(-1);
  assert.ok(report.cpuFrameP99Ms <= 16, 'Interactive CPU drawing exceeded the unchanged 16 ms target');
  await surface.focus(); await page.keyboard.press('Home'); await page.keyboard.press('ArrowLeft');
  assert.notEqual(await page.locator('.graph-reading small').innerText(), '2026-08-28');
  console.log(JSON.stringify({ stage: 'check', rooms: report.rooms.length }));
  report.checks.push('Actual WebGPU chart, date/value inspection, range culling and keyboard controls; CPU frame work <=16 ms');
  for (const id of ['eia', 'fed-rate', 'wti', 'eur-usd', 'weather', 'ai-attention', 'bitcoin-attention']) {
    if (id !== 'eia') await page.getByRole('link', { name: 'D4DA rooms' }).click();
    await page.locator('[data-starter="' + id + '"]').click();
    await page.getByText('eligible observations', { exact: false }).waitFor();
    const observations = await page.getByText('eligible observations', { exact: false }).innerText();
    await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
    await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.room-notice')?.textContent === 'Forecasts saved.' || document.querySelector('[role=alert]'), null, { timeout: 120000 });
    assert.equal(await page.locator('[role=alert]').count(), 0, id + ': forecast error');
    assert.equal(await page.locator('tbody tr').count(), 4, id + ': comparison incomplete');
    report.rooms.push({ id, observations, results: await page.locator('table').innerText() }); console.log(JSON.stringify({ stage: 'starter', id }));
    if (id === 'eia') await page.screenshot({ path: path.join(output, 'room-forecasts.png'), fullPage: true });
  }
  console.log(JSON.stringify({ stage: 'check', rooms: report.rooms.length }));
  report.checks.push('All seven captured starters execute three baselines and the actual signed Doppler Chronos Pack');
  await context.route('**/forecast-models/**', route => route.abort());
  await context.route('**/room-data/**', route => route.abort());
  await page.reload(); await page.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await page.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await page.getByText('Forecasts saved.', { exact: true }).waitFor();
  assert.equal(await page.locator('tbody tr').count(), 4);
  await page.getByRole('button', { name: '3 · Share / fork' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export complete room', exact: true }).click();
  await (await downloading).saveAs(path.join(output, 'room.d4da.json'));
  console.log(JSON.stringify({ stage: 'check', rooms: report.rooms.length }));
  report.checks.push('Reload, repeat forecast, and complete export with data and model origins blocked');
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const phone = await mobile.newPage(); await phone.goto(origin);
  await phone.waitForSelector('[data-renderer="webgpu"]');
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await phone.locator('.room-brand .d4-four-a').evaluate(element => getComputedStyle(element).animationName), 'none');
  await phone.screenshot({ path: path.join(output, 'home-mobile-viewport.png'), fullPage: true });
  await phone.getByRole('button', { name: 'Join a room', exact: true }).click();
  assert.equal(await phone.getByLabel('Invitation or connection message', { exact: true }).isVisible(), true);
  console.log(JSON.stringify({ stage: 'check', rooms: report.rooms.length }));
  report.checks.push('390px layout has no horizontal overflow; reduced motion stops the 4; invitation entry works before creating a room');
  const fallback = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await fallback.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }));
  const noGpu = await fallback.newPage(); await noGpu.goto(origin);
  await noGpu.waitForSelector('[data-renderer="canvas2d"]');
  await noGpu.getByRole('button', { name: 'Open EIA room', exact: true }).click();
  await noGpu.getByText('585 eligible observations', { exact: false }).waitFor();
  await noGpu.getByRole('button', { name: '2 · Compare forecasts' }).click();
  await noGpu.getByLabel('Include Chronos-Bolt').uncheck();
  await noGpu.getByRole('button', { name: 'Compare forecasts', exact: true }).click();
  await noGpu.getByText('Forecasts saved.', { exact: true }).waitFor();
  assert.equal(await noGpu.locator('tbody tr').count(), 3);
  console.log(JSON.stringify({ stage: 'check', rooms: report.rooms.length }));
  report.checks.push('Without navigator.gpu, Canvas 2D and the three statistical baselines remain usable');
  const explorer = await browser.newPage(); explorer.setDefaultTimeout(20000); await explorer.goto(origin + '/#explorer');
  const cards = explorer.locator('.d4-question-card'); await cards.first().waitFor();
  report.explorer = [];
  for (let i = 0; i < await cards.count(); i++) {
    const labels = await cards.nth(i).locator('.d4-badge').allTextContents();
    const expected = labels.map(label => label.trim().replace(/^[✓○↻]\s*/, ''));
    await cards.nth(i).getByRole('button', { name: 'Use bundled snapshot', exact: true }).click();
    await explorer.waitForFunction(labels => { const cards = [...document.querySelectorAll('.d4-series-card')]; return cards.length === labels.length && labels.every(label => cards.some(card => card.textContent.includes(label))); }, expected);
    // The user-visible point counts provide a second check that a button did
    // not merely select catalog metadata. State settles through actual UI work.
    const points = await explorer.getByText(/\d+ pts/, { exact: true }).allTextContents();
    assert.equal(points.length, 2, 'Explorer snapshot must load both requested series');
    console.log(JSON.stringify({ stage: 'explorer', i, points }));
    report.explorer.push({ question: await cards.nth(i).innerText(), points });
  }
  assert.equal(report.errors.length, 0, 'Browser errors');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  if (page) await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
} finally {
  await browser?.close(); report.completedAt = new Date().toISOString();
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, checks: report.checks, failure: report.failure }));
}
