import { canonicalize, parseCanonical, signRecord, type SignedRecord, type SigningIdentity } from '../lib/signed-record';
import { NETWORK_PATH, NETWORK_REQUEST_SCHEMA, ROOM_SIGNAL_SCHEMA, SIGNAL_TTL_MS,
  requireChannel, validateRoomSignal, type NetworkRequest, type RoomSignal } from './room-network-protocol';
import { directRtcConfiguration, validateRtcConfiguration, type RtcConfigurationLease } from './rtc-config';

/** Per-session credentials and bounded, acknowledged signaling. No model/data
 * payloads, persisted credentials, or automatic execution are accepted here. */
export class RoomNetworkClient {
  private configuration: RtcConfigurationLease | null = null;
  private configuring: Promise<RTCConfiguration> | null = null;
  private channels = new Map<string, { until: number; receive: (signal: SignedRecord<RoomSignal>) => Promise<void>; acks: Set<string>; rejected: Set<string> }>();
  private outbox = new Map<string, SignedRecord<RoomSignal>>();
  private seen = new Map<string, { until: number; rejected: boolean }>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort = new AbortController();
  private failures = 0;
  private ticking = false;
  private closed = false;
  private onlyRelay = false;
  readonly status = { configured: false, expiresAt: null as string | null, signaling: 'off', error: '',
    requests: 0, requestBytes: 0, responseBytes: 0, retries: 0, rejectedSignals: 0 };

