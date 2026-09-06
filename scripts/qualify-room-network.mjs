import { revealRoomConnectionOptions } from './room-browser-fixtures.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import { chromium, webkit } from 'playwright';
import { startRun, finishRun } from './run-evidence.mjs';
import { createSyntheticRoom, exportRoom, updateSyntheticRoom } from './room-browser-fixtures.mjs';
import { sha256 } from './room-evidence.mjs';
import { observeRoomWorkers } from './room-worker-evidence.mjs';

const transport = process.argv.includes('--all-transports') ? 'any' : process.argv.includes('--tls') ? 'tls' : process.argv.includes('--tcp') ? 'tcp' : 'udp';
const browserKind = process.argv.includes('--webkit') ? 'webkit' : 'chrome';
const recovery = !process.argv.includes('--no-recovery');
const restartPublicRelay = process.argv.includes('--restart-public-relay');
const interruptTransfer = process.argv.includes('--interrupt-transfer');
if (interruptTransfer && browserKind !== 'chrome') throw new Error('--interrupt-transfer requires the Chrome Pack episode');
const publicOrigin = process.argv.find(value => value.startsWith('--origin='))?.slice('--origin='.length);
const buildReceipt = process.argv.find(value => value.startsWith('--build-receipt='))?.slice('--build-receipt='.length) ?? 'dist/room-build.json';
if (transport === 'tls' && !publicOrigin) throw new Error('--tls requires a public origin with a certificate-qualified relay');
if (transport === 'any' && !publicOrigin) throw new Error('--all-transports requires a public origin');
if (publicOrigin) {
  const parsed = new URL(publicOrigin);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('--origin must be a public HTTPS origin without credentials, path, query or fragment');
  }
}
const origin = publicOrigin ? new URL(publicOrigin).origin + '/' : 'https://127.0.0.1:5192/';
if (restartPublicRelay && (origin !== 'https://data.d4da.com/' || !recovery)) {
  throw new Error('--restart-public-relay requires the owned data.d4da.com deployment and recovery checks');
}
const run = await startRun(process.cwd(), 'forecast-rooms', process.argv, {
  topology: publicOrigin
    ? 'Two isolated browser contexts on one Mac/operator, public Hosting and cloud TURN. Not independently operated browsers or physical phones.'
    : 'Two isolated browser contexts, one Mac/operator; loopback coturn. This is real relay protocol coverage, not independent NAT/mobile operators.',
  transport, browserKind, recovery, origin, interruptTransfer, buildReceipt, restartPublicRelay,
});
await fs.copyFile(new URL(import.meta.url), path.join(run.directory, 'qualification-harness.mjs'));
const report = { status: 'running', checks: [], failures: [], consoleErrors: [], requestFailures: [], signalingEvents: [], transport, browserKind, recovery,
  browserHost: browserKind === 'webkit' ? 'Desktop WebKit process with a mobile viewport; not an iPhone' : 'Desktop Chrome',
  tls: publicOrigin ? 'Normal browser and Node HTTPS certificate verification; TURN transport is recorded separately'
    : 'Local self-signed HTTPS certificate, explicitly trusted by Node and accepted by the qualification browser; production CSP retained',
  transportSelection: transport === 'any' ? 'Unchanged application RTC configuration, all publicly issued transports available'
    : publicOrigin ? 'Diagnostic constructor and setConfiguration filter publicly issued ICE URLs to the requested transport without changing endpoints or credentials' : 'Only the requested local listener operates',
  relayOracle: 'Both selected local candidates must be relays on the requested transport. A remote prflx view must correlate with the opposite selected relay through endpoint fingerprints; if its address is withheld, require the visible reverse endpoint and exact reciprocal nonzero byte counters. Raw types and missing addresses remain unchanged.',
  sharedRelayRestarted: false };
