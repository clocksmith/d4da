import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const read = file => readFileSync(new URL('../' + file, import.meta.url));
const root = 'sites/d4da-com';
const legacy = '/js/d4da-analytics.js';
const disabled = read(root + legacy);
const sha = encoding => createHash('sha256').update(disabled).digest(encoding);
const pinned = '/js/d4da-analytics-off.' + sha('hex').slice(0, 16) + '.js';
const integrity = 'sha256-' + sha('base64');
assert.equal(sha('hex'), 'ef0648ef09171a1601172997f4cb259f2a4ac1b4ef71476f9da3b8a0948629ff');
assert.match(String(disabled), /const COLLECTION_ENABLED = false;/);
assert.deepEqual(disabled, read('public' + legacy));
assert.deepEqual(disabled, read(root + pinned));
const routes = ['/', '/agents/', '/c/', '/data/', '/infra/', '/reploid/', '/research/', '/systems/'];
const world = JSON.parse(read('firebase.json')).hosting.find(a => a.target === 'world');
assert.equal(world.public, root);
const applicable = path => world.headers
  .filter(rule => rule.source === path || rule.regex && new RegExp(rule.regex).test(path))
  .flatMap(rule => rule.headers).filter(h => h.key.toLowerCase() === 'cache-control').map(h => h.value);
const revalidate = 'no-cache, max-age=0, must-revalidate';
const immutable = 'public, max-age=31536000, immutable';
assert.deepEqual(applicable(legacy), [revalidate]);
assert.deepEqual(applicable(pinned), [immutable]);
for (const route of routes) {
  const html = read(root + route + 'index.html').toString();
  assert.equal(html.split(pinned).length, 2, route);
  assert.ok(html.includes('integrity="' + integrity + '"'), route);
  assert.ok(!html.includes(legacy), route);
  if (html.includes('src="/js/simulatte-world.js')) {
    assert.ok(html.indexOf(pinned) < html.indexOf('src="/js/simulatte-world.js'), route);
  }
  for (const pathname of [route, route.slice(0, -1), route + 'index.html'].filter(Boolean)) {
    assert.deepEqual(applicable(pathname), [revalidate], pathname);
  }
}

let cutover = false;
const hits = new Map();
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  hits.set(pathname, (hits.get(pathname) || 0) + 1);
  const send = (body, type, cache = 'no-store') => {
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
    res.end(body);
  };
  // Inert legacy marker; never execute the real old telemetry sender.
  if (pathname === '/legacy-cache-probe') return send('<script src="' + legacy + '"></script>', 'text/html');
  if (pathname === legacy) return cutover
    ? send(disabled, 'text/javascript', applicable(legacy)[0])
    : send('window.cachedLegacyAnalytics = true;', 'text/javascript', 'public, max-age=3600');
  if (pathname === pinned) return send(disabled, 'text/javascript', applicable(pinned)[0]);
  if (routes.includes(pathname)) return send(read(root + pathname + 'index.html'), 'text/html', applicable(pathname)[0]);
  // Only the actual HTML and the asset under test are served in this cache
  // fixture. Product lifecycle behavior is covered by world-analytics.smoke.
  res.writeHead(404, { 'Cache-Control': 'no-store' }).end();
});
await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  // Do not register Playwright routes, which disable HTTP caching. The
  // unreachable loopback proxy blocks all non-loopback traffic instead.
  browser = await chromium.launch({ headless: true, channel: 'chrome',
    args: ['--proxy-server=http://127.0.0.1:1', '--disable-background-networking', '--disable-quic'] });
  const warm = await browser.newContext({ serviceWorkers: 'block' });
  const cold = await browser.newContext({ serviceWorkers: 'block' });
  const attempts = [];
  for (const context of [warm, cold]) {
    context.on('request', req => {
      if (/google-analytics|googletagmanager|firebaseinstallations/.test(new URL(req.url()).hostname)) attempts.push(req.url());
    });
  }
  const old = await warm.newPage();
  await old.goto(origin + '/legacy-cache-probe');
  assert.equal(await old.evaluate(() => window.cachedLegacyAnalytics), true);
  const oldHits = hits.get(legacy);
  cutover = true;
  await old.goto(origin + '/legacy-cache-probe');
  assert.equal(await old.evaluate(() => window.cachedLegacyAnalytics), true, 'legacy script is truly warm');
  assert.equal(hits.get(legacy), oldHits);
  for (const [label, context] of [['warm legacy cache', warm], ['fresh context', cold]]) {
    const page = await context.newPage();
    const pinnedBefore = hits.get(pinned) || 0;
    for (const route of routes) {
      await page.goto(origin + route);
      assert.equal(await page.evaluate(() => window.D4DAAnalytics?.consentStatus()), 'off', route);
      assert.equal(await page.evaluate(() => Boolean(window.cachedLegacyAnalytics)), false, route);
    }
    assert.equal(hits.get(pinned), pinnedBefore + 1, 'pinned asset reused within ' + label);
    console.log('PASS ' + label + ': eight routes use the same verified disabled bytes, one pinned fetch');
  }
  assert.equal(hits.get(legacy), oldHits, 'no renewed HTML used the legacy URL');
  assert.deepEqual(attempts, [], 'zero provider attempts');
  await warm.close();
  await cold.close();
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