  constructor(readonly identity: SigningIdentity, readonly peerId: string, private changed: () => void = () => {},
    private requestFetch: typeof fetch = globalThis.fetch.bind(globalThis),
    private signalFailed: (signal: SignedRecord<RoomSignal>, error: Error) => void = () => {}) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.resume); window.addEventListener('pageshow', this.resume);
      document.addEventListener('visibilitychange', this.resume);
    }
  }
  private resume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.failures = 0; this.schedule(0);
  };
  setRelayOnly(value: boolean) {
    if (value !== this.onlyRelay) { this.onlyRelay = value; this.configuration = null; }
  }
  async rtcConfiguration(forceRefresh = false): Promise<RTCConfiguration> {
    if (this.closed) throw new Error('Room network is closed');
    if (!forceRefresh && this.configuration && Date.parse(this.configuration.expiresAt) > Date.now() + 30000) {
      return { ...this.configuration.rtcConfig, iceTransportPolicy: this.onlyRelay ? 'relay' : 'all' };
    }
    if (this.configuring) return this.configuring;
    this.configuring = (async () => {
      try {
        const value = await this.request('rtc', null);
        if (this.closed) throw new Error('Room network closed during configuration');
        const configuration = validateRtcConfiguration(value); // Validate after the awaited fetch.
        if (this.onlyRelay && !configuration.configured) throw new Error('Relay-only mode requires an operating TURN service');
        this.configuration = configuration;
        Object.assign(this.status, { configured: configuration.configured, expiresAt: configuration.expiresAt, error: '' });
        this.changed();
        return { ...configuration.rtcConfig, iceTransportPolicy: this.onlyRelay ? 'relay' as const : 'all' as const };
      } catch (error) {
        if (this.closed) throw new Error('Room network is closed');
        this.status.error = String(error); this.changed();
        // An explicitly selected relay policy or previously configured relay
        // must never silently become a direct connection after expiry/failure.
        if (this.onlyRelay || this.configuration?.configured) throw error;
        return directRtcConfiguration();
      } finally { this.configuring = null; }
    })();
    return this.configuring;
  }
  listen(channel: string, until: number, receive: (signal: SignedRecord<RoomSignal>) => Promise<void>) {
    requireChannel(channel);
    if (this.closed || !Number.isFinite(until) || until <= Date.now() || until > Date.now() + 86400000) throw new Error('Invalid signaling lease');
    if (!this.channels.has(channel) && this.channels.size >= 4) throw new Error('Too many active signaling channels');
    const state = { until, receive, acks: this.channels.get(channel)?.acks ?? new Set<string>(),
      rejected: this.channels.get(channel)?.rejected ?? new Set<string>() };
    this.channels.set(channel, state);
    this.schedule(0);
    return () => { if (this.channels.get(channel) === state) this.channels.delete(channel); };
  }
  async send(signal: Omit<RoomSignal, 'from' | 'createdAt' | 'expiresAt'>) {
    const channel = this.channels.get(signal.channel);
    if (this.closed || !channel || channel.until <= Date.now()) throw new Error('Signaling channel is closed or expired');
    if (this.outbox.size >= 16) throw new Error('Signaling outbox is full');
    const time = Date.now();
    const record = await signRecord(ROOM_SIGNAL_SCHEMA, { ...signal, from: this.peerId,
      createdAt: new Date(time).toISOString(), expiresAt: new Date(Math.min(time + SIGNAL_TTL_MS, channel.until)).toISOString() }, this.identity);
    if (this.closed || this.channels.get(signal.channel) !== channel || channel.until <= Date.now()) throw new Error('Signaling lease changed during signing');
    await validateRoomSignal(record);
    this.outbox.set(record.recordHash, record); this.schedule(0);
  }
  discardExchange(peer: string, exchange: string) {
    for (const [hash, record] of this.outbox) {
      if (record.payload.to === peer && record.payload.exchange === exchange) this.outbox.delete(hash);
    }
  }
  private async request(operation: NetworkRequest['operation'], channel: string | null,
    signal: SignedRecord<RoomSignal> | null = null, acknowledgements: string[] = [], rejections: string[] = []) {
    if (this.closed) throw new Error('Room network is closed');
    const time = Date.now();
    const record = await signRecord(NETWORK_REQUEST_SCHEMA, { peerId: this.peerId, operation, channel, signal, acknowledgements, rejections,
      nonce: crypto.randomUUID(), issuedAt: new Date(time).toISOString(), expiresAt: new Date(time + 30000).toISOString() } satisfies NetworkRequest, this.identity);
    const body = canonicalize(record);
    const abort = new AbortController();
    const cancel = () => abort.abort(); this.abort.signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 10000);
    try {
      if (this.closed) throw new Error('Room network is closed');
      this.status.requests++; this.status.requestBytes += new TextEncoder().encode(body).length;
      const response = await this.requestFetch(NETWORK_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body, cache: 'no-store', credentials: 'same-origin', signal: abort.signal });
      if (!response.ok) throw new Error('Room network returned HTTP ' + response.status);
      if (Number(response.headers.get('Content-Length')) > 600000 || !response.body) throw new Error('Unbounded room network response');
      const reader = response.body.getReader(); const parts: Uint8Array[] = []; let length = 0;
      try { for (;;) {
        const item = await reader.read(); if (item.done) break;
        length += item.value.length;
        if (length > 600000) throw new Error('Room network response exceeds its bound');
        parts.push(item.value);
      } } finally { await reader.cancel(); }
      this.status.responseBytes += length;
      const bytes = new Uint8Array(length); let offset = 0;
      for (const part of parts) { bytes.set(part, offset); offset += part.length; }
      return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    } finally { clearTimeout(timeout); this.abort.signal.removeEventListener('abort', cancel); }
  }
  private schedule(delay: number) {
    if (this.closed || this.ticking) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.tick(); }, delay);
  }
  private async tick() {
    if (this.closed || this.ticking) return;
    this.ticking = true;
    let failed = false, healthy = false;
    const failure = (error: unknown) => {
      if (!this.closed) { failed = true; this.status.retries++; this.status.error = String(error); }
    };
    try {
      for (const [channel, state] of this.channels) if (state.until <= Date.now()) this.channels.delete(channel);
      for (const [hash, item] of this.seen) if (item.until <= Date.now()) this.seen.delete(hash);
      for (const [channel, state] of this.channels) {
        try {
        const acks = [...state.acks].slice(0, 32);
        const rejected = [...state.rejected].slice(0, 32);
        const response = await this.request('poll', channel, null, acks, rejected); healthy = true;
        if (this.closed || this.channels.get(channel) !== state || state.until <= Date.now()) continue;
        for (const hash of acks) state.acks.delete(hash);
        for (const hash of rejected) state.rejected.delete(hash);
        if (!Array.isArray(response.signals) || response.signals.length > 8) throw new Error('Invalid signaling response');
        for (const raw of response.signals) {
          let record: SignedRecord<RoomSignal>;
          try {
            record = parseCanonical<SignedRecord<RoomSignal>>(canonicalize(raw), 80 * 1024);
            if (!record || typeof record.recordHash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(record.recordHash)) throw new Error('Invalid signal digest');
          } catch (error) {
            this.status.rejectedSignals++; this.status.error = String(error);
            continue; // A malformed entry cannot prevent following valid signals from being applied.
          }
          let decision = this.seen.get(record.recordHash);
          if (!decision) {
            let rejected = false;
            try {
              await validateRoomSignal(record);
              if (record.payload.channel !== channel || record.payload.to !== this.peerId) throw new Error('Signal recipient mismatch');
              if (this.closed || this.channels.get(channel) !== state || state.until <= Date.now()) continue;
              await state.receive(record); // ACK only after the consumer has applied the signal.
              if (this.closed || this.channels.get(channel) !== state || state.until <= Date.now()) continue;
            } catch (error) {
              rejected = true; this.status.rejectedSignals++; this.status.error = String(error);
            }
            decision = { until: Date.now() + SIGNAL_TTL_MS, rejected };
            if (this.seen.size >= 512) this.seen.delete(this.seen.keys().next().value!);
            this.seen.set(record.recordHash, decision);
          }
          if (decision.rejected) state.rejected.add(record.recordHash); else state.acks.add(record.recordHash);
        }
        } catch (error) { failure(error); }
      }
      // A full or unreachable destination cannot block incoming polls/ACKs or
      // other destinations. Rotate a bounded batch so one failing peer cannot
      // occupy every future publication slot.
      await Promise.all([...this.outbox].slice(0, 4).map(async ([hash, record]) => {
        try {
          if (Date.parse(record.payload.expiresAt) <= Date.now() || !this.channels.has(record.payload.channel)) {
            this.outbox.delete(hash); this.status.error = 'Connection signal expired before recipient acknowledgement';
            this.signalFailed(record, new Error(this.status.error)); return;
          }
          this.outbox.delete(hash); this.outbox.set(hash, record);
          const response = await this.request('publish', record.payload.channel, record); healthy = true;
          if (response.delivered === true || response.rejected === true) this.outbox.delete(hash);
          if (response.rejected === true) {
            this.status.error = 'Peer rejected a connection signal'; this.signalFailed(record, new Error(this.status.error));
          }
        } catch (error) { failure(error); }
      }));
      this.failures = failed && !healthy ? this.failures + 1 : 0;
      this.status.signaling = failed ? 'retrying' : this.channels.size ? 'connected' : 'off';
    } catch (error) {
      if (!this.closed) { this.failures++; this.status.retries++; this.status.error = String(error); this.status.signaling = 'retrying'; }
    } finally {
      this.ticking = false; this.changed();
      if (this.channels.size || this.outbox.size) this.schedule(Math.min(30000, 2000 * 2 ** Math.min(this.failures, 4)));
    }
  }
  close() {
    this.closed = true; this.abort.abort(); if (this.timer) clearTimeout(this.timer);
    this.channels.clear(); this.outbox.clear(); this.configuration = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.resume); window.removeEventListener('pageshow', this.resume);
      document.removeEventListener('visibilitychange', this.resume);
    }
  }
}
