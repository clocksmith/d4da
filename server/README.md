# D4DA server entry points

The room HTTP service is `room-source-server.mjs`: `npm run source:start` runs
signed room signaling, expiring TURN credentials, the fixed public source endpoints
under `/api/room-sources/`, release receipts and release vintages.
`npm run build:room-service` produces its self-contained source package. Its
deployment, secret references, coturn launcher and qualification procedures are
owned by [hosting surfaces](../docs/hosting-surfaces.doc.jsonl#room-service-and-turn-deployment).
Neither the room service nor this README starts a public relay implicitly.

The WebSocket server below is the retained legacy-explorer discovery interface.
Its messages are not accepted as room signaling, and its Dockerfile does not
package the room HTTP service. Existing commands and message interfaces remain
available for that explorer.

## Legacy WebSocket signaling

WebSocket-based signaling server for D4DA peer-to-peer connections.

## Features

- WebSocket signaling for WebRTC peer connections
- Peer registration and content discovery
- SDP offer/answer relay
- ICE candidate forwarding
- HTTP health check endpoint
- Docker support for easy deployment

## Quick Start

### Local Development

```bash
# From project root
npm run signaling

# Or with tsx directly
npx tsx server/signaling.ts
```

### Docker

```bash
# Build
docker build -t d4da-signaling -f server/Dockerfile .

# Run
docker run -p 8080:8080 -p 8081:8081 d4da-signaling
```

### Docker Compose

```bash
docker-compose up -d signaling
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `SIGNALING_PORT` | 8080 | WebSocket server port |
| `HTTP_PORT` | 8081 | HTTP server port (health/stats) |
| `ALLOWED_ORIGINS` | * | Comma-separated list of allowed CORS origins |

## Endpoints

### WebSocket (port 8080)

Connect via: `ws://localhost:8080`

#### Messages

**Register peer:**
```json
{ "type": "register", "peerId": "peer-abc123", "contentHashes": ["hash1", "hash2"] }
```

**Announce content:**
```json
{ "type": "announce", "peerId": "peer-abc123", "contentHash": "hash3" }
```

**Find providers:**
```json
{ "type": "find-providers", "contentHash": "hash1" }
```

**WebRTC signaling:**
```json
{ "type": "offer", "from": "peer-a", "to": "peer-b", "sdp": "..." }
{ "type": "answer", "from": "peer-b", "to": "peer-a", "sdp": "..." }
{ "type": "ice-candidate", "from": "peer-a", "to": "peer-b", "candidate": {...} }
```

### HTTP (port 8081)

**Health check:**
```bash
curl http://localhost:8081/health
```

Response:
```json
{
  "status": "healthy",
  "peers": 5,
  "content": 12,
  "uptime": 3600,
  "timestamp": 1704067200000
}
```

**Stats:**
```bash
curl http://localhost:8081/stats
```

Response:
```json
{
  "peers": 5,
  "contentHashes": 12,
  "totalConnections": 47,
  "peerList": ["abc12345...", "def67890..."]
}
```

## Deployment Options

### Railway

[![Deploy on Railway](https://railway.app/button.svg)](https://railway.app/new)

1. Connect your GitHub repo
2. Set environment variables
3. Deploy

### Fly.io

```bash
# Install flyctl
curl -L https://fly.io/install.sh | sh

# Launch
fly launch --name d4da-signaling
fly deploy
```

### Render

1. Create new Web Service
2. Connect repository
3. Set build command: `npm install`
4. Set start command: `npx tsx server/signaling.ts`
5. Add environment variables

### DigitalOcean App Platform

1. Create new App
2. Choose "Dockerfile" as build method
3. Set port to 8080
4. Add health check on port 8081, path `/health`

## Production Considerations

### Security

- Set `ALLOWED_ORIGINS` to your frontend domains
- Use TLS/SSL (terminate at load balancer or use nginx)
- Rate limit connections per IP

### Scaling

The signaling server is stateful (maintains peer connections), so horizontal scaling requires:
- Sticky sessions (load balancer)
- Or Redis pub/sub for cross-instance messaging

No retained load test establishes a supported peer count for this server.

### Monitoring

- Use `/health` endpoint for uptime monitoring
- Use `/stats` endpoint for metrics
- Log aggregation for debugging

## Client Usage

```typescript
import { SignalingClient } from '../src/network/signaling';

const client = new SignalingClient('wss://your-signaling-server.com', {
  onOffer: (from, sdp) => handleOffer(from, sdp),
  onAnswer: (from, sdp) => handleAnswer(from, sdp),
  onIceCandidate: (from, candidate) => handleIce(from, candidate),
});

await client.connect();
await client.register(myPeerId, myContentHashes);
```

## License

MIT
