import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const source = readFileSync(new URL('../sites/d4da-com/js/d4da-analytics.js', import.meta.url), 'utf8');
const hash = (body, encoding = 'base64') => createHash('sha256').update(body).digest(encoding);
const pinPath = '/js/d4da-analytics-off.' + hash(source, 'hex').slice(0, 16) + '.js';
const serveWithIntegrity = async (route, body) => {
  const response = await route.fetch({ maxRedirects: 0 });
  const oldIntegrity = 'integrity="sha256-' + hash(source) + '"';
  const newIntegrity = 'integrity="sha256-' + hash(body) + '"';
  const html = await response.text();
  assert.ok(html.includes(oldIntegrity));
  return route.fulfill({ response, body: html.replace(oldIntegrity, newIntegrity) });
};
const sourceWithHooks = source + `\nwindow.hooks = [];
window.D4DAAnalytics = { beginWorld() {
  hooks.push('start');
  return { ready() { hooks.push('ready'); }, failed() { hooks.push('failed'); } };
}};\n`;
const server = spawn(process.execPath, ['scripts/serve-world.mjs'], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
let browser;
try {
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Loopback server did not start')), 5000);
    let output = '';
    server.stdout.on('data', bytes => {
      output += bytes;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('error', reject);
  });
  browser = await chromium.launch({ headless: true, channel: 'chrome',
    args: ['--proxy-server=http://127.0.0.1:1', '--disable-background-networking', '--disable-quic'] });
  for (const [label, inject, fail] of [
    ['actual disabled export', false, false],
    ['mock reports ready', true, false],
    ['mock reports startup failure', true, true],
  ]) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const analyticsAttempts = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        if (/google-analytics|googletagmanager|firebaseinstallations/.test(url.hostname)) analyticsAttempts.push(url.hostname);
        return route.abort('blockedbyclient');
      }
      if (fail && url.pathname === '/js/d4da-route-config.js') return route.abort('failed');
      if (inject && url.pathname === '/' && route.request().isNavigationRequest()) return serveWithIntegrity(route, sourceWithHooks);
      if (inject && url.pathname === pinPath) return route.fulfill({ contentType: 'text/javascript', body: sourceWithHooks });
      return route.continue();
    });
    const page = await context.newPage();
    await page.goto(origin + '/?unbounded=mock-canary');
    await page.waitForFunction(fail => fail
      ? document.getElementById('shell-fallback')?.textContent.includes('could not start')
      : window.SimulatteWorld?.isStarted(), fail);
    if (!fail) await page.evaluate(() => Promise.all([SimulatteWorld.start(), SimulatteWorld.start()]));
    assert.deepEqual(await page.evaluate(() => window.hooks || []), inject ? ['start', fail ? 'failed' : 'ready'] : []);
    assert.deepEqual(analyticsAttempts, [], label);
    console.log('PASS ' + label + ': zero analytics requests');
    await context.close();
  }
  const mockTag = [
    'const push = window.dataLayer.push.bind(window.dataLayer);',
    'window.dataLayer.push = function(args) {',
    '  if (args[0] === "event") fetch("https://www.google-analytics.com/g/collect",',
    '    {method:"POST",mode:"no-cors",body:JSON.stringify(Array.from(args))}).catch(() => {});',
    '  return push(args);',
    '};',
  ].join(String.fromCharCode(10));
  for (const gpc of [false, true]) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    let loads = 0;
    const sends = [];
    const fixtureSource = source
      .replace("const COLLECTION_ENABLED = false;", "const COLLECTION_ENABLED = true;")
      .replace("const SITE_ORIGIN = 'https://d4da.com';", 'const SITE_ORIGIN = ' + JSON.stringify(origin) + ';');
    assert.notEqual(fixtureSource, source);
    if (gpc) await context.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) {
        if (url.pathname === '/' && route.request().isNavigationRequest()) return serveWithIntegrity(route, fixtureSource);
        return url.pathname === pinPath
          ? route.fulfill({ contentType: 'text/javascript', body: fixtureSource }) : route.continue();
      }
      if (url.href === 'https://www.googletagmanager.com/gtag/js?id=G-8QPKEV06ZP') {
        loads += 1;
        return route.fulfill({ contentType: 'text/javascript', body: mockTag });
      }
      if (url.href === 'https://www.google-analytics.com/g/collect') sends.push(JSON.parse(route.request().postData()));
      return route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    await page.goto(origin + '/?unbounded=do-not-send#private');
    const ready = () => page.waitForFunction(() => window.SimulatteWorld?.isStarted());
    await ready();
    assert.deepEqual([loads, sends.length], [0, 0], 'before consent or with GPC');
    const summary = page.getByText('Analytics preferences', { exact: true });
    if (gpc) {
      assert.equal(await summary.count(), 0);
      await page.evaluate(() => localStorage.setItem('d4da:world-analytics-consent:v1', 'granted'));
      await page.reload(); await ready();
      assert.deepEqual([loads, sends.length], [0, 0], 'GPC overrides stored grant');
      console.log('PASS enabled loopback fixture: GPC prevents UI and provider traffic despite stored grant');
    } else {
      const clickAndReload = async name => {
        await summary.click();
        await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name, exact: true }).click()]);
        await ready();
      };
      await clickAndReload('Allow analytics and reload');
      await page.waitForFunction(() => window.dataLayer?.filter(a => a[0] === 'event').length === 2);
      for (let i = 0; i < 100 && sends.length < 2; ++i) await new Promise(r => setTimeout(r, 20));
      assert.deepEqual([loads, sends.length], [1, 2]);
      assert.deepEqual(sends.map(x => x[1]), ['experience_start', 'experience_ready']);
      assert.ok(sends.every(x => x[2].send_to === 'G-8QPKEV06ZP' && x[2].page_location === 'https://d4da.com/' && x[2].page_referrer === ''));
      assert.doesNotMatch(JSON.stringify(sends), /do-not-send|#private/);
      await clickAndReload('Turn analytics off');
      assert.deepEqual([loads, sends.length], [1, 2], 'none after revoke');
      console.log('PASS enabled loopback fixture: 0 requests before grant, 2 intercepted mock event attempts after grant, 0 after revoke');
    }
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
  if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
}