const children = new Set(), logs = [];
let browser, turn, preview, startTurn;
let publicRelayNeedsRestore = false;
const restoreUnit = 'd4da-turn-qualification-restore-' + run.receipt.id.toLowerCase().replaceAll('.', '-');
async function controlPublicRelay(action) {
  // Explicit operator-only fault injection. A remote watchdog restores service
  // even if this browser harness or its SSH connection disappears.
  const commands = action === 'stop'
    ? ['sudo systemctl is-active --quiet d4da-turn.service',
      `sudo systemd-run --unit=${restoreUnit} --on-active=180s /usr/bin/systemctl start d4da-turn.service`,
      'sudo systemctl stop d4da-turn.service',
      '! sudo systemctl is-active --quiet d4da-turn.service']
    : ['sudo systemctl start d4da-turn.service',
      'sudo systemctl is-active --quiet d4da-turn.service',
      `sudo systemctl stop ${restoreUnit}.timer`];
  const args = ['compute', 'ssh', 'd4da-turn', '--project=binesc', '--zone=us-central1-a',
    '--tunnel-through-iap', '--quiet', '--command=' + commands.join(' && ')];
  const at = new Date().toISOString();
  const child = spawn('gcloud', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => output.push(bytes));
  const exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  report.publicRelayControl ??= [];
  report.publicRelayControl.push({ action, at, completedAt: new Date().toISOString(), exitCode,
    command: ['gcloud', ...args], output: Buffer.concat(output).toString() });
  if (exitCode !== 0) throw new Error('Public relay ' + action + ' failed; inspect retained control output');
  if (action === 'start') { publicRelayNeedsRestore = false; report.sharedRelayRestarted = true; }
}
const secret = randomBytes(32).toString('hex');
const endpointKey = Array.from(randomBytes(32));
const privateConfig = path.join(run.directory, 'turn.private.conf');
const certificateFile = path.join(run.directory, 'preview-cert.pem'), privateKey = path.join(run.directory, 'preview.private.key.pem');
let certificate;
async function readLocal(url) {
  if (publicOrigin) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    return { status: response.status, headers: Object.fromEntries(response.headers), bytes: Buffer.from(await response.arrayBuffer()) };
  }
  return new Promise((resolve, reject) => {
    const request = https.get(url, { ca: certificate }, response => {
      const parts = []; response.on('data', bytes => parts.push(bytes)); response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, bytes: Buffer.concat(parts) }));
    });
    request.on('error', reject); request.setTimeout(10000, () => request.destroy(new Error('Local HTTPS request timeout')));
  });
}
function launch(command, args, name, env = process.env) {
  const child = spawn(command, args, { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child); child.once('exit', () => children.delete(child));
  const output = [];
  child.stdout.on('data', bytes => output.push(bytes)); child.stderr.on('data', bytes => output.push(bytes));
  child.once('error', error => output.push(Buffer.from(String(error)))); logs.push({ name, output }); return child;
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => { child.once('exit', resolve); child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000); child.once('exit', () => clearTimeout(timer)); });
}
async function eventually(check, message, timeout = 90000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(message);
}
async function connectionEvidence(page) {
  return page.evaluate(async keyBytes => {
    const key = await crypto.subtle.importKey('raw', new Uint8Array(keyBytes), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const endpoint = async candidate => {
      if (!candidate?.address || !candidate.port || !candidate.protocol) return null;
      const bytes = new TextEncoder().encode(JSON.stringify([candidate.address, candidate.port, candidate.protocol]));
      const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes));
      return 'hmac-sha256:' + Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    };
    const results = [];
    for (const { pc, events, policy, gathering } of window.__roomRtcConnections) {
      const values = [...(await pc.getStats()).values()];
      const transport = values.find(item => item.type === 'transport' && item.selectedCandidatePairId);
      const pair = transport ? values.find(item => item.id === transport.selectedCandidatePairId) : values.find(item => item.type === 'candidate-pair' && item.nominated && item.state === 'succeeded');
      const local = values.find(item => item.id === pair?.localCandidateId), remote = values.find(item => item.id === pair?.remoteCandidateId);
      const generation = pc.localDescription?.sdp.match(/^a=ice-ufrag:(.+)$/m)?.[1]?.trim() ?? null;
      results.push({ policy, state: pc.connectionState, ice: pc.iceConnectionState, generation, events, gathering,
        localType: local?.candidateType ?? null, remoteType: remote?.candidateType ?? null, relayProtocol: local?.relayProtocol ?? null,
        localEndpoint: await endpoint(local), remoteEndpoint: await endpoint(remote),
        bytesSent: pair?.bytesSent ?? null, bytesReceived: pair?.bytesReceived ?? null, roundTripSeconds: pair?.currentRoundTripTime ?? null });
    }
    return results;
  }, endpointKey);
}
function requireRelays(evidence) {
  for (const [index, records] of evidence.entries()) {
    const live = records.filter(item => item.state === 'connected');
    const counterpart = evidence.filter((_, other) => other !== index).flat().filter(item => item.state === 'connected');
    // A remote peer-reflexive label describes how ICE learned that endpoint.
    // Chrome may withhold that address (WebRTC stats privacy). Correlate the
    // opposite selected relay using the visible direction and reciprocal byte
    // counters in that case. Never manufacture the missing address or type.
    const remoteRelay = item => item.remoteType === 'relay' || (item.remoteType === 'prflx' && item.localEndpoint &&
      counterpart.some(other => other.localType === 'relay' && other.remoteEndpoint === item.localEndpoint &&
        (item.remoteEndpoint ? other.localEndpoint === item.remoteEndpoint :
          item.bytesSent > 0 && item.bytesReceived > 0 && item.bytesSent === other.bytesReceived && item.bytesReceived === other.bytesSent)));
    if (!live.length || live.some(item => item.policy !== 'relay' || item.localType !== 'relay' || !remoteRelay(item) ||
        (item.relayProtocol !== null && (transport === 'any' ? !['udp', 'tcp', 'tls'].includes(item.relayProtocol) : item.relayProtocol !== transport)) ||
        (item.relayProtocol === null && !report.listenerEvidence?.qualified))) {
      throw new Error('Selected connection did not prove the requested TURN transport: ' + JSON.stringify(evidence));
    }
  }
}
function listenerEvidence(child) {
  const probe = protocol => {
    const args = ['-nP', '-a', '-p', String(child.pid), '-i' + protocol + ':34780',
      ...(protocol === 'TCP' ? ['-sTCP:LISTEN'] : []), '-F', 'pn'];
    const result = spawnSync('lsof', args, { encoding: 'utf8' });
    if (result.error || ![0, 1].includes(result.status)) throw new Error('Could not inspect actual coturn listeners');
    return result.status === 0 && result.stdout.includes('p' + child.pid + '\n');
  };
  const tcp = probe('TCP'), udp = probe('UDP');
  return { pid: child.pid, tcp, udp, qualified: transport === 'udp' ? udp && !tcp : tcp && !udp,
    method: 'lsof on the actual coturn PID and port 34780; the alternate plain listener and all TLS/DTLS listeners are disabled',
    interpretation: 'When browser relayProtocol is absent, relay selection plus the sole operating server listener establishes the tested control transport; the browser field remains null' };
}
const pages = [];
async function settledRelayEvidence(label) {
  // ICE restart can publish a new selected pair before its byte counters update.
  // Keep the same relay/correlation oracle, bounded settling and raw samples.
  const samples = [];
  report.connectionSamples ??= {};
  report.connectionSamples[label] = samples;
  let lastError;
  for (let attempt = 0; attempt < 40; attempt++) {
    const current = await Promise.all(pages.map(connectionEvidence));
    samples.push({ at: new Date().toISOString(), connections: current.map(records => records.map(({ events, ...record }) => record)) });
    try { requireRelays(current); return current; } catch (error) { lastError = error; }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw lastError;
}
async function storedArtifacts(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('d4da-forecast-rooms-v1', 1);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      const rows = await new Promise((resolve, reject) => {
        const rows = [], tx = db.transaction('artifacts', 'readonly');
        const cursor = tx.objectStore('artifacts').openCursor();
        cursor.onsuccess = () => { if (cursor.result) { rows.push({ hash: cursor.result.key, bytes: cursor.result.value }); cursor.result.continue(); } };
        tx.oncomplete = () => resolve(rows); tx.onabort = () => reject(tx.error);
      });
      return await Promise.all(rows.map(async ({ hash, bytes }) => {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const observed = 'sha256:' + Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
        return { hash, sizeBytes: bytes.byteLength, verified: hash === observed };
      }));
    } finally { db.close(); }
  });
}
try {
  if (!publicOrigin) {
  const turnserver = process.env.D4DA_TURNSERVER ?? '/opt/homebrew/bin/turnserver';
  report.coturn = execFileSync(turnserver, ['--version'], { encoding: 'utf8' }).trim();
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', privateKey, '-out', certificateFile,
    '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore' });
  await fs.chmod(privateKey, 0o600); certificate = await fs.readFile(certificateFile);
  await fs.writeFile(privateConfig, ['listening-ip=127.0.0.1', 'relay-ip=127.0.0.1', 'listening-port=34780',
    'min-port=49180', 'max-port=49280', 'realm=d4da-local-qualification', 'use-auth-secret', 'static-auth-secret=' + secret,
    'no-tls', 'no-dtls', transport === 'udp' ? 'no-tcp' : 'no-udp',
    'allow-loopback-peers', 'no-multicast-peers', 'no-cli', 'cli-password=' + randomBytes(16).toString('hex'),
    'user-quota=8', 'total-quota=32', 'max-bps=100000000', 'bps-capacity=200000000', 'log-file=stdout',
    'no-stdout-log', 'pidfile=' + path.join(run.directory, 'turn.pid'),
  ].join('\n') + '\n', { mode: 0o600 });
  startTurn = () => launch(turnserver, ['-c', privateConfig], 'coturn');
  turn = startTurn();
  preview = launch(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5192', '--strictPort'], 'preview', {
    ...process.env, D4DA_TURN_HOST: '127.0.0.1', D4DA_TURN_SHARED_SECRET: secret,
    D4DA_TURN_URLS: `turn:127.0.0.1:34780?transport=${transport}`,
    D4DA_PREVIEW_TLS_CERT: certificateFile, D4DA_PREVIEW_TLS_KEY: privateKey,
  });
  await eventually(async () => {
    if (preview.exitCode !== null || turn.exitCode !== null) throw new Error('Local relay/preview process failed');
    return readLocal(origin).then(response => response.status === 200).catch(() => false);
  }, 'Preview did not start', 20000);
  report.listenerEvidence = listenerEvidence(turn);
  if (!report.listenerEvidence.qualified) throw new Error('The relay transport was not isolated at the actual socket boundary');
  }
  const buildBytes = (await readLocal(new URL('room-build.json', origin))).bytes;
  const build = JSON.parse(buildBytes); await fs.writeFile(path.join(run.directory, 'room-build.json'), buildBytes);
  report.build = { sourceHash: build.source.sourceHash, outputHash: build.outputHash, receiptHash: sha256(buildBytes) };
  if (publicOrigin) {
    const expected = JSON.parse(await fs.readFile(buildReceipt, 'utf8'));
    if (expected.outputHash !== build.outputHash || expected.source.sourceHash !== build.source.sourceHash) throw new Error('Public build differs from the pinned release');
    for (let offset = 0; offset < expected.outputs.length; offset += 4) {
      await Promise.all(expected.outputs.slice(offset, offset + 4).map(async file => {
        const response = await readLocal(new URL(file.path, origin));
        if (response.status !== 200 || sha256(response.bytes) !== file.hash) throw new Error('Public artifact mismatch: ' + file.path);
      }));
    }
    report.verifiedPublicFiles = expected.outputs.length;
    const unsigned = await readLocal(new URL('api/room-network', origin));
    if (unsigned.status !== 405 || !unsigned.headers['content-type']?.includes('application/json')) throw new Error('Public signaling route did not reject unsigned GET with JSON');
    const source = await readLocal(new URL('api/room-sources/eia-storage', origin));
    if (source.status !== 200 || !source.headers['content-type']?.includes('application/json')) throw new Error('Public EIA route is not a successful JSON source response');
    report.publicRoutes = { unsignedNetworkStatus: unsigned.status, eiaStatus: source.status, eiaResponseHash: sha256(source.bytes) };
    report.checks.push('All public distribution files match the pinned build; source and signaling routes return their actual protocol responses');
  }
  report.headers = (await readLocal(origin)).headers;
  browser = browserKind === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu'] });
  report.browser = browser.version();
  for (let i = 0; i < 2; i++) {
    const context = await browser.newContext({ acceptDownloads: true, ignoreHTTPSErrors: !publicOrigin, ...(browserKind === 'webkit' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {}) });
    const page = await context.newPage(); page.setDefaultTimeout(120000);
    await observeRoomWorkers(page);
    await page.addInitScript(({ requestedTransport, remote }) => {
      const Native = RTCPeerConnection;
      window.__roomRtcConnections = [];
      const selectConfiguration = configuration => {
        if (!remote || requestedTransport === 'any') return configuration;
        const iceServers = (configuration?.iceServers ?? []).flatMap(server => {
          const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url =>
            typeof url === 'string' && (requestedTransport === 'tls'
              ? url.startsWith('turns:') && url.endsWith('?transport=tcp')
              : url.startsWith('turn:') && url.endsWith('?transport=' + requestedTransport)));
          return urls.length ? [{ ...server, urls }] : [];
        });
        if (!iceServers.length) throw new Error('Public configuration does not offer the requested TURN transport');
        return { ...configuration, iceServers };
      };
      globalThis.RTCPeerConnection = class extends Native {
        constructor(configuration) {
          configuration = selectConfiguration(configuration);
          super(configuration); const entry = { pc: this, policy: configuration?.iceTransportPolicy, events: [], gathering: [] };
          window.__roomRtcConnections.push(entry);
          const changed = () => { entry.events.push({ at: new Date().toISOString(), state: this.connectionState, ice: this.iceConnectionState }); if (entry.events.length > 100) entry.events.shift(); };
          this.addEventListener('connectionstatechange', changed); this.addEventListener('iceconnectionstatechange', changed);
          const gathered = event => { if (entry.gathering.length < 50) entry.gathering.push({ at: new Date().toISOString(),
            state: this.iceGatheringState, localCandidates: this.localDescription?.sdp.match(/^a=candidate:/gm)?.length ?? 0,
            ...(event?.type === 'icecandidateerror' ? { errorCode: event.errorCode } : {}) }); };
          this.addEventListener('icegatheringstatechange', gathered); this.addEventListener('icecandidateerror', gathered);
        }
        setConfiguration(configuration) { return super.setConfiguration(selectConfiguration(configuration)); }
      };
    }, { requestedTransport: transport, remote: Boolean(publicOrigin) });
    page.on('pageerror', error => report.failures.push({ peer: i, error: String(error) }));
    page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ peer: i, message: message.text().slice(0, 1024) }); });
    page.on('requestfailed', request => { const url = new URL(request.url()); report.requestFailures.push({ peer: i,
      url: url.origin + url.pathname, error: request.failure()?.errorText }); });
    page.on('response', async response => {
      if (new URL(response.url()).pathname !== '/api/room-network' || report.signalingEvents.length >= 512) return;
      try {
        const request = response.request().postDataJSON()?.payload;
        const body = await response.json();
        const signalSummary = signal => ({ kind: signal?.payload?.kind,
          candidates: signal?.payload?.sdp?.sdp?.match(/^a=candidate:/gm)?.length ?? 0,
          createdAt: signal?.payload?.createdAt, expiresAt: signal?.payload?.expiresAt });
        report.signalingEvents.push({ at: new Date().toISOString(), peer: i, operation: request?.operation, status: response.status(),
          ...(request?.signal ? { published: signalSummary(request.signal) } : {}),
          ...(Array.isArray(body.signals) ? { received: body.signals.map(signalSummary) } : {}),
          delivered: body.delivered, rejected: body.rejected });
      } catch { /* Closing the browser can cancel a diagnostic response read. */ }
    });
    await page.goto(origin); pages.push(page);
  }
  const [owner, receiver] = pages;
  await createSyntheticRoom(owner, browserKind === 'chrome');
  const before = await exportRoom(owner, run.directory, 'before.d4da.json');
  for (const page of pages) { await revealRoomConnectionOptions(page); await page.getByLabel('Require a relay for new connections').check(); }
  await owner.getByRole('button', { name: 'Seed room / create invitation', exact: true }).click();
  await owner.getByText('Serving permitted room bytes.', { exact: false }).waitFor();
  await receiver.getByLabel('Invitation or connection message', { exact: true }).fill(await owner.locator('textarea[readonly]').inputValue());
  await receiver.getByRole('button', { name: 'Connect automatically', exact: true }).click();
  await receiver.getByText('1 connected peers.', { exact: false }).waitFor();
  report.initialConnections = await Promise.all(pages.map(connectionEvidence)); requireRelays(report.initialConnections);
  report.checks.push('Actual shipped room UI exchanges signed signaling automatically and selects TURN relay candidates at both endpoints');
  console.log(JSON.stringify({ stage: 'connected-through-turn', directory: run.directory, transport }));
  await receiver.context().route('**/forecast-models/**', route => route.abort());
  await receiver.context().route('**/room-data/**', route => route.abort());
  await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
  if (interruptTransfer) {
    let partial;
    await eventually(async () => {
      partial = await storedArtifacts(receiver);
      return partial.reduce((sum, item) => sum + item.sizeBytes, 0) >= 2 * 1024 * 1024;
    }, 'The public transfer never persisted partial chunks');
    if (!await receiver.getByRole('button', { name: 'Cancel', exact: true }).isVisible()) throw new Error('The transfer finished before it could be interrupted');
    await receiver.getByRole('button', { name: 'Cancel', exact: true }).click();
    await eventually(() => receiver.getByRole('button', { name: 'Receive / sync', exact: true }).isEnabled(), 'Cancelled transfer did not release the UI');
    partial = await storedArtifacts(receiver);
    if (!partial.length || partial.some(item => !item.verified)) throw new Error('Cancelled transfer left invalid persisted chunks');
    if (await receiver.getByRole('heading', { name: 'qualification-signal', exact: true }).isVisible()) throw new Error('An incomplete room was accepted');
    report.interruptedTransfer = { mechanism: 'Actual Cancel control during an incomplete public Pack transfer',
      partialChunks: partial, partialBytes: partial.reduce((sum, item) => sum + item.sizeBytes, 0), incompleteRoomAccepted: false };
    await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
  }
  await receiver.getByRole('heading', { name: 'qualification-signal', exact: true }).waitFor();
  const recovered = await exportRoom(receiver, run.directory, 'recovered.d4da.json');
  if (interruptTransfer) {
    const after = await storedArtifacts(receiver);
    if (report.interruptedTransfer.partialChunks.some(chunk => !after.some(item => item.hash === chunk.hash && item.verified))) throw new Error('Resume lost a verified persisted chunk');
    report.interruptedTransfer.resumed = true;
    report.checks.push('A user-cancelled incomplete transfer keeps verified chunks, exposes no partial room and resumes to exact public Pack acceptance');
  }
  if (recovered.state.room.recordHash !== before.state.room.recordHash || JSON.stringify(recovered.state.runs) !== JSON.stringify(before.state.runs)) throw new Error('Relay custody changed room or frozen run identity');
  report.records = { roomRoot: recovered.state.room.recordHash, models: recovered.state.models?.length ?? 0, transfers: recovered.state.transfers?.length ?? 0,
    artifactBytes: recovered.artifacts.reduce((sum, artifact) => sum + Buffer.from(artifact.bytes, 'base64').length, 0) };
  report.checks.push('Origin-disabled receiver accepts exact room artifacts through TURN; Chrome includes the real signed Doppler Pack and four forecast results');
  console.log(JSON.stringify({ stage: 'origin-disabled-custody-accepted', directory: run.directory, records: report.records }));
  if (recovery) {
    // Two concurrent requests used to overwrite the one valid pending exchange.
    for (const page of pages) await page.getByText('Transfer records and connection options', { exact: true }).click();
    await Promise.all(pages.map(page => page.getByRole('button', { name: /^Reconnect / }).click()));
    await eventually(async () => {
      const current = await Promise.all(pages.map(connectionEvidence));
      return current.every((records, index) => records.some(record => record.state === 'connected' && record.generation !== report.initialConnections[index][0].generation));
    }, 'Simultaneous ICE restart did not settle');
    report.concurrentRecovery = await Promise.all(pages.map(connectionEvidence)); requireRelays(report.concurrentRecovery);
    report.checks.push('Simultaneous reconnect requests settle one new ICE generation without replacing the existing room');
    if (!publicOrigin || restartPublicRelay) {
    if (restartPublicRelay) { publicRelayNeedsRestore = true; await controlPublicRelay('stop'); }
    else await stop(turn);
    console.log(JSON.stringify({ stage: 'relay-stopped-awaiting-native-ice-failure', directory: run.directory }));
    await eventually(async () => (await Promise.all(pages.map(connectionEvidence))).some(records => records.some(record => ['disconnected', 'failed'].includes(record.ice))), 'Native ICE did not report the actual relay outage', 120000);
    report.outage = await Promise.all(pages.map(connectionEvidence));
    if (restartPublicRelay) await controlPublicRelay('start');
    else {
      turn = startTurn();
      await eventually(async () => listenerEvidence(turn).qualified, 'Restarted coturn listener did not settle', 10000);
      report.restartedListenerEvidence = listenerEvidence(turn);
    }
    await eventually(async () => {
      const current = await Promise.all(pages.map(connectionEvidence));
      return current.every((records, index) => records.some(record => record.state === 'connected' && record.generation !== report.concurrentRecovery[index].at(-1).generation));
    }, 'Automatic recovery after actual relay process loss did not settle', 120000);
    report.afterOutage = await Promise.all(pages.map(connectionEvidence)); requireRelays(report.afterOutage);
    report.checks.push('Actual coturn process loss produces native ICE failure; restarted relay and signed renegotiation restore the connection automatically');
    } else {
      report.checks.push('This case did not restart the shared public relay; actual relay-loss qualification has its own separate episode');
    }
    if (browserKind === 'chrome') {
      const cdp = await receiver.context().newCDPSession(receiver);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await updateSyntheticRoom(owner, before.state.room.payload.target.streamId);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await receiver.bringToFront();
      await receiver.getByRole('button', { name: 'Receive / sync', exact: true }).click();
      await receiver.getByText('Room and model bytes accepted.', { exact: false }).waitFor();
      const after = await exportRoom(receiver, run.directory, 'after-resume.d4da.json');
      if (after.state.versions.length !== before.state.versions.length + 1 || JSON.stringify(after.state.runs.slice(0, before.state.runs.length)) !== JSON.stringify(before.state.runs)) throw new Error('Frozen-page recovery lost new data or changed old inputs');
      report.checks.push('A genuinely frozen Chrome page resumes and accepts a later source version while keeping earlier run records exact');
    }
  }
  report.finalConnections = await settledRelayEvidence('after-final-transfer');
  report.workerEvidence = await Promise.all(pages.map(page => page.evaluate(() => window.__roomWorkerEvidence)));
  if (report.failures.length || report.workerEvidence.some(item => item.errors.length)) throw new Error('Unexpected page/worker failure');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = String(error.stack ?? error); process.exitCode = 1;
  report.connectionsAtFailure = await Promise.all(pages.map(page => connectionEvidence(page).catch(() => [])));
  for (const [index, page] of pages.entries()) {
    await page.locator('details').evaluateAll(details => details.forEach(detail => { detail.open = true; })).catch(() => {});
    // Textareas contain SDP credentials and invitation capabilities. Exclude
    // them from retained failure text rather than exporting those secrets.
    await fs.writeFile(path.join(run.directory, `peer-${index}.txt`), await page.locator('body').innerText().catch(() => 'Unavailable'));
  }
} finally {
  if (publicRelayNeedsRestore) {
    try { await controlPublicRelay('start'); }
    catch (error) { report.status = 'failed'; report.restoreFailure = String(error); process.exitCode = 1; }
  }
  await browser?.close(); for (const child of [...children]) await stop(child);
  for (const [index, log] of logs.entries()) {
    const text = Buffer.concat(log.output).toString().replaceAll(secret, '[redacted]');
    await fs.writeFile(path.join(run.directory, `${log.name}-${index}.log`), text);
  }
  await fs.rm(privateConfig, { force: true });
  await fs.rm(privateKey, { force: true });
  await finishRun(run, report);
  console.log(JSON.stringify({ directory: run.directory, status: report.status, checks: report.checks, failure: report.failure }));
}
