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
  await page.waitForTimeout(1000); // retained two-phase chart animation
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

  await page.locator('.d4-question-card').filter({ hasText: 'Does earthquake attention' }).click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('Daily Earthquake'));
  await settleChart(page);
  check('earthquake observations and attention load from retained public captures', await page.locator('.d4-series-legend > span').count() === 2);
  await page.locator('.d4-question-card').filter({ hasText: 'How do energy prices' }).click();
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
    (await page.locator('thead').innerText()).includes('Time (UTC)') && await page.locator('tbody tr').count() > 10);
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await settleChart(page);
  await chart.locator('.d4-chart-sources > summary').click();
  await chart.locator('.d4-provenance > summary').first().click();
  const downloadPromise = page.waitForEvent('download');
  await chart.getByRole('button', { name: 'Download receipt' }).first().click();
  const download = await downloadPromise;
  const receipt = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  check('export retains snapshot identity and content digest', receipt.exampleSnapshot && receipt.contentHash && receipt.observationCount > 100);

  await chart.getByRole('button', { name: 'Load from cache, peers or origin' }).click();
  await page.getByText(/Not all requested sources could be loaded/).waitFor();
  check('failed source retrieval preserves both prior lines', await page.locator('.d4-series-legend > span').count() === 2);
  check('failure clears loading controls', await chart.getByRole('button', { name: 'Load from cache, peers or origin' }).isEnabled());

  // Explicit test fixture for an origin response; never a live-provider claim.
  await page.evaluate(() => localStorage.setItem('d4da_api_keys', JSON.stringify({ fred: 'controlled-browser-fixture' })));
  let releaseOrigin;
  const originGate = new Promise(resolve => { releaseOrigin = resolve; });
  let requests = 0;
  await context.route('https://api.stlouisfed.org/**', async route => {
    requests++;
    await originGate;
    const observations = [{ date: '2026-09-01', value: '10' }, { date: '2026-09-02', value: '20' }];
    await route.fulfill({ json: route.request().url().includes('/observations') ? { observations } : { seriess: [] } });
  });
  await chart.getByRole('button', { name: 'Load from cache, peers or origin' }).click();
  await page.waitForTimeout(600);
  check('controlled origin requests reach the actual fetch path', requests > 0);
  await page.locator('.d4-question-card').last().click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('NYC'));
  releaseOrigin();
  await settleChart(page);
  await page.waitForFunction(() => !document.querySelector('.d4-chip--loading'));
  check('late origin results cannot overwrite a newer comparison',
    (await page.locator('.d4-series-legend').innerText()).includes('AI Interest')
      && !(await page.locator('.d4-series-legend').innerText()).includes('WTI'));
  await page.locator('.d4-question-card').filter({ hasText: 'How do energy prices' }).click();
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('WTI'));
  await settleChart(page);
  if (!await chart.locator('.d4-chart-sources').evaluate(el => el.open)) await chart.locator('.d4-chart-sources > summary').click();
  const priorRequests = requests;
  await chart.getByRole('button', { name: 'Load from cache, peers or origin' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.d4-chart-sources .d4-badge')].every(el => el.textContent === 'CACHE'));
  check('cache hits clear loading and do not bypass local data', requests === priorRequests
    && await chart.getByRole('button', { name: 'Load from cache, peers or origin' }).isEnabled());
  await page.evaluate(() => localStorage.removeItem('d4da_api_keys'));

  await page.locator('#dataset-search').fill('NYC Open-Meteo vs AI Interest Wikipedia');
  await page.getByRole('button', { name: 'Compare snapshots', exact: true }).waitFor();
  await page.locator('#dataset-search').press('Enter');
  await page.waitForFunction(() => document.querySelector('.d4-series-legend')?.textContent.includes('NYC'));
  await settleChart(page);
  check('search compares both sides of a question', (await page.locator('.d4-series-legend').innerText()).includes('AI Interest'));

  await page.getByRole('link', { name: 'Forecast rooms' }).click();
  await page.getByRole('heading', { name: 'Your rooms', exact: true }).waitFor();
  check('forecast room library remains reachable', page.url().includes('#rooms'));
  await page.getByRole('link', { name: 'Data Explorer', exact: true }).click();
  await settleChart(page);
  check('return from rooms restores comparison', (await page.locator('.d4-series-legend').innerText()).includes('AI Interest'));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  check('phone layout has no horizontal page overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const bounds = await page.locator('canvas').boundingBox();
  check('phone chart stays in viewport', bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y < 600);
  await page.screenshot({ path: path.join(output, 'phone.png'), fullPage: true });
  check('no browser page exceptions', errors.length === 0);
  await context.close();
} finally {
  await fs.writeFile(path.join(output, 'receipt.json'), JSON.stringify({ base, at: new Date().toISOString(),
    browser: browser.version(), headless: true, checks, errors }, null, 2) + '\n');
  await browser.close();
}
console.log(JSON.stringify({ checks: checks.length, output, errors }));
