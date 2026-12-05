import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

// Actual app path; no model execution or fake chart renderer.
const base = process.env.EXPLORER_URL || 'http://127.0.0.1:5194/';
const output = process.env.EXPLORER_RECEIPT_DIR || 'artifacts/explorer/20261107-repair';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const checks = [], errors = [];
const check = (name, value) => { assert.ok(value, name); checks.push(name); };
const settleChart = async page => {
  await page.locator('canvas').waitFor();
  await page.waitForTimeout(300); // wait for fast preset transition to finish
};
try {
  const blocked = await browser.newContext();
  await blocked.route('**/duckdb/**', route => route.abort());
  const early = await blocked.newPage();
  await early.goto(base);
  await settleChart(early);
  check('captured chart opens with DuckDB assets unavailable', await early.locator('.d4-series-legend > span').count() === 2);
  await blocked.close();

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await settleChart(page);
  const chart = page.locator('.d4-explore-chart');
  check('root is the explorer and a chart is visible above the catalog',
    await page.getByRole('heading', { name: 'Data Explorer' }).isVisible()
      && (await page.locator('canvas').boundingBox()).y < 600);
  check('rendered canvas contains colored traces', await page.locator('canvas').evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let colored = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1] > 100 && pixels[i + 1] - pixels[i + 2] > 40) colored++;
    return colored > 500;
  }));
  check('capture dates retain the year', (await chart.locator('.d4-chart-caption').first().innerText()).includes('2025'));
  await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true });

  await page.locator('.d4-preset-pill').filter({ hasText: 'Earthquakes' }).click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('Daily Earthquake'));
  await settleChart(page);
  check('earthquake observations and attention load from retained public captures', await page.locator('.d4-series-legend > span').count() === 2);
  await page.locator('.d4-preset-pill').filter({ hasText: 'Oil vs Fed rate' }).click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('WTI'));
  await settleChart(page);
  check('keyed-source snapshots are available without an origin API key',
    (await page.locator('.d4-series-legend').innerText()).includes('Federal Funds'));
  const link = page.url();
  await page.reload(); await settleChart(page);
  check('comparison reload preserves selection and snapshot mode', page.url() === link);

  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.locator('tbody tr').first().waitFor();
  check('table exposes actual observations with UTC dates',
    /date \(utc\)|time \(utc\)/i.test(await page.locator('thead').innerText()) && await page.locator('tbody tr').count() > 10);
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await settleChart(page);
  await chart.locator('.d4-chart-sources > summary').click();
  await chart.locator('.d4-provenance > summary').first().click();
  const downloadPromise = page.waitForEvent('download');
  await chart.getByRole('button', { name: 'Download receipt' }).first().click();
  const download = await downloadPromise;
  const receipt = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  check('export retains snapshot identity and content digest', receipt.exampleSnapshot && receipt.contentHash && receipt.observationCount > 100);

  // Explicit test fixture for a keyed catalog origin response; never a live-provider claim.
  await page.evaluate(() => localStorage.setItem('d4da_api_keys', JSON.stringify({ fred: 'controlled-browser-fixture' })));
  await page.reload();
  await settleChart(page);
  const showAll = page.getByRole('button', { name: /Show all/ });
  if (await showAll.isVisible()) await showAll.click();
  let releaseOrigin, sawRequest;
  const originGate = new Promise(resolve => { releaseOrigin = resolve; });
  const fredReq = new Promise(resolve => { sawRequest = resolve; });
  let requests = 0;
  await context.route('https://api.stlouisfed.org/**', async route => {
    requests++;
    sawRequest();
    await originGate;
    const observations = [{ date: '2026-09-01', value: '10' }, { date: '2026-09-02', value: '20' }];
    await route.fulfill({ json: route.request().url().includes('/observations') ? { observations } : { seriess: [] } });
  });
  await page.locator('.d4-catalog-item').filter({ hasText: 'Consumer Price Index (FRED)' }).click();
  await fredReq;
  check('controlled origin requests reach the actual fetch path', requests > 0);
  await page.locator('.d4-preset-pill').last().click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('NYC'));
  releaseOrigin();
  await settleChart(page);
  await page.waitForFunction(() => !document.querySelector('.d4-chip--loading'));
  check('late origin results cannot overwrite a newer comparison',
    (await page.locator('.d4-series-legend').innerText()).includes('AI Interest')
      && !(await page.locator('.d4-series-legend').innerText()).includes('Consumer Price Index'));
  await page.locator('.d4-preset-pill').filter({ hasText: 'Oil vs Fed rate' }).click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('WTI'));
  await settleChart(page);
  const priorRequests = requests;
  await page.evaluate(() => localStorage.removeItem('d4da_api_keys'));

  await page.locator('#dataset-search').fill('NYC Open-Meteo vs AI Interest Wikipedia');
  await page.getByRole('button', { name: 'Compare matched', exact: true }).waitFor();
  await page.locator('#dataset-search').press('Enter');
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('NYC'));
  await settleChart(page);
  check('search compares both sides of a question', (await page.locator('.d4-series-legend').innerText()).includes('AI Interest') && requests === priorRequests);

  await page.getByRole('link', { name: 'Forecast rooms' }).click();
  await page.getByRole('heading', { name: 'Your rooms', exact: true }).waitFor();
  check('forecast room library remains reachable', page.url().includes('#rooms'));
  await page.getByRole('link', { name: 'EIA Release' }).click();
  await page.locator('text=/Prints /').waitFor();
  check('eia release view remains reachable', page.url().includes('#release'));
  await page.getByRole('link', { name: 'Explore', exact: true }).click();
  await settleChart(page);
  check('return from rooms and release restores comparison',
    (await page.locator('.d4-series-legend').innerText()).includes('AI Interest')
      && !page.url().includes('eia-natgas')
      && page.url().includes('ai_interest'));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  check('phone layout has no horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const headerBox = await page.locator('.d4-main-header').boundingBox();
  check('phone header fits in a single row', headerBox && headerBox.height <= 68);
  const bounds = await page.locator('canvas').boundingBox();
  check('phone chart stays above the fold', bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844);
  await page.locator('canvas').click({ position: { x: bounds.width * 0.55, y: bounds.height * 0.5 } });
  await page.waitForFunction(() => /\d{4}-\d{2}-\d{2}/.test(document.querySelector('.d4-chart-hover')?.textContent || ''));
  const hoverBox = await page.locator('.d4-chart-hover').boundingBox();
  check('phone tap readout updates and stays visible above fold',
    hoverBox && hoverBox.y + hoverBox.height <= 844);
  await page.screenshot({ path: path.join(output, 'phone.png'), fullPage: true });
  check('no browser page exceptions', errors.length === 0);
  await context.close();
} finally {
  await fs.writeFile(path.join(output, 'receipt.json'), JSON.stringify({ base, at: new Date().toISOString(),
    browser: browser.version(), headless: true, checks, errors }, null, 2) + '\n');
  await browser.close();
}
console.log(JSON.stringify({ checks: checks.length, output, errors }));
