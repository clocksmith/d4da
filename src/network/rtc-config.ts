import { DEFAULT_STUN_SERVERS } from './types';

export interface RtcConfigurationLease {
  configured: boolean; expiresAt: string; rtcConfig: RTCConfiguration;
}
export function validateRtcConfiguration(value: unknown, now = Date.now()): RtcConfigurationLease {
  if (!value || typeof value !== 'object') throw new Error('Missing RTC configuration');
  const p = value as Record<string, unknown>;
  if (typeof p.configured !== 'boolean' || typeof p.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(p.expiresAt)) || Date.parse(p.expiresAt) <= now + 1000 ||
      Date.parse(p.expiresAt) > now + 3600000 || !p.rtcConfig || typeof p.rtcConfig !== 'object') {
    throw new Error('Invalid RTC configuration expiry');
  }
  const config = p.rtcConfig as Record<string, unknown>;
  if (!['all', 'relay'].includes(String(config.iceTransportPolicy)) || !Array.isArray(config.iceServers) ||
      config.iceServers.length > 8) throw new Error('Invalid ICE configuration');
  let turns = 0;
  const iceServers = config.iceServers.map((item: unknown): RTCIceServer => {
    if (!item || typeof item !== 'object') throw new Error('Invalid ICE server');
    const server = item as Record<string, unknown>;
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    if (!Array.isArray(urls) || !urls.length || urls.length > 8 || urls.some(url => typeof url !== 'string' ||
        url.length > 512 || !/^(?:stun|stuns|turn|turns):[^\s/@#]+(?:\?transport=(?:udp|tcp))?$/.test(url))) throw new Error('Invalid ICE server URL');
    const relay = urls.some(url => /^turns?:/.test(url));
    if (relay && (typeof server.username !== 'string' || !server.username || server.username.length > 256 ||
        typeof server.credential !== 'string' || !server.credential || server.credential.length > 512)) throw new Error('Missing TURN credentials');
    if (relay) turns++;
    return { urls, ...(relay ? { username: String(server.username), credential: String(server.credential) } : {}) };
  });
  if (p.configured !== (turns > 0) || (config.iceTransportPolicy === 'relay' && !turns)) throw new Error('Relay policy has no TURN server');
  return { configured: p.configured, expiresAt: p.expiresAt,
    rtcConfig: { iceServers, iceTransportPolicy: config.iceTransportPolicy as RTCIceTransportPolicy } };
}
export function directRtcConfiguration(): RTCConfiguration {
  return { iceServers: DEFAULT_STUN_SERVERS.map(server => ({ ...server })), iceTransportPolicy: 'all' };
}
