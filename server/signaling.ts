/**
 * WebRTC Signaling Server
 *
 * WebSocket-based signaling server for D4DA peer-to-peer connections.
 * Handles:
 * - Peer registration and discovery
 * - SDP offer/answer exchange
 * - ICE candidate relay
 * - Health check endpoint for load balancers
 *
 * Run with: npx tsx server/signaling.ts
 * Or: node --loader ts-node/esm server/signaling.ts
 *
 * Environment variables:
 * - SIGNALING_PORT: WebSocket port (default: 8080)
 * - HTTP_PORT: HTTP health check port (default: 8081)
 * - ALLOWED_ORIGINS: Comma-separated list of allowed origins (default: *)
 */

import { WebSocketServer, WebSocket } from 'ws';
import { createServer, IncomingMessage, ServerResponse } from 'http';

// =============================================================================
// Types
// =============================================================================

interface Peer {
  id: string;
  ws: WebSocket;
  contentHashes: Set<string>;
  lastSeen: number;
}

type SignalingMessage =
  | { type: 'register'; peerId: string; contentHashes?: string[] }
  | { type: 'announce'; peerId: string; contentHash: string }
  | { type: 'find-providers'; contentHash: string }
  | { type: 'providers'; contentHash: string; providers: string[] }
  | { type: 'offer'; from: string; to: string; sdp: string }
  | { type: 'answer'; from: string; to: string; sdp: string }
  | { type: 'ice-candidate'; from: string; to: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string }
  | { type: 'registered'; peerId: string }
  | { type: 'peer-disconnected'; peerId: string };

// =============================================================================
// Server State
// =============================================================================

const peers = new Map<string, Peer>();
const contentProviders = new Map<string, Set<string>>(); // contentHash -> Set<peerId>

// =============================================================================
// WebSocket Server
// =============================================================================

const PORT = parseInt(process.env.SIGNALING_PORT || '8080', 10);
const HTTP_PORT = parseInt(process.env.HTTP_PORT || '8081', 10);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(o => o.trim());

// Create HTTP server for health checks and CORS preflight
const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
  // CORS headers
  const origin = req.headers.origin || '*';
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'healthy',
      peers: peers.size,
      content: contentProviders.size,
      uptime: process.uptime(),
      timestamp: Date.now(),
    }));
    return;
  }

  if (req.url === '/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      peers: peers.size,
      contentHashes: contentProviders.size,
      totalConnections: Array.from(peers.values()).reduce((sum, p) => sum + p.contentHashes.size, 0),
      peerList: Array.from(peers.keys()).map(id => id.slice(0, 8) + '...'),
    }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

httpServer.listen(HTTP_PORT, () => {
  console.log(`[Signaling] HTTP server listening on http://localhost:${HTTP_PORT}`);
  console.log(`[Signaling]   - Health: http://localhost:${HTTP_PORT}/health`);
  console.log(`[Signaling]   - Stats:  http://localhost:${HTTP_PORT}/stats`);
});

const wss = new WebSocketServer({ port: PORT });

console.log(`[Signaling] Server starting on port ${PORT}...`);

wss.on('listening', () => {
  console.log(`[Signaling] ★ WebSocket server listening on ws://localhost:${PORT}`);
});

wss.on('connection', (ws: WebSocket) => {
  let peerId: string | null = null;

  ws.on('message', (data: Buffer) => {
    try {
      const message = JSON.parse(data.toString()) as SignalingMessage;
      handleMessage(ws, message, (id) => { peerId = id; });
    } catch (err) {
      console.error('[Signaling] Failed to parse message:', err);
      sendMessage(ws, { type: 'error', message: 'Invalid JSON message' });
    }
  });

  ws.on('close', () => {
    if (peerId) {
      handleDisconnect(peerId);
    }
  });

  ws.on('error', (err) => {
    console.error('[Signaling] WebSocket error:', err);
    if (peerId) {
      handleDisconnect(peerId);
    }
  });
});

// =============================================================================
// Message Handlers
// =============================================================================

function handleMessage(
  ws: WebSocket,
  message: SignalingMessage,
  setPeerId: (id: string) => void
): void {
  switch (message.type) {
    case 'register':
      handleRegister(ws, message.peerId, message.contentHashes || [], setPeerId);
      break;

    case 'announce':
      handleAnnounce(message.peerId, message.contentHash);
      break;

    case 'find-providers':
      handleFindProviders(ws, message.contentHash);
      break;

    case 'offer':
      relayToPeer(message.to, message);
      break;

    case 'answer':
      relayToPeer(message.to, message);
      break;

    case 'ice-candidate':
      relayToPeer(message.to, message);
      break;

    default:
      sendMessage(ws, { type: 'error', message: `Unknown message type` });
  }
}

