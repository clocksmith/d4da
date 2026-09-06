import { parseCanonical, canonicalize } from '../src/lib/signed-record.ts';
import { NETWORK_PATH, validateNetworkRequest } from '../src/network/room-network-protocol.ts';
import { createTurnRtcConfiguration } from './vendor/reploid-turn/turn-credentials.js';

const MAX_BODY = 80 * 1024, MAX_QUEUE_BYTES = 8 * 1024 * 1024;

/** Ephemeral signaling only. Browser outboxes retry until a recipient ACK;
 * room bytes, jobs, data and accepted history never enter this service. */
export function createRoomNetworkHandler({ env = process.env, now = () => Date.now() } = {}) {
  const mailboxes = new Map(), delivered = new Map(), requests = new Map(), budgets = new Map();
  let queueBytes = 0;
  function budget(key, limit) {
    const entry = budgets.get(key);
    if (entry && entry.until > now()) {
      if (entry.used >= limit) throw Object.assign(new Error('Room network rate limit'), { status: 429 });
      entry.used++;
    } else {
      if (budgets.size >= 4096) throw Object.assign(new Error('Room network admission limit'), { status: 429 });
      budgets.set(key, { used: 1, until: now() + 60000 });
    }
  }
  function prune() {
    for (const [key, value] of budgets) if (value.until <= now()) budgets.delete(key);
    for (const [key, value] of requests) if (value <= now()) requests.delete(key);
    for (const [key, value] of delivered) if (value.expires <= now()) delivered.delete(key);
    for (const [key, items] of mailboxes) {
      for (const [hash, item] of items) if (item.expires <= now()) { items.delete(hash); queueBytes -= item.bytes; }
      if (!items.size) mailboxes.delete(key);
    }
  }
  function rtc(subject) {
    const host = env.D4DA_TURN_HOST || env.REPLOID_TURN_HOST;
    const secret = env.D4DA_TURN_SHARED_SECRET || env.REPLOID_TURN_SHARED_SECRET;
    if (!host && !secret) return { configured: false, expiresAt: new Date(now() + 60000).toISOString(),
      rtcConfig: { iceTransportPolicy: 'all', iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } };
    if (!host || !secret || !/^[a-zA-Z0-9.-]+$/.test(host) || secret.length < 32) throw new Error('TURN service configuration is incomplete');
    const value = createTurnRtcConfiguration({ subject, now: now(), env: {
      REPLOID_TURN_HOST: host, REPLOID_TURN_SHARED_SECRET: secret,
      REPLOID_TURN_CREDENTIAL_TTL_SECONDS: env.D4DA_TURN_CREDENTIAL_TTL_SECONDS ?? '600',
    } });
    // The issuer remains unmodified. D4DA advertises only explicitly configured
    // transports; TCP 443 is not presented as TLS merely because of its port.
    const urls = env.D4DA_TURN_URLS ? env.D4DA_TURN_URLS.split(',').map(url => url.trim()) : [
      `turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`,
    ];
    if (!urls.length || urls.length > 8 || urls.some(url => !/^turns?:[^\s/@#]+(?:\?transport=(?:udp|tcp))?$/.test(url))) throw new Error('Invalid TURN transport URLs');
    return { ...value, configured: true, rtcConfig: { iceTransportPolicy: 'all',
      iceServers: [{ ...value.rtcConfig.iceServers[0], urls }] } };
  }
  async function processRequest(req) {
    prune(); budget('global', 1200); budget('socket:' + req.socket.remoteAddress, 600);
    if (req.method !== 'POST' || req.url !== NETWORK_PATH || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      throw Object.assign(new Error('Expected a signed JSON POST'), { status: 405 });
    }
    if (Number(req.headers['content-length']) > MAX_BODY) throw Object.assign(new Error('Network request exceeds byte limit'), { status: 413 });
    const parts = []; let length = 0;
    for await (const part of req) {
      length += part.length;
      if (length > MAX_BODY) throw Object.assign(new Error('Network request exceeds byte limit'), { status: 413 });
      parts.push(part);
    }
    const record = parseCanonical(Buffer.concat(parts).toString('utf8'), MAX_BODY);
    await validateNetworkRequest(record, now());
    const p = record.payload;
    budget('peer:' + p.peerId, 180);
    if (requests.has(record.recordHash)) throw new Error('Replayed network request');
    if (requests.size >= 4096) throw Object.assign(new Error('Network request history is full'), { status: 429 });
    requests.set(record.recordHash, Date.parse(p.expiresAt));
    if (p.operation === 'rtc') { budget('mint:' + record.issuer, 6); budget('mint-global', 120); return rtc(record.issuer); }
    if (p.operation === 'publish') {
      const signal = p.signal, destination = signal.payload.channel + ':' + signal.payload.to;
      const receipt = delivered.get(signal.recordHash);
      if (receipt?.destination === destination) return { queued: false, delivered: !receipt.rejected, rejected: receipt.rejected };
      const items = mailboxes.get(destination) ?? new Map();
      if (!items.has(signal.recordHash)) {
        const bytes = Buffer.byteLength(canonicalize(signal));
        if (items.size >= 16 || mailboxes.size >= 512 || queueBytes + bytes > MAX_QUEUE_BYTES) {
          throw Object.assign(new Error('Signaling mailbox is full'), { status: 429 });
        }
        items.set(signal.recordHash, { record: signal, bytes, expires: Date.parse(signal.payload.expiresAt) });
        mailboxes.set(destination, items); queueBytes += bytes;
      }
      return { queued: true, delivered: false };
    }
    const destination = p.channel + ':' + p.peerId, items = mailboxes.get(destination);
    for (const hash of [...p.acknowledgements, ...p.rejections]) {
      const item = items?.get(hash);
      if (item) {
        items.delete(hash); queueBytes -= item.bytes;
        if (delivered.size >= 4096) delivered.delete(delivered.keys().next().value);
        delivered.set(hash, { destination, expires: item.expires, rejected: p.rejections.includes(hash) });
      }
    }
    const signals = []; let responseBytes = Buffer.byteLength('{"signals":[]}');
    for (const item of items?.values() ?? []) {
      if (signals.length >= 8 || responseBytes + item.bytes + 1 > 500000) break;
      signals.push(item.record); responseBytes += item.bytes + 1;
    }
    return { signals };
  }
  return (req, res, next) => {
    if (req.url?.split('?')[0] !== NETWORK_PATH) { next(); return; }
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json');
    void processRequest(req).then(body => { res.writeHead(200); res.end(JSON.stringify(body)); }).catch(error => {
      const status = error.status ?? 400;
      if (status === 429) res.setHeader('Retry-After', '5');
      res.writeHead(status); res.end(JSON.stringify({ error: String(error.message).slice(0, 512) }));
    });
  };
}
