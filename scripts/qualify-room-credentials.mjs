import { chromium } from 'playwright';
import { randomBytes, randomUUID } from 'node:crypto';
import { canonicalize, createSigningIdentity, signRecord } from '../src/lib/signed-record.ts';
import { NETWORK_REQUEST_SCHEMA } from '../src/network/room-network-protocol.ts';
import { startRun, finishRun } from './run-evidence.mjs';

const origin = new URL(process.argv.find(arg => arg.startsWith('--origin='))?.slice(9) ?? 'https://data.d4da.com');
const transport = process.argv.includes('--tls') ? 'tls' : process.argv.includes('--tcp') ? 'tcp' : 'udp';
const verifyExpiry = !process.argv.includes('--allocation-only');
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('Expected a public HTTPS origin');
}
const run = await startRun(process.cwd(), 'forecast-rooms', process.argv, {
  origin: origin.origin, transport, verifyExpiry, topology: 'One Chrome browser on one Mac; actual public issuer and relay allocation',
  oracle: verifyExpiry ? 'Allocate with an issued credential, wait for its real expiry, require rejection, then allocate with a freshly issued credential'
    : 'Allocate with a freshly issued credential; no credential expiry or application transfer assertion',
});
const report = { status: 'running', expiryChecked: false, stages: [] };
let browser;
try {
  const identity = await createSigningIdentity();
  const peerId = identity.keyId.slice(7, 39) + randomBytes(4).toString('hex');
  async function issue() {
    const now = Date.now();
    const body = canonicalize(await signRecord(NETWORK_REQUEST_SCHEMA, {
      peerId, nonce: randomUUID(), issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 30000).toISOString(),
      operation: 'rtc', channel: null, signal: null, acknowledgements: [], rejections: [],
    }, identity));
    const response = await fetch(new URL('/api/room-network', origin), { method: 'POST', body,
      headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (response.status !== 200) throw new Error('Public credential issuance failed: ' + response.status);
    const issued = await response.json();
    const iceServers = (issued.rtcConfig?.iceServers ?? []).flatMap(server => {
      const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url => transport === 'tls'
        ? url.startsWith('turns:') && url.endsWith('?transport=tcp')
        : url.startsWith('turn:') && url.endsWith('?transport=' + transport));
      return urls.length ? [{ ...server, urls }] : [];
    });
    const expires = Date.parse(issued.expiresAt);
    if (!issued.configured || !iceServers.length || !Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + 900000) {
      throw new Error('Missing or out-of-budget credential expiry');
    }
    return { iceServers, expires, expiresAt: issued.expiresAt };
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage(); await page.goto(origin.origin);
  report.browser = browser.version();
  async function allocate(name, issued) {
    const result = await page.evaluate(async iceServers => {
      const pc = new RTCPeerConnection({ iceTransportPolicy: 'relay', iceServers });
      let relays = 0; const errors = [];
      pc.addEventListener('icecandidate', event => { if (event.candidate?.type === 'relay') relays++; });
      pc.addEventListener('icecandidateerror', event => { errors.push({ code: event.errorCode }); });
      const start = performance.now();
      try {
        pc.createDataChannel('allocation-check');
        await pc.setLocalDescription(await pc.createOffer());
        await new Promise(resolve => {
          const timer = setTimeout(resolve, 25000);
          const done = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } };
          pc.addEventListener('icegatheringstatechange', done); done();
        });
        return { relays, errors, elapsedMs: performance.now() - start, gatheringState: pc.iceGatheringState };
      } finally { pc.close(); }
    }, issued.iceServers);
    report.stages.push({ name, at: new Date().toISOString(), credentialExpiresAt: issued.expiresAt, ...result });
    console.log(JSON.stringify({ directory: run.directory, stage: name, ...result }));
    return result;
  }
  const issued = await issue();
  report.urls = issued.iceServers.flatMap(server => server.urls);
  if (!(await allocate('before-expiry', issued)).relays) throw new Error('The fresh issued credential did not allocate a public relay candidate');
  if (verifyExpiry) {
  while (Date.now() < issued.expires + 2000) {
    console.log(JSON.stringify({ directory: run.directory, stage: 'waiting-for-real-credential-expiry', expiresAt: issued.expiresAt }));
    await new Promise(resolve => setTimeout(resolve, Math.min(30000, issued.expires + 2000 - Date.now())));
  }
  if ((await allocate('after-expiry', issued)).relays) throw new Error('The public relay accepted an expired credential');
  const refreshed = await issue();
  if (refreshed.expires <= issued.expires || !(await allocate('after-refresh', refreshed)).relays) throw new Error('Fresh credential recovery failed');
  report.expiryChecked = true;
  }
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error.stack ?? error); process.exitCode = 1; }
finally { await browser?.close(); }
await finishRun(run, report);
console.log(JSON.stringify({ directory: run.directory, ...report }));