function handleRegister(
  ws: WebSocket,
  peerId: string,
  contentHashes: string[],
  setPeerId: (id: string) => void
): void {
  // Remove existing connection if re-registering
  if (peers.has(peerId)) {
    const oldPeer = peers.get(peerId)!;
    if (oldPeer.ws !== ws) {
      oldPeer.ws.close();
    }
  }

  const peer: Peer = {
    id: peerId,
    ws,
    contentHashes: new Set(contentHashes),
    lastSeen: Date.now(),
  };

  peers.set(peerId, peer);
  setPeerId(peerId);

  // Register content announcements
  for (const hash of contentHashes) {
    if (!contentProviders.has(hash)) {
      contentProviders.set(hash, new Set());
    }
    contentProviders.get(hash)!.add(peerId);
  }

  console.log(`[Signaling] Peer registered: ${peerId} (${contentHashes.length} hashes)`);
  sendMessage(ws, { type: 'registered', peerId });
}

function handleAnnounce(peerId: string, contentHash: string): void {
  const peer = peers.get(peerId);
  if (!peer) {
    console.warn(`[Signaling] Announce from unknown peer: ${peerId}`);
    return;
  }

  peer.contentHashes.add(contentHash);
  peer.lastSeen = Date.now();

  if (!contentProviders.has(contentHash)) {
    contentProviders.set(contentHash, new Set());
  }
  contentProviders.get(contentHash)!.add(peerId);

  console.log(`[Signaling] Content announced: ${contentHash.slice(0, 16)}... by ${peerId.slice(0, 8)}...`);
}

function handleFindProviders(ws: WebSocket, contentHash: string): void {
  const providerIds = contentProviders.get(contentHash);
  const providers = providerIds ? Array.from(providerIds) : [];

  // Filter to only online peers
  const onlineProviders = providers.filter((id) => peers.has(id));

  console.log(`[Signaling] Find providers for ${contentHash.slice(0, 16)}...: ${onlineProviders.length} found`);
  sendMessage(ws, { type: 'providers', contentHash, providers: onlineProviders });
}

function relayToPeer(toPeerId: string, message: SignalingMessage): void {
  const peer = peers.get(toPeerId);
  if (!peer) {
    console.warn(`[Signaling] Cannot relay to unknown peer: ${toPeerId}`);
    return;
  }

  sendMessage(peer.ws, message);
}

function handleDisconnect(peerId: string): void {
  const peer = peers.get(peerId);
  if (!peer) return;

  // Remove from content providers
  for (const hash of peer.contentHashes) {
    contentProviders.get(hash)?.delete(peerId);
    if (contentProviders.get(hash)?.size === 0) {
      contentProviders.delete(hash);
    }
  }

  peers.delete(peerId);
  console.log(`[Signaling] Peer disconnected: ${peerId}`);

  // Notify other peers
  for (const [, otherPeer] of peers) {
    sendMessage(otherPeer.ws, { type: 'peer-disconnected', peerId });
  }
}

// =============================================================================
// Utilities
// =============================================================================

function sendMessage(ws: WebSocket, message: SignalingMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

// =============================================================================
// Cleanup
// =============================================================================

// Clean up stale peers every 60 seconds
const STALE_TIMEOUT = 5 * 60 * 1000; // 5 minutes

setInterval(() => {
  const now = Date.now();
  for (const [peerId, peer] of peers) {
    if (now - peer.lastSeen > STALE_TIMEOUT) {
      console.log(`[Signaling] Removing stale peer: ${peerId}`);
      handleDisconnect(peerId);
    }
  }
}, 60 * 1000);

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('[Signaling] Shutting down...');
  wss.close(() => {
    httpServer.close(() => {
      console.log('[Signaling] Server closed');
      process.exit(0);
    });
  });
});

process.on('SIGTERM', () => {
  console.log('[Signaling] Received SIGTERM, shutting down...');
  wss.close(() => {
    httpServer.close(() => {
      console.log('[Signaling] Server closed');
      process.exit(0);
    });
  });
});

console.log('[Signaling] Server initialized. Waiting for connections...');
